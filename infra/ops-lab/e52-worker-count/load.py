"""운동 60개를 함께 한다(스쿼트 5회 × 묶음 수. 8묶음이면 40회, 약 105초).   python3 load.py <out.json> <시작 표시 파일> <판 이름> <묶음 수>"""
import json, sys, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.insert(0, __file__.rsplit("/", 2)[0] + "/ci-stack"); import client
OUT, FLAG, TAG, LOOPS = *sys.argv[1:4], int(sys.argv[4]); gate = threading.Barrier(60, action=lambda: Path(FLAG).touch(), timeout=400); two = threading.Semaphore(2); rows = []
def log(k, s, d): rows.append((k, s))
def one(i):
    with two: auth = client.user(f"c{TAG}n{i}")
    try: return client.workout(auth, log, True, gate.wait, LOOPS)
    except Exception as e: return {"error": f"{type(e).__name__}: {e}"[:160]}
with ThreadPoolExecutor(60) as ex: r = list(ex.map(one, range(60)))
json.dump({"s": r, "rows": rows}, open(OUT, "w"))
