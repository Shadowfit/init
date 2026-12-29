"""AI → Spring pose batch: client CPU per call, gRPC vs REST/JSON.

Modes (each builds from the same landmark dicts, then sends):
  grpc      current code: joint_coordinates JSON string per frame -> protobuf -> unary call
  rest_str  same JSON string per frame, embedded as a string field -> JSON body -> httpx POST
  rest_obj  landmarks as nested objects, serialized once -> JSON body -> httpx POST
The receiver is a dummy in a separate process; only the client's CPU is reported.
"""
import argparse, itertools, json, os, platform, random, statistics, subprocess, sys, time, uuid
from concurrent import futures

import grpc
import httpx
from pydantic_core import to_json

import exercise_pb2 as pb
import exercise_pb2_grpc as pbg

GRPC_PORT, HTTP_PORT = 50551, 50552
MODES = ("grpc", "rest_str", "rest_obj")
AUTH = "Bearer " + "x" * 48


def serve(kind):
    if kind == "grpc":
        class S(pbg.ExerciseServiceServicer):
            def SavePoseDataBatch(self, request, context):
                return pb.PoseDataResponse(success=True)
        s = grpc.server(futures.ThreadPoolExecutor(max_workers=2))
        pbg.add_ExerciseServiceServicer_to_server(S(), s)
        s.add_insecure_port(f"127.0.0.1:{GRPC_PORT}")
        s.start()
        s.wait_for_termination()
    else:
        from http.server import BaseHTTPRequestHandler, HTTPServer

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            disable_nagle_algorithm = True
            wbufsize = 65536

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                body = b'{"success":true}'
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass
        HTTPServer(("127.0.0.1", HTTP_PORT), H).serve_forever()


def make_frames(n):
    r = random.Random(1)
    return [
        ([{"index": i, "x": r.random(), "y": r.random(), "z": r.random() - 0.5, "visibility": r.random()}
          for i in range(33)], 10.0 + k / 15, 60 + 90 * r.random(), 45 * r.random())
        for k in range(n)
    ]


def fields(ts, knee, tilt):
    return {"timestamp_sec": ts, "sync_rate": 87.5, "feedback_message": "조금 더 깊게 앉아 보세요",
            "rep_number": 3, "smoothed_knee_angle": knee, "lead_leg": "", "torso_tilt_deg": tilt,
            "stagger_ratio": 0.0}


def inner(landmarks):
    return to_json(landmarks, inf_nan_mode="null").decode()


def encode(mode, frames):
    if mode == "grpc":
        return pb.PoseDataBatchRequest(session_id=12345, pose_data=[
            pb.PoseDataRequest(joint_coordinates=inner(lm), **fields(ts, k, t)) for lm, ts, k, t in frames])
    coords = inner if mode == "rest_str" else (lambda lm: lm)
    return to_json({"session_id": 12345, "pose_data": [
        {"joint_coordinates": coords(lm), **fields(ts, k, t)} for lm, ts, k, t in frames]}, inf_nan_mode="null")


def wire_size(mode, frames):
    x = encode(mode, frames)
    return len(x.SerializeToString()) if mode == "grpc" else len(x)


class Client:
    def __init__(self):
        self.channel = grpc.insecure_channel(f"127.0.0.1:{GRPC_PORT}")
        self.stub = pbg.ExerciseServiceStub(self.channel)
        self.http = httpx.Client(base_url=f"http://127.0.0.1:{HTTP_PORT}", timeout=5.0, trust_env=False)

    def call(self, mode, frames):
        cid = uuid.uuid4().hex
        msg = encode(mode, frames)
        if mode == "grpc":
            ok = self.stub.SavePoseDataBatch(
                msg, metadata=(("authorization", AUTH), ("x-correlation-id", cid)), timeout=5.0).success
        else:
            res = self.http.post("/pose-batches", content=msg, headers={
                "Authorization": AUTH, "X-Correlation-Id": cid, "Content-Type": "application/json"})
            res.raise_for_status()
            ok = res.json()["success"]
        assert ok


def measure(fn, calls):
    c0, w0 = time.process_time(), time.perf_counter()
    for _ in range(calls):
        fn()
    return ((time.process_time() - c0) / calls * 1000, (time.perf_counter() - w0) / calls * 1000)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--serve")
    ap.add_argument("--calls", type=int, default=1000)
    ap.add_argument("--rounds", type=int, default=2, help="repeats of all 6 mode orders")
    ap.add_argument("--sizes", default="15,37,90")
    ap.add_argument("--server-cpu")
    ap.add_argument("--out", default="result.json")
    a = ap.parse_args()
    if a.serve:
        return serve(a.serve)

    pin = ["taskset", "-c", a.server_cpu] if a.server_cpu else []
    servers = [subprocess.Popen(pin + [sys.executable, __file__, "--serve", k]) for k in ("grpc", "http")]
    try:
        time.sleep(2)
        client = Client()
        out = {"python": platform.python_version(), "grpc": grpc.__version__, "httpx": httpx.__version__,
               "cpus": os.cpu_count(), "calls_per_block": a.calls, "sizes": {}}
        orders = list(itertools.permutations(MODES)) * a.rounds
        for n in map(int, a.sizes.split(",")):
            frames = make_frames(n)
            for m in MODES:  # discard block
                measure(lambda: client.call(m, frames), max(50, a.calls // 5))
            res = {m: {"send_cpu": [], "send_wall": [], "encode_cpu": []} for m in MODES}
            for order in orders:
                for m in order:
                    cpu, wall = measure(lambda: client.call(m, frames), a.calls)
                    res[m]["send_cpu"].append(cpu)
                    res[m]["send_wall"].append(wall)
                    enc = (lambda: encode(m, frames).SerializeToString()) if m == "grpc" else (lambda: encode(m, frames))
                    res[m]["encode_cpu"].append(measure(enc, a.calls)[0])
            out["sizes"][n] = {"bytes": {m: wire_size(m, frames) for m in MODES}, "modes": res}
            print(f"frames={n} bytes={out['sizes'][n]['bytes']}")
            for m in MODES:
                print("  %-9s " % m + "  ".join(
                    "%s median=%.3f [%.3f, %.3f]" % (k, statistics.median(v), min(v), max(v))
                    for k, v in res[m].items()), flush=True)
        with open(a.out, "w") as f:
            json.dump(out, f)
    finally:
        for s in servers:
            s.kill()


if __name__ == "__main__":
    main()
