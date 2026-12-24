"""메모리를 60초에 걸쳐 목표량까지 잡고, HOLD 초 붙들었다 놓는다. hog.py <MB> <붙드는 초>"""
import mmap, sys, time

mb, hold = int(sys.argv[1]), float(sys.argv[2])
step, keep, t0 = 16, [], time.time()
n = max(1, mb // step)
for i in range(n):
    m = mmap.mmap(-1, step << 20)
    for p in range(0, step << 20, 4096):  # 실제로 써야 물리 메모리가 잡힌다
        m[p] = 1
    keep.append(m)
    time.sleep(max(0, t0 + 60 * (i + 1) / n - time.time()))
print(f"잡음 {len(keep) * step}MB {time.time() - t0:.0f}s", flush=True)
time.sleep(hold)
