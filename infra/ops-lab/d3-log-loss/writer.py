"""초당 RATE 줄을 찍는다(한 줄 약 200바이트). 끝나면 /stat/<이름> 에 줄 수와 로그 한 번 쓰는 데 가장 오래 걸린 시간을 남긴다."""
import json, os, signal, sys, time
rate, name = int(os.environ["RATE"]), os.environ["NAME"]; stop = []; signal.signal(signal.SIGTERM, lambda *_: stop.append(1))
n, worst, t0 = 0, 0.0, time.monotonic()
while not stop:
    due = int((time.monotonic() - t0) * rate)
    if n >= due: time.sleep(min(.02, 1 / rate)); continue
    while n < due and not stop:
        t = time.monotonic(); sys.stdout.write(f"{n} {time.time():.3f} {'x' * 175}\n"); sys.stdout.flush(); worst = max(worst, time.monotonic() - t); n += 1
json.dump({"n": n, "worst_ms": worst * 1000}, open(f"/stat/{name}", "w"))
