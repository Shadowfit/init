"""C1 요약: analyze.py <결과 폴더>. 받아야 할 알림 = 저장된 글 × 모임 사람 4명"""
import json, statistics as st, sys
from collections import defaultdict
from pathlib import Path

g = defaultdict(list)
rows = lambda f: [l.split("\t") for l in f.read_text(encoding="utf-8").split("\n") if l]
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    arm = d.name.rsplit("-", 1)[0]
    sent = {int(r[0]): (int(r[1]), int(r[2]), float(r[3]), float(r[4])) for r in rows(d / "sent.tsv") if len(r) == 5}
    saved = {json.loads(r[2])["n"] for r in rows(d / "saved.tsv")} - {9999}
    got = defaultdict(list)
    for r in rows(d / "got.tsv"):
        if r[3] != "9999":
            got[int(r[3]), int(r[0])].append(float(r[4]))
    side = lambda i: "A" if arm == "one" or (i - 1) % 4 < 2 else "B"
    c = defaultdict(lambda: [0, 0])
    lat, miss_t = defaultdict(list), []
    for n in saved:
        s, m, t, off = sent[n]
        for i in range(m * 4 - 3, m * 4 + 1):
            k = "같은 서버" if side(i) == side(s) else "다른 서버"
            c[k][0] += 1
            if (n, i) in got:
                lat[k].append((got[n, i][0] - t) * 1000)
            else:
                c[k][1] += 1
                miss_t.append(off)
    back = json.loads((d / "backfill.json").read_text())
    per = defaultdict(int)
    for n in saved:
        per[sent[n][1]] += 1
    gap = sum(max(0, per[1 + (int(i) - 1) // 4] - len(v)) for i, v in back.items())
    p = lambda v, x: sorted(v)[int(len(v) * x)] if v else 0
    end = json.loads((d / "end.json").read_text())
    g[arm].append((c["다른 서버"], c["같은 서버"], lat))
    print(f"{d.name:12} 보냄 {len(sent)} 저장 {len(saved)}  " + "  ".join(f"{k} {v[1]}/{v[0]} 놓침 p50 {p(lat[k], .5):.0f} p95 {p(lat[k], .95):.0f} 최대 {max(lat[k] or [0]):.0f}ms" for k, v in sorted(c.items()))
          + f"  두 번 받음 {sum(len(v) > 1 for v in got.values())}  다시 받기 뒤에도 없음 {gap}" + (f"  놓친 시각 {min(miss_t):.1f}~{max(miss_t):.1f}초" if miss_t else "") + f"  {json.dumps(end, ensure_ascii=False)}")
print("# 합계")
for a, v in g.items():
    x, y = [sum(r[0][i] for r in v) for i in (0, 1)], [sum(r[1][i] for r in v) for i in (0, 1)]
    q = lambda k, f: f"{st.median(st.quantiles(r[2][k], n=20)[f] for r in v):.0f}" if all(len(r[2][k]) > 20 for r in v) else "-"
    print(f"{a:10} {len(v)}판  다른 서버 놓침 {x[1]}/{x[0]}  같은 서버 놓침 {y[1]}/{y[0]}  지연 중앙값·p95 같은 서버 {q('같은 서버', 9)}·{q('같은 서버', 18)}  다른 서버 {q('다른 서버', 9)}·{q('다른 서버', 18)}ms")
