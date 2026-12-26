"""analyze.py <결과 폴더> — 판·호출 Pod·토큰·구간별 결과, 정책이 먹는 데 걸린 시간, 지연, 흐름 시험"""
import collections, glob, os, statistics as st, sys

A = sys.argv[1]
rd = lambda p: [l.rstrip("\n").split("\t") for l in open(p, encoding="utf-8")]
who = {"backend": "백엔드 계정", "other": "다른 계정(메시 안)", "nomesh": "메시 밖"}


def pct(p):
    v = sorted(float(x) for x in open(p) if x.strip())
    return f"n={len(v)} p50 {st.median(v):.2f} p95 {v[int(len(v) * .95)]:.2f} p99 {v[int(len(v) * .99)]:.2f}ms"


tot, first = collections.defaultdict(collections.Counter), collections.defaultdict(list)
for d in sorted(glob.glob(A + "/base-*") + glob.glob(A + "/switch-*")):
    n, ev = os.path.basename(d), {e[1]: float(e[0]) for e in reversed(rd(d + "/events.tsv")) if len(e) > 1}
    evs = [(float(e[0]), e[1]) for e in rd(d + "/events.tsv")]
    on = next((t for t, x in evs if x == "on-applied"), None)
    off = next((t for t, x in evs if x == "off" and on and t > on), None)
    for w in who:
        for r in rd(f"{d}/{w}.tsv"):
            if len(r) < 6:
                continue
            t = float(r[0])
            if on is None:
                ph = "메시 전"
            elif t < evs[0][0]:
                ph = "정책 전"
            elif t < on + 5:
                ph = "켜는 중(5초)"
            elif t < off:
                ph = "정책 있음"
            elif t < off + 10:
                ph = "끄는 중(10초)"
            else:
                ph = "정책 뺀 뒤"
            tot[ph, w, r[1], r[2]][r[4]] += 1
        if on:
            deny = [float(r[0]) for r in rd(f"{d}/{w}.tsv") if len(r) >= 6 and r[4] == "PERMISSION_DENIED"]
            ok_after = [float(r[0]) for r in rd(f"{d}/{w}.tsv") if len(r) >= 6 and r[1] == "맞는토큰" and r[4] == "OK" and evs[0][0] < float(r[0]) < off]
            if w != "backend":
                first[w].append((n, f"첫 거절 {min(deny) - evs[0][0]:+.1f}초" if deny else "거절 없음", f"마지막 허용 {max(ok_after) - evs[0][0]:+.1f}초" if ok_after else "켠 뒤 허용 0"))
print("구간 | 호출한 쪽 | 토큰 | 연결 | 결과")
for ph in ("메시 전", "정책 전", "켜는 중(5초)", "정책 있음", "끄는 중(10초)", "정책 뺀 뒤"):
    for (p, w, tk, c), v in tot.items():
        if p == ph:
            print(ph, who[w], tk, c, dict(v), sep=" | ")
print("\n정책 적용 시작부터")
for w, v in first.items():
    for x in v:
        print(who[w], *x, sep=" | ")
print("\n지연(백엔드 계정, 맞는 토큰)")
for p in sorted(glob.glob(A + "/*/lat*.txt")):
    print(os.path.relpath(p, A), pct(p))
print("\n흐름 시험")
for p in sorted(glob.glob(A + "/flow-*/result.txt")):
    print(os.path.basename(os.path.dirname(p)), open(p, encoding="utf-8").read().strip())
