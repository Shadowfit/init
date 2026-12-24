"""analyze.py <out> — 판마다 세션 15개(반복 있음 10, 없음 5)의 끝 모습: 정식 결과로 완료 / 안전망으로 완료 / 실패, 저장된 반복 수."""
import collections, gzip, json, re, sys
from pathlib import Path


def rd(p):
    h, *b = [l.split("\t") for l in p.read_text(encoding="utf-8").splitlines()]
    return {x[0]: dict(zip(h, x)) for x in b}


def kind(x):
    if x["status"] != "COMPLETED":
        return x["status"]
    return "안전망 완료" if x["completed_without_ai"] == "1" else "정식 완료"


for d in sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "after_sweep.tsv").exists()):
    ev = [l.split("\t") for l in (d / "events.tsv").read_text().splitlines()]
    seen = {str(s["id"]): s["reps_seen_by_app"] for s in json.loads((d / "sessions.json").read_text())}
    b, a = rd(d / "before_sweep.tsv"), rd(d / "after_sweep.tsv")
    t0 = float(next(e[0] for e in ev if e[1] == "ended"))
    print(f"\n## {d.name}  " + " ".join(f"{e[1]}@{float(e[0]) - t0:.0f}s" for e in ev))
    for name, ids in (("반복 있음", [i for i in seen if seen[i]]), ("반복 없음", [i for i in seen if not seen[i]])):
        c = lambda t: dict(collections.Counter(kind(t[i]) for i in ids))
        print(f"  {name} {len(ids)}건: 종료 130초 뒤 {c(b)} → 안전망 뒤 {c(a)}; 앱이 본 반복 {sum(seen[i] for i in ids)}, 기록된 반복 {sum(int(a[i]['total_reps']) for i in ids)}")
    done = {}
    for l in (d / "status.tsv").read_text().splitlines():
        t, i, st, _ = l.split("\t")
        if st == "COMPLETED":
            done.setdefault(i, float(t) - t0)
    v = sorted(done[i] for i in done if kind(b[i]) == "정식 완료")
    if v:
        print(f"  정식 완료 시각(종료 뒤) {v[0]:.0f}~{v[-1]:.0f}초")
    log = gzip.open(d / "ai.log.gz", "rt", encoding="utf-8", errors="replace").read()
    w = [float(x) for x in re.findall(r"spool write session=\d+ ms=([\d.]+)", log)]
    if w:
        n = (d / "spool_at_kill.txt").read_text().count(".pb")
        print(f"  파일 보관 {len(w)}건 중앙 {sorted(w)[len(w)//2]:.1f}ms 최대 {max(w):.1f}ms, 죽을 때 남은 파일 {n}, 재전송 시도 {log.count('spool replay')}")
