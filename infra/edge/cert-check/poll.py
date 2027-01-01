# 0.3초마다 새로 연결해 상태 코드와 인증서 지문(SHA-256 앞 8자)이 바뀌는 순간만 적는다: poll.py <초> [호스트] [경로]. 검사 망 안(exposure)에서 돈다
import http.client, socket, ssl, sys, time, hashlib, collections
H = sys.argv[2] if len(sys.argv) > 2 else "api.check.internal"; P = sys.argv[3] if len(sys.argv) > 3 else "/member/login"
c = ssl._create_unverified_context(); t0 = time.time(); last = None; n = collections.Counter()
while time.time() - t0 < float(sys.argv[1]):
    try:
        k = http.client.HTTPSConnection(H, timeout=4, context=c); k.connect()
        s = hashlib.sha256(k.sock.getpeercert(True)).hexdigest()[:8]; k.request("GET", P); now = (k.getresponse().status, s); k.close()
    except Exception as e: now = (type(e).__name__, "-")
    n[now[0]] += 1
    if now != last: print(f"{time.time() - t0:6.1f}s {time.strftime('%H:%M:%S')} {now[0]} 인증서 {now[1]}", flush=True); last = now
    time.sleep(0.3)
print("합계", dict(n), flush=True)
