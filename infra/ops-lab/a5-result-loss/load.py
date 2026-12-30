"""운동 세션 15개를 동시에 만든다: 10개는 실촬영 스쿼트 좌표(약 13초, 반복 5회), 5개는 첫 장만 보내 반복이 0회다.
load.py <out.json> <ctl 폴더> <fixture> — 좌표 10초째에 <ctl>/path 를 down 으로 바꾸고, 다 보낸 뒤 모두 종료를 누른다."""
import json, sys, threading, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

OUT, CTL, FIX = sys.argv[1:4]
SPRING = "http://127.0.0.1:8080"
fx = json.load(open(FIX))


def call(method, url, body=None, tok=None, hdr=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {tok}"} if tok else {}), **(hdr or {})}
    r = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), h, method=method)
    with urllib.request.urlopen(r, timeout=20) as x:
        b = x.read()
        return json.loads(b) if b else None


sys.path.insert(0, "/root/init/infra/host/smoke")
from pathlib import Path
import smoke_user_flow as smoke  # 좌표 읽는 법·묶음 크기·초당 장수는 배포 점검과 같은 것을 쓴다

frames, aspect = smoke.load_frames(Path(FIX))
gate = threading.Barrier(15, timeout=90)  # 한 명이라도 준비에 실패하면 멈추지 않고 판을 실패로 끝낸다
# 세션 생성은 한 명씩: 동시에 만들면 교착으로 500 이 난다(2026-12-24 점검 판, 15건 중 14건). 이 실험이 보려는 것이 아니라 피해 간다.
start_one = threading.Lock()


def one(i):
    mail, pw = f"a5-{i}@lab.invalid", "Rig-only-1234"
    call("POST", f"{SPRING}/member/signup", {"username": f"afive{i}", "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
    tok = call("POST", f"{SPRING}/member/login", {"email": mail, "password": pw})["accessToken"]
    call("PATCH", f"{SPRING}/member/onboarding/{mail}", {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0,
                                                         "preferredUrl": "https://example.com/squat"}, tok)
    ex = next(e["id"] for e in call("GET", f"{SPRING}/exercises", tok=tok) if e.get("analysisSupported") and "squat" in (e.get("code") or "").lower())
    with start_one:
        s = call("POST", f"{SPRING}/exercises/sessions", {"exerciseId": ex, "depthMode": "FULL", "inputSource": "DEVICE"}, tok)
    ai = f"http://127.0.0.1:{8000 + s.get('aiWorkerIndex', 0)}/api/v1/pose/frames"
    base = {"session_id": s["sessionId"], "session_nonce": s.get("sessionNonce"), "pose_model": "blazepose_full", "image_aspect_ratio": aspect}
    for _ in range(30):
        if call("POST", ai, {**base, "frames": [{"t_ms": 0, "lm": frames[0]}]}).get("skip_reason") not in smoke.NOT_YET_ASSIGNED:
            break
        time.sleep(0.5)
    else:
        gate.abort()
        raise RuntimeError(f"AI 가 세션 {s['sessionId']} 을 배정받지 못했다 — 이 판을 버린다")
    gate.wait()
    t0, reps = time.monotonic(), 0
    if i == 0:
        threading.Timer(10, lambda: open(f"{CTL}/path", "w").write("down")).start()
    if i < 10:
        for a in range(1, len(frames), smoke.BATCH):
            b = [{"t_ms": round(k * 1000 / smoke.FPS), "lm": frames[k]} for k in range(a, min(a + smoke.BATCH, len(frames)))]
            time.sleep(max(0, t0 + b[-1]["t_ms"] / 1000 - time.monotonic()))
            reps += sum(1 for e in call("POST", ai, {**base, "frames": b}).get("events") or [] if e.get("type") == "REP_COMPLETED")
    time.sleep(max(0, t0 + 14 - time.monotonic()))
    call("PATCH", f"{SPRING}/sessions/{s['sessionId']}/end", {}, tok)
    return {"id": s["sessionId"], "worker": s.get("aiWorkerIndex"), "reps_seen_by_app": reps}


with ThreadPoolExecutor(15) as ex:
    json.dump(list(ex.map(one, range(15))), open(OUT, "w"))
