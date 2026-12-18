"""Jaeger 조회 API v3(/api/v3/traces) 응답(표준입력, OTLP JSON)에서 가장 최근 추적 하나를
«시작 시각 · 걸린 시간 · 서비스 · 이름» 나무로 찍는다. trace-demo.sh 가 쓴다.
(Jaeger v2.23 에는 예전 /api/traces 가 없다 — 404)"""
import json
import sys

body = json.load(sys.stdin)
spans = []
for rs in body.get("result", {}).get("resourceSpans", []):
    attrs = {a["key"]: a["value"].get("stringValue") for a in rs.get("resource", {}).get("attributes", [])}
    who = attrs.get("service.name", "?")
    pod = attrs.get("k8s.pod.name")
    for ss in rs.get("scopeSpans", []):
        for s in ss.get("spans", []):
            s["_svc"] = f"{who}/{pod}" if pod else who
            spans.append(s)
if not spans:
    sys.exit("추적을 못 찾음")

latest = max(spans, key=lambda s: int(s["startTimeUnixNano"]))["traceId"]
spans = [s for s in spans if s["traceId"] == latest]
ids = {s["spanId"] for s in spans}
kids = {}
for s in spans:
    p = s.get("parentSpanId") or None
    kids.setdefault(p if p in ids else None, []).append(s)
t0 = min(int(s["startTimeUnixNano"]) for s in spans)
print(f"  traceId {latest}  스팬 {len(spans)}개  서비스 {sorted({s['_svc'].split('/')[0] for s in spans})}")


def show(s, depth):
    start = (int(s["startTimeUnixNano"]) - t0) / 1e6
    dur = (int(s["endTimeUnixNano"]) - int(s["startTimeUnixNano"])) / 1e6
    print(f"  {start:8.1f}ms +{dur:8.1f}ms  {'  ' * depth}[{s['_svc']}] {s['name']}")
    for c in sorted(kids.get(s["spanId"], []), key=lambda x: int(x["startTimeUnixNano"])):
        show(c, depth + 1)


for root in sorted(kids.get(None, []), key=lambda x: int(x["startTimeUnixNano"])):
    show(root, 0)
