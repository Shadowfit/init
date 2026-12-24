"""판마다: 서버가 멈춘 시간, 커널이 죽인 프로세스, 재시작, 구간별 성공률, 놓은 뒤 회복, 유실."""
import re, sys
from pathlib import Path

for d in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "containers.txt").exists()):
    ev = [(float(a), b) for a, b in (l.split("\t") for l in (d / "events.tsv").read_text(encoding="utf-8").splitlines())]
    at = {b.split()[0]: a for a, b in ev}
    sm = [l.split("\t") for l in (d / "samples.tsv").read_text(encoding="utf-8").splitlines()]
    ts = [int(a[0]) for a in sm]
    # 1초마다 찍는 표본(헬스체크 2초 포함)이 5초 넘게 비면 측정 장치까지 멈춘 것 = 서버 전체가 멈춘 것
    gaps = [(a, b - a) for a, b in zip(ts, ts[1:]) if b - a > 5]
    print(f"\n## {d.name}  {ev[1][1]}")
    print(f"  멈춤 {sum(g for _, g in gaps)}s: " + " ".join(f"+{a - at['ramp']:.0f}s부터 {g}s" for a, g in gaps))
    oom = (d / "oom.log").read_text(errors="replace")
    print("  커널이 죽임: " + (" ".join(f"+{float(t) - at['ramp']:.0f}s {n}" for t, n in re.findall(r"^([\d.]+).*?Killed process \d+ \((.+?)\)", oom, re.M)) or "없음"))
    print("  " + (d / "containers.txt").read_text(encoding="utf-8").replace("\n", " | "))
    rq = [l.split("\t") for l in (d / "requests.tsv").read_text(encoding="utf-8").splitlines()]
    ok = lambda r: 200 <= int(r[3]) < 300
    for name, a, b in (("정상", "normal", "ramp"), ("증가~놓기 전", "ramp", "recover"), ("놓은 뒤", "recover", "end")):
        s = [r for r in rq if at[a] <= float(r[0]) < at[b]]
        want = (at[b] - at[a]) * 15
        lat = sorted(float(r[4]) for r in s) or [0]
        print(f"  {name:8s} 보냈어야 할 {want:.0f} 중 성공 {sum(map(ok, s))} ({100 * sum(map(ok, s)) / want:.0f}%), 실제 보낸 {len(s)} 중 {100 * sum(map(ok, s)) / max(1, len(s)):.0f}% p95 {lat[int(len(lat) * .95)]:.2f}s")
    after = [int(a[0]) for a in sm if int(a[0]) >= at["recover"] and a[7] != "200"]
    print(f"  놓은 뒤 /health 회복까지 {max(after) - at['recover'] + 1:.0f}s" if after else "  놓은 뒤 /health 계속 200")
    print(f"  최대 스왑 {max(int(a[2]) for a in sm)}MB, 최소 남은 메모리 {min(int(a[1]) for a in sm)}MB, 끝 흐름 점검 {(d / 'flow.txt').read_text(encoding='utf-8').split()[-1]}")
    if (d / "VERIFY_FAILED").exists():
        print("  대조 못 함")
    else:
        saved = set((d / "saved.txt").read_text().split())
        w = [r for r in rq if r[1] == "W"]
        print(f"  저장 성공 {sum(map(ok, w))}, 그중 유실 {sum(ok(r) and r[2] not in saved for r in w)} / 실패 {sum(not ok(r) for r in w)}, 그중 저장됨 {sum(not ok(r) and r[2] in saved for r in w)}")
