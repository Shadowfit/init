"""Route 53 헬스 체커 대역 — 따로 띄운 작은 서버에서 돈다. checker.py <큐 파일> <이름=사설 IP>...
운영 설정과 같다: 30초마다, 3번 연속 실패하면 그 체커는 «비정상». 체커 15개가 2초씩 엇갈려 보고, 정상이라는 체커가 18% 이하면 전체가 비정상(AWS 문서의 규칙).
연결 4초·응답 2초 제한도 같다. 다른 점: HTTPS 가 아니라 사설망 HTTP, 체커가 한 지역에 있다."""
import http.client, json, sys, threading, time

Q, N, lock = sys.argv[1], 15, threading.Lock()


def ok(ip, path):
    try:
        c = http.client.HTTPConnection(ip, 8080, timeout=4)
        c.connect()
        c.sock.settimeout(2)
        c.request("GET", path)
        return 200 <= c.getresponse().status < 400
    except OSError:
        return False
    except http.client.HTTPException:
        return False


state = {}


def one(name, ip, which, path, i):
    good, streak = True, 0
    time.sleep(i * 2)
    while True:
        t = time.time()
        r = ok(ip, path)
        streak = streak + 1 if r != good else 0
        if streak >= 3:
            good, streak = r, 0
        state[name, which, i] = good
        time.sleep(max(0, t + 30 - time.time()))


for x in sys.argv[2:]:
    name, ip = x.split("=")
    for which, path in (("api", "/health"), ("ai", "/ai-health")):
        for i in range(N):
            state[name, which, i] = True
            threading.Thread(target=one, args=(name, ip, which, path, i), daemon=True).start()
while True:
    time.sleep(15)
    with open(Q, "a") as f:
        for x in sys.argv[2:]:
            name = x.split("=")[0]
            f.write(json.dumps({"t": time.time(), "host": name, "put": [
                {"MetricName": "HealthCheckStatus", "Value": float(sum(state[name, w, i] for i in range(N)) / N > 0.18), "Dimensions": [{"Name": "Check", "Value": w}]}
                for w in ("api", "ai")]}) + "\n")
