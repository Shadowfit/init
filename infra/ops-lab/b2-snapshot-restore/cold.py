"""스냅숏에서 막 만든 디스크의 첫 읽기: cold.py <파일>. 16KB 를 흩어진 자리 1,000곳에서 캐시 없이 읽고(ms), 같은 자리를 한 번 더 읽는다."""
import mmap, os, random, sys, time
f, buf = os.open(sys.argv[1], os.O_RDONLY | os.O_DIRECT), mmap.mmap(-1, 16384)
at = random.Random(7).sample(range(os.fstat(f).st_size // 16384), 1000)
for k in ("처음", "두번째"):
    v = []
    for i in at:
        a = time.perf_counter(); os.preadv(f, [buf], i * 16384); v.append((time.perf_counter() - a) * 1000)
    v.sort(); print(f"{k} 합계 {sum(v)/1000:.2f}초 p50 {v[500]:.2f} p95 {v[950]:.2f} 최대 {v[-1]:.1f}")
