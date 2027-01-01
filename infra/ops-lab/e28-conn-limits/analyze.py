"""analyze.py <conns.jsonl> <watch.jsonl> — 단계마다 성공률·오류와, 그 시간에 서버 쪽에서 가장 높았던 값"""
import collections, json, sys

W = [json.loads(l) for l in open(sys.argv[2], encoding="utf-8")]
CT = ("edge", "ai-nginx", "backend", "ai")
groups = collections.defaultdict(list)
for l in open(sys.argv[1], encoding="utf-8"):
    o = json.loads(l)
    r = o["r"]
    w = [x for x in W if r["start"] - 1 <= x["t"] <= r["end"] + 2]
    up = lambda c, k: [x[c][k] for x in w if c in x and k in x[c]]
    ok = r["first"].get("200", 0)
    tot = sum(r["first"].values())
    again = f" 다시 {100 * r['again'].get('200', 0) / max(1, sum(r['again'].values())):.0f}%" if r["mode"] == "hold" else ""
    err = {k: v for k, v in r["first"].items() if k != "200"}
    # 누적값은 컨테이너가 다시 뜨면 0 으로 돌아가므로 늘어난 만큼만 더한다
    grow = lambda xs: sum(max(0, b - a) for a, b in zip(xs, xs[1:]))
    drops = {c: (grow(up(c, "ListenOverflows")), grow(up(c, "ListenDrops"))) for c in CT}
    host = [x["host"] for x in w]
    busy = [(b["busy"] - a["busy"]) / max(1, b["total"] - a["total"]) for a, b in zip(host, host[1:])]
    pc = {c: grow(up(c, "cpu")) / 1e6 for c in ("edge", "ai-nginx")}
    rs = {c: grow(up(c, "restarts")) for c in CT}
    groups[o["run"].rsplit("-", 1)[0] if not o["run"].startswith("ab-") else "-".join(o["run"].split("-")[:2]), r["svc"], r["mode"], r["n"]].append((ok / tot, r))
    print(f"{o['run']:11s} {r['svc']:3s} {r['mode']:5s} {r['n']:5d} 성공 {100 * ok / tot:5.1f}%{again} p95 {r['p95']}s {err or ''} | 앞단 재시작 {rs['edge']} 그 밖 {sum(v for c, v in rs.items() if c != 'edge')}"
          f" 메모리 앞단 {max(up('edge', 'mem'), default=0)} nginx {max(up('ai-nginx', 'mem'), default=0)} 백엔드 {max(up('backend', 'mem'), default=0)}MB | 파일 " + " ".join(f"{c} {max(up(c, 'fd_max'), default=0)}" for c in CT)
          + " | 대기열 넘침 " + " ".join(f"{c} {v[0]}/{v[1]}" for c, v in drops.items() if any(v)) + f" | TIME_WAIT nginx {max(up('ai-nginx', 'tw'), default=0)} 앞단 {max(up('edge', 'tw'), default=0)} | conntrack {max((h['conntrack'] for h in host), default=0)} | CPU 최대 {100 * max(busy, default=0):.0f}% 여유 {min((h['avail'] for h in host), default=0)}MB | 프록시 CPU초 {pc['edge']:.1f}+{pc['ai-nginx']:.1f}")
print("\n조건별 성공률(판마다)")
for k, v in groups.items():
    print(f"{k[0]:9s} {k[1]} {k[2]} {k[3]:5d}: " + " ".join(f"{100 * a:.0f}%" for a, _ in v) + ("  다시 물었을 때 " + " ".join(f"{100 * r['again'].get('200', 0) / r['n']:.0f}%" for _, r in v) if k[2] == "hold" else ""))
