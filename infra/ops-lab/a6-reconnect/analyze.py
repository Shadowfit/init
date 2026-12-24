"""analyze.py <대상 out> <부하기 out> [판 이름...] — 서버가 돌아온 뒤 오류·p95·정상화 시간을 낸다.
정상화 = 돌아온 뒤 «1초 동안 실패 0건 이고 p95 가 정상 구간 p95 의 2배(최소 0.2초) 이하» 가 10초 이어지기 시작한 때."""
import collections, math, sys
from pathlib import Path

tgt, ld = Path(sys.argv[1]), Path(sys.argv[2])
q = lambda v, p: sorted(v)[min(len(v) - 1, int(len(v) * p))] if v else 0
for d in sorted(p for p in tgt.iterdir() if (p / "events.tsv").exists() and (not sys.argv[3:] or p.name in sys.argv[3:])):
    e = {n: float(t) for t, n in (l.split("\t") for l in (d / "events.tsv").read_text().splitlines())}
    r = [(float(a[0]), int(a[1]), int(a[2]), a[3], a[4], float(a[5])) for a in (l.split("\t") for l in (ld / d.name / "requests.tsv").read_text().splitlines())]
    if "healthy" not in e:
        print(f"\n## {d.name}  돌아오지 못함")
        continue
    up = e["healthy"]
    base = [x[5] for x in r if e["normal"] <= x[0] < e["killed"] - 10 and x[4] == "200"]
    lim = max(0.2, 2 * q(base, .95))
    sec = collections.defaultdict(list)
    for x in r:
        sec[math.floor(x[0] - up)].append(x)
    okay = lambda s: not any(x[4] == "0" or x[4] >= "500" for x in sec[s]) and q([x[5] for x in sec[s]], .95) <= lim
    norm = next((s for s in range(0, int(e["end"] - up) - 10) if all(okay(k) for k in range(s, s + 10))), None)
    bad = lambda v: dict(collections.Counter(x[4] for x in v if x[4] == "0" or x[4] >= "500"))
    a30 = [x for x in r if up <= x[0] < up + 30]
    print(f"\n## {d.name}  기동 {up - e['started']:.0f}초, 끊긴 시간 {up - e['killed']:.0f}초")
    print(f"  정상 p95 {q(base, .95):.3f}초 → 돌아온 뒤 0~30초: 요청 {len(a30)}건 실패 {bad(a30) or 0} p95 {q([x[5] for x in a30], .95):.2f}초 최대 {max(x[5] for x in a30):.2f}초")
    print(f"  1초에 몰린 요청 최대: 돌아온 뒤 60초 안 {max(len(sec[s]) for s in range(0, 60))}건, 관찰 끝까지 {max(len(v) for s, v in sec.items() if 0 <= s < e['end'] - up)}건 (정상 {sum(e['normal'] <= x[0] < e['killed'] - 10 for x in r) / (e['killed'] - 10 - e['normal']):.0f}건), 정상화 {norm}초 뒤")
    f0 = [x[5] for x in r if up <= x[0] < e["end"] and x[4] == "0"]
    print(f"  돌아온 뒤 실패 {len(f0)}건: 10초를 채움 {sum(v >= 9.9 for v in f0)}, 1~9.9초 {sum(1 <= v < 9.9 for v in f0)}, 1초 미만 {sum(v < 1 for v in f0)}")
    down = [x for x in r if e["killed"] <= x[0] < up]
    print(f"  끊긴 동안 보낸 요청 {len(down)}건")
    ppl = collections.defaultdict(list)
    for x in r:
        ppl[x[1]].append(x)
    w = [n for n, v in ppl.items() if e["killed"] <= v[0][0] < up]
    done = [max(x[0] + x[5] for x in ppl[n]) - up for n in w if len({x[3] for x in ppl[n] if x[4] not in ("0",) and x[4] < "500"}) == 5]
    print(f"  끊긴 동안 연 사람 {len(w)}명 중 끝내 화면을 본 {len(done)}명: 돌아온 뒤 중앙 {q(done, .5):.1f} p95 {q(done, .95):.1f}초")
    s = [l.split("\t") for l in (d / "samples.tsv").read_text().splitlines()]
    s = [x for x in s if up <= float(x[0]) < up + 60]
    f = lambda i: max((float(x[i]) for x in s if len(x) > i and x[i]), default=-1)
    print(f"  돌아온 뒤 60초 최대: CPU {f(1):.0f}% 풀 사용 {f(3):.0f} 대기 {f(4):.0f} 톰캣 {f(5):.0f}, 재시작 {s[-1][6]}")
