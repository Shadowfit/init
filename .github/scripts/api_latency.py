#!/usr/bin/env python3
"""주요 API 가 이전 커밋보다 느려졌는지 본다 (#1413, 자동화 후보 §6-12). api-latency-weekly.yml 이 부른다.

이전 커밋(base)과 지금 커밋(head)의 백엔드를 **같은 러너에 함께** 띄우고 같은 데이터로 번갈아 잰다. 러너가 느린 날에는 둘 다
느려지므로, 지난주에 저장한 숫자와 견주는 것보다 덜 흔들린다.

API 마다 셋을 잰다.
  쿼리   요청 한 번에 나가는 SQL 수          MySQL performance_schema 의 문장별 집계
  행     요청 한 번에 읽은 행 수             같은 집계의 SUM_ROWS_EXAMINED
  시간   응답 시간의 중앙값(ms)              base·head 를 번갈아 재서 비율로만 본다

  api_latency.py measure --out result.json    고정 데이터를 넣고 재기 (백엔드 둘은 api_latency_up.sh 가 띄운다)
  api_latency.py compare result.json --report body.md --base <sha> --head <sha>   판정. 나빠졌으면 종료 코드 1

재지 않는 것: AI 서버, 앞단(Caddy), 완료 뒤 아웃박스가 따로 하는 일(피드 글·푸시), 동시에 몰릴 때의 느려짐.
"""
from __future__ import annotations

import argparse
import http.client
import json
import statistics
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EMAIL, PASSWORD = "api-latency@example.com", "Latency!2026"   # 러너 안에서만 쓰고 버리는 DB 의 계정
DB_PASSWORD = "latency"
TOKEN = "latency-internal-token"
SIDES = ("base", "head")

# ── 데이터 크기 (⚠️ Claude 선택, 사용자 미확정, 2027-01-01) ──
HEAVY_SESSIONS = 600     # 재는 회원: 하루 1~2번씩 약 1년
CREW = 30                # 같은 모임 회원. 모임 현황·친구 목록이 사람 수만큼 쿼리를 더 내면 드러난다
CREW_SESSIONS = 60
OTHERS = 1000            # 나머지 회원: 인덱스를 못 타면 읽은 행 수가 크게 뛴다
OTHER_SESSIONS = 20
FEED_EVENTS = 1500
SAVERS = 200             # 운동 저장을 잴 때 세션을 하나씩 갖는 회원. 모임에는 안 넣는다(뒤따르는 피드 작업이 섞이지 않게)
REPS, FRAMES = 5, 30     # 저장 한 세션 = 반복 5개 × 30프레임

# ── 재는 양과 판정 기준 (⚠️ Claude 선택, 사용자 미확정, 2027-01-01. 근거: docs/decisions/automation-and-data-pipeline-candidates.md §6-12) ──
WARMUP, ROUNDS, PER_ROUND, COUNTED = 100, 10, 10, 30
ROWS_RATIO, ROWS_MIN = 1.2, 20      # 행: 1.2배 이상이면서 20행 이상 늘었을 때
TIME_RATIO, TIME_MIN_MS = 1.5, 3.0  # 시간: 1.5배 이상이면서 3ms 이상 늘었을 때


# ── MySQL ────────────────────────────────────────────────────────────────

def mysql(side: str, sql: str) -> list[list[str]]:
    p = subprocess.run(
        ["docker", "exec", "-i", "-e", f"MYSQL_PWD={DB_PASSWORD}", f"latency-mysql-{side}", "mysql", "-uroot", "-N", "-B",
         "--default-character-set=utf8mb4", "shadowfit"],
        input=sql.encode(), capture_output=True)
    if p.returncode:
        raise SystemExit(f"{side} MySQL 오류: {p.stderr.decode(errors='replace')[-800:]}")
    return [line.split("\t") for line in p.stdout.decode().splitlines()]


