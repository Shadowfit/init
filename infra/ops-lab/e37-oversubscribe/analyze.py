# 러너마다 워커 1개일 때를 100% 로 놓고 모은다.   python analyze.py <raw.txt>
import json, re, statistics as st, sys
J = {}; cur = None
for l in open(sys.argv[1], encoding="utf-8"):
    if l.startswith("##"): cur = (re.search(r"\(([\d ]+), (\d+)\)", l)[0], int(re.search(r", (\d+)\)", l)[1]) * 3); J[cur] = {}
    elif l.startswith("Model"): J[cur]["cpu"] = l.split(":")[1].strip()
    elif m := re.match(r"OVER (\d) (\{.*\})", l): J[cur][int(m[1])] = json.loads(m[2])
for n in (90, 180):
    print(f"\n세션 {n}"); rows = [v for k, v in J.items() if k[1] == n]
    for v in rows: print(" ", v["cpu"], "|", " / ".join(f"{v[w]['처리 묶음/초']}({v[w]['처리 묶음/초'] / v[1]['처리 묶음/초']:.0%}) CPU {v[w]['AI CPU']} p95 {st.median(v[w]['p95']):.0f}" for w in (1, 2, 4, 8)))
    for w in (1, 2, 4, 8): print(f"  워커 {w}: 처리량 비율 중앙값 {st.median(v[w]['처리 묶음/초'] / v[1]['처리 묶음/초'] for v in rows):.0%} (범위 {min(v[w]['처리 묶음/초'] / v[1]['처리 묶음/초'] for v in rows):.0%}~{max(v[w]['처리 묶음/초'] / v[1]['처리 묶음/초'] for v in rows):.0%}), p95 비율 {st.median(st.median(v[w]['p95']) / st.median(v[1]['p95']) for v in rows):.2f}, AI CPU {st.median(v[w]['AI CPU'] for v in rows):.2f}, 문맥 전환 {st.median(v[w]['문맥 전환/초'] for v in rows):.0f}/초, 메모리 {st.median(v[w]['메모리 최고 MiB'] for v in rows):.0f}MiB, 오류 {sum(v[w]['오류'] for v in rows)}, 건너뜀 {sum(v[w]['건너뜀'] for v in rows)}")
