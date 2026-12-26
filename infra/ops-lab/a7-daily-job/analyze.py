"""analyze.py <결과 폴더> — 판마다 때별 파티션 상태와 감시 값.

상태: 정상(지우기·만들기 다 됨) / 안 지움 / 안 만듦 / 둘 다 안 됨. 감시 값은 그때 백엔드가 내놓는 규칙 위반 합계(정상 0).
"""
import re, sys
from pathlib import Path

KEYS = ["after-kill", "restarted", "watched", "second", "redeployed", "recovered", "nextday", "end"]


def kind(note):
    p = note.split(" | ")[0].split(",")
    old, new = "p2026_10" not in p, "p2027_02" in p
    return "정상" if old and new else "안 만듦" if old else "안 지움" if new else "둘 다 안 됨"


for d in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "DONE").exists()):
    ev = [l.split("\t") for l in (d / "events.tsv").read_text(encoding="utf-8").splitlines()]
    sm = [l.split("\t") for l in (d / "samples.tsv").read_text(encoding="utf-8").splitlines()]
    t = {e[1]: float(e[0]) for e in ev}
    t0 = t["job"]
    print(f"\n## {d.name}")
    for e in ev:
        if e[1] == "orphan-ddl":
            print("  죽은 뒤 DB 에 남은 명령:", re.sub(r"^\d+ ", "", e[2])[:80])
        if e[1] in KEYS:
            near = [s for s in sm if s[1] == "up" and s[2] and abs(float(s[0]) - float(e[0])) < 8]
            v = min(near, key=lambda s: abs(float(s[0]) - float(e[0]))) if near else None
            lock = re.search(r"\((잡힘|풀림)\)", e[2])
            print(f"  {e[1]:<11}{float(e[0]) - t0:>6.0f}초  {kind(e[2]):<8} 잠금 {lock[1] if lock else '-'}  감시 값 {(v[2] + ' ' + v[3]).strip() if v else '-'}")
    prev = None
    for s in sm:
        cur = (s[1], s[2], s[3])
        if prev and cur != prev and s[1] == "up":
            print(f"  감시 값 → {s[2]} {s[3]} ({float(s[0]) - t0:.0f}초)")
        prev = cur
