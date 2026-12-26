"""PC 에서 돈다(boto3 필요). 서버의 큐를 이어 읽어 CloudWatch 로 올리고, 판마다 알람을 만들었다가 기록을 받은 뒤 지운다.
relay.py <받을 폴더> <키 파일> <체커 IP> <이름=인스턴스 ID=공인 IP>...
이름 공간은 판마다 ShadowFitLabD1/<판>, 알람 이름은 lab-d1-<판>-<알람>. 운영의 ShadowFit 이름 공간·shadowfit-prod-* 알람은 건드리지 않는다.
서버에 권한을 주는 대신 이렇게 했다. 큐에 적힌 시각과 올린 시각을 relay.tsv 에 남겨 늦어진 정도를 확인한다. 알림 동작은 달지 않는다(SNS 권한이 없다)."""
import json, os, queue, subprocess, sys, threading, time

import boto3
from botocore.config import Config

OUT, KEY, CHK, HOSTS = sys.argv[1], sys.argv[2], sys.argv[3], [x.split("=") for x in sys.argv[4:]]
os.makedirs(OUT, exist_ok=True)
CW = boto3.client("cloudwatch", region_name="ap-northeast-2", config=Config(max_pool_connections=40))
cur, lock, NOW, NEW = {}, threading.Lock(), "지금", "추가"
A = lambda metric, stat, period, n, m, th, op, miss, dims=None, ns=None: dict(MetricName=metric, Statistic=stat, Period=period, EvaluationPeriods=n, DatapointsToAlarm=m, Threshold=th, ComparisonOperator=op, TreatMissingData=miss, Dimensions=dims or [], **({"Namespace": ns} if ns else {}))
GT, LT = "GreaterThanThreshold", "LessThanThreshold"


def alarms(iid):
    d = lambda k, v: [{"Name": k, "Value": v}]
    return {  # 앞 묶음은 infra/terraform 의 값 그대로
        (NOW, "http-5xx"): A("Http5xx", "Sum", 300, 1, 1, 4, GT, "notBreaching"),
        (NOW, "outbox-failed-new"): A("OutboxFailedNew", "Sum", 300, 1, 1, 0, GT, "notBreaching"),
        (NOW, "data-rule-violations"): A("DataRuleViolations", "Maximum", 300, 1, 1, 0, GT, "notBreaching"),
        (NOW, "outbox-metric-missing"): A("OutboxFailed", "SampleCount", 300, 3, 3, 1, LT, "breaching"),
        (NOW, "disk-data"): A("DiskUsedPercent", "Maximum", 300, 2, 2, 85, GT, "missing", d("MountPath", "/mnt/shadowfit")),
        (NOW, "container-restarts"): A("ContainerRestarts", "Sum", 300, 1, 1, 0, GT, "notBreaching"),
        (NOW, "container-oom"): A("OomKills", "Sum", 300, 1, 1, 0, GT, "notBreaching"),
        (NOW, "log-errors"): A("LogErrors", "Sum", 300, 1, 1, 10, GT, "notBreaching"),
        (NOW, "api-down"): A("HealthCheckStatus", "Minimum", 60, 2, 2, 1, LT, "breaching", d("Check", "api")),
        (NOW, "ai-down"): A("HealthCheckStatus", "Minimum", 60, 2, 2, 1, LT, "breaching", d("Check", "ai")),
        (NOW, "cpu-high"): A("CPUUtilization", "Average", 300, 3, 3, 90, GT, "notBreaching", d("InstanceId", iid), "AWS/EC2"),
        (NOW, "instance-status-check"): A("StatusCheckFailed", "Maximum", 60, 3, 3, 0, GT, "missing", d("InstanceId", iid), "AWS/EC2"),
        # Claude 선택(사용자 미확정): 아래 넷의 기준값
        (NEW, "slow-response"): A("SlowestUriMs", "Maximum", 60, 2, 2, 1000, GT, "notBreaching"),
        (NEW, "circuit-open"): A("CircuitOpen", "Maximum", 60, 1, 1, 0, GT, "notBreaching"),
        (NEW, "pool-pending"): A("PoolPending", "Maximum", 60, 3, 2, 0, GT, "notBreaching"),
        (NEW, "backend-metric-missing"): A("BackendScraped", "SampleCount", 60, 3, 3, 1, LT, "breaching"),
    }


def aws(op, **kw):
    for k in range(5):
        try:
            return getattr(CW, op)(**kw)
        except Exception as e:
            log("오류", op, str(e)[-200:])
            time.sleep(2 * k + 1)


