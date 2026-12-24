"""일정한 속도로 W(새 공지 초안 저장)·U(기존 공지 고치기)·R(안 읽은 답변 수 조회)을 보낸다. 앞 요청이 막혀도 다음 요청은 제시각에 나간다.

W 는 테이블 파일이 커져야 하고 U 는 거의 binlog 만 커진다 — 디스크가 찼을 때 막히는 자리가 다르다.
쓰기마다 제목이 다르다 → 성공 응답을 받은 제목과 DB 에 남은 제목을 맞춰 유실을 센다.
출력 TSV: 보낸 시각, 종류, 제목, 상태 코드(0=응답 못 받음), 걸린 초, 오류
"""
import json, os, sys, threading, time, urllib.error, urllib.request

OUT, TAG = sys.argv[1], sys.argv[2]
BASE, RPS, TIMEOUT = "http://127.0.0.1:8080", 5, 15
lock, f = threading.Lock(), open(OUT, "w", encoding="utf-8")


def call(method, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    r = urllib.request.Request(BASE + path, json.dumps(body).encode() if body else None, h, method=method)
    with urllib.request.urlopen(r, timeout=TIMEOUT) as x:
        return x.status, x.read()


TOKEN = json.loads(call("POST", "/member/login", {"email": "rig@lab.invalid", "password": "Rig-only-1234"})[1])["accessToken"]
draft = lambda title, c="x": {"title": title, "content": c * 2000, "pinned": False, "published": False}
SEED = [json.loads(call("POST", "/admin/notices", draft(f"seed-{i}"), TOKEN)[1])["id"] for i in range(50)]


def one(kind, title):
    t, err = time.time(), ""
    try:
        if kind == "W":
            st, _ = call("POST", "/admin/notices", draft(title), TOKEN)
        elif kind == "U":
            seq = int(title.rsplit("-", 1)[1])
            st, _ = call("PUT", f"/admin/notices/{SEED[seq % 50]}", draft(title, "ab"[seq // 50 % 2]), TOKEN)
        else:
            st, _ = call("GET", "/inquiries/unread-count", token=TOKEN)
    except urllib.error.HTTPError as e:
        st, err = e.code, e.read()[:120].decode(errors="replace").replace("\n", " ").replace("\t", " ")
    except Exception as e:  # 타임아웃·연결 끊김
        st, err = 0, type(e).__name__ + " " + str(e)[:80]
    with lock:
        f.write(f"{t:.3f}\t{kind}\t{title}\t{st}\t{time.time() - t:.3f}\t{err}\n")
        f.flush()


n, t0, th = 0, time.time(), []
while not os.path.exists(OUT + ".stop"):
    for kind in "WUR":
        x = threading.Thread(target=one, args=(kind, f"{TAG}-{kind}-{n}"), daemon=True)
        x.start()
        th.append(x)
    n += 1
    time.sleep(max(0, t0 + n / RPS - time.time()))
for x in th[-RPS * 3 * (TIMEOUT + 5):]:
    x.join(TIMEOUT + 5)
