"""analyze.py <결과 폴더> — 판마다 «운동만» 구간과 «추출과 겹친» 구간의 응답 시간, 추출에 걸린 시간.

지연은 «보내기로 한 시각 → 응답» 이다. 앞 묶음이 밀려 늦게 보낸 몫도 사용자가 느끼므로 넣는다.
밀림: 지연이 1/3초(묶음 간격)를 넘은 묶음의 비율. CPU 는 구간 전체에서 놀지 않은 몫, 도둑맞은 몫(steal)은 따로.
"""
import collections, re, statistics, sys
from pathlib import Path


def pct(v, q):
    return sorted(v)[min(len(v) - 1, int(len(v) * q))] * 1000 if v else float("nan")


rows, ext = collections.defaultdict(list), collections.defaultdict(list)
for d in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "DONE").exists()):
    arm = d.name.rsplit("-", 1)[0]
    ev = [l.split("\t") for l in (d / "events.tsv").read_text(encoding="utf-8").splitlines()]
    at = [(float(e[0]), e[1]) for e in ev]
    req = []
    if (d / "requests.tsv").exists():
        req = [l.split("\t") for l in (d / "requests.tsv").read_text().splitlines()]
        req = [(float(r[0]), float(r[1]) + float(r[2]) - float(r[0]), r[3]) for r in req if len(r) == 6]
    sm = [l.split("\t") for l in (d / "samples.tsv").read_text().splitlines()]
    sm = [(float(s[0]), int(s[1]), s[2], int(s[3]), list(map(int, s[4].split()))) for s in sm if len(s) == 5]
    print(f"\n## {d.name}")
    for i, (t, name) in enumerate(at):
        if name.startswith("rest"):
            a, b, kind = t, at[i + 1][0], "운동만"
        elif name.startswith("accepted"):
            a, b, kind = t, at[i + 1][0], "겹침"
            ext[arm].append(b - a)
        else:
            continue
        r = [x for x in req if a <= x[0] < b]
        s = [x for x in sm if a <= x[0] < b]
        cpu = steal = float("nan")
        if len(s) > 1:
            df = [y - x for x, y in zip(s[0][4], s[-1][4])]
            tot = sum(df) or 1
            cpu, steal = 100 * (1 - (df[3] + df[4]) / tot), 100 * df[7] / tot
        lat = [x[1] for x in r]
        bad = sum(x[2] != "200" for x in r)
        late = 100 * sum(v > 1 / 3 for v in lat) / len(lat) if lat else float("nan")
        mem = max((x[3] for x in s), default=0)
        ni = {x[2] for x in s if x[1]}
        print(f"  {name:<11}{b - a:>5.0f}초 {kind:<4} 묶음 {len(r):>5} 실패 {bad} p50 {pct(lat, .5):.0f} p95 {pct(lat, .95):.0f} p99 {pct(lat, .99):.0f} 최대 {max(lat, default=0) * 1000:.0f}ms 밀림 {late:.1f}%  CPU {cpu:.0f}% steal {steal:.1f}% AI 메모리 {mem}MB nice {','.join(sorted(ni)) or '-'}")
        if lat:
            rows[arm, kind].append((pct(lat, .5), pct(lat, .95), pct(lat, .99), late, bad))
    print("  " + "; ".join(e[1] for e in ev if e[1].startswith("finished")), "|", (d / "final.txt").read_text().replace("\n", " / "))

print("\n# 요약 — 구간별 값의 중앙값(최소~최대)")
f = lambda v: f"{statistics.median(v):.0f}({min(v):.0f}~{max(v):.0f})"
for arm in sorted({a for a, _ in rows} | set(ext), key=lambda a: (a[0], int(re.sub(r"\D", "", a)))):
    for kind in ("운동만", "겹침"):
        v = rows.get((arm, kind))
        if v:
            print(f"{arm:<4}{kind:<4} 구간 {len(v)}개  p50 {f([x[0] for x in v])}  p95 {f([x[1] for x in v])}  p99 {f([x[2] for x in v])}ms  밀림 {f([x[3] for x in v])}%  실패 {sum(x[4] for x in v)}")
    if ext[arm]:
        print(f"{arm:<4}추출 {len(ext[arm])}번  {f(ext[arm])}초")
