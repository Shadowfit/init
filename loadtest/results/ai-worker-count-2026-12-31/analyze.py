"""워커 수 비교 표 — `python analyze.py` (이 폴더에서). d0 은 버림판. 값은 3판 중앙값, 괄호는 범위."""
import glob, json, statistics as st
from pathlib import Path
R = Path(__file__).parent / "raw"
rows = {}
bad = []
for f in sorted(glob.glob(str(R / "[abc][0-9]-w*.json"))):
    w = int(Path(f).stem.split("-w")[1])
    for l in json.load(open(f, encoding="utf-8"))["levels"]:
        rows.setdefault((l["sessions"], w), []).append(l)
        done = l["db_status"].get("COMPLETED", {})
        if (l["opened"] != l["sessions"] or l["errors"] or l["not_closed"] or l["end_fail"] or done.get("total_reps") != l["reps_client"]
                or any(v != ["false", 0] for v in l["oom_restarts"].values())):
            bad.append((Path(f).stem, l["sessions"], l["opened"], l["errors"], l["not_closed"], l["end_fail"], done, l["reps_client"]))
def med(ls, fn, d=0):
    v = [fn(l) for l in ls]
    return f"{st.median(v):.{d}f} ({min(v):.{d}f}~{max(v):.{d}f})"
print("sessions workers n | p50 | p95 | AI cores | AI peak MiB | AI anon MiB | drain s")
for (s, w), ls in sorted(rows.items()):
    print(s, w, len(ls), "|", med(ls, lambda l: l["frames_ms"]["p50"], 1), "|", med(ls, lambda l: l["frames_ms"]["p95"]), "|",
          med(ls, lambda l: l["cpu_cores"]["shadowfit-ai"], 2), "|", med(ls, lambda l: l["mem_peak_mib"]["shadowfit-ai"]), "|",
          med(ls, lambda l: l["mem_anon_mib"]["shadowfit-ai"]), "|", med(ls, lambda l: l["drain_sec"], 1))
print("bad:", bad)
