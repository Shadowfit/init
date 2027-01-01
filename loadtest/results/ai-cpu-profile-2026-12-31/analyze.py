"""py-spy raw(접힌 스택) → 구간별 비중. usage: python analyze.py raw"""
import collections, glob, gzip, json, os, re, sys

RES = sys.argv[1]
# 위에서부터 먼저 걸리는 구간으로 센다(스택 어디에든 있으면).
RULES = [
    ("로그", r"\(logging/__init__\.py"),
    ("Spring 전송", r"app/grpc/(transport|spring_client|session_sender|callback_pool|rep_delivery|pose_late_retry|result_spool)\.py|\(httpx/|\(httpcore/|_send_later|_send_pose_batch_later|exercise_pb2"),
    ("검증·직렬화", r"fastapi/dependencies/|\(pydantic/|app/models/|serialize_response|fastapi/_compat|fastapi/encoders|request_body_to_args|solve_dependencies"),
    ("판정", r"app/core/|app/api/endpoints/(pose_frames|frame_common)\.py"),
    ("수신·응답(웹 서버·프레임워크)", r"uvicorn/|starlette/|fastapi/|asyncio/|anyio/|app/middleware/|app/grpc/correlation|json/|uvloop"),
]


def classify(stack: str) -> str:
    for name, pat in RULES:
        if re.search(pat, stack):
            return name
    return "그 밖"


def load(d):
    total, leaf = collections.Counter(), collections.Counter()
    for f in glob.glob(os.path.join(d, "*.raw.gz")):
        for line in gzip.open(f, "rt", encoding="utf-8", errors="replace"):
            stack, n = line.rstrip("\n").rsplit(" ", 1)
            total[classify(stack)] += int(n)
            leaf[re.sub(r":\d+\)$", ")", stack.split(";")[-1])] += int(n)
    return total, leaf


def cg(path):
    d = {}
    for line in open(path):
        k, *v = line.split()
        d[k] = [float(x) for x in (v[1:] if k == "host" else v)]
    return d


def cpu(d):
    a, b = cg(os.path.join(d, "before")), cg(os.path.join(d, "after"))
    dt = b["time"][0] - a["time"][0]
    out = {k.replace("shadowfit-", ""): (b[k][0] - a[k][0]) / 1e6 / dt for k in a if k.startswith("shadowfit")}
    diff = [y - x for x, y in zip(a["host"], b["host"])][:8]
    out["host"] = (sum(diff) - diff[3] - diff[4]) / 100 / dt
    return out


all_leaf = collections.Counter()
for d in sorted(glob.glob(os.path.join(RES, "*"))):
    name = os.path.basename(d)
    lat = [json.loads(l) for f in glob.glob(d + "/l*.log") for l in open(f, encoding="utf-8") if re.match(r'\{"sessions": [1-9]', l)]
    n = sum(x["sessions"] for x in lat)
    p50 = sorted(x["latency_ms"]["p50"] for x in lat)[len(lat) // 2] if lat else None
    p95 = max((x["latency_ms"]["p95"] for x in lat), default=None)
    err = sum(x["errors"] for x in lat)
    skip = collections.Counter()
    for x in lat:
        skip.update(x["skipped"])
    req = sum(x["requests_ok"] / x["wall_sec"] for x in lat)
    c = cpu(d)
    print(f"{name}: 세션 {n} 요청/초 {req:.0f} p50 {p50} p95max {p95} 오류 {err} 건너뜀 {dict(skip)}")
    print("   코어 " + " ".join(f"{k}={v:.2f}" for k, v in c.items()))
    total, leaf = load(d)
    s = sum(total.values())
    if s and name != "warm":
        print(f"   표본 {s} " + " | ".join(f"{k} {v / s * 100:.1f}%" for k, v in total.most_common()))
        if "135" not in name:
            all_leaf.update(leaf)
s = sum(all_leaf.values())
if s:
    print("\n맨 안쪽 함수 상위 25 (100세션 프로파일 판 합)")
    for k, v in all_leaf.most_common(25):
        print(f"  {v / s * 100:5.1f}%  {k}")
