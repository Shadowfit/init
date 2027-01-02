"""net.jsonl 을 조건마다 6판의 중앙값으로 모은다.   analyze.py <net.jsonl>"""
import collections, json, statistics as s, sys
d = collections.defaultdict(list)
for l in open(sys.argv[1], encoding="utf-8"): r = json.loads(l); d[r["rtt"], r["loss"], r["proto"]].append(r)
K = ["ready_p95", "ready_p99", "cold_p50", "over1s", "fail"]; print("왕복 손실 방식 판 요청", *K)
for k in sorted(d): print(*k, len(d[k]), sum(x["n"] for x in d[k]), *(round(s.median(x[c] for x in d[k])) for c in K))
