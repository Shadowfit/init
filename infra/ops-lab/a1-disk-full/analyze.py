"""판마다: 구간별 성공률·p95, 첫 실패까지, 복구까지, 유실·«실패 응답인데 저장됨» 을 센다."""
import gzip
import sys
from pathlib import Path


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(len(v) * p))] if v else float("nan")


for d in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "events.tsv").exists()):
    ev = [(float(a[0]), " ".join(a[1:])) for a in (l.split("\t") for l in (d / "events.tsv").read_text().splitlines())]
    f = d / "requests.tsv"  # 보관본(out.tar.gz)에는 .gz 만 있다
    rq = [l.split("\t") for l in (f.read_text(encoding="utf-8") if f.exists() else gzip.open(f"{f}.gz", "rt", encoding="utf-8").read()).splitlines()]
    rq = [(float(a[0]), a[1], a[2], int(a[3]), float(a[4]), a[5]) for a in rq]
    ok = lambda r: 200 <= r[3] < 300
    print(f"\n## {d.name}")
    for (t, name), (u, _) in zip(ev, ev[1:]):
        for k in "WUR":
            s = [r for r in rq if t <= r[0] < u and r[1] == k]
            codes = {c: sum(r[3] == c for r in s) for c in sorted({r[3] for r in s})}
            if s:
                print(f"  {name:28s} {k} n={len(s):4d} 성공 {100 * sum(map(ok, s)) / len(s):5.1f}% p95 {pct([r[4] for r in s], .95):6.2f}s 코드 {codes}")
    full = next((t for t, n in ev if n == "full"), None)
    rec = next((t for t, n in ev if n.startswith("recover")), None)
    if full:
        for k in "WUR":
            bad = [r[0] for r in rq if r[1] == k and not ok(r) and r[0] >= full - 15]
            print(f"  {k} 첫 실패 요청: 가득 찬 뒤 {min(bad) - full:.1f}s" if bad else f"  {k} 실패 없음")
        last = [r[0] for r in rq if not ok(r) and r[0] >= rec]
        print(f"  복구 조치 뒤 마지막 실패 요청: {max(last) - rec:.1f}s" if last else "  복구 조치 뒤 실패 없음")
    if (d / "saved.txt").exists() and not (d / "VERIFY_FAILED").exists():
        saved = set((d / "saved.txt").read_text().split())
        w = [r for r in rq if r[1] == "W"]
        acked, failed = {r[2] for r in w if ok(r)}, {r[2] for r in w if not ok(r)}
        last = {}  # 수정은 행마다 «성공 응답을 받은 마지막 번호» 가 DB 에 남은 번호보다 크면 유실이다
        num = lambda s: int(s.rsplit("-", 1)[1])
        for r in rq:
            if r[1] == "U" and ok(r):
                last[num(r[2]) % 50] = max(num(r[2]), last.get(num(r[2]) % 50, -1))
        now = {num(s) % 50: num(s) for s in saved if "-U-" in s}
        codes = {r[2]: r[3] for r in rq}
        old = [s for s in saved if "-U-" in s and num(s) < last.get(num(s) % 50, -1)]
        late = sum(not 200 <= codes.get(s, 0) < 300 for s in old)
        print(f"  수정한 행 {len(last)}, 성공 응답보다 먼저 보낸 값이 남은 행 {len(old)} (그중 실패로 응답했던 요청의 값 {late})")
        print(f"  저장 성공 응답 {len(acked)}, 그중 DB 에 없음(유실) {len(acked - saved)} / 실패 응답 {len(failed)}, 그중 DB 에 있음 {len(failed & saved)}")
    else:
        print("  대조 못 함")
