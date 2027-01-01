#!/usr/bin/env python3
"""측정 결과에 «어느 코드에서 쟀는지» 를 남기고, 오래된 측정을 인용하는 문서를 찾는다 (자동화 후보 §6-11).

    python loadtest/results_meta.py write loadtest/results/<폴더> [메모…]   # 잰 직후 같은 자리에서 — run-meta.json 을 쓴다
    python loadtest/results_meta.py list                                    # 측정 → 날짜 → 커밋 → 인용한 문서 (마크다운 표)
    python loadtest/results_meta.py stale                                   # 90일 넘은 측정을 인용하는 문서만
    python loadtest/results_meta.py check --base origin/main                # PR 이 새로 넣은 결과에 기록이 없으면 경고, 압축 안 한 1MB 넘는 파일이면 실패

목록을 파일로 커밋하지 않는다 — 측정 PR 이 동시에 여러 개 열려 있어 매번 충돌한다. 필요할 때 만들고, 오래된 것은
월간 점검 이슈(monthly-upkeep.yml)에 실린다. «핵심 숫자» 는 자동으로 못 뽑는다(결과 형식이 제각각) — 각 폴더의 README 를 본다.
2026-12-27 전의 결과에는 기록이 없다. 그때 쓴 커밋은 알 수 없어 지어내지 않고 «-» 로 둔다.
⚠️ Claude 선택(사용자 미확정, 2026-12-27): 90일 — 후보 문서에 적힌 값이다.
표준 라이브러리만 쓴다. 시험: python loadtest/selftest/test_results_meta.py
"""
import argparse
import json
import os
import platform
import re
import subprocess
import sys
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STALE_DAYS = 90
MAX_RAW = 1_000_000   # 압축하지 않은 원자료 하나의 한도(바이트). Claude 선택(사용자 미확정, 2027-01-01) — 넘는 51개를 gzip 하니 122.6MB 가 9.7MB 가 됐다 (#1569)
PACKED = (".gz", ".tgz", ".zip", ".xz", ".zst", ".png", ".jpg", ".mp4")
META = "run-meta.json"
DATE = re.compile(r"(20\d\d)-(\d\d)-(\d\d)")
REF = re.compile(r"loadtest/results/([A-Za-z0-9][\w.-]*)")
SHA = re.compile(r"\b[0-9a-f]{7,40}\b")


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout.strip()


def write(folder: Path, note=""):
    # 결과 파일 자체는 아직 커밋 전이라 «고친 것» 으로 세지 않는다. 그 밖에 고친 파일이 있으면 커밋만으로는 재현이 안 된다.
    dirty = git("status", "--porcelain", "--", ".", ":(exclude)loadtest/results")
    folder.mkdir(parents=True, exist_ok=True)
    meta = {
        "commit": git("rev-parse", "HEAD"),
        "uncommitted_files": [line[3:] for line in dirty.splitlines()],
        "written_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "os": platform.system(), "machine": platform.machine(), "cpu_count": os.cpu_count(),
        "note": note,
    }
    (folder / META).write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return meta


def measured_on(name):
    m = DATE.search(name)
    try:
        return date(*map(int, m.groups())) if m else None
    except ValueError:
        return None


def entries(root: Path):
    """[(이름, 잰 날 또는 None, 커밋 또는 None, [인용한 문서])]"""
    cited = {}
    for md in sorted((root / "docs").rglob("*.md")):
        for name in set(REF.findall(md.read_text(encoding="utf-8", errors="replace"))):
            cited.setdefault(name.rstrip("."), []).append(md.relative_to(root).as_posix())
    out = []
    for p in sorted((root / "loadtest/results").iterdir()):
        commit = None
        if (p / META).is_file():
            commit = json.loads((p / META).read_text(encoding="utf-8")).get("commit")
        out.append((p.name, measured_on(p.name), commit, cited.get(p.name, [])))
    return out


def stale(root: Path, today: date):
    """[(문서, 측정, 잰 날)] — 인용된 측정 중 STALE_DAYS 넘은 것, 오래된 것부터."""
    rows = [(doc, name, day) for name, day, _, docs in entries(root) for doc in docs
            if day and (today - day).days > STALE_DAYS]
    return sorted(rows, key=lambda r: (r[2], r[1], r[0]))


def unrecorded(added, read):
    """새로 넣은 결과(폴더·파일) 중 커밋을 알 수 없는 것. added: 새 파일 경로, read: 경로 → 글."""
    groups = {}
    for path in added:
        parts = Path(path).parts
        if parts[:2] == ("loadtest", "results") and len(parts) > 2:
            groups.setdefault(parts[2], []).append(path)
    bad = []
    for name, paths in sorted(groups.items()):
        if any(Path(p).name == META for p in paths):
            continue
        # 측정 글에 커밋을 손으로 적어 온 폴더도 인정한다.
        if any(p.endswith(".md") and SHA.search(read(p)) for p in paths):
            continue
        bad.append((name, sorted(paths)[0]))
    return bad


def too_big(paths, size):
    """압축하지 않고 넣은 큰 원자료. size(경로) 는 바이트 수."""
    return [(p, size(p)) for p in paths if not p.lower().endswith(PACKED) and size(p) > MAX_RAW]


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    w = sub.add_parser("write")
    w.add_argument("folder", type=Path)
    w.add_argument("note", nargs="*")
    sub.add_parser("list")
    sub.add_parser("stale")
    c = sub.add_parser("check")
    c.add_argument("--base", default="origin/main")
    a = ap.parse_args()
    if a.cmd == "write":
        meta = write(a.folder, " ".join(a.note))
        print(f"{a.folder / META}: {meta['commit'][:8]}" + (f", 커밋 안 한 파일 {len(meta['uncommitted_files'])}개" if meta["uncommitted_files"] else ""))
    elif a.cmd == "list":
        print("| 측정 | 잰 날 | 커밋 | 인용한 문서 |\n|---|---|---|---|")
        for name, day, commit, docs in entries(ROOT):
            print(f"| {name} | {day or '-'} | {(commit or '-')[:8]} | {'<br>'.join(docs) or '-'} |")
    elif a.cmd == "stale":
        for doc, name, day in stale(ROOT, date.today()):
            print(f"{day} {name} ← {doc}")
    else:
        added = git("diff", "--name-only", "--no-renames", "--diff-filter=A", f"{a.base}...HEAD", "--", "loadtest/results").splitlines()
        # 이미 있던 폴더에 파일을 더한 것은 새 측정이 아니다.
        known = {Path(p).parts[2] for p in git("ls-tree", "--name-only", a.base, "loadtest/results/").splitlines()}
        bad = [b for b in unrecorded(added, lambda p: (ROOT / p).read_text(encoding="utf-8", errors="replace")) if b[0] not in known]
        print(f"새 측정 결과 중 커밋 기록이 없는 것 {len(bad)}개")
        for name, first in bad:
            print(f"::warning file={first},line=1::{name}: 어느 커밋에서 쟀는지 없다 — python loadtest/results_meta.py write loadtest/results/{name}")
        big = too_big(added, lambda p: (ROOT / p).stat().st_size)
        for path, size in big:
            print(f"::error file={path},line=1::{size / 1e6:.1f}MB — 1MB 넘는 원자료는 압축해서 넣는다: gzip -9 {path}")
        return 1 if big else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
