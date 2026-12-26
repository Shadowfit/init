"""C3 한 판: probe.py <새 버전으로 보내는 비율 %>-<새 버전 오류율 %>-<초당 요청> <판>   (예: 10-5-20 1)
평소 30초 → 새 버전을 연다 → 5초마다 두 버전의 지표(/actuator/prometheus)를 읽어 판단 → 되돌리고 30초 더 본다. 5분 동안 이상이 없으면 «통과» 로 끝낸다.
되돌리는 규칙: 최근 60초에 새 버전이 받은 요청이 20건 이상이고, 오류가 3건 이상이고, 오류율이 (옛 버전 오류율 + 2%p) 이상
두 버전 모두 평소 오류 0.5% 를 깔아 둔다 — 멀쩡한 새 버전을 잘못 되돌리는 일이 있는지 보려고.
Claude 선택(사용자 미확정): 위 숫자 전부, 요청량 두 단계, 5분."""
import http.client, json, re, subprocess, sys, threading, time, urllib.request
from pathlib import Path

W = Path("/root/c3")
BASE = 0.005


def config(w):  # stable · canary · (stable 비율, canary 비율)
    up = {"stable": "to c3-stable:8080", "canary": "to c3-canary:8080"}.get(w) or f"to c3-stable:8080 c3-canary:8080\n\t\tlb_policy weighted_round_robin {w[0]} {w[1]}"
    (W / "edge/Caddyfile").write_text(f":80 {{\n\treverse_proxy {{\n\t\t{up}\n\t\theader_down X-Lab-Version {{http.reverse_proxy.upstream.host}}\n\t}}\n}}\n")


def reload():
    subprocess.run(["docker", "exec", "c3-edge", "caddy", "reload", "--config", "/etc/caddy/Caddyfile"], check=True, capture_output=True)


def scrape(port):
    n = bad = 0
    for l in urllib.request.urlopen(f"http://127.0.0.1:{port}/actuator/prometheus", timeout=4).read().decode().split("\n"):
        if l.startswith("http_server_requests_seconds_count") and "/actuator" not in l:
            v = float(l.rsplit(" ", 1)[1])
            n += v
            bad += v if 'outcome="SERVER_ERROR"' in l else 0
    return n, bad


def main(arm, k):
    share, err, rate = map(int, arm.split("-"))
    d = W / f"out/{arm}-{k}"
    d.mkdir(parents=True)
    (W / "stable/rate").write_text(str(BASE))
    (W / "canary/rate").write_text(str(BASE + err / 100))
    config("stable")
    reload()
    body = json.dumps({"email": "rig@lab.invalid", "password": "Rig-only-1234"})
    r = urllib.request.Request("http://127.0.0.1:8080/member/login", body.encode(), {"Content-Type": "application/json"})
    tok = json.loads(urllib.request.urlopen(r, timeout=20).read())["accessToken"]
    rows, halt, n, lock = [], threading.Event(), [0], threading.Lock()
    t0 = time.time() + 1

    def worker():
        c = http.client.HTTPConnection("127.0.0.1", 8080, timeout=15)
        while not halt.is_set():
            with lock:
                i = n[0]
                n[0] += 1
            time.sleep(max(0, t0 + i / rate - time.time()))
            a, again = time.time(), 0
            while True:   # 앞단 설정을 다시 읽으면 쉬던 연결이 닫힌다 — 앱의 HTTP 클라이언트처럼 응답을 한 글자도 못 받은 GET 은 한 번 다시 보낸다
                try:
                    c.request("GET", "/inquiries/unread-count", headers={"Authorization": f"Bearer {tok}"})
                    x = c.getresponse()
                    x.read()
                    v, s = (x.getheader("X-Lab-Version") or "-").replace("c3-", ""), x.status
                except Exception as e:
                    v, s = type(e).__name__, 0
                    c.close()
                    if not again and isinstance(e, (http.client.RemoteDisconnected, ConnectionError)):
                        again = 1
                        continue
                break
            rows.append((a - t0, v, s, time.time() - a, again))

    th = [threading.Thread(target=worker, daemon=True) for _ in range(32)]
    [x.start() for x in th]
    time.sleep(max(0, t0 + 30 - time.time()))
    hist = [(time.time(), scrape(9091), scrape(9092))]
    config("canary" if share == 100 else (100 - share, share))
    a = time.time()
    reload()
    opened, info = time.time(), {"여는 데 걸린 초": time.time() - a, "결과": "통과"}
    info["연 시각"] = opened - t0
    tick = opened
    while time.time() - opened < 300:
        tick += 5
        time.sleep(max(0, tick - time.time()))
        hist.append((time.time(), scrape(9091), scrape(9092)))
        old = next(h for h in hist if h[0] >= hist[-1][0] - 60.5)
        (sn, sb), (cn, cb) = [tuple(hist[-1][j][m] - old[j][m] for m in (0, 1)) for j in (1, 2)]
        if cn >= 20 and cb >= 3 and cb / cn >= (sb / sn if sn else 0) + .02:
            a = time.time()
            config("stable")
            reload()
            info.update({"결과": "되돌림", "판단한 시각": a - t0, "되돌린 시각": time.time() - t0, "근거": f"새 버전 {cb:.0f}/{cn:.0f} · 옛 버전 {sb:.0f}/{sn:.0f}"})
            break
    else:
        info["끝낸 시각"] = time.time() - t0
    time.sleep(30)
    halt.set()
    [x.join(16) for x in th]
    config("stable")
    reload()
    (d / "requests.tsv").write_text("\n".join(f"{t:.3f}\t{v}\t{s}\t{e:.4f}\t{r}" for t, v, s, e, r in sorted(rows)))
    (d / "info.json").write_text(json.dumps(info, ensure_ascii=False))
    (d / "DONE").touch()
    print(time.strftime("%T"), f"{arm}-{k}", len(rows), json.dumps(info, ensure_ascii=False), flush=True)


config("stable") if sys.argv[1] == "config" else main(sys.argv[1], sys.argv[2])
