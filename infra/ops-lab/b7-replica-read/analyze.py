"""B7 요약: analyze.py <결과 폴더>"""
import json, statistics as st, sys
from collections import defaultdict
from pathlib import Path

g = defaultdict(list)
lag = defaultdict(list)
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    a = d.name.rsplit("-", 1)[0]
    i = json.loads((d / "info.json").read_text())
    lag[a.split("-")[0]] += i["재본 지연 ms"]
    g[a].append(([l.split("\t") for l in (d / "ops.tsv").read_text().split("\n")], i["오류 수"]))
p = lambda v, x: sorted(v)[min(len(v) - 1, int(len(v) * x))]
for k, v in lag.items():
    print(f"재본 지연 {k}: 중앙값 {st.median(v)}ms 최대 {max(v)}ms")
order = {"source": 0, "replica": 1, "sticky": 2, "gtid": 3}
for a, runs in sorted(g.items(), key=lambda x: (["0", "100", "1000", "stall"].index(x[0].split("-")[0]), order[x[0].split("-")[1]])):
    r = [x for o, _ in runs for x in o]
    per = [100 * sum(x[4] == "1" for x in o) / len(o) for o, _ in runs]
    by = "  ".join(f"{w}ms {100 * sum(x[4] == '1' for x in r if x[2] == w) / max(1, sum(x[2] == w for x in r)):.1f}%" for w in ("0", "50", "300", "1500", "2500"))
    t, c = [float(x[5]) for x in r], [float(x[7]) for x in r]
    print(f"{a:14} {len(runs)}판 {len(r)}건 오류 {sum(e for _, e in runs)}  안 맞음 {sum(x[4] == '1' for x in r)}건 {st.median(per):.1f}({min(per):.1f}~{max(per):.1f})%  간격별 {by}  "
          f"새 기록 {sum(x[4] == '1' and x[1] == '새 기록' for x in r)} 고친 값 {sum(x[4] == '1' and x[1] == '고친 값' for x in r)}  조회 p50 {p(t, .5):.1f} p95 {p(t, .95):.1f} 최대 {max(t):.0f}ms  "
          f"원본으로 간 조회 {100 * sum(x[3] == '원본' for x in r) / len(r):.0f}%  위치 받기 p50 {p(c, .5):.2f}ms")
