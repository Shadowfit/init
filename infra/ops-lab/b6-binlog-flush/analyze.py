"""B6 요약: analyze.py <결과 폴더>. 창 = FLUSH(또는 SELECT 1) 시작부터 1초(ship 은 끝난 뒤 0.5초까지). 창마다 «그때 진행 중이던 커밋» 의 가장 긴 시간을 본다."""
import gzip, statistics as st, sys
from collections import defaultdict
from pathlib import Path

g = defaultdict(lambda: defaultdict(list))
p = lambda v, x: sorted(v)[min(len(v) - 1, int(len(v) * x))]
for d in sorted(x.parent for x in Path(sys.argv[1]).glob("*/DONE")):
    t0 = float((d / "t0").read_text())
    c = [tuple(map(float, l.split("\t"))) for l in gzip.open(d / "commits.tsv.gz", "rt")]
    a = g[d.name.rsplit("-", 1)[0]]
    a["판"].append(1)
    a["오류"].append(len([1 for l in (d / "errors.txt").read_text().split("\n") if l]))
    late = [(e - due) * 1000 for due, _, _, e in c if due > 20]
    com = [(e - b) * 1000 for due, _, b, e in c if due > 20]
    a["전체 p99"].append(p(late, .99))
    a["전체 최대"].append(max(late))
    a["커밋 p99"].append(p(com, .99))
    for l in open(d / "flush.tsv"):
        s, e, size = map(float, l.split("\t"))
        s, e = s - t0, e - t0
        end = max(s + 1, e + .5)
        w = [(y - b) * 1000 for _, _, b, y in c if y >= s and b <= end]
        r = [(y - due) * 1000 for due, _, _, y in c if y >= s and due <= end]
        a["명령 ms"].append((e - s) * 1000)
        a["창 커밋 최대"].append(max(w or [0]))
        a["창 요청 최대"].append(max(r or [0]))
        a["binlog MB"].append(size / 1e6)
        a["명령보다 긴 커밋"].append(max(w or [0]) > (e - s) * 1000)
        a["100ms 넘은 창"].append(max(r or [0]) > 100)
for k, a in sorted(g.items(), key=lambda x: (x[0].split("-")[2], int(x[0].split("-")[1][1:]), x[0])):
    n = len(a["명령 ms"])
    m = lambda x: f"{st.median(a[x]):.1f}/{p(a[x], .95):.1f}/{max(a[x]):.1f}"
    print(f"{k:16} {len(a['판'])}판 {n}번 오류 {sum(a['오류'])}  binlog {st.median(a['binlog MB']):.1f}MB  명령 {m('명령 ms')}  창 커밋 {m('창 커밋 최대')}  창 요청 {m('창 요청 최대')}  "
          f"명령보다 긴 {sum(a['명령보다 긴 커밋'])}  100ms 넘은 창 {sum(a['100ms 넘은 창'])}  전체 p99 {st.median(a['전체 p99']):.1f} 커밋 p99 {st.median(a['커밋 p99']):.1f} 최대 {max(a['전체 최대']):.0f}")
print("값은 중앙값/p95/최대, ms")
print("# 같은 잣대 — 창 안의 가장 긴 커밋이 «그 부하의 FLUSH 명령 중앙값» 을 넘은 창의 비율")
for load in ("w9-6", "w90-6", "w200-6"):
    lim = st.median(g[f"flush-{load}"]["명령 ms"])
    print(f"{load}: FLUSH 명령 {lim:.1f}ms  " + "  ".join(f"{h} {sum(x > lim for x in g[f'{h}-{load}']['창 커밋 최대'])}/{len(g[f'{h}-{load}']['창 커밋 최대'])}" for h in ("none", "flush", "purge", "ship")))
