"""analyze.py <판 폴더들이 있는 폴더> <relay 폴더> — 장애 시작·사용자 영향·알람까지의 시간. 요청은 제시각에 보낸 것을 기준으로 센다."""
import collections, datetime, glob, json, os, statistics as st, sys

A, R = sys.argv[1:3]
K = ("start", "reattach", "end", "list", "active")
ok = lambda c: 200 <= c < 300
f = lambda x: "—" if x is None else f"{x / 60:.1f}분"
lag = collections.defaultdict(list)
if os.path.exists(R + "/relay.tsv"):
    for l in open(R + "/relay.tsv", encoding="utf-8"):
        r = l.split("\t")
        lag[r[0]].append((float(r[1]), float(r[2])))
rows = collections.defaultdict(list)
for d in sorted(glob.glob(A + "/*-*/DONE")):
    d = os.path.dirname(d)
    run = os.path.basename(d)
    arm = run.rsplit("-", 1)[0]
    ev = {l.split("\t")[1].split()[0]: float(l.split("\t")[0]) for l in open(d + "/events.tsv", encoding="utf-8")}
    t0, t1, t2 = ev["fault"], ev["recover"], ev["end"]
    req = [(float(a), k, int(c), float(s)) for a, k, _, c, s in (l.split("\t") for l in open(d + "/requests.tsv"))]
    ph = {}
    for name, a, b in (("정상", ev["normal"], t0), ("장애", t0, t1), ("복구", t1, t2)):
        ph[name] = {}
        for k in K:
            v = [(c, s) for t, kk, c, s in req if kk == k and a <= t < b]
            if v:
                ss = sorted(s for _, s in v)
                ph[name][k] = (len(v), sum(not ok(c) for c, _ in v), sum(c >= 500 for c, _ in v), sum(c == 0 for c, _ in v), ss[len(ss) // 2], ss[int(len(ss) * .95)])
    # 사용자 영향: 10초 창에서 어떤 종류든 10% 넘게 실패했거나 중앙값이 2초를 넘는 창이 둘 이어진 첫 시각 (Claude 선택)
    bad = {}
    for t, k, c, s in req:
        if t0 - 60 <= t < t1:
            bad.setdefault(int((t - t0) // 10), collections.defaultdict(list))[k].append((c, s))
    hit = {w for w, q in bad.items() if any(sum(not ok(c) for c, _ in v) > .1 * len(v) or st.median(s for _, s in v) > 2 for v in q.values())}
    imp = next((w * 10 for w in sorted(hit) if w >= 0 and w + 1 in hit), None)
    al = json.load(open(f"{R}/alarms-{run}.json", encoding="utf-8"))
    print(f"\n== {run}  장애 {t1 - t0:.0f}초  사용자 영향 시작 {'없음' if imp is None else f'+{imp}초'}  5분 지표 위상 {open(d + '/events.tsv', encoding='utf-8').readline().split()[-1]}초")
    for n, q in ph.items():
        print("  ", n, "  ".join(f"{k} {v[0]}건 실패 {v[1]}(5xx {v[2]}·무응답 {v[3]}) p50 {v[4] * 1000:.0f} p95 {v[5] * 1000:.0f}ms" for k, v in q.items()))
    got = {}
    for n, x in al.items():
        for h in sorted(x["history"], key=lambda h: h["at"]):
            at = datetime.datetime.fromisoformat(h["at"].replace("Z", "+00:00")).timestamp()
            new = h["data"]["newState"]["stateValue"]
            old = h["data"].get("oldState", {}).get("stateValue")
            if "ALARM" in (new, old):
                print(f"   알람 [{x['group']}] {n}: {old}→{new} 장애 시작 {at - t0:+.0f}초")
            if new == "ALARM":
                if at < t0:
                    print("   ⚠ 장애 전에 울림", n)
                elif at < t1 and n not in got:
                    got[n] = (x["group"], at - t0)
    first = {g: min((v for gg, v in got.values() if gg == g), default=None) for g in ("지금", "추가")}
    both = min((v for v in first.values() if v is not None), default=None)
    L = [b - a for a, b in lag.get(run, []) if a > ev["normal"]]
    if L:
        L.sort()
        print(f"   지표를 남긴 뒤 CloudWatch 에 올라가기까지 중앙 {st.median(L):.1f}초 최대 {L[-1]:.1f}초")
    rows[arm].append((run, imp, first["지금"], both, got))
print("\n# 합계 — 장애 시작부터")
for arm, v in rows.items():
    print(f"{arm:8} {len(v)}판  사용자 영향 {[x[1] for x in v]}초  지금 알람 첫 도착 {[f(x[2]) for x in v]}  추가 알람까지 넣으면 {[f(x[3]) for x in v]}")
    c = collections.defaultdict(list)
    for x in v:
        for n, (g, t) in x[4].items():
            c[g, n].append(round(t))
    for (g, n), t in sorted(c.items()):
        print(f"           [{g}] {n}: {len(t)}/{len(v)}판  {t}초")