def log(*a):
    with lock, open(os.path.join(OUT, "relay.log"), "a", encoding="utf-8") as f:
        print(time.strftime("%T"), *a, file=f, flush=True)


iso = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def put(run, items):  # [(시각, 지표들)]
    data = [{**m, "Timestamp": iso(t)} for t, ms in items for m in ms]
    aws("put_metric_data", Namespace=f"ShadowFitLabD1/{run}", MetricData=data)
    with lock, open(os.path.join(OUT, "relay.tsv"), "a", encoding="utf-8") as f:
        for t, ms in items:
            f.write(f"{run}\t{t:.3f}\t{time.time():.3f}\t{json.dumps(ms)}\n")


def begin(host, iid, run):
    now = time.time()  # «지표 없음» 알람이 시작하자마자 울리지 않게 앞 20분을 정상값으로 채운다
    H = lambda w: {"MetricName": "HealthCheckStatus", "Value": 1.0, "Dimensions": [{"Name": "Check", "Value": w}]}
    put(run, [(now - 60 * i, [{"MetricName": "OutboxFailed", "Value": 0.0}, {"MetricName": "BackendScraped", "Value": 1.0}, H("api"), H("ai")]) for i in range(20)])
    cur[host] = run
    time.sleep(10)
    for (g, n), a in alarms(iid).items():
        aws("put_metric_alarm", **{"AlarmName": f"lab-d1-{run}-{n}", "Namespace": f"ShadowFitLabD1/{run}", **a})
    log("알람 만듦", run)


def end(host, iid, run):
    time.sleep(5)
    names, res = [(g, n) for g, n in alarms(iid)], {}
    for g, n in names:
        h = (aws("describe_alarm_history", AlarmName=f"lab-d1-{run}-{n}", HistoryItemType="StateUpdate", MaxRecords=100) or {}).get("AlarmHistoryItems")
        res[n] = {"group": g, "history": None if h is None else [{"at": x["Timestamp"].isoformat(), "what": x["HistorySummary"], "data": json.loads(x["HistoryData"])} for x in h]}
    json.dump(res, open(os.path.join(OUT, f"alarms-{run}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    cur.pop(host, None)
    if all(v["history"] is not None for v in res.values()):
        aws("delete_alarms", AlarmNames=[f"lab-d1-{run}-{n}" for _, n in names])
        log("기록 받고 알람 지움", run)
    else:
        log("기록을 못 받은 알람이 있어 지우지 않음", run)


def stream(ip, path, q):
    n = 0
    while True:
        p = subprocess.Popen(["ssh", "-n", "-i", KEY, "-o", "StrictHostKeyChecking=accept-new", "-o", "UserKnownHostsFile=" + os.path.join(OUT, "kh").replace("\\", "/"), "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=20", "-o", "LogLevel=ERROR",
                              f"ec2-user@{ip}", f"sudo sh -c 'touch {path}; exec tail -n +{n + 1} -F {path} 2>/dev/null'"], stdout=subprocess.PIPE, text=True, encoding="utf-8")
        for line in p.stdout:
            n += 1
            q.put(json.loads(line))
        log("연결 끊김, 다시 잇는다", ip, n)
        time.sleep(5)


def host_loop(host, iid, ip):
    q = queue.Queue()
    threading.Thread(target=stream, args=(ip, "/root/d1/queue.jsonl", q), daemon=True).start()
    while True:
        x = q.get()
        batch = []
        while True:  # 밀린 것은 묶어 한 번에
            if "mark" in x:
                break
            batch.append((x["t"], x["put"]))
            run = x["run"]
            if q.empty() or len(batch) >= 40:
                x = None
                break
            x = q.get()
        if batch:
            put(run, batch)
        if x and x["mark"] == "begin":
            threading.Thread(target=begin, args=(host, iid, x["run"]), daemon=True).start()
        elif x and x["mark"] == "end":
            end(host, iid, x["run"])


def check_loop():
    q = queue.Queue()
    threading.Thread(target=stream, args=(CHK, "/root/d1/queue.jsonl", q), daemon=True).start()
    while True:
        xs = [q.get()]
        time.sleep(1)
        while not q.empty():
            xs.append(q.get())
        by = {}
        for x in xs:
            if x["host"] in cur and time.time() - x["t"] < 600:
                by.setdefault(cur[x["host"]], []).append((x["t"], x["put"]))
        for run, items in by.items():
            threading.Thread(target=put, args=(run, items), daemon=True).start()


for h in HOSTS:
    threading.Thread(target=host_loop, args=h, daemon=True).start()
threading.Thread(target=check_loop, daemon=True).start()
while not os.path.exists(os.path.join(OUT, "STOP")):
    time.sleep(2)
