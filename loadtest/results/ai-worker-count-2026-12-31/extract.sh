#!/bin/bash
# 대상에서: 기준 영상 추출을 한 번 접수하고 끝날 때까지 기다린다. extract.sh <영상 이름>
set -euo pipefail
V=$1
TOKEN=$(sed -n 's/^INTERNAL_API_TOKEN=//p' "$HOME/env")
python3 - "$V" "$TOKEN" <<'PY'
import sys, time, urllib.request, subprocess, re
video, token = sys.argv[1], sys.argv[2]
path = f"/data/reference-videos/{video}.mp4".encode()
body = bytes([0x08, 0x01, 0x12, len(path)]) + path   # ExtractRequest{exercise_id=1, youtube_url=path}
req = urllib.request.Request("http://localhost:8000/internal/analysis/extract-reference", data=body,
                             headers={"Authorization": "Bearer " + token, "Content-Type": "application/x-protobuf"})
t0 = time.time()
r = urllib.request.urlopen(req, timeout=30)
print("accepted", r.status, r.read().hex())
while time.time() - t0 < 600:
    log = subprocess.run("docker logs shadowfit-ai 2>&1", shell=True, capture_output=True, text=True).stdout
    done = [l for l in log.splitlines() if re.search(r"\[#192\] 기준 좌표 (역호출|추출 )|추출 실패|추출 중 예외", l)]
    if done:
        print("EXTRACT", video, "sec=%.0f" % (time.time() - t0), done[-1][-220:])
        for l in log.splitlines():
            if "최고점 선택" in l: print(l[-200:])
        break
    time.sleep(2)
else:
    print("EXTRACT", video, "TIMEOUT")
PY
