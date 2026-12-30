"""세션 도중 그 세션의 AI 워커를 죽였을 때 세션이 이어지는가 — 장애 주입 검증.

배경
---------------------------------------------------------------------------
entrypoint.sh(D5) 는 죽은 워커만 다시 띄우고, Spring 은 워커별 서킷이 OPEN 되면 그 워커의 세션을
아웃박스로 재부착한다(#581). 그런데 서킷은 «Spring → AI 호출의 실패» 로만 열린다. 운동 중에는
Spring 이 AI 를 거의 안 부른다(시작·중단·재부착뿐, 프레임은 폰 → AI 직결). 그래서 가설:

  H. 세션 도중 워커가 죽으면 서킷이 안 열려 자동 재부착이 안 일어나고, 다시 뜬 워커는 세션을
     모르므로(SESSION_NOT_FOUND) 앱이 «세션 연결 끊김» 으로 멈춘다(exercise.tsx 의 fatal 분기).

이 스크립트는 앱의 호출(앱→Spring HTTP, 앱→AI POST /pose)을 e1_walkthrough.py 와 같은 방식으로
흉내 내고, rep 이 --kill-after-reps 개 쌓이면 그 세션의 워커 프로세스를 SIGKILL 한다.

--after-fatal 로 «SESSION_NOT_FOUND 를 받은 뒤» 행동을 고른다.
  wait     : 앱의 fatal 처리를 무시하고 계속 보낸다 — 시스템이 혼자 회복하는지(자동 재부착) 본다.
  reattach : 앱이 POST /sessions/{id}/reattach 를 한 번 부르고 새 aiWorkerIndex 로 이어 보낸다고 가정한다
             (현재 앱에는 없는 동작 — 고칠 경우의 효과를 본다).

판정 기준(사전에 정한 것)
  - 세션이 COMPLETED 로 끝나고 리포트가 나오는가
  - pose_data 의 rep 번호가 1..N 으로 빠짐·중복 없이 이어지는가
  - rep 별 시각(timestamp_sec)이 뒤로 가지 않는가
  - 리포트 totalReps == AI 가 마지막으로 알려 준 rep_count

사용(격리 스택 기준, docker-compose.iso.yml):
  PYTHONPATH=ai-server ai-server/.venv/Scripts/python.exe loadtest/measure_ai_worker_kill_session_continuity.py \
      --video ~/Downloads/<squat>.mp4 --after-fatal wait
"""

from __future__ import annotations

import argparse
import base64
import csv
import json
import os
import subprocess
import sys
import time
from datetime import datetime

import cv2
import httpx

from app.models.pose import PoseSkipReason

FATAL = {PoseSkipReason.SESSION_NOT_FOUND.value, PoseSkipReason.NO_LEASE.value}


def now() -> float:
    return time.monotonic()


class Timeline:
    def __init__(self, path: str):
        self.t0 = now()
        self.rows: list[dict] = []
        self.path = path

    def add(self, event: str, **kw) -> None:
        row = {"t": round(now() - self.t0, 3), "event": event, **kw}
        self.rows.append(row)
        detail = " ".join(f"{k}={v}" for k, v in kw.items())
        print(f"[{row['t']:7.2f}s] {event:<22} {detail}", flush=True)

    def save(self) -> None:
        keys = sorted({k for r in self.rows for k in r}, key=lambda k: (k not in ("t", "event"), k))
        with open(self.path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=keys)
            w.writeheader()
            w.writerows(self.rows)


def kill_worker(container: str, worker: int) -> str:
    """컨테이너 안에서 워커 worker 의 uvicorn 프로세스를 SIGKILL. procps 가 없을 수 있어 /proc 을 직접 본다."""
    port = 8000 + worker
    code = f"""
import os, signal
hit = []
for pid in os.listdir('/proc'):
    if not pid.isdigit():
        continue
    try:
        cmd = open(f'/proc/{{pid}}/cmdline', 'rb').read().split(b'\\0')
    except OSError:
        continue
    args = [a.decode(errors='ignore') for a in cmd]
    if any('uvicorn' in a for a in args) and '--port' in args and args[args.index('--port') + 1] == '{port}':
        os.kill(int(pid), signal.SIGKILL)
        hit.append(pid)
print(','.join(hit) or 'none')
"""
    out = subprocess.run(["docker", "exec", container, "python3", "-c", code],
                         capture_output=True, text=True, timeout=30)
    return (out.stdout.strip() or out.stderr.strip())[:200]


