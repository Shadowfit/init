"""analyze.py <out>... — 판마다 구간(정상/느림/회복)별 응답 시간·실패, 서킷, 스레드, 종료 알림이 밀린 정도를 낸다."""
import collections, datetime, re, sys
from pathlib import Path

for out in sys.argv[1:]:
    for d in sorted(p for p in Path(out).iterdir() if (p / "events.tsv").exists()):
        ev = [l.split("\t") for l in (d / "events.tsv").read_text().splitlines()]
        T = [float(e[0]) for e in ev]
        seg = lambda t: None if t < T[0] or t >= T[3] else sum(t >= x for x in T[1:3])
        print(f"\n## {d.name}  {' → '.join(f'{e[1]}@{int(t - T[0])}s' for e, t in zip(ev, T))}")
        rows = collections.defaultdict(list)
        for l in (d / "requests.tsv").read_text().splitlines():
            t, name, _, st, sec = l.split("\t")
            if seg(float(t)) is not None:
                rows[name, seg(float(t))].append((st, float(sec)))
        for name in ("start", "reattach", "end", "list", "active"):
            c = []
            for s in range(3):
                r = rows[name, s]
                v = sorted(x[1] for x in r)
                bad = collections.Counter(x[0] for x in r if not x[0].startswith("2"))
                c.append(f"{len(r)}건 p50 {v[len(v)//2]:.2f} p95 {v[int(len(v)*.95)]:.2f}초 실패 {dict(bad) or 0}" if v else "-")
            print(f"  {name:9}" + " | ".join(c))
        peak, state, last = collections.defaultdict(float), {}, {}
        for l in (d / "prom.txt").read_text().splitlines():
            t, m, v = re.match(r"(\d+) (.+) (\S+)$", l).groups()
            s = seg(float(t))
            if 'state="' in m:
                if v == "1.0":
                    w, st = re.search(r'name="(aiServer-\d)",state="(\w+)"', m).groups()
                    if state.get(w) != st:
                        print(f"  서킷 {w} {state.get(w, '-')} → {st} +{int(float(t) - T[0])}s")
                    state[w] = st
            elif "_count" in m or "_sum" in m:
                last[m] = float(v)
            elif s is not None:
                k = re.sub(r'name="|"|pool="HikariPool-1|[{}]', " ", m).strip()
                peak[k, s] = max(peak[k, s], float(v))
        for k in sorted({k for k, _ in peak}):
            vals = [peak[k, s] for s in range(3)]
            if max(vals) > 1:
                print(f"  최대 {k}: {vals}")
        print("  AI 호출 " + ", ".join(f"{re.sub('.*outcome=|,rpc=|[{}]', ' ', m).strip()}: {int(v)}" for m, v in sorted(last.items()) if "_count" in m))
        # 종료 알림(STOP_ANALYSIS)만 본다 — 서킷이 열리면 자동 재부착 행도 같은 표에 쌓이므로 섞지 않는다
        rd = lambda f: [dict(zip(h, x)) for h, *b in [[l.split("\t") for l in (d / f).read_text(encoding="utf-8").splitlines()]] for x in b]
        ts = lambda x: datetime.datetime.fromisoformat(x + "+09:00").timestamp()
        o = rd("outbox_rows.tsv")
        for s, nm in enumerate(("정상", "느림", "회복")):
            r = [x for x in o if x["event_type"] == "STOP_ANALYSIS" and seg(ts(x["created_at"])) == s]
            w = sorted(ts(x["sent_at"]) - ts(x["created_at"]) for x in r if x["sent_at"] != "NULL")
            print(f"  종료 알림 {nm}에 생긴 {len(r)}건: 전달 {len(w)}건 " + (f"(기다린 시간 중앙 {w[len(w)//2]:.0f} 최대 {w[-1]:.0f}초)" if w else "(기다린 시간 표본 없음)") + f", 포기 {sum(x['status'] == 'FAILED' for x in r)}건, 덤프 때 아직 대기 {sum(x['status'] in ('PENDING', 'PROCESSING') for x in r)}건")
        sent = [ts(x["sent_at"]) for x in o if x["event_type"] == "STOP_ANALYSIS" and x["sent_at"] != "NULL" and ts(x["sent_at"]) - ts(x["created_at"]) > 3]
        print(f"  3초 넘게 밀린 종료 알림이 마지막으로 나간 때: 지연이 풀린 뒤 {max(sent) - T[2]:+.0f}초" if sent else "  3초 넘게 밀린 종료 알림 없음")
        print(f"  자동 재부착 행 {sum(x['event_type'] == 'REATTACH_ANALYSIS' for x in o)}건")
        ss = rd("sessions.tsv")
        print("  세션 " + ", ".join(f"{nm}에 시작 {sum(k[0] == s for k in q.elements())}건 중 실패 {q[s, 'FAILED']}" for q in [collections.Counter((seg(ts(x["created_at"])), x["status"]) for x in ss)] for s, nm in enumerate(("정상", "느림", "회복"))))
