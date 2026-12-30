"""운동 중인 사용자 N명: load.py <out.tsv> <N> <fixture>. <out>.stop 이 생길 때까지 앱처럼 초당 15장을 5장씩 묶어 보낸다.
열: 보내기로 한 시각, 실제로 보낸 시각, 걸린 초, 상태 코드(0=오류·제한 시간), 세션, 새 반복 수. 응답이 늦으면 앱처럼 그 세션의 다음 묶음도 밀린다."""
import http.client, json, os, sys, threading, time
from pathlib import Path

OUT, N, FIX = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
sys.path.insert(0, "/root/init/infra/host/smoke")
import smoke_user_flow as smoke

frames, aspect = smoke.load_frames(FIX)
SPRING = "http://127.0.0.1:8080"
f, lock, one = open(OUT, "w", buffering=1), threading.Lock(), threading.Lock()
gate = threading.Barrier(N + 1, timeout=180)


def api(method, url, body=None, tok=None):
    st, b = smoke.call(method, SPRING + url, body, {"Authorization": f"Bearer {tok}"} if tok else {})
    return smoke.expect(url, st, b, (200, 201, 202, 204))


def user(i):
    try:
        mail, pw = f"a8-{i}@lab.invalid", "Rig-only-1234"
        with one:  # 가입·시작은 한 명씩 — 준비 단계가 서로 밀리지 않게
            api("POST", "/member/signup", {"username": f"aeight{i}", "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
            tok = api("POST", "/member/login", {"email": mail, "password": pw})["accessToken"]
            api("PATCH", f"/member/onboarding/{mail}", {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0,
                                                        "preferredUrl": "https://example.com/squat"}, tok)
            ex = next(e["id"] for e in api("GET", "/exercises", tok=tok) if e.get("analysisSupported") and "squat" in (e.get("code") or "").lower())
            s = api("POST", "/exercises/sessions", {"exerciseId": ex, "depthMode": "FULL", "inputSource": "DEVICE"}, tok)
        c = http.client.HTTPConnection("127.0.0.1", 8000 + s.get("aiWorkerIndex", 0), timeout=15)
        base = {"session_id": s["sessionId"], "session_nonce": s.get("sessionNonce"), "pose_model": "blazepose_full", "image_aspect_ratio": aspect}

        def send(fr):
            c.request("POST", "/api/v1/pose/frames", json.dumps({**base, "frames": fr}), {"Content-Type": "application/json"})
            r = c.getresponse()
            return r.status, json.loads(r.read())

        for _ in range(60):
            if send([{"t_ms": 0, "lm": frames[0]}])[1].get("skip_reason") not in smoke.NOT_YET_ASSIGNED:
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("AI 가 세션을 배정받지 못했다")
        gate.wait()
    except BaseException as e:
        print(f"사용자 {i} 준비 실패: {e!r}", flush=True)
        gate.abort()
        raise
    t0, k = time.time() + i / N / 3, 1  # 묶음 간격(1/3초) 안에 고르게 편다
    while not os.path.exists(OUT + ".stop"):
        b = [{"t_ms": round((k + j) * 1000 / smoke.FPS), "lm": frames[(k + j) % len(frames)]} for j in range(smoke.BATCH)]
        due = t0 + b[-1]["t_ms"] / 1000
        time.sleep(max(0, due - time.time()))
        a, st, reps = time.time(), 0, 0
        try:
            st, r = send(b)
            reps = sum(e.get("type") == "REP_COMPLETED" for e in r.get("events") or [])
        except Exception:
            c.close()
        with lock:
            f.write(f"{due:.3f}\t{a:.3f}\t{time.time() - a:.4f}\t{st}\t{i}\t{reps}\n")
        k += smoke.BATCH


th = [threading.Thread(target=user, args=(i,), daemon=True) for i in range(N)]
[t.start() for t in th]
gate.wait()
Path(OUT + ".ready").touch()
[t.join() for t in th]
