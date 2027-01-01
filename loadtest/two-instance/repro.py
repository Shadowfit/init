"""백엔드 2대에서 서버별 상태가 어긋나는지 본다. docs/decisions/spring-two-instances.md §3.

항목마다 «같은 서버» 대조를 함께 본다. 대조가 실패하면 그 항목은 판정하지 않는다.
실행: 저장소 루트에서, A=localhost:8080 · B=localhost:8081 · AI=localhost:8000 이 뜬 상태.
"""
import asyncio, json, os, subprocess, sys, time
from pathlib import Path

import httpx
import websockets

sys.path.insert(0, "loadtest")
from measure_pose_frames_capacity import drive, load_frames, open_session, wait_assigned  # noqa: E402

A, B, AI = "http://localhost:8080", "http://localhost:8081", "http://localhost:8000"
PW = "Capass0rd!"
RESULT = {}


def sql(q):
    r = subprocess.run(["docker", "exec", "shadowfit-mysql", "sh", "-c",
                        f'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" shadowfit -N -e "{q}"'],
                       capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[-300:])
    return r.stdout.strip()


async def user(http, name):
    email = f"{name}-{int(time.time())}@test.local"
    r = await http.post(f"{A}/member/signup", json={"username": name, "email": email, "password": PW,
                                                     "sex": "MALE", "birthDate": "2000-01-01"})
    r.raise_for_status()
    uid = int(sql(f"SELECT id FROM users WHERE email='{email}'"))
    return {"email": email, "id": uid, **await login(http, email)}


async def login(http, email):
    r = await http.post(f"{A}/member/login", json={"email": email, "password": PW})
    r.raise_for_status()
    t = r.json()["accessToken"]
    return {"token": t, "auth": {"Authorization": f"Bearer {t}"}}


class Sock:
    """그룹 WebSocket 하나. 받은 것을 쌓는다."""

    async def open(self, base, gid, u):
        self.got, self.closed = [], False
        self.ws = await websockets.connect(f"{base.replace('http', 'ws')}/ws/groups/{gid}?token={u['token']}")
        self.task = asyncio.create_task(self._read())
        return self

    async def _read(self):
        try:
            async for m in self.ws:
                self.got.append(json.loads(m))
        except websockets.ConnectionClosed:
            pass
        self.closed = True

    def types(self):
        return [m.get("type") for m in self.got]


def report(key, control_ok, broken, detail):
    RESULT[key] = {"control_ok": control_ok, "reproduced": broken if control_ok else None, "detail": detail}
    print(key, json.dumps(RESULT[key], ensure_ascii=False), flush=True)


async def group_tests(http):
    owner, m1, m2 = await user(http, "owner"), await user(http, "member1"), await user(http, "member2")
    r = await http.post(f"{A}/groups", json={"name": "two-instance"}, headers=owner["auth"])
    r.raise_for_status()
    gid, code = r.json()["id"], r.json()["inviteCode"]

    on_a, on_b = await Sock().open(A, gid, owner), await Sock().open(B, gid, owner)
    await asyncio.sleep(1)
    (await http.post(f"{B}/groups/join", json={"inviteCode": code}, headers=m1["auth"])).raise_for_status()
    await asyncio.sleep(3)
    report("1_group_event", "MEMBER_JOINED" in on_b.types(), "MEMBER_JOINED" not in on_a.types(),
           {"event_on": "B", "socket_B": on_b.types(), "socket_A": on_a.types()})

    on_a.got.clear(); on_b.got.clear()
    r = await http.post(f"{B}/friends/{owner['id']}/nudge", headers=m1["auth"])
    r.raise_for_status()
    await asyncio.sleep(3)
    report("2_nudge", "NOTIFICATION" in on_b.types(), "NOTIFICATION" not in on_a.types(),
           {"sent_via": "B", "socket_B": on_b.types(), "socket_A": on_a.types()})

    stay_a, stay_b = await Sock().open(A, gid, m1), await Sock().open(B, gid, m1)
    await asyncio.sleep(1)
    (await http.delete(f"{B}/groups/{gid}/members/me", headers=m1["auth"])).raise_for_status()
    await asyncio.sleep(3)
    stay_a.got.clear(); on_a.got.clear()
    (await http.post(f"{A}/groups/join", json={"inviteCode": code}, headers=m2["auth"])).raise_for_status()
    await asyncio.sleep(3)
    report("4_leave_disconnect", stay_b.closed, not stay_a.closed and "MEMBER_JOINED" in stay_a.types(),
           {"left_via": "B", "socket_B_closed": stay_b.closed, "socket_A_closed": stay_a.closed,
            "socket_A_received_after_leave": stay_a.types(), "owner_socket_A_received": on_a.types()})


