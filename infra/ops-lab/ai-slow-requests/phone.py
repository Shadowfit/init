"""앱 한 대처럼 보낸다: 330ms 마다 좌표 5장, 한 번에 하나씩, 답을 8초까지 기다린다(frontend batcher.ts · aiService.ts).
세션은 만들지 않는다 — AI 는 «세션 없음» 으로 답한다. 재려는 것은 판정이 아니라 응답이 늦을 때 알람이 우는지다."""
import json
import os
import time
import urllib.request

lm = [[.5, .5, 0.0, .9]] * 33
t0, n = time.time(), 0
while True:
    start = time.time()
    frames = [{"t_ms": int((start - t0) * 1000) + 67 * i, "lm": lm} for i in range(5)]
    body = json.dumps({"session_id": 1, "session_nonce": "x" * 32, "pose_model": "blazepose_full", "image_aspect_ratio": .5625, "frames": frames}).encode()
    req = urllib.request.Request(f"http://{os.environ['NGINX']}:8000/api/v1/pose/frames", body, {"Content-Type": "application/json", "X-AI-Worker": "0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            code = r.status
    except urllib.error.HTTPError as e:
        code = e.code
    except OSError:
        code = 0
    print(f"{start:.3f}\t{code}\t{time.time() - start:.3f}", flush=True)
    time.sleep(max(0, .33 - (time.time() - start)))
