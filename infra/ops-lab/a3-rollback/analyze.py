"""판마다: 배포 결과, 걸린 시간, 앞단에서 본 끊김, 고장 난 버전이 떠 있던 시간, 롤백 뒤 상태, 나갔을 알림. analyze.py <out> <저장소>"""
import os, subprocess, sys
from pathlib import Path

LIMIT = 24000  # SSM GetCommandInvocation 의 StandardOutputContent 는 앞 24,000자까지만 준다
for d in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "schema.txt").exists()):
    rd = lambda n: (d / n).read_text(encoding="utf-8", errors="replace")
    ev = [l.split("\t") for l in rd("events.tsv").splitlines()]
    at = {b.split()[0]: int(a) for a, b in ev}
    rc = next(b for _, b in ev if b.startswith("done")).split()[1]
    s = [l.split("\t") for l in rd("samples.tsv").splitlines()]
    t = [int(r[0]) for r in s]
    span = [min(b - a, 10) for a, b in zip(t, t[1:])] + [1]
    down = lambda i: sum(g for r, g in zip(s, span) if r[i] != "200")
    bad = lambda st: sum(g for r, g in zip(s, span) if any(("flow:" in c or "nostart:" in c) and st in c for c in r[3].split()))
    out = rd("stdout.log")
    say = lambda o: "rollback_failed" if "롤백도 실패" in o else "rolled_back" if "롤백 완료" in o else ""
    env = lambda o: {**os.environ, "PYTHONIOENCODING": "utf-8", "JOB_RESULT": "success" if rc == "0" else "failure", "HOST_DETAIL": say(o), "BACKEND": d.name}
    msg = subprocess.run([sys.executable, f"{sys.argv[2]}/.github/scripts/deploy_notify.py"], env=env(out[:LIMIT]), capture_output=True, encoding="utf-8").stdout
    print(f"\n## {d.name}  종료 코드 {rc}, 배포 {at['done'] - at['deploy']}초")
    for l in out.splitlines():
        if l.startswith(("[deploy", "[pre-mig")) and any(w in l for w in ("여벌", "바로 교체", "중단 시간", "실패", "롤백", "성공", "마이그레이션")) or l.startswith("[smoke] ❌"):
            print("  " + l[:170])
    print(f"  앞단에서 본 끊김: api {down(1)}초, ai {down(2)}초 / 고장 난 버전이 «healthy» 로 떠 있던 시간 {bad(':healthy:')}초")
    print(f"  끝: {rd('state.env').splitlines()[:2]} 떠 있는 것 {[l.split()[1].split('/')[-1] + ' ' + l.split()[-1] for l in rd('final.txt').splitlines()]} 흐름 점검 {rd('flow.txt').split()[-1]} 스키마 {rd('schema.txt').split()}")
    print(f"  표준 출력 {len(out)}자, 롤백 판정(전체/앞 {LIMIT}자): {say(out) or '-'}/{say(out[:LIMIT]) or '-'} → 알림 첫 줄: {msg[:90]}")
