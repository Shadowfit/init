"""run.sh 가 받은 값을 같은 간격으로 실제 CloudWatch 에 넣고 알람이 우는지 본다. PC 에서 돈다(aws CLI).   replay.py <결과 폴더>
세 벌을 함께 넣는다. 지표는 ShadowFitLab1661, 알람은 lab-1661-<벌>. 운영 이름 공간과 알람은 건드리지 않고, 끝나면 알람을 지운다. 알림은 보내지 않는다."""
import json
import re
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

OUT = Path(sys.argv[1])
TF = (Path(__file__).parents[2] / "terraform" / "alarm.tf").read_text(encoding="utf-8")
BLOCK = re.search(r"\n    ai-slow-requests = \{\n(.*?)\n    \}", TF, re.S).group(1)
RULE = {k: re.search(rf"{k}\s*= (\d+)", BLOCK).group(1) for k in ("threshold", "period", "periods")}
RUNS = [d.name for d in sorted(OUT.iterdir()) if (d / "values.tsv").exists()]


def rows(path: Path) -> list[list[str]]:
    return [x.split("\t") for x in path.read_text(encoding="utf-8").split("\n") if x]


def aws(*args: str) -> str:
    return subprocess.run(["aws", "--region", "ap-northeast-2", "cloudwatch", *args], check=True, capture_output=True, text=True, encoding="utf-8").stdout


def play(run: str, result: dict) -> None:
    events = {b: int(a) for a, b in rows(OUT / run / "events.tsv")}
    values = [(int(a), v) for a, v in rows(OUT / run / "values.tsv")]
    name, dim = f"lab-1661-{run}", f"Name=Run,Value={run}"
    aws("put-metric-alarm", "--alarm-name", name, "--namespace", "ShadowFitLab1661", "--metric-name", "AiSlowRequests", "--dimensions", dim, "--statistic", "Sum",
        "--threshold", RULE["threshold"], "--period", RULE["period"], "--evaluation-periods", RULE["periods"],
        "--comparison-operator", "GreaterThanThreshold", "--treat-missing-data", "notBreaching")
    shift = time.time() + 2 - values[0][0]  # 기록한 시각 + shift = 지금
    late = []
    for t, v in values:
        time.sleep(max(0, t + shift - time.time()))
        if v.isdigit():
            aws("put-metric-data", "--namespace", "ShadowFitLab1661", "--metric-name", "AiSlowRequests", "--dimensions", f"Run={run}", "--unit", "Count", "--value", v)
        late.append(round(time.time() - t - shift, 1))
    time.sleep(90)  # 마지막 값을 평가할 때까지
    hist = json.loads(aws("describe-alarm-history", "--alarm-name", name, "--history-item-type", "StateUpdate", "--output", "json"))["AlarmHistoryItems"]
    result[run] = {"rule": RULE, "events": {k: a + shift for k, a in events.items()}, "values": [v for _, v in values], "late_sec": late,
                   "alarm": sorted([datetime.fromisoformat(h["Timestamp"]).timestamp(), h["HistorySummary"].split(" to ")[-1]] for h in hist)}


def main() -> None:
    result: dict = {}
    try:
        ts = [threading.Thread(target=play, args=(r, result)) for r in RUNS]
        [t.start() for t in ts]
        [t.join() for t in ts]
    finally:
        aws("delete-alarms", "--alarm-names", *[f"lab-1661-{r}" for r in RUNS])
    (OUT / "alarm.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")


main()
