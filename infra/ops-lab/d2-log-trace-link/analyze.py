"""analyze.py <판 폴더들이 있는 폴더> — 응답 시간·CPU·메모리·기동 시간과 찾기 결과를 팔마다 모은다. 판 이름은 <팔>-<서버><순서>.
비용은 순서를 맞춘 본 측정(순서 1~6)만 본다. 찾기는 비용을 잰 뒤라 연결이 끊겨 멈춰도 비용 값은 쓸 수 있다. 순서 7 이상은 찾기를 채우려고 더 돌린 판이다."""
import collections, glob, json, os, re, statistics as st, sys

A = sys.argv[1]
runs = collections.defaultdict(list)
for d in sorted(glob.glob(A + "/*/usage-1.txt")):
    d = os.path.dirname(d)
    arm, k = os.path.basename(d).rsplit("-", 1)
    if int(k[1:]) > 6:
        continue
    ev = {l.split("\t")[1].strip(): float(l.split("\t")[0]) for l in open(d + "/events.tsv")}
    lat, bad = collections.defaultdict(list), 0
    for l in open(d + "/requests.tsv"):
        t, kind, code, s = l.split("\t")
        if ev["measure"] <= float(t) < ev["measured"]:
            lat[kind].append(float(s) * 1000)
            bad += not 200 <= int(code) < 300
    u = []
    for n in "01":
        q = {}
        for l in open(f"{d}/usage-{n}.txt"):
            p, t, cpu, mem, *stat = l.split()
            q[p] = (float(t), int(cpu), int(mem), *map(int, stat))
        u.append(q)
    pod = {}
    for p in u[0]:
        a, b = u[0][p], u[1][p]
        pod["백엔드" if "backend" in p else "AI " + p[-1]] = ((b[1] - a[1]) / 1e4 / (b[0] - a[0]), b[3] / 2**20)  # CPU %(코어 하나=100), 익명 메모리 MB
    boot = re.search(r"in ([\d.]+) seconds", open(d + "/startup.txt").read() if os.path.exists(d + "/startup.txt") else "")
    q = lambda k, p: sorted(lat[k])[int(len(lat[k]) * p)] if lat[k] else float("nan")
    row = {"k": k, "n": sum(map(len, lat.values())), "bad": bad, "boot": float(boot[1]) if boot else float("nan")}
    for kind in ("list", "active", "start", "reattach", "end"):
        row[kind + " p50"], row[kind + " p95"] = q(kind, .5), q(kind, .95)
    for p, (c, m) in pod.items():
        row[p + " CPU%"], row[p + " MB"] = c, m
    runs[arm].append(row)
    print(f"{arm}-{k}  요청 {row['n']} 실패 {bad}  " + "  ".join(f"{x} {v:.1f}" for x, v in row.items() if x not in ("k", "n", "bad")))

print("\n# 비용 — 판별 값의 중앙값 [최소~최대]")
keys = [x for x in next(iter(runs.values()))[0] if x not in ("k", "n", "bad")]
for x in keys:
    print(f"{x:14}" + "".join(f"  {a}({len(runs[a])}판) {st.median(r[x] for r in runs[a]):7.1f} [{min(r[x] for r in runs[a]):.1f}~{max(r[x] for r in runs[a]):.1f}]" for a in ("off", "on", "link") if a in runs))
print("\n# 같은 서버 안에서 off 와의 차이(서버마다 팔별 평균을 낸 뒤 뺌)")
for x in keys:
    out = []
    for a in ("on", "link"):
        dif = []
        for sv in sorted({r["k"][0] for r in runs[a]}):
            m = lambda arm: [r[x] for r in runs[arm] if r["k"][0] == sv]
            if m(a) and m("off"):
                dif.append(st.mean(m(a)) - st.mean(m("off")))
        out.append(f"{a} {[round(v, 1) for v in dif]}")
    print(f"{x:14}  " + "  ".join(out))

print("\n# 찾기")
for arm in ("on", "link"):
    C, F = [], {}
    for d in sorted(glob.glob(f"{A}/{arm}-*/found.jsonl")):
        run = os.path.basename(os.path.dirname(d))
        if sum(1 for _ in open(d, encoding="utf-8")) < 9:  # 찾기가 중간에 멈춘 판
            continue
        for l in open(d, encoding="utf-8"):
            r = json.loads(l)
            F[run, r["n"]] = r
        for l in open(os.path.dirname(d) + "/cases.jsonl", encoding="utf-8"):
            C.append((run, json.loads(l)))
    err = [c for _, c in C if "error" in c]
    C = [(r, c, F[r, c["n"]]) for r, c in C if "error" not in c]
    if not C:
        continue
    n = len(C)
    cnt = lambda g: sum(bool(g(c, x)) for _, c, x in C)
    mid = lambda v: [round(z, 3) for z in (v[len(v) // 2], v[0], v[-1])]
    med = lambda g: mid(sorted(g(x) for _, _, x in C))
    print(f"\n{arm}: 사례 {n}건(만들다 실패 {len(err)}), 걸린 시간 {min(c['sec'] for _, c, _ in C):.1f}~{max(c['sec'] for _, c, _ in C):.1f}초, 응답 코드 {dict(collections.Counter(c['status'] for _, c, _ in C))}")
    print("  로그를 요청 ID 로 찾음", cnt(lambda c, x: x["log"]["lines"]), "  줄 수 [중앙, 최소, 최대]", med(lambda x: x["log"]["lines"]), "  로그에 맞는 traceId 가 있음", cnt(lambda c, x: x["log"]["has_truth"]))
    print("  추적을 요청 ID 로 찾음", cnt(lambda c, x: x["id"]["has_truth"]), "  그중 앱이 보낸 ID", cnt(lambda c, x: x["id"]["has_truth"] and c["sent"]), " 서버가 만든 ID", cnt(lambda c, x: x["id"]["has_truth"] and not c["sent"]), "  나온 추적 수", med(lambda x: x["id"]["traces"]))
    print("  추적의 원인이 맞음", cnt(lambda c, x: x["id"].get("cause", {}).get("why") == c["why"]), "  로그의 traceId 로 연 추적의 원인이 맞음", cnt(lambda c, x: x.get("via", {}).get("cause", {}).get("why") == c["why"]))
    print("  로그·추적을 모두 찾고 원인도 맞음", cnt(lambda c, x: x["log"]["lines"] and (x["id"].get("cause") or x.get("via", {}).get("cause") or {}).get("why") == c["why"]))
    print("  ID 없이(같은 주소, 앞뒤 30초): 후보", med(lambda x: x["guess"]["traces"]), " 1초 넘는 후보", med(lambda x: x["guess"]["slow"]), " 가장 느린 것이 정답", cnt(lambda c, x: x["guess"]["right"]))
    print("  조회 시간(초) 로그", med(lambda x: x["log"]["sec"]), " 추적(ID)", med(lambda x: x["id"]["sec"]), " 추적(후보)", med(lambda x: x["guess"]["sec"]))
    print("  요청 ID 로 나온 추적의 시작점", dict(collections.Counter(nm for _, _, x in C for nm in x["id"]["names"])))
    for why in ("회원 행 잠금", "운동 행 잠금", "AI 지연"):
        g = [(c, x) for _, c, x in C if c["why"] == why]
        print(f"    {why}: {len(g)}건  로그 줄 {sorted(x['log']['lines'] for _, x in g)}  로그 틈(ms) {sorted(x['log']['gap_ms'] for _, x in g)}  짚은 원인 {dict(collections.Counter((x['id'].get('cause') or x.get('via', {}).get('cause') or {}).get('why', '못 찾음') for _, x in g))}")
