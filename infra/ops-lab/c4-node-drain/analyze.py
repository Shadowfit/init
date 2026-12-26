"""C4 요약: analyze.py <결과 폴더>. «끊김» = 노드를 비운 뒤 좌표가 정상 처리되지 않은 가장 긴 구간이 3초를 넘은 운동."""
import json, statistics as st, sys
from collections import Counter, defaultdict
from pathlib import Path

g = defaultdict(list)
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    ev = [json.loads(l) for l in (d / "app.jsonl").read_text().splitlines()]
    at = {e["kind"]: e["t"] for e in ev if e["i"] == -1}
    f, end = at["fault"], at["end"]
    users = json.loads((d / "users.json").read_text())
    db = {int(x[0]): x for x in (l.split("\t") for l in (d / "sessions.tsv").read_text().splitlines())}
    saved = defaultdict(list)
    for l in (d / "saved.tsv").read_text().splitlines():
        t, s, n = l.split("\t")
        saved[int(s)].append((float(t), int(n)))
    gaps, cut, stop, never, auto, seen, kept, before_lost = [], 0, 0, 0, 0, 0, 0, 0
    for u in users:
        me = [e for e in ev if e["i"] == u["i"]]
        ok = [f] + [e["t"] for e in me if e["kind"] == "ok" and e["t"] >= f] + [end]
        w = max(b - a for a, b in zip(ok, ok[1:]))
        stopped = any(e["kind"] == "stopped" for e in me)
        if w > 3:
            cut += 1; gaps.append(w); never += ok[-1] - ok[-2] > 10; auto += not stopped
        stop += stopped
        seen += sum(e.get("done", 0) for e in me if e["kind"] == "ok")
        kept += int(db[u["id"]][4])
        pre = max([n for t, n in saved[u["id"]] if t <= f] or [0])
        before_lost += max(0, pre - int(db[u["id"]][4]))
    pods = [(float(l.split(" ", 1)[0]), [p.split("|") for p in l.split()[1:]]) for l in (d / "pods.log").read_text().splitlines()]
    down = [(t, sum(p[4] == "True" and not p[3] for p in ps)) for t, ps in pods if f <= t <= end]
    ready = lambda n: sum(b[0] - a[0] for a, b in zip(down, down[1:]) if a[1] == n)
    re = Counter((e["why"], e["ok"]) for e in ev if e["kind"] == "reattach")
    fail = Counter(str(e.get("code") or e.get("err"))[:28] for e in ev if e["kind"] == "fail" and e["t"] >= f)
    r = dict(cut=cut, gaps=gaps, stop=stop, never=never, auto=auto, seen=seen, kept=kept, lost=before_lost, drain=at.get("drained", f) - f, none=ready(0), one=ready(1))
    g[d.name.rsplit("-", 1)[0]].append(r)
    s = sorted(gaps) or [0]
    print(f"{d.name:11} 끊긴 운동 {cut}/{len(users)} (앱이 스스로 이어감 {auto}, «연결 끊김» 으로 멈춤 {stop}, 끝까지 못 돌아옴 {never})  끊긴 시간 {s[0]:.0f}~{s[-1]:.0f}초(중앙 {st.median(s):.0f})  "
          f"비우는 데 {r['drain']:.0f}초  준비된 AI Pod 0개 {r['none']:.0f}초·1개 {r['one']:.0f}초  앱이 본 반복 {seen}·저장 {kept}  비우기 전에 저장된 반복 유실 {before_lost}")
    print(f"            재부착 {dict(re)}  실패한 전송 {dict(fail.most_common(5))}  상태 {dict(Counter((x[1], x[3]) for x in db.values() if int(x[0]) in {u['id'] for u in users}))}")
print("# 합계 — 중앙값(최소~최대)")
m = lambda v: f"{st.median(v):.0f}({min(v):.0f}~{max(v):.0f})" if v else "-"
for a, v in g.items():
    x = [y for r in v for y in r["gaps"]]
    print(f"{a:9} {len(v)}판  끊긴 운동 {sum(r['cut'] for r in v)}/{12 * len(v)}  끊긴 시간 {m(x)}초  «연결 끊김» {sum(r['stop'] for r in v)}  끝까지 못 돌아옴 {sum(r['never'] for r in v)}  비우는 데 {m([r['drain'] for r in v])}초  Pod 0개 {m([r['none'] for r in v])}초  앱이 본 반복 {sum(r['seen'] for r in v)} 저장 {sum(r['kept'] for r in v)}  저장분 유실 {sum(r['lost'] for r in v)}")
