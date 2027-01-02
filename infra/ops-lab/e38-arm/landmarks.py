"""기준 영상 추출과 같은 MediaPipe 설정으로 시범 영상의 관절을 찾아 적는다. 판(버전·CPU 종류)끼리 좌표를 비교하려는 것이다."""
import json, platform, sys, time
import cv2
from app.core.mediapipe_detector import mp
c = cv2.VideoCapture(sys.argv[1]); p = mp.solutions.pose.Pose(model_complexity=1); out = []; t = time.process_time()
for _ in range(150):
    ok, f = c.read()
    if not ok: break
    r = p.process(cv2.cvtColor(f, cv2.COLOR_BGR2RGB)); out.append([[round(v, 6) for v in (l.x, l.y, l.visibility)] for l in r.pose_landmarks.landmark] if r.pose_landmarks else None)
json.dump(out, open(sys.argv[2], "w")); print("LANDMARK", platform.machine(), "장", len(out), "찾음", sum(x is not None for x in out), "CPU초", round(time.process_time() - t, 1))
