"""부르는 Pod 안에서: call.py loop <초> | call.py lat <횟수>. 없는 세션의 StopAnalysis 를 부른다 — AI 의 상태를 바꾸지 않는다.
loop: 1초마다 (맞는 토큰·토큰 없음) × (계속 쓰는 연결·새 연결) × 워커 둘. 출력: 시각 토큰 연결 워커 결과코드 ms"""
import sys, time
import grpc
sys.path.insert(0, "/app")
import exercise_pb2 as p, exercise_pb2_grpc as g
T = {"맞는토큰": (("authorization", "Bearer rig-only-token"),), "토큰없음": ()}
ch = lambda i: grpc.insecure_channel(f"shadowfit-ai-{i}.shadowfit-ai:8585")


def call(c, md):
    t = time.time()
    try:
        g.ExerciseServiceStub(c).StopAnalysis(p.StopRequest(session_id=999999999), metadata=md, timeout=3); r = "OK"
    except grpc.RpcError as e:
        r = e.code().name
    return t, r, (time.time() - t) * 1000


keep = [ch(0), ch(1)]
if sys.argv[1] == "lat":
    for i in range(50): call(keep[i % 2], T["맞는토큰"])
    print("\n".join(f"{call(keep[i % 2], T['맞는토큰'])[2]:.3f}" for i in range(int(sys.argv[2]))))
else:
    end = time.time() + float(sys.argv[2]); n = 0
    while time.time() < end:
        s = time.time()
        for k, md in T.items():
            for i in (0, 1):
                f = ch(i)
                for kind, c in (("계속", keep[i]), ("새로", f)):
                    t, r, ms = call(c, md); print(f"{t:.3f}\t{k}\t{kind}\t{i}\t{r}\t{ms:.2f}", flush=True)
                f.close()
        time.sleep(max(0, 1 - (time.time() - s)))
