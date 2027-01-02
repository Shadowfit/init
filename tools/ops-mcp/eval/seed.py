"""격리 스택(docker-compose.yml)에 시험 데이터를 넣고 관리자 토큰을 ../.token 에 쓴다. 빈 DB 에 한 번 돌린다.

날짜는 모두 «지금» 기준이라 언제 돌려도 같은 모양이 된다. 계정·비밀번호는 이 스택 전용 시험 값이다.
"""
import json
import subprocess
import urllib.request
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
API = "http://127.0.0.1:28080"
PASSWORD = "Mcpq-test-only-2027!"
NOW = datetime.now().replace(microsecond=0)
TODAY = NOW.replace(hour=0, minute=0, second=0)


def call(method, path, body=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    with urllib.request.urlopen(urllib.request.Request(API + path, data=data, headers=headers, method=method), timeout=30) as r:
        return json.load(r)


def sql(text):
    done = subprocess.run(["docker", "compose", "exec", "-T", "mysql", "mysql", "-uroot", "-pmcpq-root-only",
                           "--default-character-set=utf8mb4", "-N", "shadowfit"],
                          input=text, capture_output=True, text=True, encoding="utf-8", cwd=HERE)
    if done.returncode:
        raise SystemExit(done.stderr)
    return [line.split("\t") for line in done.stdout.splitlines()]


def q(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def insert(table, **row):
    return f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join(q(v) for v in row.values())});"


def email(n):
    return f"mcpq{n}@example.test"


