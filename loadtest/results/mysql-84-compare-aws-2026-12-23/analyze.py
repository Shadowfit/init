import json, glob, statistics as st, re, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), "out"))
R = [json.load(open(f, encoding="utf-8")) for f in sorted(glob.glob("[0-9][0-9][ABCDE].json"))]
G = {a: [r for r in R if r["tag"][-1] == a] for a in "ABCDE"}
for ph in ("read", "write"):
    for m in ("tps", "p50", "p95", "p99"):
        print(ph, m, *(f"| {a} 중앙값 {st.median(r[ph][m] for r in G[a]):.1f} {[r[ph][m] for r in G[a]]}" for a in "ABCDE"))
    for m in R[0][ph]["per_sec"]:
        print("  ", ph, m, *(f"| {a} {st.median(r[ph]['per_sec'][m] for r in G[a]):.0f}" for a in "ABCDE"))
print("오류", sum(len(r[p]["errs"]) for r in R for p in ("read", "write")))
for q in R[0]["plans"]:
    P = {a: {json.dumps([{k: v for k, v in s.items() if k != "rows"} for s in r["plans"][q]["plan"]], ensure_ascii=False) for r in G[a]} for a in "ABCDE"}
    md = {r["plans"][q]["md5"] for r in R}; H = {a: {json.dumps(r["plans"][q]["handler"]) for r in G[a]} for a in "ABCDE"}
    print(q, "계획같음" if len(set().union(*P.values())) == 1 else "계획다름", "결과같음" if len(md) == 1 else "결과다름", "읽은행같음" if len(set().union(*H.values())) == 1 else f"읽은행다름 {H}", "n", R[0]["plans"][q]["n"], *(f"{a} {st.median(r['plans'][q]['ms'] for r in G[a]):.2f}ms" for a in "ABCDE"))
    if len(set().union(*P.values())) > 1:
        for a in "ABCDE": print("   ", a, P[a])
print("CPU 최대(%) — 부하기 / DB")
for f in sorted(glob.glob("cpu-*.txt")):
    m = {"db": 0, "ld": 0}
    for l in open(f):
        p = l.split(); k = "db" if p[1] == "cmpdb" else "ld"; m[k] = max(m[k], float(p[2].rstrip("%")))
    print(" ", f, m["ld"], "/", m["db"])
