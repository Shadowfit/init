"""B3 결과 요약: analyze.py <결과 폴더>. 구간별 요청 시간(10초 묶음 p50·p95 의 중앙값)과 정리 대기량, 끊은 뒤 돌아오는 시간."""
import statistics as st, sys
from collections import defaultdict
from pathlib import Path

NAMES = ("claim", "active", "beat", "start", "stop")
arms = defaultdict(list)
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    ev = {}
    err = []
    for l in open(d / "events.tsv", encoding="utf-8"):
        t, n, *x = l.rstrip("\n").split("\t")
        err.append(x[0]) if n == "error" else ev.__setitem__(n, (float(t), x[0] if x else ""))
    m = [list(map(float, l.split("\t"))) for l in open(d / "metrics.tsv")]
    q = [l.rstrip("\n").split("\t") for l in open(d / "latency.tsv")]
    s, k, e = ev["start"][0], ev["killed"][0], ev["end"][0]
    o = ev["open"][0] if "open" in ev else s + 180
    span = {"평소": (s + 20, o), "10분째": (o + 480, o + 600), "끝 2분": (k - 120, k), "끊은 뒤": (k + 60, e)}
    med = lambda n, c, a, b: st.median([float(r[c]) for r in q if r[1] == n and a < float(r[0]) <= b] or [float("nan")])
    val = {w: {n: (med(n, 3, *v), med(n, 4, *v)) for n in NAMES} for w, v in span.items()}
    hist = {w: st.median([r[1] for r in m if v[0] < r[0] <= v[1]] or [0]) for w, v in span.items()}
    top = max(r[1] for r in m if r[0] <= k + 2)
    calm = max(r[1] for r in m if span["평소"][0] < r[0] < o)
    back = next((r[0] - k for r in m if r[0] > k and r[1] <= calm), float("nan"))
    base = st.median(float(r[4]) for r in q if r[1] == "claim" and s + 20 < float(r[0]) <= o)
    cback = next((float(r[0]) - k for r in q if r[1] == "claim" and float(r[0]) > k + 5 and float(r[4]) <= base * 1.5), float("nan"))
    undo = (m[0][3], max(r[3] for r in m), m[-1][3])
    cpu = {w: st.median([r[4] for r in m if v[0] < r[0] <= v[1]] or [0]) for w, v in span.items()}
    arms[d.name.rsplit("-", 1)[0]].append((val, hist, back, cback, undo, cpu))
    print(f"## {d.name}  최대 정리 대기 {top:.0f}(평소 최대 {calm:.0f})  정리 완료 {back:.0f}초  발행기 회복 {cback:.0f}초  undo {undo[0]:.0f}→{undo[1]:.0f}→{undo[2]:.0f}MB  찾기 {ev['killed'][1]}  오류 {len(err)} {err[:2]}")
    for w in span:
        print(f"  {w:6} 대기 {hist[w]:7.0f} CPU {cpu[w]:3.0f}%  " + "  ".join(f"{n} {a:.1f}/{b:.1f}" for n, (a, b) in val[w].items()))
print("# 요약 — 중앙값(최소~최대), 요청은 p95 ms")
f = lambda v, p=1: f"{st.median(v):.{p}f}({min(v):.{p}f}~{max(v):.{p}f})"
for a, v in arms.items():
    print(f"{a} {len(v)}판  정리 완료 {f([x[2] for x in v], 0)}초  발행기 회복 {f([x[3] for x in v], 0)}초  undo 최대 {f([x[4][1] for x in v], 0)}MB")
    for w in v[0][0]:
        print(f"  {w:6} 대기 {f([x[1][w] for x in v], 0)}  CPU {f([x[5][w] for x in v], 0)}%  " + "  ".join(f"{n} {f([x[0][w][n][1] for x in v])}" for n in NAMES))