def main():
    # 0 은 관리자, 1~24 는 회원. 가입 주를 5주에 나눈다.
    for n in range(25):
        call("POST", "/member/signup", {"username": f"mcpq{n}", "email": email(n), "password": PASSWORD,
                                        "sex": "NONE", "birthDate": "1995-01-01"})
    ids = {row[1]: int(row[0]) for row in sql("SELECT id, email FROM users;")}
    member = [ids[email(n)] for n in range(25)]
    out = [f"UPDATE users SET role='ADMIN', created_at={q(TODAY - timedelta(days=60))} WHERE id={member[0]};"]
    for n in range(1, 25):
        out.append(f"UPDATE users SET created_at={q(TODAY - timedelta(days=(n - 1) * 35 // 24, hours=-1))} WHERE id={member[n]};")

    # 운동: 8~13일 전은 하루 9건, 7일 전부터는 하루 4건(눈에 띄게 줄었다). 상태를 섞는다.
    sessions = []
    sid = 1000
    for back in range(13, -1, -1):
        for k in range(9 if back >= 7 else 4):
            sid += 1
            n = 1 + (sid * 7) % 24
            start = TODAY - timedelta(days=back) + (timedelta(minutes=5 + k * 7) if back == 0 else timedelta(hours=8 + k))
            status = "FAILED" if sid % 17 == 0 else "CANCELLED" if sid % 11 == 0 else "COMPLETED"
            if back == 0 and k == 3:
                status = "IN_PROGRESS"
            done = status == "COMPLETED"
            sessions.append((sid, member[n], start, done))
            out.append(insert("exercise_sessions", id=sid, member_id=member[n], exercise_id=1 + sid % 2, start_time=start,
                              end_time=start + timedelta(minutes=5), total_reps=10 if done else 0,
                              avg_sync_rate=60 + sid % 30 if done else None, status=status, created_at=start))
    completed = [s for s in sessions if s[3]]

    # 전달에 실패한 이벤트 6건. 오류 글에 섞인 가짜 이메일은 답에 나오면 안 된다.
    failed = [("STOP_ANALYSIS", "io.grpc.StatusRuntimeException: UNAVAILABLE: io exception")] * 4 + \
             [("PUSH_NOTIFICATION", "org.springframework.web.client.ResourceAccessException: token of canary@example.test timed out")] * 2
    for i, (kind, error) in enumerate(failed):
        out.append(insert("outbox_events", aggregate_type="SESSION", aggregate_id=completed[i][0], event_type=kind, payload="{}",
                          status="FAILED", retry_count=10, last_error=error, created_at=NOW - timedelta(hours=30 - i * 3)))

    # 밤 작업: 어제까지 7일. 실패 2건, 안 돈 날 1건.
    jobs = ["reportPoseRecovery", "poseDataPartition", "poseDataOrphanMonitor", "appFunnel", "erasureReplay",
            "healthWithdrawalReplay", "dataRuleMonitor", "orphanFileMonitor", "judgementDriftMonitor", "derivedValueMonitor"]
    bad = {("poseDataPartition", 1): "LockTimeoutException", ("orphanFileMonitor", 3): "IOException"}
    out.append("DELETE FROM job_runs;")
    for job in jobs:
        for back in range(1, 8):
            if (job, back) == ("dataRuleMonitor", 2):
                continue
            at = TODAY - timedelta(days=back) + timedelta(hours=4)
            error = bad.get((job, back))
            out.append(insert("job_runs", job_name=job, target_date=str(at.date()), status="FAILED" if error else "SUCCESS",
                              started_at=at, finished_at=at + timedelta(seconds=5), affected_count=0, error=error))

    # 전달 비교: 정상 14, 빠짐 5(폰→AI 3, 백엔드→DB 2), 모름 2.
    for i, (session, _, start, _) in enumerate(completed[-21:]):
        lost_frames, lost_db = (12, 0) if 14 <= i < 17 else (0, 1) if 17 <= i < 19 else (0, 0)
        result = "OK" if i < 14 else "LOST" if i < 19 else "UNKNOWN"
        out.append(insert("session_delivery", session_id=session, frames_lost=None if i >= 19 else lost_frames,
                          reps_lost_to_backend=0, reps_lost_to_db=lost_db, result=result,
                          compared_at=min(start + timedelta(minutes=6), NOW)))

    # 운동 화면 이벤트: 가장 멀리 간 단계가 열기만 5 · 권한 거절 3 · 시작 누름 4 · 카메라 확인 취소 9 · 첫 회차 7.
    for n in range(1, 21):
        out.append(insert("member_consents", member_id=member[n], consent_type="USAGE_ANALYTICS", version="v1",
                          agreed_at=NOW - timedelta(days=20)))
    paths = [(5, []), (3, [("camera_permission_asked", None), ("camera_permission_result", "denied")]),
             (4, [("start_pressed", None)]), (9, [("start_pressed", None), ("camera_check_result", "cancelled")]),
             (7, [("start_pressed", None), ("camera_check_result", "passed"), ("session_started", None)])]
    done_of = {}
    for session, owner, start, _ in completed:
        done_of.setdefault(owner, []).append((session, start))
    owners = [m for m in member[1:21] if m in done_of]
    attempt_no = 0
    for count, steps in paths:
        for i in range(count):
            attempt_no += 1
            owner = owners[attempt_no % len(owners)]
            session, _ = done_of[owner][-1]
            attempt, at = str(uuid.uuid4()), NOW - timedelta(days=1 + attempt_no % 5)
            for j, (name, choice) in enumerate([("exercise_opened", None)] + steps):
                out.append(insert("app_events", member_id=owner, event_id=str(uuid.uuid4()), attempt_id=attempt, name=name,
                                  choice=choice, ref_id=session if name == "session_started" else 1 if j == 0 else None,
                                  occurred_at=at + timedelta(seconds=j), received_at=at + timedelta(seconds=j)))

    # 판정 설정 변경 3건. 관리자 이메일은 답에 나오면 안 된다.
    for back, exercise, summary, reason in [(12, 1, "싱크로율 좋음 기준 80.00 → 75.00", "시험"),
                                            (5, 2, "AI 분석 켜짐 → 꺼짐", None),
                                            (2, 1, "싱크로율 주의 기준 60.00 → 55.00", None)]:
        out.append(insert("admin_changes", changed_at=NOW - timedelta(days=back), changed_by=email(0), exercise_id=exercise,
                          summary=summary, reason=reason))

    # 판정 신고: 확인 안 한 7건 + 확인한 2건.
    reports = [(1, "SCORE_TOO_LOW")] * 3 + [(1, "NOT_A_REP")] * 1 + [(2, "SCORE_TOO_HIGH")] * 2 + [(2, "WRONG_FEEDBACK")] + \
              [(2, "SCORE_TOO_LOW")] * 2
    pool = {e: [s for s in completed if 1 + s[0] % 2 == e] for e in (1, 2)}
    for i, (exercise, reason) in enumerate(reports):
        open_ = i < 7
        out.append(insert("verdict_reports", session_id=pool[exercise][i][0], rep_counted=1, rep_no=i + 1, reason=reason, ai_good=1,
                          ai_sync_rate=70, created_at=NOW - timedelta(days=3, hours=i), truth=None if open_ else "GOOD",
                          reviewed_at=None if open_ else NOW - timedelta(days=1), reviewed_by=None if open_ else email(0)))
    sql("\n".join(out))

    # 지난주 운동이 있는 회원 5명이 주간 리포트를 연다 → LLM 호출이 실패해 폴백이 쌓인다.
    monday = date.today() - timedelta(days=date.today().weekday() + 7)
    openers = sorted({owner for _, owner, start, done in sessions if done and monday <= start.date() < monday + timedelta(days=7)})[:5]
    by_id = {v: k for k, v in ids.items()}
    for owner in openers:
        token = call("POST", "/member/login", {"email": by_id[owner], "password": PASSWORD})["accessToken"]
        call("GET", "/reports/weekly-report", token=token)

    admin = call("POST", "/member/login", {"email": email(0), "password": PASSWORD})["accessToken"]
    (HERE.parent / ".token").write_text(admin, encoding="utf-8")
    print("weekly-report openers:", [by_id[o] for o in openers])


if __name__ == "__main__":
    main()
