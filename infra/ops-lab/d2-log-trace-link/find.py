"""find.py <판 폴더> — 요청 ID 와 «언제쯤 느렸다» 만 들고 로그와 추적에서 원인을 찾는다. 정답(truth)은 채점에만 쓴다.
 log    Loki 에서 요청 ID 로 찾은 줄 수, 줄 사이 가장 긴 틈, 줄에 traceId 가 있나
 id     Jaeger 에서 요청 ID 속성으로 찾은 추적. 정답이 들어 있나, 몇 개인가
 via    로그의 traceId 로 추적을 바로 연다
 guess  ID 없이 같은 주소·앞뒤 30초에서 찾은 추적 수, 그중 1초 넘는 것 수, 가장 오래 걸린 것이 정답인가"""
import datetime, json, sys, time, urllib.parse, urllib.request
from pathlib import Path

D = Path(sys.argv[1])
L, J = "http://127.0.0.1:13100", "http://127.0.0.1:26686"
iso = lambda t: datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def get(u, q=None):
    for left in (2, 1, 0):  # port-forward 가 가끔 끊긴다(on-a2 가 이것으로 멈췄다). 비용을 잰 뒤라 다시 물어도 측정에는 영향이 없다
        try:
            with urllib.request.urlopen(u + ("?" + urllib.parse.urlencode(q) if q else ""), timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:  # 찾은 것이 없으면 404 다
                return {}
            raise RuntimeError(f"{e.code} {e.read()[:300]}")
        except OSError as e:
            if not left:
                raise
            print("다시 조회", repr(e)[:120], file=sys.stderr)
            time.sleep(2)


def val(v):
    if "arrayValue" in v:
        return [val(x) for x in v["arrayValue"].get("values", [])]
    return next(iter(v.values()), None)


def traces(body):
    out = {}
    for rs in body.get("result", {}).get("resourceSpans", []):
        svc = {a["key"]: val(a["value"]) for a in rs.get("resource", {}).get("attributes", [])}.get("service.name")
        for ss in rs.get("scopeSpans", []):
            for s in ss.get("spans", []):
                out.setdefault(s["traceId"], []).append({"id": s["spanId"], "p": s.get("parentSpanId"), "svc": svc, "name": s["name"], "a": int(s["startTimeUnixNano"]), "b": int(s["endTimeUnixNano"]), "at": {a["key"]: val(a["value"]) for a in s.get("attributes", [])}})
    return out


def search(a, b, **q):
    return traces(get(J + "/api/v3/traces", {"query.service_name": "shadowfit-backend", "query.start_time_min": iso(a), "query.start_time_max": iso(b), "query.search_depth": 1500, **q}))


def cause(spans):
    """자기 시간(자식이 덮지 않은 시간)이 가장 긴 구간"""
    best = (0, None)
    for s in spans:
        own, end = 0, s["a"]
        for c in sorted((c for c in spans if c["p"] == s["id"]), key=lambda c: c["a"]):
            own += max(0, min(c["a"], s["b"]) - end)
            end = max(end, min(c["b"], s["b"]))
        own += max(0, s["b"] - end)
        if own > best[0]:
            best = (own, s)
    own, s = best
    sql = str(s["at"].get("db.query.text") or s["at"].get("db.statement") or "").lower()
    # 규칙은 구간의 종류만 본다. 문장까지 봐야 사람이 하는 판단과 같다
    why = "회원 행 잠금" if " users" in sql and "for update" in sql else "운동 행 잠금" if "exercise_sessions" in sql else "AI 지연" if "ReattachAnalysis" in s["name"] else "모름"
    return {"why": why, "span": f"[{s['svc']}] {s['name']}", "own_ms": round(own / 1e6), "sql": sql[:160]}


dur = lambda sp: (max(s["b"] for s in sp) - min(s["a"] for s in sp)) / 1e9
root = lambda sp, op: max(((s["b"] - s["a"]) / 1e9 for s in sp if s["name"] == op), default=0)
with open(D / "found.jsonl", "w") as o:
    for c in map(json.loads, open(D / "cases.jsonl")):
        if "error" in c:
            continue
        r, a, b = {"n": c["n"]}, c["t"] - 30, c["t"] + 30
        t = time.time()
        q = {"query": f'{{namespace="shadowfit"}} |= "{c["rid"]}"', "start": int(a * 1e9), "end": int((c["t"] + 60) * 1e9), "direction": "forward", "limit": 500}
        rows = sorted((int(v[0]), s["stream"].get("app"), v[1]) for s in get(L + "/loki/api/v1/query_range", q)["data"]["result"] for v in s["values"])
        ids = set()
        for _, _, line in rows:
            try:
                ids.add(json.loads(line[line.index("{"):line.rindex("}") + 1]).get("trace_id"))
            except ValueError:
                pass
        ids.discard(None)
        gaps = [(y[0] - x[0]) / 1e6 for x, y in zip(rows, rows[1:])]
        r["log"] = {"lines": len(rows), "apps": sorted({x[1] for x in rows if x[1]}), "gap_ms": round(max(gaps, default=0)), "trace_ids": sorted(ids), "has_truth": c["truth"] in ids, "sec": round(time.time() - t, 3)}
        t = time.time()
        hit = {}
        for key in ("http.response.header.x-request-id", "rpc.grpc.request.metadata.x-request-id"):
            for form in (c["rid"], json.dumps([c["rid"]])):  # 배열 속성이라 저장 모양 둘을 다 본다
                got = search(a, c["t"] + 60, **{"query.attributes": json.dumps({key: form})})
                r.setdefault("id_forms", {})[key.split(".")[0] + ("" if form == c["rid"] else "[]")] = len(got)
                hit.update(got)
        r["id"] = {"traces": len(hit), "has_truth": c["truth"] in hit, "names": sorted({min(v, key=lambda s: s["a"])["name"] for v in hit.values()}), "sec": round(time.time() - t, 3)}
        if c["truth"] in hit:
            r["id"]["cause"] = cause(hit[c["truth"]])
        t = time.time()
        if ids:
            got = {}
            for i in ids:
                got.update(traces(get(f"{J}/api/v3/traces/{i}")))
            r["via"] = {"traces": len(got), "has_truth": c["truth"] in got, "sec": round(time.time() - t, 3)}
            if c["truth"] in got:
                r["via"]["cause"] = cause(got[c["truth"]])
        t = time.time()
        got = search(a, b, **{"query.operation_name": c["op"]})
        slow = {k: v for k, v in got.items() if root(v, c["op"]) > 1}
        pick = max(got, key=lambda k: root(got[k], c["op"]), default=None)
        r["guess"] = {"traces": len(got), "slow": len(slow), "right": pick == c["truth"], "sec": round(time.time() - t, 3)}
        o.write(json.dumps(r, ensure_ascii=False) + "\n")
        o.flush()