def mysql(container: str, sql: str) -> list[list[str]]:
    # 비밀번호는 컨테이너 안의 환경변수로만 쓴다 — 명령줄·출력에 남기지 않는다.
    out = subprocess.run(
        ["docker", "exec", container, "sh", "-c",
         'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -B "$MYSQL_DATABASE" -e "$0"', sql],
        capture_output=True, text=True, timeout=30)
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip()[:300])
    return [line.split("\t") for line in out.stdout.strip().splitlines() if line]


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--video", required=True)
    p.add_argument("--spring", default="http://localhost:18080")
    p.add_argument("--ai", default="http://localhost:18000")
    p.add_argument("--ai-container", default="shadowfit-iso-ai")
    p.add_argument("--mysql-container", default="shadowfit-iso-mysql")
    p.add_argument("--fps", type=float, default=3.0)
    p.add_argument("--kill-after-reps", type=int, default=2)
    p.add_argument("--after-fatal", choices=["wait", "reattach"], required=True)
    p.add_argument("--recover-timeout", type=float, default=60.0,
                   help="wait 모드에서 SESSION_NOT_FOUND 가 이어질 때 포기하기까지 초")
    p.add_argument("--out", default=None)
    args = p.parse_args()

    out_dir = args.out or os.path.join(
        "loadtest", "results", f"ai-worker-kill-session-{datetime.now():%Y-%m-%d}", args.after_fatal)
    os.makedirs(out_dir, exist_ok=True)
    tl = Timeline(os.path.join(out_dir, "timeline.csv"))

    stamp = int(time.time())
    email, password = f"kill-{stamp}@test.local", "Kill0passw0rd!"
    http = httpx.Client(timeout=30.0)
    r = http.post(f"{args.spring}/member/signup",
                  json={"username": f"kill{stamp}", "email": email, "password": password, "sex": "MALE", "birthDate": "2000-01-01"})
    assert r.status_code == 200, r.text[:200]
    r = http.post(f"{args.spring}/member/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text[:200]
    auth = {"Authorization": f"Bearer {r.json()['accessToken']}"}
    http.patch(f"{args.spring}/member/onboarding/{email}",
               json={"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0, "weight": 70.0},
               headers=auth)

    r = http.post(f"{args.spring}/exercises/sessions", json={"exerciseId": 1, "depthMode": "FULL"}, headers=auth)
    assert r.status_code in (200, 202), r.text[:200]
    body = r.json()
    sid, worker, nonce = body["sessionId"], int(body.get("aiWorkerIndex") or 0), body.get("sessionNonce")
    recorded = mysql(args.mysql_container,
                     f"SELECT IFNULL(ai_instance_endpoint,'NULL') FROM exercise_sessions WHERE id={sid}")
    tl.add("session_start", session=sid, worker=worker, recorded=recorded[0][0] if recorded else "?")

    cap = cv2.VideoCapture(args.video)
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    interval = 1.0 / args.fps
    idx, next_sample, last_send = 0, 0.0, 0.0
    max_rep, killed_at, first_fatal_at, recovered_at = 0, None, None, None
    reattach_result = None
    counts: dict[str, int] = {}
    assigned = False
    gave_up = False

    while True:
        ok, frame = cap.read()
        if not ok:
            break
        ts = idx / src_fps
        idx += 1
        if ts + 1e-9 < next_sample:
            continue
        next_sample = ts + interval
        ok, buf = cv2.imencode(".jpg", frame)
        if not ok:
            continue
        wait = last_send + interval - now()
        if wait > 0:
            time.sleep(wait)
        last_send = now()
        payload = {"image": base64.b64encode(buf.tobytes()).decode(), "exercise_type": "squat",
                   "session_id": sid, "session_nonce": nonce}
        try:
            rr = http.post(f"{args.ai}/api/v1/pose", json=payload, headers={"X-AI-Worker": str(worker)})
            status, b = rr.status_code, (rr.json() if rr.headers.get("content-type", "").startswith("application/json") else {})
        except httpx.HTTPError as e:
            status, b = 0, {"error": type(e).__name__}

        if status != 200:
            kind = f"http_{status}"
        elif not b.get("success"):
            kind = str(b.get("skip_reason") or "UNKNOWN")
        else:
            kind = "ok"
        counts[kind] = counts.get(kind, 0) + 1

        # 배정 전 SESSION_NOT_FOUND 는 정상 대기(e1 과 같다) — 장애 판정은 kill 이후만.
        if not assigned:
            if kind in FATAL:
                time.sleep(1.0)
                continue
            assigned = True

        if killed_at is not None:
            if kind != "ok" and kind not in ("NO_POSE", "LOW_VISIBILITY", "RATE_LIMITED"):
                if kind in FATAL and first_fatal_at is None:
                    first_fatal_at = now()
                    tl.add("first_fatal", kind=kind, since_kill=round(first_fatal_at - killed_at, 2))
                    if args.after_fatal == "reattach":
                        ra = http.post(f"{args.spring}/sessions/{sid}/reattach", headers=auth)
                        reattach_result = ra.status_code
                        if ra.status_code == 200:
                            rb = ra.json()
                            worker = int(rb.get("aiWorkerIndex") or worker)
                            nonce = rb.get("sessionNonce") or nonce
                        tl.add("client_reattach", status=ra.status_code, worker=worker,
                               body=json.dumps(ra.json() if ra.status_code == 200 else ra.text[:120],
                                               ensure_ascii=False)[:160])
                elif kind.startswith("http_") and counts[kind] == 1:
                    tl.add("transport_error", kind=kind, since_kill=round(now() - killed_at, 2))
                if (args.after_fatal == "wait" and first_fatal_at is not None
                        and now() - first_fatal_at > args.recover_timeout):
                    tl.add("gave_up", after_s=args.recover_timeout)
                    gave_up = True
                    break
            elif kind == "ok" and recovered_at is None:
                recovered_at = now()
                tl.add("recovered", since_kill=round(recovered_at - killed_at, 2), rep_count=b.get("rep_count"))

        rep = int(b.get("rep_count") or 0) if kind == "ok" else 0
        if rep > max_rep:
            max_rep = rep
            tl.add("rep", rep_count=rep)
        if killed_at is None and max_rep >= args.kill_after_reps:
            killed_at = now()
            pid = kill_worker(args.ai_container, worker)
            tl.add("kill_worker", worker=worker, pid=pid)
    cap.release()

    tl.add("frames_done", counts=json.dumps(counts))
    r = http.patch(f"{args.spring}/sessions/{sid}/end", headers=auth)
    tl.add("session_end", status=r.status_code)

    report = None
    for _ in range(30):
        rr = http.get(f"{args.spring}/reports/session/{sid}", headers=auth)
        if rr.status_code == 200:
            report = rr.json()
            break
        time.sleep(1.0)

    sess = mysql(args.mysql_container,
                 f"SELECT status, IFNULL(total_reps,'NULL') FROM exercise_sessions WHERE id={sid}")
    reps = mysql(args.mysql_container,
                 f"SELECT rep_number, COUNT(*), MIN(timestamp_sec), MAX(timestamp_sec) FROM pose_data "
                 f"WHERE session_id={sid} GROUP BY rep_number ORDER BY rep_number")
    outbox = mysql(args.mysql_container,
                   f"SELECT event_type, status, COUNT(*) FROM outbox_events WHERE aggregate_id={sid} "
                   f"GROUP BY event_type, status")
    tl.add("db_session", status=sess[0][0] if sess else "?", total_reps=sess[0][1] if sess else "?")
    tl.add("db_outbox", rows=json.dumps(outbox, ensure_ascii=False))

    rep_numbers = [int(r[0]) for r in reps]
    problems = []
    if not sess or sess[0][0] != "COMPLETED":
        problems.append(f"세션 상태 {sess[0][0] if sess else '?'} (COMPLETED 아님)")
    if report is None:
        problems.append("리포트 미생성 (30초)")
    if rep_numbers != list(range(1, len(rep_numbers) + 1)):
        problems.append(f"rep 번호가 1..N 연속이 아님: {rep_numbers}")
    prev_max = -1.0
    for r in reps:
        lo, hi = float(r[2]), float(r[3])
        if lo < prev_max:
            problems.append(f"rep {r[0]} 시각이 이전 rep 보다 앞섬 ({lo} < {prev_max})")
        prev_max = hi
    if report is not None and report.get("totalReps") != max_rep:
        problems.append(f"리포트 totalReps {report.get('totalReps')} ≠ AI 마지막 rep_count {max_rep}")
    if gave_up:
        problems.append(f"SESSION_NOT_FOUND 가 {args.recover_timeout:g}초 동안 이어짐 — 혼자 회복하지 못함")

    summary = {
        "mode": args.after_fatal, "session_id": sid, "worker": worker,
        "first_fatal_after_kill_s": round(first_fatal_at - killed_at, 2) if first_fatal_at and killed_at else None,
        "recovered_after_kill_s": round(recovered_at - killed_at, 2) if recovered_at and killed_at else None,
        "client_reattach_status": reattach_result, "max_rep_seen": max_rep,
        "report_total_reps": report.get("totalReps") if report else None,
        "pose_data_reps": [{"rep": int(r[0]), "rows": int(r[1]), "t_min": float(r[2]), "t_max": float(r[3])} for r in reps],
        "outbox": outbox, "frame_counts": counts, "problems": problems,
    }
    with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    tl.save()
    print()
    print("판정:", "✅ 이어짐" if not problems else "🔴 " + " / ".join(problems))
    return 0 if not problems else 1


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
