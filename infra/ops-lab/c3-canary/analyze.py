"""C3 요약: analyze.py <결과 폴더>. 끝에 같은 규칙을 난수로 2,000번씩 돌린 계산을 붙인다 — 5판으로는 «잘못 되돌릴 확률» 을 못 재서."""
import json, random, statistics as st, sys
from collections import Counter, defaultdict
from pathlib import Path

g = defaultdict(list)
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    i = json.loads((d / "info.json").read_text())
    q = [l.split("\t") for l in (d / "requests.tsv").read_text().split("\n")]
    redo = sum(x[4] == "1" for x in q)
    q = [(float(x[0]), x[1], int(x[2]), float(x[3])) for x in q]
    o = i["연 시각"]
    end = i.get("되돌린 시각") or i["끝낸 시각"]
    w = [x for x in q if o <= x[0] <= end]
    ca = [x for x in w if x[1] == "canary"]
    lost = [x for x in q if x[2] not in (200, 500)]
    late = [x for x in q if x[1] == "canary" and x[0] > end + .5]
    ok = sorted(x[3] * 1000 for x in q if x[2] == 200)
    r = {"결과": i["결과"], "초": end - o, "받은": len(ca), "전체": len(w), "새 오류": sum(x[2] == 500 for x in ca), "전체 오류": sum(x[2] == 500 for x in w), "끊김": len(lost), "뒤늦게": len(late), "다시": redo}
    g[d.name.rsplit("-", 1)[0]].append(r)
    print(f"{d.name:12} {i['결과']} {r['초']:.1f}초(판단→적용 {(end - i['판단한 시각']) * 1000 if '판단한 시각' in i else 0:.0f}ms)  새 버전 {len(ca)}/{len(w)}건({100 * len(ca) / max(1, len(w)):.1f}%)  새 버전 오류 {r['새 오류']}  끊긴 요청 {len(lost)} {dict(Counter((x[1], x[2]) for x in lost))}  다시 보낸 요청 {redo}  되돌린 뒤 새 버전으로 간 것 {len(late)}  p95 {ok[int(len(ok) * .95)]:.0f}ms  {i.get('근거', '')}")
print("# 합계 — 중앙값(최소~최대)")
m = lambda v, f="{:.0f}": f"{f.format(st.median(v))}({f.format(min(v))}~{f.format(max(v))})"
for a, v in sorted(g.items(), key=lambda x: tuple(map(int, x[0].split("-")))):
    print(f"{a:10} {len(v)}판  되돌림 {sum(r['결과'] == '되돌림' for r in v)}  걸린 초 {m([r['초'] for r in v])}  그동안 전체 요청 중 오류를 받은 비율 {m([100 * r['전체 오류'] / r['전체'] for r in v], '{:.2f}')}%  새 버전 오류 {m([r['새 오류'] for r in v])}건  끝내 끊긴 요청 {sum(r['끊김'] for r in v)}  다시 보낸 요청 {sum(r['다시'] for r in v)}")


def sim(share, err, rate, rnd):
    c, s = [], []
    for t in range(60):
        for l, r, e in ((c, rate * share / 100, .005 + err / 100), (s, rate * (1 - share / 100), .005)):
            n = int(r * 5) + (rnd.random() < r * 5 % 1)
            l.append((n, sum(rnd.random() < e for _ in range(n))))
        cn, cb = map(sum, zip(*c[-12:]))
        sn, sb = map(sum, zip(*s[-12:]))
        if cn >= 20 and cb >= 3 and cb / cn >= (sb / sn if sn else 0) + .02:
            return (t + 1) * 5
    return None


print("# 계산 — 같은 규칙을 난수로 2,000번")
rnd = random.Random(1)
for rate in (20, 100):
    for err in (0, 2, 5, 50):
        x = [sim(10, err, rate, rnd) for _ in range(2000 if rate == 20 else 500)]
        y = sorted(v for v in x if v)
        print(f"10-{err}-{rate}: 5분 안에 되돌림 {100 * len(y) / len(x):.1f}%" + (f"  걸린 초 중앙값 {y[len(y) // 2]} · 95% {y[int(len(y) * .95)]}" if y else ""))
