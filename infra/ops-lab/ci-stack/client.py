"""앱처럼 운동하는 클라이언트. 좌표 다시 보내기는 앱(frontend/lib/devicePose/resend.ts)처럼 0.25초·0.75초 뒤 두 번까지다."""
import json, os, ssl, sys, time, urllib.request
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]; sys.path.insert(0, str(ROOT / "infra/host/smoke")); import smoke_user_flow as smoke  # noqa: E402
ssl._create_default_https_context = ssl._create_unverified_context; API, AI = "https://api.lab.test:18443", "https://ai.lab.test:18443"
FRAMES, ASPECT = smoke.load_frames(ROOT / "infra/host/smoke/squat_fixture.json")
def call(method, url, body=None, headers=None, timeout=10):
    """(상태, 본문, 걸린 초). 연결이 안 되면 상태 0."""
    t = time.time()
    try: s, b = smoke.call(method, url, body, headers, timeout)
    except OSError as e: s, b = 0, type(e).__name__
    return s, b, time.time() - t
def user(name):
    mail, pw = f"{name}@lab.invalid", "Rig-only-1234"
    s, b, _ = call("POST", f"{API}/member/signup", {"username": name, "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01", "consents": [{"type": "TERMS", "version": "v1"}, {"type": "PRIVACY", "version": "v1"}]}, timeout=30); assert s in (200, 201), (s, b)
    s, b, _ = call("POST", f"{API}/member/login", {"email": mail, "password": pw}, timeout=30); assert s == 200, (s, b); auth = {"Authorization": f"Bearer {b['accessToken']}"}
    s, b, _ = call("POST", f"{API}/member/consents", {"consents": [{"type": "HEALTH_INFO", "version": "v1"}]}, auth, 30); assert s == 200, (s, b)
    s, b, _ = call("PATCH", f"{API}/member/onboarding/{mail}", {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0, "preferredUrl": "https://example.com/squat"}, auth, 30); assert s == 200, (s, b)
    return auth
def until_ok(log, kind, method, url, body, auth, ok=(200, 202, 204), tries=90):
    """성공할 때까지 1초마다 다시 부른다. 실패는 모두 적는다."""
    for _ in range(tries):
        s, b, d = call(method, url, body, auth); log(kind, s, d)
        if s in ok: return b
        time.sleep(1)
    raise RuntimeError(f"{kind} 실패 {s} {b}")
def workout(auth, log, reps=True, started=None, loops=1):
    """운동 한 번(스쿼트 5회 × loops). 앱이 받은 반복 번호를 돌려준다.
    «세션 없음» 이 5초 이어지면 앱(frontend/lib/sessionLinkGrace.ts)처럼 재연결을 부르고, 세 번 해도 안 되면 멈춘다.
    502 가 10초 이어져도 재연결을 부른다. OLD_APP=1 이면 이 규칙이 없던 앱(#1559 이전)이다."""
    ex = next(e["id"] for e in until_ok(log, "목록", "GET", f"{API}/exercises", None, auth) if e.get("analysisSupported") and "squat" in (e.get("code") or "").lower())
    s = until_ok(log, "시작", "POST", f"{API}/exercises/sessions", {"exerciseId": ex, "depthMode": "FULL", "inputSource": "DEVICE"}, auth)
    sid, w = s["sessionId"], s.get("aiWorkerIndex", 0); base = {"session_id": sid, "session_nonce": s.get("sessionNonce"), "pose_model": "blazepose_full", "image_aspect_ratio": ASPECT}; h = {"X-AI-Worker": str(w)}; seen = []; lost = 0; since = None; down = None; relinks = []; stopped = False
    def frames(b):
        nonlocal lost, since, down, stopped
        def relink():
            s2, x, d2 = call("POST", f"{API}/sessions/{sid}/reattach", None, auth); log("재연결", s2, d2); relinks.append(s2)
            if s2 == 200: base["session_nonce"] = x.get("sessionNonce") or base["session_nonce"]; h["X-AI-Worker"] = str(x.get("aiWorkerIndex", w))
        for wait in (0, 0.25, 0.75):
            time.sleep(wait); st, r, d = call("POST", f"{AI}/api/v1/pose/frames", {**base, "frames": b}, h, 8); log("좌표", st, d)
            if st == 200: break
        else:
            lost += 1
            if st != 502 or os.environ.get("OLD_APP"): down = None
            elif down is None: down = time.monotonic()
            elif started_at and time.monotonic() - down >= 10: relink(); down = time.monotonic()
            return {}
        down = None
        seen.extend(e.get("rep_number", e.get("rep_count")) for e in r.get("events") or [] if e.get("type") == "REP_COMPLETED")
        if r.get("skip_reason") not in smoke.NOT_YET_ASSIGNED: since = None
        elif started_at and since is None: since = time.monotonic()
        elif started_at and time.monotonic() - since > 5:
            if len(relinks) >= 3: stopped = True; return r
            relink(); since = time.monotonic()
        return r
    started_at = None
    for _ in range(90):
        if (r := frames([{"t_ms": 0, "lm": FRAMES[0]}])) and r.get("skip_reason") not in smoke.NOT_YET_ASSIGNED: break
        time.sleep(1)
    else: raise RuntimeError(f"AI 가 세션 {sid} 을 배정받지 못했다")
    if started: started()
    t0 = started_at = time.monotonic(); n = len(FRAMES)
    for a in range(1, n * loops if reps else 0, smoke.BATCH):
        b = [{"t_ms": round(k * 1000 / smoke.FPS), "lm": FRAMES[k % n]} for k in range(a, min(a + smoke.BATCH, n * loops))]
        time.sleep(max(0, t0 + b[-1]["t_ms"] / 1000 - time.monotonic())); frames(b)
        if stopped: break
    time.sleep(max(0, t0 + 14 - time.monotonic()))
    until_ok(log, "종료", "PATCH", f"{API}/sessions/{sid}/end", {}, auth)
    return {"id": sid, "worker": w, "seen": seen, "lost_batches": lost, "relinks": relinks, "stopped": stopped, "last_worker": int(h["X-AI-Worker"])}
