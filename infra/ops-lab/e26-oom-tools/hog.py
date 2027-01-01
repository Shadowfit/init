"""메모리를 <증가 초> 에 걸쳐 목표량까지 잡고, 붙들었다 놓는다. hog.py <MB> <붙드는 초> <증가 초>
A2 의 hog.py 는 공유 메모리(mmap 기본값)로 잡는다. earlyoom 은 공유 메모리를 비율의 분모에서 빼서, 그대로 쓰면 «남은 10%» 가 383MB 가 아니라 119MB 가 된다
(시험 판에서 확인). 실제 누수는 대개 익명 메모리라 여기서는 MAP_PRIVATE 로 잡는다."""
import mmap, sys, time

mb, hold, ramp = int(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3])
step, keep, t0 = 16, [], time.time()
n = max(1, mb // step)
for i in range(n):
    m = mmap.mmap(-1, step << 20, flags=mmap.MAP_PRIVATE | mmap.MAP_ANONYMOUS)
    for p in range(0, step << 20, 4096):  # 실제로 써야 물리 메모리가 잡힌다
        m[p] = 1
    keep.append(m)
    time.sleep(max(0, t0 + ramp * (i + 1) / n - time.time()))
print(f"잡음 {len(keep) * step}MB {time.time() - t0:.0f}s", flush=True)
time.sleep(hold)
