"""지금 운영에 없는 지표 넷을 1분마다, 그리고 로그 속 ERROR 수를 10초마다 남긴다. extra.py <지표|로그>
  SlowestUriMs   지난 1분에 5건 넘게 불린 주소 가운데 평균 응답 시간이 가장 긴 것(ms)
  CircuitOpen    열렸거나 반쯤 열린 AI 서킷 수
  PoolPending    DB 커넥션을 기다리는 요청 수
  BackendScraped 백엔드 지표를 읽었으면 1 (5초 안에 못 읽으면 아무것도 안 올린다)
  LogErrors      운영은 CloudWatch 로그 필터가 센다. 여기에는 로그 그룹이 없어 같은 규칙으로 직접 센다."""
import json, os, re, subprocess, sys, time

C = ["d1-mysql", "d1-ai", "d1-backend"]


def put(**kv):
    with open(os.environ["D1_QUEUE"], "a") as f:
        f.write(json.dumps({"t": time.time(), "run": os.environ["D1_RUN"], "put": [{"MetricName": k, "Value": float(v)} for k, v in kv.items()]}) + "\n")


def sh(*a, t=20):
    try:
        return subprocess.run(a, capture_output=True, timeout=t, text=True, errors="replace")
    except subprocess.TimeoutExpired:
        return None


def metrics():
    prev, t0, n = None, time.time(), 0
    while True:
        r = sh("docker", "exec", "d1-backend", "wget", "-T", "5", "-qO-", "http://localhost:9090/actuator/prometheus")
        if r and r.returncode == 0:
            cur, pend, op = {}, 0, 0
            for line in r.stdout.splitlines():
                m = re.match(r'http_server_requests_seconds_(sum|count)\{.*method="(\w+)".*uri="([^"]+)"\} (\S+)', line)
                if m:
                    x = cur.setdefault((m[2], m[3]), [0.0, 0.0])
                    x[m[1] == "count"] += float(m[4])
                elif line.startswith("hikaricp_connections_pending"):
                    pend = float(line.split()[-1])
                elif re.match(r'resilience4j_circuitbreaker_state\{.*aiServer.*state="(open|half_open)"', line):
                    op += float(line.split()[-1])
            kv = dict(BackendScraped=1, PoolPending=pend, CircuitOpen=op)
            if prev is not None:
                avg = [(s - p[0]) / (c - p[1]) * 1000 for k, (s, c) in cur.items() for p in [prev.get(k, (0, 0))] if c - p[1] >= 5]
                if avg:
                    kv["SlowestUriMs"] = round(max(avg), 1)
            prev = cur
            put(**kv)
        n += 1
        time.sleep(max(0, t0 + 60 * n - time.time()))


def logs():
    since = time.time()
    while True:
        time.sleep(10)
        now, n = time.time(), 0
        for c in C:
            r = sh("docker", "logs", "--since", f"{since:.3f}", "--until", f"{now:.3f}", c)
            n += sum(bool(re.search(r' ERROR |\[ERROR\]|"level":\s*"(ERROR|CRITICAL)"', x)) for x in (r.stdout + r.stderr).splitlines()) if r else 0
        since = now
        put(LogErrors=n)


{"지표": metrics, "로그": logs}[sys.argv[1]]()
