"""AI → 백엔드 gRPC 중계. /ctl/fault 의 «방식 비율» 대로 오류를 섞고 모든 호출을 /ctl/calls.jsonl 에 적는다.
before: 백엔드에 닿기 전에 실패 / after: 백엔드가 처리한 뒤 답만 잃음 / ok: 그대로"""
import hashlib, json, random, threading, time
from concurrent.futures import ThreadPoolExecutor
import grpc
ch = grpc.insecure_channel("shadowfit-backend:6565"); out = open("/ctl/calls.jsonl", "a", buffering=1); lock = threading.Lock()
def handler(m):
    def unary(req, ctx):
        try: mode, rate = open("/ctl/fault").read().split()
        except (OSError, ValueError): mode, rate = "ok", 0
        hit = mode != "ok" and random.random() < float(rate); t = time.time(); code = "OK"; r = None
        if hit and mode == "before": code = "LAB"
        else:
            try: r = ch.unary_unary(m)(req, timeout=ctx.time_remaining(), metadata=[(k, v) for k, v in ctx.invocation_metadata() if not k.startswith((":", "grpc-", "user-agent"))])
            except grpc.RpcError as e: code = e.code().name; err = e
            if hit and code == "OK": code = "LAB-AFTER"
        with lock: out.write(json.dumps([t, m.rsplit("/", 1)[1], hashlib.md5(req).hexdigest()[:12], code]) + "\n")
        if code.startswith("LAB"): ctx.abort(grpc.StatusCode.UNAVAILABLE, "lab")
        if code != "OK": ctx.abort(err.code(), err.details())
        return r
    return grpc.unary_unary_rpc_method_handler(unary)
class All(grpc.GenericRpcHandler):
    def service(self, d): return handler(d.method)
s = grpc.server(ThreadPoolExecutor(64), handlers=(All(),)); s.add_insecure_port("0.0.0.0:6565"); s.start(); s.wait_for_termination()