async def trainer_test(http):
    trainer, athlete = await user(http, "trainer"), None
    sql(f"UPDATE users SET role='TRAINER' WHERE id={trainer['id']}")
    trainer.update(await login(http, trainer["email"]))
    athlete = await open_session(http, A, f"tr{int(time.time()) % 100000}")
    uid = int(sql(f"SELECT member_id FROM exercise_sessions WHERE id={athlete['id']}"))
    sql(f"INSERT INTO trainer_assignments(trainer_id,user_id,created_at) VALUES({trainer['id']},{uid},NOW())")
    seen = {"A": [], "B": []}

    async def listen(label, base):
        async with httpx.AsyncClient(timeout=None) as c:
            async with c.stream("GET", f"{base}/coaching/trainer/{uid}/stream", headers=trainer["auth"]) as s:
                async for line in s.aiter_lines():
                    if line.startswith("event:"):
                        seen[label].append(line[6:].strip())

    tasks = [asyncio.create_task(listen("A", A)), asyncio.create_task(listen("B", B))]
    await asyncio.sleep(2)
    frames, loop_sec, aspect = load_frames(Path("frontend/lib/motion/fixtures/squat_normal_01.json"), 15)
    assert await wait_assigned(http, AI, athlete, aspect, frames[0])
    stats = {"lat": [], "errors": 0, "error_samples": [], "reps": 0, "skipped": {}}
    await drive(http, AI, athlete, frames, loop_sec, aspect, 15, 60, stats, 0)
    await asyncio.sleep(5)
    for t in tasks:
        t.cancel()
    # AI 콜백은 A 로만 간다 — A 가 대조다.
    report("3_trainer_stream", "rep" in seen["A"], "rep" not in seen["B"],
           {"reps_from_ai": stats["reps"], "errors": stats["errors"],
            "A_events": seen["A"].count("rep"), "B_events": seen["B"].count("rep")})


async def login_limit_test(http):
    async def attempts(email, bases):
        out = []
        for i in range(10):
            r = await http.post(f"{bases[i % len(bases)]}/member/login", json={"email": email, "password": "wrong-pw"})
            out.append(r.status_code)
            if r.status_code == 429:
                break
        return out

    one = await attempts((await user(http, "limitone"))["email"], [A])
    two = await attempts((await user(http, "limittwo"))["email"], [A, B])
    allowed = lambda xs: len([x for x in xs if x != 429])
    report("5_login_limit", one[-1] == 429, allowed(two) > allowed(one), {"one_server": one, "alternating": two})


async def cache_test(http):
    admin = await user(http, "cacheadmin")
    sql(f"UPDATE users SET role='ADMIN' WHERE id={admin['id']}")
    admin.update(await login(http, admin["email"]))

    async def start(base, name):
        u = await user(http, name)
        r = await http.patch(f"{A}/member/onboarding/{u['email']}", headers=u["auth"],
                             json={"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0,
                                   "weight": 70.0, "preferredUrl": "https://example.com/squat"})
        r.raise_for_status()
        r = await http.post(f"{base}/exercises/sessions", json={"exerciseId": 1, "depthMode": "FULL"}, headers=u["auth"])
        return r.status_code

    warm = [await start(A, "warma"), await start(B, "warmb")]
    r = await http.patch(f"{B}/admin/exercises/1/analysis-support", json={"supported": False}, headers=admin["auth"])
    r.raise_for_status()
    after_b, after_a = await start(B, "afterb"), await start(A, "aftera")
    report("6_local_cache", all(s < 300 for s in warm) and after_b >= 400, after_a < 300,
           {"before": warm, "disabled_via": "B", "start_on_B": after_b, "start_on_A": after_a})
    await http.patch(f"{B}/admin/exercises/1/analysis-support", json={"supported": True}, headers=admin["auth"])


async def main():
    async with httpx.AsyncClient(timeout=30) as http:
        for test in (group_tests, trainer_test, login_limit_test, cache_test):
            await asyncio.sleep(65)  # 서버의 IP당 분당 60회 제한에 앞 항목이 섞이지 않게
            try:
                await test(http)
            except Exception as e:  # 한 항목이 깨져도 나머지는 본다
                RESULT[test.__name__ + "_error"] = repr(e)
                print(test.__name__, "ERROR", repr(e), flush=True)
    Path(os.environ.get("OUT", "result.json")).write_text(json.dumps(RESULT, ensure_ascii=False, indent=2), encoding="utf-8")


asyncio.run(main())
