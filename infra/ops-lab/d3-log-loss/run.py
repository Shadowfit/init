"""CloudWatch 로 가는 길이 막힌 동안 로그를 얼마나 잃나 (#1216). CI 전용.   python3 run.py <drop|refuse> <막는 초>

운영과 같은 드라이버 설정(awslogs, non-blocking, 4MB)으로 로그를 찍는 컨테이너를 여럿 띄우고, iptables 로 길을 막았다가 푼다.
비교: 찍은 줄 / CloudWatch 에 도착한 줄 / 호스트에서 docker logs 로 읽히는 줄. «대조군» 은 막지 않는 주소로 보낸다.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path
HERE = Path(__file__).resolve().parent; MODE, BLOCK = sys.argv[1], int(sys.argv[2]); OPEN, SHUT = 4585, 4586; STAT = Path("/tmp/stat"); STAT.mkdir(exist_ok=True); STAT.chmod(0o777)
IMG = "python:3.12-slim"
def sh(*a, check=True, **k): return subprocess.run(a, text=True, capture_output=True, check=check, **k)
def start(name, rate, buf, port, mode="non-blocking"):
    o = ["--log-driver", "awslogs", "--log-opt", "awslogs-region=ap-northeast-2", "--log-opt", "awslogs-group=lab", "--log-opt", f"awslogs-stream={name}", "--log-opt", f"awslogs-endpoint=http://127.0.0.1:{port}", "--log-opt", f"mode={mode}"]
    if mode == "non-blocking": o += ["--log-opt", f"max-buffer-size={buf}"]
    t = time.time(); r = sh("docker", "run", "-d", "--name", name, *o, "-e", f"RATE={rate}", "-e", f"NAME={name}", "-v", f"{HERE}:/w:ro", "-v", f"{STAT}:/stat", IMG, "python", "/w/writer.py", check=False, timeout=180)
    return r.returncode == 0, time.time() - t, r.stderr.strip()[-200:]
rule = ["OUTPUT", "-o", "lo", "-p", "tcp", "--dport", str(SHUT), "-j"] + (["DROP"] if MODE == "drop" else ["REJECT", "--reject-with", "tcp-reset"])
for p in (OPEN, SHUT): subprocess.Popen([sys.executable, str(HERE / "fake_cloudwatch.py"), str(p)])
time.sleep(1); sh("docker", "pull", "-q", IMG)
CASES = [("control-500", 500, "4m", OPEN), ("r10", 10, "4m", SHUT), ("r500", 500, "4m", SHUT), ("r5000", 5000, "4m", SHUT), ("r5000-64m", 5000, "64m", SHUT)]
for c in CASES: ok, _, e = start(*c); assert ok, e
time.sleep(20); since = time.strftime("%Y-%m-%d %H:%M:%S")
sh("sudo", "iptables", "-I", *rule); t0 = time.time()
late = start("late-start", 10, "4m", SHUT); print(f"막힌 동안 새 컨테이너 띄우기: {'뜸' if late[0] else '실패 ' + late[2]} ({late[1]:.0f}초)", flush=True)
time.sleep(max(0, BLOCK - (time.time() - t0))); t1 = time.time()
sh("sudo", "iptables", "-D", *rule); time.sleep(90)
names = [c[0] for c in CASES] + ["late-start"] * late[0]
for n in names: sh("docker", "stop", "-t", "20", n, check=False)
time.sleep(10)
print(f"\n### {'답이 없음(패킷 버림)' if MODE == 'drop' else '바로 거절'} {t1 - t0:.0f}초")
print("| 컨테이너 | 초당 줄 | 버퍼 | 찍은 줄 | CloudWatch 에 없는 줄 | 막힌 동안 찍은 줄 대비 | 비는 시간 | 두 번 온 줄 | docker logs 로 읽히는 줄 | 로그 한 번 쓰기 최대 |\n|" + "---|" * 10)
for c in CASES + ([("late-start", 10, "4m", SHUT)] if late[0] else []):
    n, rate, buf = c[:3]; st = json.load(open(STAT / n)); p = Path("/tmp/cw") / n
    got = [l.split(" ", 2)[:2] for l in open(p)] if p.exists() else []; have = {int(a) for a, _ in got}; lost = sorted(set(range(st["n"])) - have)
    local = sh("docker", "logs", n, check=False).stdout.splitlines(); when = {int(l.split(" ", 2)[0]): float(l.split(" ", 2)[1]) for l in local if l[:1].isdigit()}
    span = [when[i] for i in lost if i in when]
    gap = f"막은 지 {min(span) - t0:.0f}초 ~ {max(span) - t0:.0f}초" if span else ("-" if not lost else "시각 모름")
    print(f"| {n} | {rate} | {buf} | {st['n']} | {len(lost)} | {len(lost) / ((t1 - t0) * rate) * 100:.0f}% | {gap} | {len(got) - len(have)} | {len(when)} | {st['worst_ms']:.0f}ms |")
j = sh("sudo", "journalctl", "-u", "docker", "--since", since, "--no-pager", "-o", "cat").stdout.splitlines()
hit = [re.sub(r'time="[^"]*"|container=\w+', "", l).strip()[:330] for l in j if re.search(r"PutLogEvents|CloudWatch|log events|log stream|awslogs|logStream|dropped", l, re.I)]
kinds = {}
for x in hit: k = re.sub(r'container-(id|name)=\S+|Retrying in: \d+ seconds|[0-9a-f]{8,}|\d{4}-\S+', "", x); kinds[k] = kinds.get(k, 0) + 1
print("\n도커 데몬 로그에 남은 줄:"); [print(f"     {v}번 {k}") for k, v in kinds.items()]