RESET = "TRUNCATE TABLE performance_schema.events_statements_summary_by_digest;"
DIGESTS = """SELECT COUNT_STAR, SUM_ROWS_EXAMINED, REPLACE(REPLACE(DIGEST_TEXT, '\\n', ' '), '\\t', ' ')
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME = 'shadowfit' AND DIGEST_TEXT REGEXP '^(SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH|CALL|\\\\()';"""


def per_request(rows: list[list[str]], n: int) -> dict[str, list[float]]:
    """문장별 집계 → {문장: [요청당 횟수, 요청당 읽은 행]}.

    1초마다 도는 스케줄러(아웃박스 등)의 쿼리도 같은 집계에 섞인다. 재는 시간이 몇 초라 그런 문장은 몇 번뿐이므로,
    요청 수의 절반보다 적게 나온 문장은 요청이 낸 것이 아니라고 보고 뺀다."""
    out = {}
    for count, examined, text in rows:
        if int(count) * 2 >= n:
            out[text] = [round(int(count) / n, 2), round(int(examined) / n, 1)]
    return out


# ── 고정 데이터 ──────────────────────────────────────────────────────────

def q(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("\\", "\\\\").replace("'", "''") + "'"


def insert(table: str, cols: str, rows: list[tuple]) -> str:
    return "".join(
        f"INSERT INTO {table} ({cols}) VALUES {','.join('(' + ','.join(map(q, r)) + ')' for r in rows[i:i + 500])};\n"
        for i in range(0, len(rows), 500))


def seed_sql(heavy_id: int, today: date) -> str:
    """난수 없이 만든다 — base 와 head 가 같은 데이터를 받는다. 오래된 칸만 쓰므로 두 커밋의 스키마가 조금 달라도 들어간다."""
    first = heavy_id + 1
    crew = list(range(first, first + CREW))
    others = list(range(crew[-1] + 1, crew[-1] + 1 + OTHERS))
    savers = list(range(others[-1] + 1, others[-1] + 1 + SAVERS))
    out = [insert("users", "id,email,password,username,onboarding_completed,preferred_url,weight,height", [
        (i, f"lat{i}@example.com", "x", f"lat{i}", 1, "https://example.com/squat", 70, 175) for i in crew + others + savers])]

    sessions, sets, reports, feedback, daily = [], [], [], [], {}
    sid = 0

    def add(member: int, days_ago: int, hour: int, detail: bool) -> None:
        nonlocal sid
        sid += 1
        start = datetime.combine(today - timedelta(days=days_ago), datetime.min.time()) + timedelta(hours=hour, minutes=sid % 60)
        end = start + timedelta(minutes=12)
        score = 70 + sid % 25
        sessions.append((sid, member, 1, str(start), str(end), str(end), 30, score, score + 4, score - 9, 45, 10, 3, "COMPLETED"))
        if not detail:
            return
        for n in range(1, 4):
            sets.append((sid, n, 10, score, n * 60, n * 60 + 40))
        trend = [{"repNumber": r, "syncRate": score, "timeStamp": f"{r // 6:02}:{r % 6 * 10:02}"} for r in range(1, 31)]
        reports.append((member, sid, json.dumps({
            "worstSection": {"repNumber": 7, "exerciseName": "스쿼트", "timeStamp": "01:10", "reason": "7회차", "poseDataId": None},
            "repTrend": trend}, ensure_ascii=False)))
        for r, kind in ((3, "KNEE_IN"), (7, "BACK_BENT"), (12, "KNEE_IN"), (20, "HIP_LOW")):
            feedback.append((sid, r, kind, score - 8, str(start + timedelta(seconds=r * 10))))
        key = (member, str(start.date()))
        daily[key] = daily.get(key, 0) + 12

    for i in range(HEAVY_SESSIONS):
        add(heavy_id, i * 365 // HEAVY_SESSIONS + 1, 7 + 11 * (i % 2), True)
    for m in crew:
        for i in range(CREW_SESSIONS):
            add(m, i + 1 + m % 2, 19, True)
    for m in others:
        for i in range(OTHER_SESSIONS):
            add(m, i * 9 + m % 9 + 1, 20, False)

    out += [
        insert("exercise_sessions", "id,member_id,exercise_id,start_time,end_time,last_active_at,total_reps,avg_sync_rate,"
               "max_sync_rate,min_sync_rate,calories_burned,target_reps_per_set,target_sets,status", sessions),
        insert("exercise_session_sets", "session_id,set_no,reps,avg_sync_rate,started_sec,ended_sec", sets),
        insert("session_reports", "member_id,session_id,detailed_analysis", reports),
        insert("session_feedback_logs", "session_id,rep_number,feedback_type,sync_rate_at_trigger,occurred_at", feedback),
        insert("daily_logs", "member_id,log_date,total_exercise_time,total_calories", [(m, d, v, 45) for (m, d), v in daily.items()]),
        insert("goals", "member_id,goal_type,target_value", [(heavy_id, "WEEKLY_SESSIONS", 5)]),
        insert("workout_groups", "id,name,created_by,next_seq,invite_code", [(1, "측정 모임", heavy_id, FEED_EVENTS, "LATENCY2")]),
        insert("group_members", "group_id,member_id,role,status", [
            (1, m, "OWNER" if m == heavy_id else "MEMBER", "ACTIVE") for m in [heavy_id, *crew]]),
    ]
    feed = [s for s in sessions if s[1] in crew][:FEED_EVENTS]
    events = [(i + 1, 1, i + 1, "SESSION_COMPLETED", s[1], json.dumps(
        {"sessionId": s[0], "memberId": s[1], "username": f"lat{s[1]}", "exerciseName": "스쿼트"}, ensure_ascii=False), s[0])
        for i, s in enumerate(feed)]
    out.append(insert("group_events", "id,group_id,seq,event_type,sender_id,payload,source_id", events))
    recent = range(len(events) - 100, len(events) + 1)
    out.append(insert("event_cheers", "event_id,member_id,message", [(e, m, "멋져요") for e in recent for m in crew[:5]]))
    out.append(insert("event_reactions", "event_id,member_id,kind", [(e, m, "HEART") for e in recent for m in crew[5:10]]))
    out.append("ANALYZE TABLE users, exercise_sessions, exercise_session_sets, session_reports, session_feedback_logs, daily_logs, "
               "group_members, group_events, event_cheers, event_reactions;\n")   # 통계가 다르면 실행 계획이 달라질 수 있다
    return "".join(out)


# ── 요청 ─────────────────────────────────────────────────────────────────

class Refused(SystemExit):
    """요청이 오류로 끝났다. 잡지 않으면 측정이 멈춘다."""


def has(api: "Api", warm) -> bool:
    """몸을 풀면서 이 커밋에 그 API 가 있는지 본다. 이전 커밋에 없던 API 는 견줄 것이 없을 뿐 오류가 아니다.
    여기서 멈추면 기준 커밋이 앞으로 못 나가 매주 같은 곳에서 멈춘다. 지금 커밋에서 안 되면 오류다."""
    try:
        warm()
        return True
    except Refused as e:
        if api.side == "head":
            raise
        print(f"비교 안 함: {e}")
        return False


class Api:
    def __init__(self, side: str, port: int):
        self.side, self.conn, self.token = side, http.client.HTTPConnection("127.0.0.1", port, timeout=30), ""
        self.grpc_port, self.stub = port + 1000, None   # api_latency_up.sh 가 준 gRPC 포트

    def call(self, method: str, path: str, body: bytes | None = None):
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        t0 = time.perf_counter()
        self.conn.request(method, path, body, headers)
        r = self.conn.getresponse()
        raw = r.read()
        ms = (time.perf_counter() - t0) * 1000
        if r.status not in (200, 201):   # 오류 응답은 빨라서 «좋아졌다» 로 보인다 — 바로 멈춘다
            raise Refused(f"{self.side} {method} {path}: HTTP {r.status} {raw[:300].decode(errors='replace')}")
        return ms, raw

    def rpc(self, name: str, request) -> float:
        """AI 서버가 운동 결과를 보내는 gRPC 호출 하나. 걸린 시간(ms)."""
        import grpc   # 저장을 잴 때만 쓴다
        import exercise_pb2_grpc   # 찾을 자리는 save_bodies 가 먼저 넣는다
        if self.stub is None:
            self.stub = exercise_pb2_grpc.ExerciseServiceStub(grpc.insecure_channel(f"127.0.0.1:{self.grpc_port}"))
        t0 = time.perf_counter()
        try:
            getattr(self.stub, name)(request, timeout=30, metadata=(("authorization", f"Bearer {TOKEN}"),))
        except grpc.RpcError as e:
            raise Refused(f"{self.side} gRPC {name}: {e.code().name} {e.details()}") from None
        return (time.perf_counter() - t0) * 1000

    def login(self) -> None:
        raw = self.call("POST", "/member/login", json.dumps({"email": EMAIL, "password": PASSWORD}).encode())[1]
        self.token = json.loads(raw)["accessToken"]


def signup(api: Api) -> int:
    api.call("POST", "/member/signup", json.dumps(
        {"username": "latency", "email": EMAIL, "password": PASSWORD, "sex": "NONE", "birthDate": "2000-01-01"}).encode())
    return int(mysql(api.side, f"SELECT id FROM users WHERE email = '{EMAIL}';")[0][0])


def reads(heavy_id: int, today: date) -> dict[str, str]:
    """이름 → 주소. 지난달을 읽는다 — 이번 달로 하면 월초에는 읽을 것이 거의 없어 느려짐이 안 보인다."""
    month = today.replace(day=1) - timedelta(days=1)
    return {
        "홈 · 달력": f"/reports/calendar?year={month.year}&month={month.month}",
        "홈 · 하루 기록": f"/reports/daily?date={today - timedelta(days=3)}",
        "홈 · 친구 현황": "/friends",
        "홈 · 다음 운동 추천": "/recommendations/next-session",
        "활동 · 주간 세션": "/reports/weekly-summary",
        "활동 · 강도 추이": "/patterns/intensity-trend",
        "리포트 · 세션": "/reports/session/5",
        "리포트 · 피드백 요약": "/sessions/5/feedback-summary",
        "모임 · 내 모임": "/groups/mine",
        "모임 · 피드": "/groups/1/feed?size=20",
        "모임 · 회원 현황": "/groups/1/members/status",
    }


def save_bodies(sid: int) -> tuple[list, object]:
    if str(ROOT / "ai-server") not in sys.path:
        sys.path.insert(0, str(ROOT / "ai-server"))
    import exercise_pb2 as pb   # protobuf 가 있어야 한다 — 저장을 잴 때만 쓴다
    joints = json.dumps([{"index": i, "x": 0.5, "y": round(i / 33, 4), "z": 0.0, "visibility": 0.99} for i in range(33)])
    batches = [pb.PoseDataBatchRequest(session_id=sid, pose_data=[
        pb.PoseDataRequest(timestamp_sec=rep * 3 + f / 15, joint_coordinates=joints, sync_rate=80, rep_number=rep,
                           smoothed_knee_angle=90 + f, torso_tilt_deg=20) for f in range(FRAMES)])
        for rep in range(1, REPS + 1)]
    done = pb.SessionCompleteRequest(session_id=sid, total_reps=REPS, avg_sync_rate=80, max_sync_rate=85, min_sync_rate=70)
    return batches, done


SAVE = ("운동 저장 · 반복 좌표", "운동 저장 · 완료")


def open_sessions(side: str, first_saver: int, n: int) -> list[int]:
    """진행 중 세션을 n 개 만든다. 미리 만들어 두면 타임아웃 스케줄러가 먼저 정리할 수 있어 쓰기 직전에 만든다."""
    top = int(mysql(side, "SELECT MAX(id) FROM exercise_sessions;")[0][0])
    now = datetime.now().replace(microsecond=0)
    mysql(side, insert("exercise_sessions", "id,member_id,exercise_id,start_time,target_reps_per_set,target_sets,status", [
        (top + i + 1, first_saver + i, 1, str(now), 10, 3, "IN_PROGRESS") for i in range(n)]))
    return [top + i + 1 for i in range(n)]


def save(api: Api, sids: list[int]) -> tuple[list[float], list[float]]:
    batch_ms, done_ms = [], []
    for sid in sids:
        batches, done = save_bodies(sid)
        batch_ms += [api.rpc("SavePoseDataBatch", b) for b in batches]
        done_ms.append(api.rpc("CompleteAnalysis", done))
    return batch_ms, done_ms


def measure(apis: dict[str, Api], heavy_id: int, today: date) -> dict:
    result: dict = {}
    for name, path in reads(heavy_id, today).items():
        sides = [s for s in SIDES if has(apis[s], lambda: [apis[s].call("GET", path) for _ in range(WARMUP)])]
        row = result[name] = {s: {"ms": []} for s in sides}
        for r in range(ROUNDS):
            for s in (sides if r % 2 == 0 else sides[::-1]):   # 늘 같은 쪽이 먼저면 그쪽만 손해를 본다
                row[s]["ms"] += [apis[s].call("GET", path)[0] for _ in range(PER_ROUND)]
        for s in sides:
            mysql(s, RESET)
            for _ in range(COUNTED):
                apis[s].call("GET", path)
            row[s]["sql"] = per_request(mysql(s, DIGESTS), COUNTED)

    first_saver = heavy_id + 1 + CREW + OTHERS
    sides = [s for s in SIDES if has(apis[s], lambda: save(apis[s], open_sessions(s, first_saver, WARMUP)))]
    rows = {name: {s: {"ms": []} for s in sides} for name in SAVE}
    for r in range(ROUNDS):
        for s in (sides if r % 2 == 0 else sides[::-1]):
            got = save(apis[s], open_sessions(s, first_saver, PER_ROUND))
            for name, ms_list in zip(SAVE, got):
                rows[name][s]["ms"] += ms_list
    for s in sides:   # 둘을 나눠 세려고 좌표를 전부 보낸 뒤 완료를 보낸다
        bodies = [save_bodies(sid) for sid in open_sessions(s, first_saver, COUNTED)]
        mysql(s, RESET)
        for batches, _ in bodies:
            for b in batches:
                apis[s].rpc("SavePoseDataBatch", b)
        rows[SAVE[0]][s]["sql"] = per_request(mysql(s, DIGESTS), COUNTED * REPS)
        mysql(s, RESET)
        for _, done in bodies:
            apis[s].rpc("CompleteAnalysis", done)
        rows[SAVE[1]][s]["sql"] = per_request(mysql(s, DIGESTS), COUNTED)
    result.update(rows)
    if not any("base" in row for row in result.values()):
        raise SystemExit("이전 커밋에서 잰 API 가 하나도 없다 — 비교가 아니다")
    return result


# ── 판정 ─────────────────────────────────────────────────────────────────

def summary(side: dict) -> tuple[int, float, float]:
    sql = side["sql"].values()
    return round(sum(c for c, _ in sql)), round(sum(r for _, r in sql), 1), round(statistics.median(side["ms"]), 2)


def by_shape(side: dict) -> dict[str, tuple[float, float]]:
    """조회 문장에서 열 목록을 뗀다. 표에 열이 하나 늘면 같은 조회가 새 문장으로 보이고, 이슈에서는 열만 보이다 잘린다."""
    out: dict[str, tuple[float, float]] = {}
    for text, (count, rows) in side["sql"].items():
        at = text.find(" FROM ")
        shape = "SELECT …" + text[at:] if text.startswith("SELECT") and at > 0 else text
        c, r = out.get(shape, (0, 0))
        out[shape] = (c + count, r + rows)
    return out


def worse_statements(row: dict) -> list[str]:
    """head 에서 횟수나 읽은 행이 늘어난 문장. 값이 지워진 형태(digest)라 공개 이슈에 실어도 된다."""
    base = by_shape(row["base"])
    up = []
    for text, (c, r) in by_shape(row["head"]).items():
        bc, br = base.get(text, (0, 0))
        if c - bc >= 0.5 or r - br >= ROWS_MIN:
            up.append((c - bc, r - br, f"{bc:g} → {c:g}번, {br:g} → {r:g}행: `{text.replace('`', '')[:300]}`"))
    return [line for *_, line in sorted(up, reverse=True)[:3]]


def judge(row: dict) -> list[str]:
    (bq, br, bt), (hq, hr, ht) = summary(row["base"]), summary(row["head"])
    why = []
    if hq > bq:
        why.append("쿼리 수")
    if hr >= br * ROWS_RATIO and hr - br >= ROWS_MIN:
        why.append("읽은 행")
    if ht >= bt * TIME_RATIO and ht - bt >= TIME_MIN_MS:
        why.append("시간")
    return why


def report(result: dict, commits: list[str], base: str, head: str) -> tuple[str, list[str]]:
    lines = [f"`{base[:8]}` → `{head[:8]}` (이전 → 지금). 시간은 이 러너에서 번갈아 잰 중앙값이라 **비율만** 본다.", "",
             "| API | 쿼리 수 | 읽은 행 | 시간(ms) | 판정 |", "|---|---:|---:|---:|---|"]
    bad, detail = [], []
    for name, row in result.items():
        if "base" not in row:
            hq, hr, ht = summary(row["head"])
            lines.append(f"| {name} | {hq} | {hr:g} | {ht} | ⚪ 비교 안 함(이전 커밋에서 안 됨) |")
            continue
        (bq, br, bt), (hq, hr, ht) = summary(row["base"]), summary(row["head"])
        why = judge(row)
        if why:
            bad.append(name)
            detail += [f"- **{name}**: {', '.join(why)}", *(f"  - {t}" for t in worse_statements(row))]
        ratio = ht / bt if bt else 0
        lines.append(f"| {name} | {bq} → {hq} | {br:g} → {hr:g} | {bt} → {ht} ({ratio:.2f}배) | {'🔴 ' + ', '.join(why) if why else '✅'} |")
    if bad:
        lines += ["", "### 나빠진 것", *detail]
    lines += ["", "### 그 사이 백엔드 커밋", *(f"- {c}" for c in commits[:50])] if commits else ["", "그 사이 백엔드 커밋은 없다."]
    if len(commits) > 50:
        lines.append(f"- … 외 {len(commits) - 50}개")
    lines += ["", "일부러 늘린 것이면 이 워크플로를 «accept» 로 한 번 돌려 지금을 새 기준으로 삼는다.", ""]
    return "\n".join(lines), bad


def commits_between(base: str, head: str) -> list[str]:
    p = subprocess.run(["git", "log", "--no-merges", "--format=%h %s", f"{base}..{head}", "--", "backend", "proto"],
                       cwd=ROOT, capture_output=True, check=True)
    return p.stdout.decode().splitlines()


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("measure")
    m.add_argument("--out", required=True)
    m.add_argument("--base-port", type=int, default=8081)
    m.add_argument("--head-port", type=int, default=8082)
    c = sub.add_parser("compare")
    c.add_argument("result")
    c.add_argument("--report", required=True)
    c.add_argument("--base", required=True)
    c.add_argument("--head", required=True)
    args = ap.parse_args()

    if args.cmd == "compare":
        result = json.loads(Path(args.result).read_text(encoding="utf-8"))
        text, bad = report(result, commits_between(args.base, args.head), args.base, args.head)
        Path(args.report).write_text(text, encoding="utf-8")
        print(text)
        return 1 if bad else 0

    today = date.today()
    apis = {"base": Api("base", args.base_port), "head": Api("head", args.head_port)}
    ids = set()
    for s, api in apis.items():
        heavy_id = signup(api)
        ids.add(heavy_id)
        mysql(s, seed_sql(heavy_id, today))
        api.login()
    if len(ids) != 1:
        raise SystemExit(f"두 DB 의 회원 번호가 다르다: {ids}")
    t0 = time.monotonic()
    result = measure(apis, ids.pop(), today)
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(f"재는 데 {time.monotonic() - t0:.0f}초")
    return 0


if __name__ == "__main__":
    sys.exit(main())
