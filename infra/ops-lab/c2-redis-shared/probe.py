"""rig.sh 가 부른다: probe.py <폴더> <팔>. 단계마다 ① 관리자가 A 에서 분석 지원을 끄고 켠 뒤 B 가 새 값을 쓰나 ② 로그인 실패를 두 서버에 번갈아 보내면 몇 번 통과하나 ③ 캐시를 타는 조회의 시간과 실패를 본다."""
import json, subprocess, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

D, arm = Path(sys.argv[1]), sys.argv[2]
A, B = 8081, 8081 if arm == "one" else 8082
PW, res = "Rig-only-1234", {}


def call(method, port, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", json.dumps(body).encode() if body is not None else None, h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as x:
            return x.status, x.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")
    except Exception as e:
        return 0, repr(e)


login = lambda p, i, pw=PW: call("POST", p, "/member/login", {"email": f"c{i}@lab.invalid", "password": pw})
for i in range(70):
    s = call("POST", A, "/member/signup", {"username": f"member{i}", "email": f"c{i}@lab.invalid", "password": PW, "sex": "MALE", "birthDate": "2000-01-01"})
    assert s[0] in (200, 201), s
subprocess.run(["docker", "exec", "c2-mysql", "mysql", "-uroot", "-prigonly", "shadowfit", "-e", "UPDATE users SET role='ADMIN' WHERE email='c0@lab.invalid'"], check=True, capture_output=True)
tok = [json.loads(login(A, i)[1])["accessToken"] for i in range(50)]  # 50~69 는 로그인 제한 시험에만 쓴다
for i in range(1, 50):
    call("PATCH", A, f"/member/onboarding/c{i}@lab.invalid", {"preferredUrl": "https://www.youtube.com/watch?v=lab"}, tok[i])
free, lim = iter(range(1, 50)), iter(range(50, 70))


def start(port):  # 막힘(분석 지원 꺼짐) / 통과 / 오류
    s, b = call("POST", port, "/exercises/sessions", {"exerciseId": 1}, tok[next(free)])
    return "막힘" if s == 400 and "W007" in b else f"{s} {b[:90]}" if s >= 500 or s in (0, 400) else "통과"


def toggle(on):
    t = time.time()
    s, b = call("PATCH", A, "/admin/exercises/1/analysis-support", {"supported": on}, tok[0])
    return s, round((time.time() - t) * 1000)


def phase(name):
    r = res[name] = {"health": [call("GET", p, "/actuator/health")[0] for p in (9091, 9092) if p == 9091 or B != A]}
    r["데우기"] = [start(A), start(B)]
    r["전환"] = []
    for on in (False, True, False, True):
        t = toggle(on)
        got = start(B)
        r["전환"].append([on, *t, got])
    k = next(lim)
    r["번갈아 8번"] = [login(A if j % 2 == 0 else B, k, "wrong-Pass-1")[0] for j in range(8)]
    k = next(lim)
    with ThreadPoolExecutor(20) as ex:
        r["동시 20번"] = sorted(ex.map(lambda j: login(A if j % 2 == 0 else B, k, "wrong-Pass-1")[0], range(20)))
    k = next(lim)
    [login(A, k, "wrong-Pass-1") for _ in range(2)]
    t = time.time()
    r["두 번 틀린 뒤 B 에서 맞는 비밀번호"] = [login(B, k)[0], round((time.time() - t) * 1000)]
    rows, lock = [], threading.Lock()

    def one(kind, port, i):
        t = time.time()
        s, _ = call("GET", port, "/exercises/1/feedback-templates" if kind == "작은 값" else "/admin/exercises/1/reference", token=tok[0])
        with lock:
            rows.append((name, kind, port, s, round((time.time() - t) * 1000, 2)))

    t0 = time.time()
    with ThreadPoolExecutor(60) as ex:
        for i in range(900):  # 30초, 초당 작은 값 27번·큰 값 3번
            time.sleep(max(0, t0 + i / 30 - time.time()))
            ex.submit(one, "큰 값" if i % 10 == 9 else "작은 값", A if i % 20 < 10 else B, i)
    with open(D / "reads.tsv", "a", encoding="utf-8") as f:
        f.writelines("\t".join(map(str, x)) + "\n" for x in rows)


phase("평소")
if arm in ("redis", "redispause", "naive"):
    r = subprocess.run("for k in $(docker exec c2-redis redis-cli --scan); do echo \"$k $(docker exec c2-redis redis-cli MEMORY USAGE $k)\"; done", shell=True, capture_output=True, text=True).stdout
    (D / "keys.txt").write_text(r)
    dk = lambda c: subprocess.run(["docker", c, "c2-redis"], check=True, capture_output=True)
    dk("pause" if arm == "redispause" else "kill")
    time.sleep(3)
    phase("중단")
    # 안 되는 동안 끈 값이, Redis 가 돌아온 뒤에도 지켜지나 (못 지운 옛 캐시가 살아나는지)
    last = toggle(False)
    dk("unpause" if arm == "redispause" else "start")
    time.sleep(6)
    res["돌아온 직후"] = {"중단 중 끄기": last, "A": start(A), "B": start(B)}
    toggle(True)
    phase("복구 후")
(D / "result.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
