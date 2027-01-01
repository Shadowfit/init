"""판마다 한 줄, 그리고 조건별 중앙값.  analyze.py <out 폴더들의 부모(서버별 하위 폴더, 그 안에 out/ 와 probe.tsv)>
  API·AI 실패  = 밖에서 1초마다 본 것: 그 초에 보낸 요청이 모두 실패(5초 안에 2xx 없음)한 초의 수, 메모리를 잡기 시작해서 놓은 뒤 60초까지
  멈춤        = A2 와 같은 정의: 서버 안 1초 표본이 5초 넘게 빈 시간의 합
  예고        = 첫 실패보다 몇 초 먼저 신호가 왔나: PSI some 이 1초 평균 10% 를 넘은 때 / 남은 메모리가 10% 아래로 간 때(양수 = 먼저)"""
import collections, re, statistics as st, sys
from pathlib import Path

rows = []
for host in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "probe.tsv").exists()):
    probe = collections.defaultdict(list)
    for l in (host / "probe.tsv").read_text().splitlines():
        t, kind, code, _ = l.split("\t")
        probe[kind, int(float(t))].append(200 <= int(code) < 300)
    for d in sorted((host / "out").iterdir()):
        if not (d / "DONE").exists():
            if d.is_dir():
                print("끝나지 않은 판", host.name, d.name)
            continue
        arm, shape, k = d.name.split("-")
        ev = {b.split()[0]: float(a) for a, b in (l.split("\t") for l in (d / "events.tsv").read_text(encoding="utf-8").splitlines())}
        a, rel, end = ev["ramp"], ev["recover"], ev["end"]
        bad = {kind: [s for s in range(int(a), int(end)) if not any(probe[kind, s])] for kind in ("api", "ai")}
        sh = [int(l.split()[0]) for l in (d / "shell.txt").read_text().splitlines()]
        gap = sum(y - x for x, y in zip(sh, sh[1:]) if y - x > 5)
        w = [list(map(float, l.split("\t"))) for l in (d / "watch.tsv").read_text().splitlines()]
        base = [x for x in w if ev["normal"] < x[0] < a]
        if any(min(x[5:8]) < 0 or x[7] < 200 for x in base) or not any(any(probe["api", t]) for t in range(int(a) - 15, int(a))):
            print("무효(시작 전에 서비스가 없거나 밖에서 닿지 않음)", host.name, d.name)
            continue
        psi = next((w[i][0] for i in range(4, len(w)) if w[i][0] > a and (w[i][2] - w[i - 4][2]) / 1e6 / (w[i][0] - w[i - 4][0]) > .1), None)
        low = next((x[0] for x in w if x[0] > a and x[1] < 383), None)
        first = min((b[0] for b in bad.values() if b), default=None)
        kern = re.findall(r"Killed process \d+ \((.+?)\)", (d / "kernel.log").read_text(errors="replace"))
        tool = (d / "tool.log").read_text(errors="replace")
        early = re.findall(r'sending SIG(?:TERM|KILL) to process \d+ (?:uid \d+ )?"(.+?)"', tool)
        oomd = len(re.findall(r"Killed .*?docker-\w+\.scope", tool))
        cont = dict(re.findall(r"/shadowfit-(\S+) .*재시작=(\d+)", (d / "containers.txt").read_text(encoding="utf-8")))
        rows.append(dict(key=(shape, arm), name=f"{host.name}/{d.name}", api=len(bad["api"]), ai=len(bad["ai"]), gap=gap, hold=rel - a, psi=first and psi and first - psi, low=first and low and first - low,
                         after=max([s - rel for b in bad.values() for s in b if s >= rel], default=0), kern=collections.Counter(kern), early=collections.Counter(early), oomd=oomd, cont=cont, net=(d / "NETLOST").exists(), minav=min(x[1] for x in w)))
f = lambda v: "—" if v is None else f"{v:.0f}"
for r in sorted(rows, key=lambda r: (r["key"], r["name"])):
    print(f"{r['name']:22s} API실패 {r['api']:3d}s AI실패 {r['ai']:3d}s 멈춤 {r['gap']:3d}s 잡은시간 {r['hold']:.0f}s 놓은뒤 {r['after']:.0f}s | PSI예고 {f(r['psi'])} 여유예고 {f(r['low'])} 최소여유 {r['minav']:.0f} | 커널 {dict(r['kern'])} earlyoom {dict(r['early'])} oomd {r['oomd']} | 재시작 {r['cont']}{' | 네트워크 끊김' if r['net'] else ''}")
print("\n조건별 중앙값 (최소~최대)")
by = collections.defaultdict(list)
for r in rows:
    by[r["key"]].append(r)
m = lambda x: f"{st.median(x):.0f} ({min(x):.0f}~{max(x):.0f})"
for k, rs in sorted(by.items()):
    print(f"{k[0]:5s} {k[1]:5s} {len(rs)}판  API실패 {m([r['api'] for r in rs]):16s} AI실패 {m([r['ai'] for r in rs]):16s} 멈춤 {m([r['gap'] for r in rs]):16s} MySQL재시작 {sum(int(r['cont'].get('mysql', 0)) for r in rs)} 백엔드 {sum(int(r['cont'].get('backend', 0)) for r in rs)} AI {sum(int(r['cont'].get('ai', 0)) for r in rs)}")
