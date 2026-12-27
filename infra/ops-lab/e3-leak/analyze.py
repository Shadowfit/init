"""판마다 언제 무엇이 먼저 드러났는지 뽑는다. analyze.py <결과 폴더>   (답은 읽지 않는다)"""
import collections, pathlib, sys

for d in sorted(p for p in pathlib.Path(sys.argv[1]).iterdir() if (p / "leak_at").exists()):
    t0 = float((d / "leak_at").read_text())
    m = [l.split("\t") for l in (d / "metrics.tsv").read_text().splitlines()[1:]]
    m = [(float(r[0]) - t0, *map(float, r[1:7]), r[7]) for r in m if len(r) == 8]
    q = [l.split("\t") for l in (d / "requests.tsv").read_text().splitlines()]
    q = [(float(r[0]) - t0, r[1], r[2], float(r[3])) for r in q]

    def first(rows, f):
        return next((f"{r[0]:.0f}초" for r in rows if r[0] > 0 and f(r)), "없음")

    def p95(rows):
        x = sorted(r[3] for r in rows)
        return f"{x[int(len(x) * .95)] * 1000:.0f}ms" if x else "-"

    # 부하를 막 건 직후는 기동 뒤 첫 요청이라 느리다 — 누수 직전 25초만 정상으로 본다
    base, after = [r for r in q if -25 < r[0] < 0], [r for r in q if r[0] >= 0]
    bad = [r for r in after if r[2] != "200"]
    peak = max((r[1] for r in m if r[0] < 0), default=0)
    after_gc = [r[6] for r in m if r[0] > 0 and r[6] > 0]
    print(f"\n== {d.name}  {(d / 'container.txt').read_text().strip()}")
    print(f"  정상 구간  요청 {len(base)} 실패 {sum(r[2] != '200' for r in base)} p95 {p95(base)}, 사용 중 커넥션 최대 {peak:.0f}")
    print(f"  누수 뒤    요청 {len(after)} 실패 {len(bad)} {dict(collections.Counter(r[2] for r in bad).most_common(4))}")
    print(f"  처음 드러난 때: 첫 실패 {first(after, lambda r: r[2] != '200')} · 헬스 이상 {first(m, lambda r: r[7] != '200')} · "
          f"커넥션 5개 이상 5번 연속 {next((f'{m[i][0]:.0f}초' for i in range(len(m) - 4) if m[i][0] > 0 and all(x[1] >= 5 for x in m[i:i + 5])), '없음')} · "
          f"커넥션 대기 {first(m, lambda r: r[2] > 0)} · GC 뒤 힙 70% {first(m, lambda r: r[6] >= 70)}")
    print(f"  GC 뒤 힙 최대 {max(after_gc, default=0):.0f}%  재시작 " + (f"{float((d / 'restarted_at').read_text()) - t0:.0f}초" if (d / "restarted_at").exists() else "없음"))
