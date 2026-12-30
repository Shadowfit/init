"""벌마다 지연 시작 → 울림, 지연 끝 → 풀림(초), 구간별 요청 수와 느린 요청 수를 낸다.   analyze.py <결과 폴더>"""
import json
import statistics
import sys
from pathlib import Path

out = Path(sys.argv[1])
alarm = json.loads((out / "alarm.json").read_text(encoding="utf-8")) if (out / "alarm.json").exists() else {}
for d in sorted(p for p in out.iterdir() if (p / "values.tsv").exists()):
    ev = [(int(a), b) for a, b in (x.split("\t") for x in (d / "events.tsv").read_text().split("\n") if x)]
    print(f"[{d.name}] 올린 값:", " ".join(x.split("\t")[1] for x in (d / "values.tsv").read_text(encoding="utf-8").split("\n") if x))
    if a := alarm.get(d.name):
        at, rang = a["events"], [t for t, s in a["alarm"] if s == "ALARM"]
        clear = [t for t, s in a["alarm"] if s == "OK" and rang and t > rang[0]]
        print("  알람:", f"지연 시작 {rang[0] - at['slow']:.0f}초 뒤 울림" if rang else "울리지 않음", f"· 지연 끝 {clear[0] - at['recover']:.0f}초 뒤 풀림" if clear else "",
              f"· 울린 횟수 {len(rang)} · 넣은 시각이 밀린 정도 최대 {max(a['late_sec'])}초")
    if not (d / "phone.tsv").exists():
        continue
    req = [(float(a), b, float(c)) for a, b, c in (x.split("\t") for x in (d / "phone.tsv").read_text().split("\n") if x.count("\t") == 2)]
    for (a, name), (b, _) in zip(ev, ev[1:]):
        r = [x for x in req if a <= x[0] < b]
        took = [x[2] for x in r]
        print(f"  {name:8} 1분에 {len(r) / (b - a) * 60:5.0f}건 · 중앙값 {statistics.median(took) * 1000:5.0f}ms · 최대 {max(took) * 1000:5.0f}ms · 1초 이상 {sum(t >= 1 for t in took):3}건 · 200 아님 {sum(x[1] != '200' for x in r)}건")
