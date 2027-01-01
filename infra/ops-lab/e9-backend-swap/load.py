"""교체하는 동안 운동 20개가 이어지고 조회가 초당 10번 온다.   python3 load.py <out.json> <멈춤 파일>"""
import json, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.insert(0, __file__.rsplit("/", 2)[0] + "/ci-stack"); import client
OUT, STOP = sys.argv[1], Path(sys.argv[2]); rows, done, bad, lock = [], [], [], threading.Lock()
def log(kind, s, d):
    with lock: rows.append((time.time(), kind, s, d))
auths = [client.user(f"wk{i}") for i in range(20)]; Path(OUT + ".ready").touch()
def work(i):
    time.sleep(i * 0.7)   # 시작과 종료가 고르게 퍼지게
    while not STOP.exists():
        try: r = client.workout(auths[i], log)
        except Exception as e: bad.append(f"{type(e).__name__}: {e}"[:160]); time.sleep(1); continue
        with lock: done.append(r)
def read(i): s, _, d = client.call("GET", f"{client.API}/goals", None, auths[i % 20]); log("조회", s, d)
with ThreadPoolExecutor(20) as w, ThreadPoolExecutor(60) as r:
    fs = [w.submit(work, i) for i in range(20)]; i = 0
    while not STOP.exists(): r.submit(read, i); i += 1; time.sleep(0.1)
    [f.result() for f in fs]
json.dump({"rows": rows, "done": done, "bad": bad}, open(OUT, "w"))
