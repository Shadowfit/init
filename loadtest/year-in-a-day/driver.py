"""1년치 운영을 압축해 돌린다 (#1548).

시각을 미는 것도, 회원인 척 API 를 부르는 것도, AI 서버인 척 결과를 보내는 것도 이 프로그램 하나다.
이 프로그램 자신은 진짜 시계로 돈다 — 가짜 «지금» 은 진짜 시각 + offset 으로 계산한다.

  python driver.py 2027-03-01 2028-03-31

결과는 /out 에 남는다: log.txt, mismatch.jsonl(틀린 값), monthly.jsonl(달마다 센 값), jobs.jsonl, latency.jsonl
"""
import json
import os
import random
import statistics
import sys
import time
import traceback
from collections import Counter, defaultdict
from concurrent import futures
from datetime import date, datetime, timedelta, timezone

import grpc
import pymysql
import requests

sys.path.insert(0, "/proto")
import exercise_pb2 as pb  # noqa: E402
import exercise_pb2_grpc as pbg  # noqa: E402

KST = timezone(timedelta(hours=9))
API = "http://backend:8080"
TOKEN = (("authorization", "Bearer year-local-only-internal-token-000000"),)
OUT = os.environ.get("OUT", "/out")
CLOCK = "/clock/offset"
TICK = 0.3  # 시각을 한 번 민 뒤 예약 작업이 깨어날 때까지 기다리는 진짜 시간(초). 발행기 주기 200ms 보다 길게
rnd = random.Random(1548)
pool = futures.ThreadPoolExecutor(12)


# ── 시각 ───────────────────────────────────────────────────────────────
class Clock:
    def __init__(self):
        self.offset = int(open(CLOCK).read())

    def now(self):
        return datetime.fromtimestamp(time.time() + self.offset, KST).replace(tzinfo=None)

    def push(self, seconds):
        """앞으로만 민다. 임시 파일을 만들어 바꿔치기한다 — 덮어쓰면 빈 파일을 읽은 쪽의 시각이 순간 진짜로 돌아간다."""
        assert seconds >= 0
        settle()
        self.offset += int(seconds)
        tmp = CLOCK + ".tmp"
        with open(tmp, "w") as f:
            f.write(f"+{self.offset}\n")
        os.chmod(tmp, 0o666)
        os.replace(tmp, CLOCK)
        time.sleep(TICK)

    def goto(self, target, step=7200):
        while True:
            left = (target - self.now()).total_seconds()
            if left <= 1:
                return
            self.push(min(step, left))


clock = Clock()


def log(msg):
    line = f"{clock.now():%Y-%m-%d %H:%M:%S} | {msg}"
    print(line, flush=True)
    with open(f"{OUT}/log.txt", "a", encoding="utf-8") as f:
        f.write(line + "\n")


def record(name, **row):
    with open(f"{OUT}/{name}.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")


bad = Counter()


def mismatch(rule, **detail):
    bad[rule] += 1
    record("mismatch", at=clock.now(), rule=rule, **detail)
    if bad[rule] <= 5:
        log(f"!! {rule} {json.dumps(detail, ensure_ascii=False, default=str)[:400]}")


# ── DB (검산용 읽기 전용) ───────────────────────────────────────────────
def q(sql, *args):
    conn = pymysql.connect(host="mysql", user="root", password="year-local-only", database="shadowfit", autocommit=True)
    try:
        with conn.cursor() as c:
            c.execute(sql, args)
            return c.fetchall()
    finally:
        conn.close()


waiting_start, busy, seen_start = set(), set(), set()  # 아직 오가는 중인 세션


def settle(limit=8):
    """오가는 요청과 도는 중인 정기 작업이 끝날 때까지 기다린다. 통신 중에 시각을 밀면 그 요청이 «시간 초과» 로 죽는다 — 운영에는 없는 일이다."""
    t = time.time()
    while time.time() - t < limit:
        if not waiting_start and not busy:
            due = q("SELECT COUNT(*) FROM outbox_events WHERE status='PROCESSING' "
                    "OR (status='PENDING' AND event_type='STOP_ANALYSIS' AND (next_retry_at IS NULL OR next_retry_at<=%s))", clock.now())[0][0]
            running = q("SELECT COUNT(*) FROM job_runs WHERE status='RUNNING'")[0][0]
            if due == 0 and running == 0:
                return
        time.sleep(0.05)
    mismatch("settle_timeout", waiting_start=sorted(waiting_start), busy=sorted(busy))
    waiting_start.clear()
    busy.clear()


