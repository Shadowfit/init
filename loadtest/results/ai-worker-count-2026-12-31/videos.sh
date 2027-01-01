#!/bin/bash
# 대상에서: 데모 영상(640x480, 308프레임 ≈ 10초)을 이어 붙여 긴 영상과 1080p 영상을 만든다. videos.sh
set -euo pipefail
cp "$HOME/demo_squat.mp4" /opt/m/ref/x1.mp4
chmod 644 /opt/m/ref/x1.mp4
docker run --rm --user 0 --entrypoint python -v /opt/m/ref:/v sf/ai:head -c '
import cv2, os
def make(name, times, size=None):
    w = None
    n = 0
    for _ in range(times):
        c = cv2.VideoCapture("/v/x1.mp4")
        while True:
            ok, f = c.read()
            if not ok: break
            if size: f = cv2.resize(f, size)
            if w is None: w = cv2.VideoWriter("/v/" + name, cv2.VideoWriter_fourcc(*"mp4v"), 30, (f.shape[1], f.shape[0]))
            w.write(f); n += 1
    w.release(); os.chmod("/v/" + name, 0o644)
    print(name, n, "frames", os.path.getsize("/v/" + name) // 1024, "KiB")
make("x6.mp4", 6)
make("x18.mp4", 18)
make("x6hd.mp4", 6, (1920, 1440))
'
