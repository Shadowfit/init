"""analyze.py <결과 폴더> — 폴더 안: t1/out/<팔>-<판>/ (서버 안 기록), t1.tsv (밖에서 본 기록). 판마다 한 줄씩 찍는다.
중단 시간 = 재부팅 명령 뒤 첫 실패를 보낸 시각부터, 마지막 실패 다음에 처음 성공한 요청이 끝난 시각까지(그 사이 잠깐 된 것도 중단에 넣고 «깜빡» 으로 센다)."""
import re, sys
from pathlib import Path

ROOT = Path(sys.argv[1])
KIND = {"A": "api", "I": "ai", "M": "관리자", "R": "조회", "W": "쓰기"}


def outage(rows, kinds, a, b):
    r = [(t, st, d) for t, k, st, d, *_ in rows if k in kinds and a <= t < b]
    bad = [i for i, x in enumerate(r) if not 200 <= x[1] < 300]
    if not bad:
        return "0", 0, None
    ok = [i for i in range(bad[-1] + 1, len(r))]
    blips = sum(1 for i in range(bad[0], bad[-1]) if 200 <= r[i][1] < 300)
    end = r[ok[0]][0] + r[ok[0]][2] if ok else None
    return (f"{end - r[bad[0]][0]:.0f}" if ok else "회복 안 함"), blips, end


for t in sorted(ROOT.glob("t[0-9].tsv")):
    rows = [(float(p[0]), p[1], int(p[2]), float(p[3]), p[4], p[5] if len(p) > 5 else "") for p in (l.rstrip("\n").split("\t") for l in t.open(encoding="utf-8")) if len(p) >= 5]
    for d in sorted((ROOT / t.stem / "out").glob("*-*/"), key=lambda d: d.joinpath("events.tsv").read_text(encoding="utf-8")[:14]):
        if not (d / "DONE").exists():
            print(t.stem, d.name, "안 끝남"); continue
        ev = [l.split("\t", 1) for l in (d / "events.tsv").read_text(encoding="utf-8").splitlines()]
        at = lambda s: next((float(a) for a, b in ev if b.startswith(s)), None)
        act, end, arm = at("act"), at("end"), d.name.split("-")[0]
        out = {n: outage(rows, k, act, end) for k, n in KIND.items()}
        loss = [v[4] for v in rows if v[1] == "V" and act <= v[0] < end + 30 and v[2] == -1]
        checked = sum(1 for v in rows if v[1] == "V" and act <= v[0] < end + 30)
        s = [l.split("\t") for l in (d / "samples.tsv").read_text(encoding="utf-8").splitlines()]
        s = [x for x in s if len(x) >= 7 and float(x[0]) > (at("boot") or act)]
        up = {}
        for name in ("mysql", "ai", "ai-nginx", "backend", "admin-web", "edge"):
            for x in s:
                m = re.search(rf"(?:^| ){name}=(\w+):(\w*):(\d+)", x[6])
                if m and m[1] == "running" and m[2] in ("healthy", ""):
                    up[name] = f"{float(x[1]):.0f}"; break
            else:
                up[name] = "-"
        restarts = re.findall(r"/shadowfit-(\S+) \S+ \S* ?재시작=(\d+)", (d / "containers.txt").read_text(encoding="utf-8"))
        mono = dict(re.findall(r"^(\S+) .*?ActiveEnterTimestampMonotonic=(\d+)", (d / "order.txt").read_text(encoding="utf-8"), re.M))
        units = [l for l in (d / "units.txt").read_text(encoding="utf-8").splitlines()]
        fails = [(l.split()[0], re.search(r"실패=(\d+)", l)[1]) for l in units if not l.endswith("실패=0")]
        never = [l.split()[0] for l in units[:5] if "성공=0 " in l]
        print(f"\n{t.stem} {d.name}")
        print("  중단(초)", {n: (o + (f" 깜빡{b}" if b else "")) for n, (o, b, _) in out.items()}, "유실", loss or f"없음(확인 {checked}번)")
        print("  부팅 뒤 정상(초)", up, "재시작", {n: c for n, c in restarts if c != "0"})
        print("  부팅 순서(초)", {k.replace("shadowfit-", ""): round(int(v) / 1e6, 1) for k, v in mono.items()})
        print("  정기 작업 실패", fails, "한 번도 성공 못 함", never, "| 흐름", (d / "flow.txt").read_text(encoding="utf-8").strip().splitlines()[-1][:120])
        print("  메타데이터", " / ".join((d / "imds.txt").read_text(encoding="utf-8").splitlines()[:4]))
        print("  시스템", " | ".join(x for x in (d / "boot.txt").read_text(encoding="utf-8").splitlines() if x)[:330])
        if arm == "patch":
            a, b = at("dnf"), act
            print("  패치 중(재부팅 전) 중단", {n: outage(rows, k, a, b)[0] for k, n in KIND.items()}, f"dnf {at('dnf 끝') - a:.0f}초")
        if arm == "late":
            print("  혼자 둔 상태:\n    " + (d / "self.txt").read_text(encoding="utf-8").strip().replace("\n", "\n    "))
            print("  루트 디스크에 생긴 것:", (d / "root-disk-files.txt").read_text(encoding="utf-8").split())