# ── AI 서버 흉내 ────────────────────────────────────────────────────────
channel = grpc.insecure_channel("backend:6565")
spring = pbg.ExerciseServiceStub(channel)
plan = {}  # session_id -> (회차 수, 싱크로율)


class FakeAi(pbg.ExerciseServiceServicer):
    def StartAnalysis(self, req, ctx):
        seen_start.add(req.session_id)
        waiting_start.discard(req.session_id)
        return pb.AnalyzeResponse(success=True, session_id=req.session_id, exercise_id=req.exercise_id)

    def StopAnalysis(self, req, ctx):
        busy.add(req.session_id)
        pool_ai.submit(complete, req.session_id)
        return pb.StopResponse(success=True, message="ok", session_id=req.session_id)


pool_ai = futures.ThreadPoolExecutor(8)


def complete(sid):
    reps, sync = plan.get(sid, (0, 0.0))
    try:
        spring.CompleteAnalysis(pb.SessionCompleteRequest(
            session_id=sid, total_reps=reps, avg_sync_rate=sync, max_sync_rate=sync, min_sync_rate=sync,
            measurement_status=pb.MEASUREMENT_OK if reps else pb.MEASUREMENT_NO_POSE,
            analysis_source=pb.ANALYSIS_SOURCE_DEVICE, pose_model="blazepose_full", judgement_rule="r1-80-60",
        ), metadata=TOKEN, timeout=15)
    except grpc.RpcError as e:
        mismatch("complete_rpc", session=sid, error=str(e.code()), detail=e.details())
    finally:
        busy.discard(sid)


JOINTS = json.dumps([{"index": i, "x": 0.5, "y": round(i / 33, 3), "z": 0.0, "visibility": 0.99} for i in range(33)])


def send_reps(sid, first, last, sync):
    for rep in range(first, last + 1):
        frames = [pb.PoseDataRequest(timestamp_sec=rep * 4 + k * 0.5, joint_coordinates=JOINTS, sync_rate=sync,
                                     rep_number=rep, smoothed_knee_angle=90 + k, torso_tilt_deg=10) for k in range(5)]
        spring.SavePoseDataBatch(pb.PoseDataBatchRequest(session_id=sid, pose_data=frames), metadata=TOKEN, timeout=15)


