"""좌표 전송 형식별 크기, 서버가 읽는 CPU 시간, 판정이 같은지를 녹화 좌표로 비교한다 (#1547).

  cd ai-server && python ../loadtest/results/pose-upload-size-2027-01-01/measure.py
"""
import gzip, json, statistics, struct, sys, time
from pathlib import Path
from unittest import mock
sys.path.insert(0, str(Path.cwd()))
from app.models.pose import PoseFramesRequest
from tests import rep_accuracy as ra

def rnd(xy, z, v):
    """z 가 None 이면 z 자리에 0 을 보낸다 — JSON 에서는 정수 0 한 글자가 된다."""
    def one(x, y, zz, vv):
        return [round(x, xy), round(y, xy), 0 if z is None else round(zz, z), round(vv, v)]
    return lambda lm: lm and [one(*p) for p in lm]
FORMATS = {"지금 (4자리)": None, "z·신뢰도 2자리": rnd(4, 2, 2), "적용: z 2자리, 신뢰도 2자리 내림": lambda lm: lm and [[x, y, round(z, 2), int(round(v * 10000) // 100) / 100] for x, y, z, v in lm], "x·y 3자리, z·신뢰도 2자리": rnd(3, 2, 2), "z 안 보냄, 신뢰도 2자리": rnd(4, None, 2)}

def bodies(case, fmt):
    rec = ra._recording(case.path)
    fr = [{"t_ms": round(f["t"] * 1000), "lm": fmt(f["lm"]) if fmt else f["lm"]} for f in ra._sample(rec["frames"], "15")]
    return [json.dumps({"session_id": 98700, "session_nonce": "x" * 32, "source": "device", "pose_model": "blazepose_full",
                        "image_aspect_ratio": rec["aspect"], "frames": fr[i:i + 5]}, separators=(",", ":")).encode()
            for i in range(0, len(fr), 5)], len(fr)

def cpu(fn, items, rounds=7):
    """묶음 하나를 처리하는 CPU 시간(µs), 여러 번 가운데 중앙값."""
    out = []
    for _ in range(rounds):
        t = time.perf_counter()
        for b in items: fn(b)
        out.append((time.perf_counter() - t) / len(items) * 1e6)
    return statistics.median(out)

cases = [c for c in ra.load_cases() if ra.rates(c) != ("원본",)]
def judge(fmt):
    orig = ra._recording
    def changed(path):
        rec = orig(path)
        return {**rec, "frames": [{**f, "lm": fmt(f["lm"])} for f in rec["frames"]]} if fmt else rec
    out = {}
    for c in cases:
        ref = ra.reference_from(c)          # 기준은 늘 원본 좌표로 만든다
        with mock.patch.object(ra, "_recording", changed):
            for r, ex in (("15", "squat"), ("5", "squat"), ("2", "squat"), ("15", "lunge"), ("15", "push_up")):
                n, ev = ra.replay(c, r, ex, ref)
                out[c.clip, r, ex] = (n, [(e.type, e.rep_count) for e in ev], [e.sync_rate for e in ev if e.sync_rate is not None])
    return out

print(f"영상 {len(cases)}개, 15fps, 5장 묶음")
base = judge(None)
print("| 형식 | 프레임당(B) | 15분(MB) | gzip 프레임당(B) | gzip 15분(MB) | 서버 읽기(µs/묶음) | gzip 풀고 읽기 | 횟수 다름 | 사건 다름 | 점수 최대 차이 |\n|---|---|---|---|---|---|---|---|---|---|")
for name, fmt in FORMATS.items():
    bs, n = [], 0
    for c in cases:
        b, k = bodies(c, fmt); bs += b; n += k
    zs = [gzip.compress(b, 6) for b in bs]
    raw, gz = sum(map(len, bs)) / n, sum(map(len, zs)) / n
    p = PoseFramesRequest.model_validate_json
    s, sz = bs[::4], zs[::4]
    a, z = cpu(p, s), cpu(lambda b: p(gzip.decompress(b)), sz)
    now = judge(fmt)
    dn = sum(now[k][0] != base[k][0] for k in base); de = sum(now[k][1] != base[k][1] for k in base)
    ds = max((abs(x - y) for k in base if len(now[k][2]) == len(base[k][2]) for x, y in zip(now[k][2], base[k][2])), default=0)
    mb = lambda v: v * 15 * 900 / 1e6
    print(f"| {name} | {raw:.0f} | {mb(raw):.1f} | {gz:.0f} | {mb(gz):.1f} | {a:.0f} | {z:.0f} | {dn}/{len(base)} | {de}/{len(base)} | {ds:.2f} |", flush=True)
b = 4 + 33 * 8
print(f"| 이진(값마다 2바이트) | {b} | {b*15*900/1e6:.1f} | - | - | - | - | - | - | - |")
