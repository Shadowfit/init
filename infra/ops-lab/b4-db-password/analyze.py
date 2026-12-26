"""B4 요약: analyze.py <결과 폴더>. 실패를 «앞단 연결 안 됨»(정상 배포에서도 난다)과 «서버 오류 응답» 으로 나눈다."""
import sys
from collections import Counter, defaultdict
from pathlib import Path

rows = lambda f: [l.split("\t") for l in f.read_text(encoding="utf-8", errors="replace").split("\n") if l]
tot = defaultdict(list)
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    ev = [(float(r[0]), r[1]) for r in rows(d / "events.tsv")]
    q = [(float(r[0]), r[1], int(r[2]), float(r[3]), r[4] if len(r) > 4 else "") for r in rows(d / "requests.tsv")]
    t0 = ev[0][0]
    q = [x for x in q if x[0] >= t0 and x[0] <= ev[-1][0]]
    bad = [x for x in q if x[2] != 200]
    conn, srv = [x for x in bad if x[2] == 0], [x for x in bad if x[2]]
    span = lambda b: f"{b[0][0] - t0:.0f}~{b[-1][0] - t0:.0f}초" if b else "-"
    ok = sorted(x[3] for x in q if x[2] == 200)
    tot[d.name.rsplit("-", 1)[0]].append((len(q), len(conn), len(srv)))
    print(f"## {d.name}  요청 {len(q)}  앞단 끊김 {len(conn)} ({span(conn)})  서버 오류 {len(srv)} ({span(srv)}) {dict(Counter(x[2] for x in srv))}  p95 {ok[int(len(ok) * .95)] * 1000:.0f} 최대 {ok[-1] * 1000:.0f}ms")
    print("   " + " · ".join(f"{t - t0:.0f} {n}" for t, n in ev) + "   " + " / ".join((d / "login.txt").read_text(encoding="utf-8").split("\n")).strip(" /"))
    for (k, n) in Counter((x[2], x[4][:70]) for x in bad).most_common(4):
        print("   ", n, *k)
print("# 합계 (요청·앞단 끊김·서버 오류)")
for a, v in tot.items():
    print(f"{a:9} {len(v)}판  " + "  ".join("·".join(map(str, x)) for x in v))