# ── 회원 ───────────────────────────────────────────────────────────────
class Member:
    def __init__(self, no, habit):
        self.no, self.habit = no, habit
        self.email = f"year{no}@example.com"
        self.http = requests.Session()
        self.http.headers["Connection"] = "close"  # 연결을 아껴 쓰면 시각을 민 순간 서버가 «오래 놀았다» 며 끊는다
        self.access_at = self.refresh_at = None
        self.id = None
        self.gone = False

    def signup(self):
        r = self.http.post(f"{API}/member/signup", json=dict(
            username=f"year{self.no:03d}", email=self.email, password="year-local-only", sex="MALE",
            birthDate="1995-05-05"), timeout=30)
        r.raise_for_status()
        self.login()
        self.id = q("SELECT id FROM users WHERE email=%s", self.email)[0][0]
        r = self.call("PATCH", f"/member/onboarding/{self.email}", json=dict(weight=70.0, height=175.0))
        for kind, target in (("WEEKLY_SESSIONS", 3), ("WEEKLY_MINUTES", 30)):
            self.call("POST", "/goals", json=dict(goalType=kind, targetValue=target))
        return self

    def _tokens(self, r):
        body = r.json()
        self.access, self.refresh = body["accessToken"], body["refreshToken"]
        self.access_at = self.refresh_at = clock.now()

    def login(self):
        r = self.http.post(f"{API}/member/login", json=dict(email=self.email, password="year-local-only"), timeout=30)
        r.raise_for_status()
        self._tokens(r)

    def fresh(self):
        """앱처럼: 30분이 지났으면 재발급, 7일이 지나 거절되면 다시 로그인. 기한과 다르게 답하면 적는다."""
        if clock.now() - self.access_at < timedelta(minutes=25):
            return
        age = clock.now() - self.refresh_at
        r = self.http.post(f"{API}/member/reissue", json=dict(refreshToken=self.refresh), timeout=30)
        margin = timedelta(minutes=5)
        if r.status_code == 200:
            if age > timedelta(days=7) + margin:
                mismatch("refresh_lives_too_long", member=self.no, age=str(age))
            self._tokens(r)
        else:
            if age < timedelta(days=7) - margin:
                mismatch("refresh_dies_early", member=self.no, age=str(age), status=r.status_code, body=r.text[:200])
            self.login()

    def call(self, method, path, **kw):
        self.fresh()
        r = self.http.request(method, API + path, headers={"Authorization": f"Bearer {self.access}"}, timeout=60, **kw)
        if r.status_code >= 400:
            mismatch("http_error", member=self.no, call=f"{method} {path}", status=r.status_code, body=r.text[:300])
            return None
        return r.json() if r.content else {}

    def works_out(self, d, slot):
        r = random.Random(f"{self.no}/{d}/{slot}")
        if self.habit == "daily":  # 하루도 안 빠진다 — 연속 기록이 1년 내내 이어져야 한다
            return slot == "evening"
        if self.habit == "weekday":
            return slot == "morning" and d.weekday() < 5
        if self.habit == "weekend":
            return slot == "morning" and d.weekday() >= 5
        if self.habit == "rare":  # 9일에 한 번 — 재발급 토큰이 늘 만료돼 있다
            return slot == "evening" and d.toordinal() % 9 == self.no % 9
        return r.random() < 0.3


members = []
ledger = {}  # session_id -> dict(member, day, reps, kind)


def workout(people, minutes, kind="normal", step1=False):
    """여러 회원이 동시에 운동한다. kind: normal / noend(종료를 안 누름) / empty(사람이 안 잡힘)"""
    people = [m for m in people if not m.gone]
    if not people:
        return []

    def start(m):
        r = m.call("POST", "/exercises/sessions", json=dict(
            exerciseId=1, inputSource="DEVICE", targetRepsPerSet=5, targetSets=2))
        if not r:
            return None
        sid = r["sessionId"]
        reps = 0 if kind == "empty" else rnd.randint(4, 12)
        sync = round(rnd.uniform(55, 98), 1)
        plan[sid] = (reps, sync)
        waiting_start.add(sid)
        if sid in seen_start:
            waiting_start.discard(sid)
        ledger[sid] = dict(member=m, start=datetime.fromisoformat(r["startTime"]), reps=reps, kind=kind)
        send_reps(sid, 1, reps, sync)
        return m, sid

    started = [x for x in pool.map(start, people) if x]
    for _ in range(minutes if step1 else 1):  # 좌표가 10분 끊기면 시간 초과로 정리되므로 한 번에 10분 미만으로 민다
        clock.push(60 if step1 else minutes * 60)
    if kind == "noend":
        return started
    list(pool.map(lambda x: x[0].call("PATCH", f"/sessions/{x[1]}/end", json={}), started))
    wait_done([sid for _, sid in started])
    return started


def wait_done(sids, limit=20):
    if not sids:
        return
    marks = ",".join(["%s"] * len(sids))
    t = time.time()
    while time.time() - t < limit:
        if q(f"SELECT COUNT(*) FROM exercise_sessions WHERE status='IN_PROGRESS' AND id IN ({marks})", *sids)[0][0] == 0:
            return
        time.sleep(0.1)
    mismatch("completion_slow", sessions=sids, rows=q(
        f"SELECT id,status,end_time FROM exercise_sessions WHERE status='IN_PROGRESS' AND id IN ({marks})", *sids))


# ── 검산: 원본 세션 행에서 파이썬으로 다시 센다 ─────────────────────────
def measured_sessions(m):
    rows = q("SELECT id,start_time,end_time,total_reps,avg_sync_rate,status FROM exercise_sessions WHERE member_id=%s ORDER BY start_time", m.id)
    return rows, [r for r in rows if r[5] == "COMPLETED" and ((r[3] or 0) > 0 or r[4] is not None)]


