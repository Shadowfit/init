"""운동 15개를 함께 한다(10개는 스쿼트 5회, 5개는 반복 없음).   python3 load.py <out.json> <ctl/path> <판 이름> <길을 끊는 초>"""
import json, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, __file__.rsplit("/", 2)[0] + "/ci-stack"); import client
OUT, CTL, TAG, CUT = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]); gate = threading.Barrier(15, timeout=180); one_by_one = threading.Lock()
def cut(): open(CTL, "w").write("down"); open(CTL + ".cut", "w").write(str(time.time()))
def one(i):
    with one_by_one: auth = client.user(f"s{TAG}{i}")
    def started():
        gate.wait()
        if i == 0: threading.Timer(CUT, cut).start()
    return client.workout(auth, lambda *a: None, i < 10, started)
with ThreadPoolExecutor(15) as ex: json.dump(list(ex.map(one, range(15))), open(OUT, "w"))
