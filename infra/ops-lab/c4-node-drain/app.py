"""app.py <결과 폴더> <팔> <판> <비울 노드> — 운동 12건을 앱과 같은 규칙으로 보내며 25초에 노드를 비운다.
앱 규칙(frontend/lib): 5장 묶음·한 번에 한 묶음·밀리면 45장까지만(batcher.ts), 실패하면 250·750ms 뒤 다시·2초 안에서만(resend.ts), 제한 시간 8초(aiService.ts),
«세션 없음» 이 5초 이어지면 재부착, 3번까지, 그래도 안 되면 «연결 끊김» 으로 멈춤(sessionLinkGrace.ts).
Claude 선택(사용자 미확정): 멈춘 사람은 10초마다 화면을 다시 열어 이어하기를 눌러 본다."""
import json, subprocess, sys, threading, time, urllib.error, urllib.request
from pathlib import Path

D, ARM, K, NODE = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
SPRING, AI, N, NORMAL, AFTER = "http://127.0.0.1:30080", "http://127.0.0.1:30000", 12, 25, 90
sys.path.insert(0, "/root/init/infra/host/smoke")
import smoke_user_flow as smoke
frames, aspect = smoke.load_frames(Path("/root/init/infra/host/smoke/squat_fixture.json"))
lock, log = threading.Lock(), open(D / "app.jsonl", "w")
NOT_YET = {"SESSION_NOT_FOUND", "NO_LEASE"}


def rec(i, kind, **kw):
    with lock:
        log.write(json.dumps({"t": round(time.time(), 3), "i": i, "kind": kind, **kw}, ensure_ascii=False) + "\n")


def call(method, url, body=None, tok=None, hdr=None, timeout=20):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {tok}"} if tok else {}), **(hdr or {})}
    r = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), h, method=method)
    with urllib.request.urlopen(r, timeout=timeout) as x:
        b = x.read()
        return json.loads(b) if b else None


def prepare(i):
    mail, pw = f"c4-{ARM}-{K}-{i}@lab.invalid", "Rig-only-1234"
    call("POST", f"{SPRING}/member/signup", {"username": f"c4{ARM[:4]}{K}x{i}", "email": mail, "password": pw, "sex": "MALE", "birthDate": "2000-01-01"})
    tok = call("POST", f"{SPRING}/member/login", {"email": mail, "password": pw})["accessToken"]
    call("PATCH", f"{SPRING}/member/onboarding/{mail}", {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0, "preferredUrl": "https://example.com/squat"}, tok)
    ex = next(e["id"] for e in call("GET", f"{SPRING}/exercises", tok=tok) if e.get("analysisSupported") and "squat" in (e.get("code") or "").lower())
    s = call("POST", f"{SPRING}/exercises/sessions", {"exerciseId": ex, "depthMode": "FULL", "inputSource": "DEVICE"}, tok)
    u = {"i": i, "tok": tok, "id": s["sessionId"], "nonce": s["sessionNonce"], "worker": s.get("aiWorkerIndex", 0)}
    for _ in range(90):
        try:
            if send(u, [{"t_ms": 0, "lm": frames[0]}]).get("skip_reason") not in NOT_YET:
                return u
        except OSError:
            pass
        time.sleep(1)
    raise RuntimeError(f"세션 {u['id']} 이 AI 에 배정되지 않았다")


def send(u, fr):
    return call("POST", f"{AI}/api/v1/pose/frames", {"session_id": u["id"], "session_nonce": u["nonce"], "source": "device", "pose_model": "blazepose_full", "image_aspect_ratio": aspect, "frames": fr},
                hdr={"X-AI-Worker": str(u["worker"])}, timeout=8)


def reattach(u, why):
    t = time.time()
    try:
        r = call("POST", f"{SPRING}/sessions/{u['id']}/reattach", tok=u["tok"], timeout=20)
        u["nonce"], u["worker"] = r.get("sessionNonce") or u["nonce"], r["aiWorkerIndex"] if r.get("aiWorkerIndex") is not None else u["worker"]
        rec(u["i"], "reattach", why=why, ok=True, sec=round(time.time() - t, 2), restored=r.get("restoredRepCount"), already=r.get("alreadyActive"))
        return True
    except Exception as e:
        rec(u["i"], "reattach", why=why, ok=False, sec=round(time.time() - t, 2), err=str(getattr(e, "code", None) or e)[:80])
        return False


def workout(u, t0, end):
    i, k, since, relinks, busy = u["i"], 1, None, 0, threading.Lock()
    while time.time() < end:
        now = int((time.time() - t0) * smoke.FPS)      # 지금까지 찍힌 장수
        if now - k > 45:
            rec(i, "dropped", n=now - k - 45); k = now - 45
        if now - k < smoke.BATCH:
            time.sleep(max(0.01, t0 + (k + smoke.BATCH) / smoke.FPS - time.time())); continue
        n = min(now - k, 10); fr = [{"t_ms": round(j * 1000 / smoke.FPS), "lm": frames[j % len(frames)]} for j in range(k, k + n)]; k += n
        first, body = time.time(), None
        for back in (0.25, 0.75, None):
            t = time.time()
            try:
                body = send(u, fr); break
            except Exception as e:
                code = getattr(e, "code", None); rec(i, "fail", code=code, sec=round(time.time() - t, 2), err=str(e)[:60])
                if back is None or (code and code < 500 and code != 429) or time.time() + back - first > 2: break
                time.sleep(back)
        if body is None:
            rec(i, "lost", n=n); continue
        if body.get("success"):
            since, relinks = None, 0
            rec(i, "ok", ms=round((time.time() - t) * 1000), reps=body.get("rep_count"), done=sum(e.get("type") == "REP_COMPLETED" for e in body.get("events") or []), acc=body.get("accepted")); continue
        why = body.get("skip_reason"); rec(i, "skip", why=why)
        if why not in NOT_YET:
            since, relinks = None, 0; continue
        since = since or time.time()
        if time.time() - since < 5: continue
        if relinks < 3:
            relinks += 1; since = time.time()
            def go():
                if busy.acquire(blocking=False):
                    try: reattach(u, "auto")
                    finally: busy.release()
            threading.Thread(target=go, daemon=True).start(); continue
        rec(i, "stopped")
        while time.time() < end:
            time.sleep(10)
            if time.time() < end and reattach(u, "user"): break
        k, since, relinks = int((time.time() - t0) * smoke.FPS), None, 0


us = [prepare(i) for i in range(N)]          # 한 건씩 만든다 — 동시에 만들면 교착이 났던 것은 이 실험이 보려는 것이 아니다
(D / "users.json").write_text(json.dumps([{k: u[k] for k in ("i", "id", "worker")} for u in us]))
t0 = time.time() + 1; end = t0 + NORMAL + AFTER; rec(-1, "t0")
th = [threading.Thread(target=workout, args=(u, t0 + u["i"] * 0.06, end)) for u in us]; [x.start() for x in th]
time.sleep(max(0, t0 + NORMAL - time.time())); rec(-1, "fault")
if ARM != "none":
    r = subprocess.run(["kubectl", "drain", NODE, "--ignore-daemonsets", "--delete-emptydir-data", "--timeout=140s"], capture_output=True, text=True); rec(-1, "drained", rc=r.returncode); (D / "drain.txt").write_text(r.stdout + r.stderr)
[x.join() for x in th]; rec(-1, "end")
for u in us:
    try: call("PATCH", f"{SPRING}/sessions/{u['id']}/end", {}, u["tok"])
    except Exception as e: rec(u["i"], "end-fail", err=str(e)[:80])
time.sleep(40); log.close()
