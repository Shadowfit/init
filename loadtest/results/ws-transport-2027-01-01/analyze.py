"""A=HTTP 5장·330ms, B=WebSocket 5장·330ms, C=HTTP 10장·660ms. 이 폴더에서 python analyze.py."""
import glob, json, statistics as st

for n in (168, 252):
    for arm in "ABC":
        L = [l for f in sorted(glob.glob(f"raw/a[1-3]-{arm}.json")) for l in json.load(open(f, encoding="utf-8"))["levels"] if l["sessions"] == n]
        med = lambda f: st.median(f(l) for l in L)
        c = [l["cpu_cores"]["shadowfit-ai"] for l in L]
        print(f"{n} {arm} 판{len(L)} AI {st.median(c):.2f} ({min(c):.2f}~{max(c):.2f}) nginx {med(lambda l: l['cpu_cores']['shadowfit-ai-nginx']):.2f} "
              f"백엔드 {med(lambda l: l['cpu_cores']['shadowfit-backend']):.2f} 호스트 {med(lambda l: l['host_busy_pct']):.1f}% "
              f"p50 {med(lambda l: l['frames_ms']['p50']):.1f} p95 {[l['frames_ms']['p95'] for l in L]} 요청수 {[l['frames_ms']['n'] for l in L]} "
              f"wall {[l['drive_wall_sec'] for l in L]} 오류 {[l['errors'] for l in L]} 건너뜀 {[l['skipped'] for l in L]} 열림 {[l['opened'] for l in L]} "
              f"rep {[(l['db_status'].get('COMPLETED', {}).get('total_reps'), l['reps_client']) for l in L]}")
