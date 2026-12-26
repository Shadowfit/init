#!/usr/bin/env python3
"""서버 안의 aws 대역. 지표 스크립트(저장소 것 그대로)가 부르는 put-metric-data 를 줄로 남긴다 — PC 의 relay.py 가 읽어 CloudWatch 로 올린다.
서버에 AWS 권한을 주지 않으려는 것이다. 다른 명령이 오면 실패한다."""
import json, os, re, sys, time

a = sys.argv[1:]
if a[:2] != ["cloudwatch", "put-metric-data"]:
    sys.exit(f"대역이 모르는 명령: {a[:2]}")
data = []
for s in a[a.index("--metric-data") + 1:]:
    m = {"MetricName": re.match(r"MetricName=([^,]+)", s)[1], "Value": float(re.search(r"(?:^|,)Value=([0-9.eE+-]+)(?:,|$)", s)[1])}
    d = re.search(r"Dimensions=\[\{Name=([^,]+),Value=([^}]+)\}\]", s)
    if d:
        m["Dimensions"] = [{"Name": d[1], "Value": d[2]}]
    data.append(m)
with open(os.environ["D1_QUEUE"], "a") as f:
    f.write(json.dumps({"t": time.time(), "run": os.environ["D1_RUN"], "put": data}) + "\n")
