"""C2 요약: analyze.py <결과 폴더>"""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path

g, reads = defaultdict(list), defaultdict(list)
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    a = d.name.rsplit("-", 1)[0]
    r = json.loads((d / "result.json").read_text(encoding="utf-8"))
    for ph, v in r.items():
        g[a, ph].append(v)
    for l in open(d / "reads.tsv", encoding="utf-8"):
        ph, kind, _, s, ms = l.split("\t")
        reads[a, ph, kind].append((int(s), float(ms)))
p = lambda v, x: sorted(v)[int(len(v) * x)] if v else 0
for (a, ph), vs in g.items():
    print(f"## {a} · {ph} · {len(vs)}판")
    if ph == "돌아온 직후":
        [print("  ", json.dumps(v, ensure_ascii=False)) for v in vs]
        continue
    t = [x for v in vs for x in v["전환"]]
    want = lambda on: "통과" if on else "막힘"
    print(f"  서버 상태 {Counter(str(v['health']) for v in vs)}  데우기 {Counter(x for v in vs for x in v['데우기'])}")
    print(f"  끄기·켜기 뒤 B 가 새 값과 다름 {sum(x[3] != want(x[0]) for x in t)}/{len(t)}  {dict(Counter(('켬' if x[0] else '끔', x[1], x[3]) for x in t))}  전환 요청 최대 {max(x[2] for x in t)}ms")
    print(f"  틀린 로그인이 통과한 수(한도 3) — 번갈아 8번 {[v['번갈아 8번'].count(401) for v in vs]}  동시 20번 {[v['동시 20번'].count(401) for v in vs]}  그 밖의 응답 {dict(Counter(x for v in vs for k in ('번갈아 8번', '동시 20번') for x in v[k] if x not in (401, 429)))}"
          f"  맞는 비밀번호 {[v['두 번 틀린 뒤 B 에서 맞는 비밀번호'] for v in vs]}")
    for k in ("작은 값", "큰 값"):
        r = reads[a, ph, k]
        ok = [m for s, m in r if s == 200]
        print(f"  조회 {k}: {len(r)}건 실패 {len(r) - len(ok)} {dict(Counter(s for s, _ in r if s != 200))}  p50 {p(ok, .5):.1f} p95 {p(ok, .95):.1f} p99 {p(ok, .99):.1f} 최대 {max(ok or [0]):.0f}ms")