def mins(r):
    return int((r[2] - r[1]).total_seconds() // 60)


def runs(days):
    out = []
    for d in sorted(days):
        if out and d == out[-1][1] + timedelta(days=1):
            out[-1][1] = d
        else:
            out.append([d, d])
    return out


def check_screens(m, why, months=()):
    """화면 값(API)과 원본에서 다시 센 값을 견준다. months: 더 볼 지난달 [(연, 월)]"""
    if m.gone:
        return
    m.fresh()
    before = clock.now()
    got = {
        "att": timed("attendance", m, "/attendance/mine"),
        "goals": timed("goals", m, "/goals"),
        "week": timed("weekly_summary", m, "/reports/weekly-summary"),
    }
    cals = {(y, mo): timed("calendar", m, f"/reports/calendar?year={y}&month={mo}")
            for y, mo in {(before.year, before.month), *months}}
    if before.date() != clock.now().date() or any(v is None for v in got.values()):
        return
    rows, ok = measured_sessions(m)
    today = before.date()
    days = {r[1].date() for r in ok}
    rr = runs(days)
    cur = next(((e - s).days + 1 for s, e in rr if e in (today, today - timedelta(days=1))), 0)
    cur_start = next((s for s, e in rr if e in (today, today - timedelta(days=1))), None)
    longest = max(((e - s).days + 1 for s, e in rr), default=0)
    monday = today - timedelta(days=today.weekday())

    def same(name, expect, actual, **more):
        if expect != actual:
            mismatch(name, why=why, member=m.no, expect=expect, actual=actual, **more)

    att = got["att"]
    same("streak", [cur, str(cur_start) if cur_start else None], [att["currentStreak"], att["currentStreakStart"]])
    same("longest_streak", longest, att["longestStreak"])
    same("attended_today", today in days, att["attendedToday"])
    same("week_flags", [(str(monday + timedelta(days=i)), monday + timedelta(days=i) in days) for i in range(7)],
         [(d["date"], d["attended"]) for d in att["thisWeek"]])

    since = before - timedelta(days=7)
    if all(abs((r[1] - since).total_seconds()) > 5 for r in ok):  # 경계 몇 초 안의 세션은 어느 쪽이어도 맞다
        win = [r for r in ok if r[1] >= since]
        goals = {g["goalType"]: g["currentValue"] for g in got["goals"]}
        same("goal_sessions", len(win), goals.get("WEEKLY_SESSIONS"))
        same("goal_minutes", sum(mins(r) for r in win), goals.get("WEEKLY_MINUTES"))

    week = [r for r in ok if monday <= r[1].date() < monday + timedelta(days=7)]
    prev = [r for r in ok if monday - timedelta(days=7) <= r[1].date() < monday]
    w = got["week"]
    same("week_workouts", len(week), w["totalWorkouts"])
    same("week_minutes", sum(mins(r) for r in week), w["totalMinutes"])
    for name, part, key in (("summary_this_week", week, "thisWeek"), ("summary_last_week", prev, "lastWeek")):
        s = w["summary"][key]
        same(name, [len(part), sum(r[3] for r in part), len({r[1].date() for r in part})],
             [s["sessions"], s["totalReps"], s["activeDays"]])

    for (y, mo), cal in cals.items():
        if cal is None:
            continue
        mine = [r for r in rows if (r[1].year, r[1].month) == (y, mo)]
        same("calendar_days", len({r[1].date() for r in ok if (r[1].year, r[1].month) == (y, mo)}),
             cal["monthlyExerciseDays"], month=f"{y}-{mo:02d}")
        same("calendar_records", sorted({str(r[1].date()) for r in mine}), sorted(d["date"] for d in cal["records"]),
             month=f"{y}-{mo:02d}")
        syncs = [float(r[4]) for r in mine if r[4] is not None]
        same("calendar_sync", int(sum(syncs) / len(syncs) + 1e-9) if syncs else 0, cal["totalAvgSyncRate"], month=f"{y}-{mo:02d}")
        same("calendar_streak", cur, cal["consecutiveDays"], month=f"{y}-{mo:02d}")


lat = defaultdict(list)


def timed(name, m, path):
    t = time.perf_counter()
    r = m.call("GET", path)
    lat[name].append((time.perf_counter() - t) * 1000)
    return r


# ── 달마다 전체 대조 ────────────────────────────────────────────────────
def close_month(y, mo):
    now = clock.now()
    first = date(y, mo, 1)
    nxt = (first + timedelta(days=32)).replace(day=1)
    live = [m for m in members if not m.gone]
    lat.clear()
    list(pool.map(lambda m: check_screens(m, f"{y}-{mo:02d} 마감", [(y, mo)]), live))

    # 1) 내가 시킨 운동과 저장된 세션
    stored = {r[0]: r for r in q("SELECT id,start_time,status,total_reps,completed_without_ai FROM exercise_sessions")}
    counts = Counter()
    for sid, l in ledger.items():
        if l["member"].gone or l["start"].date() >= nxt:
            continue
        row = stored.get(sid)
        if row is None:
            mismatch("session_lost", session=sid, start=l["start"])
            continue
        counts[row[2]] += 1
        want = "FAILED" if (l["kind"] == "noend" and l["reps"] == 0) else "COMPLETED"
        if row[2] != want or row[3] != l["reps"] or row[1] != l["start"]:
            mismatch("session_differs", session=sid, kind=l["kind"], expect=[want, l["reps"], l["start"]], actual=row)

    # 2) 일지 합계 = 세션에서 다시 센 합
    diff = q("""SELECT COALESCE(a.member_id,b.member_id), COALESCE(a.d,b.d), a.m, b.m FROM
        (SELECT member_id, log_date d, total_exercise_time m, total_calories c FROM daily_logs) a
        RIGHT JOIN (SELECT member_id, DATE(start_time) d, SUM(TIMESTAMPDIFF(MINUTE,start_time,end_time)) m, SUM(calories_burned) c
              FROM exercise_sessions WHERE status='COMPLETED' AND (total_reps>0 OR avg_sync_rate IS NOT NULL) GROUP BY 1,2) b
        ON a.member_id=b.member_id AND a.d=b.d WHERE a.m IS NULL OR a.m<>b.m OR a.c<>b.c""")
    for r in diff:
        mismatch("daily_log", member_id=r[0], day=r[1], stored=r[2], recount=r[3])

    # 3) 좌표: 이번 달 + 지난달만 남고, 남은 달은 회차 수만큼 있다
    cur = now.date().replace(day=1)
    keep = (cur - timedelta(days=1)).replace(day=1)
    parts = {r[0]: r[1] for r in q("SELECT partition_name, partition_description FROM information_schema.partitions "
                                   "WHERE table_schema='shadowfit' AND table_name='pose_data'")}
    want_parts, c = {"pfuture"}, keep
    for _ in range(4):
        want_parts.add(f"p{c:%Y_%m}")
        end = (c + timedelta(days=32)).replace(day=1)
        bound = int(datetime(end.year, end.month, 1, tzinfo=KST).timestamp())
        if parts.get(f"p{c:%Y_%m}") not in (None, str(bound)):
            mismatch("partition_bound", partition=f"p{c:%Y_%m}", expect=bound, actual=parts[f"p{c:%Y_%m}"])
        c = end
    if set(parts) != want_parts:
        mismatch("partitions", expect=sorted(want_parts), actual=sorted(parts))
    old = q("SELECT COUNT(*) FROM pose_data WHERE created_at < %s", keep)[0][0]
    fut = q("SELECT COUNT(*) FROM pose_data PARTITION (pfuture)")[0][0]
    if old or fut:
        mismatch("pose_leftover", older_than_keep=old, in_pfuture=fut)
    have = dict(q("SELECT session_id, COUNT(*) FROM pose_data GROUP BY 1"))
    for sid, l in ledger.items():
        want = 0 if l["member"].gone or l["start"].date() < keep else l["reps"]
        if have.get(sid, 0) != want:
            mismatch("pose_rows", session=sid, start=l["start"], expect=want, actual=have.get(sid, 0), gone=l["member"].gone)

    # 4) 리포트는 좌표가 지워진 뒤에도 남는다
    lost = q("SELECT COUNT(*) FROM exercise_sessions s LEFT JOIN session_reports r ON r.session_id=s.id "
             "WHERE s.status='COMPLETED' AND s.total_reps>0 AND r.id IS NULL")[0][0]
    nopose = q("SELECT COUNT(*) FROM session_reports r LEFT JOIN session_report_poses p ON p.report_id=r.id "
               "WHERE p.report_id IS NULL AND JSON_VALUE(r.detailed_analysis,'$.worstSection.poseDataId') IS NOT NULL")[0][0]
    if lost or nopose:
        mismatch("report_missing", reports=lost, kept_poses=nopose)
    for m in live[:6]:  # 가장 오래된 기록을 연다
        row = q("SELECT MIN(id) FROM exercise_sessions WHERE member_id=%s AND status='COMPLETED' AND total_reps>0", m.id)[0][0]
        if row:
            timed("old_report", m, f"/reports/session/{row}")

    # 5) 정기 작업: 날마다 정확히 한 번 성공
    jobs = q("SELECT job_name, target_date, status, COUNT(*), MAX(TIMESTAMPDIFF(MICROSECOND,started_at,finished_at))/1000, SUM(affected_count) "
             "FROM job_runs WHERE target_date>=%s AND target_date<%s GROUP BY 1,2,3", first, nxt)
    ok = {(r[0], r[1]): r[3] for r in jobs if r[2] == "SUCCESS"}
    names = {r[0] for r in jobs}
    d = max(first, start_day + timedelta(days=1))
    while d < nxt:
        for n in names:
            if ok.get((n, d), 0) != 1:
                mismatch("job_count", job=n, day=d, success=ok.get((n, d), 0))
        d += timedelta(days=1)
    for r in jobs:
        if r[2] != "SUCCESS":
            mismatch("job_not_success", job=r[0], day=r[1], status=r[2], n=r[3])
        elif r[0] in ("dataRuleMonitor", "derivedValueMonitor", "poseDataOrphanMonitor") and r[5]:
            mismatch("monitor_alarm", job=r[0], day=r[1], affected=int(r[5]))
    for n in sorted(names):
        ms = [float(r[4]) for r in jobs if r[0] == n and r[4] is not None]
        record("jobs", month=f"{y}-{mo:02d}", job=n, days=len(ms), median_ms=round(statistics.median(ms), 1), max_ms=round(max(ms), 1),
               affected=int(sum(r[5] or 0 for r in jobs if r[0] == n)))

    # 6) outbox 보존
    late = q("SELECT status, COUNT(*), MIN(created_at) FROM outbox_events WHERE (status='SENT' AND created_at<%s) "
             "OR (status IN ('PENDING','PROCESSING') AND created_at<%s) GROUP BY 1",
             now - timedelta(days=7, hours=2), now - timedelta(hours=2))
    for r in late:
        mismatch("outbox_old", status=r[0], n=r[1], oldest=r[2])

    sizes = {t[0]: q(f"SELECT COUNT(*) FROM `{t[0]}`")[0][0] for t in
             q("SELECT table_name FROM information_schema.tables WHERE table_schema='shadowfit' AND table_type='BASE TABLE'")}
    record("monthly", month=f"{y}-{mo:02d}", closed_at=now, members=len(live), sessions=dict(counts), bad=dict(bad),
           tables={k: v for k, v in sorted(sizes.items()) if v})
    for k, v in lat.items():
        record("latency", month=f"{y}-{mo:02d}", api=k, n=len(v), median_ms=round(statistics.median(v), 1),
               p95_ms=round(sorted(v)[int(len(v) * 0.95)], 1))
    log(f"== {y}-{mo:02d} 마감: 회원 {len(live)} 세션 {dict(counts)} 불일치 누계 {dict(bad)}")


# ── 하루 ────────────────────────────────────────────────────────────────
def is_slow(d):
    """d 에서 다음 날로 넘어가는 자정을 천천히 돌릴까 — 달·해·2월 끝, 그리고 달마다 첫 월요일 앞의 일요일"""
    n = d + timedelta(days=1)
    return n.day == 1 or (d.month, d.day) in ((2, 27), (2, 28), (12, 30)) or n.day == 2 or (d.weekday() == 6 and d.day <= 7)


JOB_TIMES = ["03:31", "04:01", "04:31", "04:36", "04:41", "04:46", "04:51", "04:56", "05:06", "05:20"]


def at(d, hm):
    return datetime.combine(d, datetime.strptime(hm, "%H:%M").time())


def one_day(d, no):
    """d 05:20 쯤에 시작해 다음 날 05:20 에 끝난다."""
    live = [m for m in members if not m.gone]
    clock.goto(at(d, "07:00"))
    workout([m for m in live if m.works_out(d, "morning")], 5)
    if d.weekday() == 0:  # 월요일 아침, 지난주 리포트
        for m in live[:6]:
            timed("weekly_report", m, "/reports/weekly-report")
    if d.weekday() == 1:
        for m in live[:6]:
            r = timed("weekly_report", m, "/reports/weekly-report")
            if r and r.get("aiSummarySource") == "PENDING":
                mismatch("weekly_report_pending", member=m.no, day=d)
    clock.goto(at(d, "13:00"))
    if no % 5 == 0:
        workout([rnd.choice([m for m in live if m.habit == "random"])], 3, "empty")
    if no % 4 == 0:
        workout([rnd.choice([m for m in live if m.habit == "random"])], 2, "noend")
    clock.goto(at(d, "19:00"))
    slow = is_slow(d)
    evening = [m for m in live if m.works_out(d, "evening")]
    # 천천히 넘기는 날에는 저녁 회원 절반이 자정을 걸쳐 운동한다
    cross = evening[::2] if slow else []
    workout([m for m in evening if m not in cross], rnd.choice([3, 5, 8]))

    nxt = d + timedelta(days=1)
    if slow:
        watch = (cross + [m for m in live if m not in cross])[:12]
        clock.goto(at(d, "23:55"))
        list(pool.map(lambda m: check_screens(m, f"{d} 자정 5분 전"), watch))
        workout(cross, 9, step1=True)  # 23:55 -> 00:04
        list(pool.map(lambda m: check_screens(m, f"{nxt} 자정 직후", [(d.year, d.month)]), watch))
        clock.goto(at(nxt, "00:10"), step=60)
    for hm in JOB_TIMES:
        clock.goto(at(nxt, hm), step=120 if slow and hm > "03:31" else 7200)
    time.sleep(0.5)
    return nxt


HABITS = ["daily", "daily", "daily", "daily", "weekday", "weekday", "weekday", "weekend", "weekend", "rare", "rare", "rare"] + ["random"] * 12


def join(habit):
    m = Member(len(members) + 1, habit)
    members.append(m)
    return m


def main():
    global start_day
    start_day, end_day = date.fromisoformat(sys.argv[1]), date.fromisoformat(sys.argv[2])
    os.makedirs(OUT, exist_ok=True)
    server = grpc.server(futures.ThreadPoolExecutor(8))
    pbg.add_ExerciseServiceServicer_to_server(FakeAi(), server)
    server.add_insecure_port("0.0.0.0:8585")
    server.start()
    log("시작")
    clock.goto(at(start_day, "06:00"))
    list(pool.map(lambda h: h.signup(), [join(h) for h in HABITS]))
    log(f"회원 {len(members)}명 가입")
    d, no, t0 = start_day, 0, time.time()
    while d <= end_day:
        try:
            if d.day == 10:
                join(rnd.choice(["daily", "random"])).signup()
            if d.day == 15 and d.month % 2 == 0:  # 두 달에 한 명 탈퇴
                m = rnd.choice([m for m in members if not m.gone and m.habit == "random"])
                m.call("DELETE", f"/member/{m.email}")
                m.gone = True
                log(f"회원 {m.no} 탈퇴")
            nxt = one_day(d, no)
        except Exception:
            mismatch("driver_error", day=d, trace=traceback.format_exc()[-1500:])
            nxt = d + timedelta(days=1)
            clock.goto(at(nxt, "05:20"))
        if nxt.month != d.month:
            try:
                close_month(d.year, d.month)
            except Exception:
                mismatch("driver_error", day=d, trace=traceback.format_exc()[-1500:])
        d, no = nxt, no + 1
        if no % 10 == 0:
            log(f"{no}일 지남, 진짜 시간 {(time.time() - t0) / 60:.1f}분, 불일치 {dict(bad)}")
    log(f"끝. 불일치 {dict(bad)}")


if __name__ == "__main__":
    main()
