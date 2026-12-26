"""B1 결과 요약: analyze.py <결과 폴더>. 판별 단계 시간·잃은 기록·쓰기 지연과 팔별 중앙값(최소~최대)."""
import json, statistics as st, sys
from collections import defaultdict
from pathlib import Path

arms = defaultdict(list)
f = lambda v: f"{st.median(v):.0f}({min(v):.0f}~{max(v):.0f})"
for d in sorted(p.parent for p in Path(sys.argv[1]).glob("*/DONE")):
    ev = {}
    for l in open(d / "events.tsv", encoding="utf-8"):
        t, n, *note = l.rstrip("\n").split("\t")
        ev[n] = (float(t), note[0] if note else "")
    at = lambda n: ev[n][0]
    r = json.loads((d / "result.json").read_text(encoding="utf-8"))
    rows = [l.rstrip("\n").split("\t") for l in open(d / "writes.tsv", encoding="utf-8")]
    lat = lambda a, b: sorted((float(x[1]) - float(x[0])) * 1000 for x in rows if a <= float(x[0]) < b)
    p = lambda v, q: v[min(len(v) - 1, int(len(v) * q))]
    spans = {"평소": (at("start"), at("delete")), "지우는 중": (at("delete"), at("deleted")), "복구 준비": (at("recover"), at("restored")), "옮기는 중": (at("restored"), at("done"))}
    s = {"삭제": at("deleted") - at("delete"), "찾기": at("found") - at("recover") if "found" in ev else 0,
         "직전 상태 만들기": at("restored") - at("recover"), "옮기기": at("done") - at("restored"), "복구 합계": at("done") - at("recover")}
    arms[d.name.rsplit("-", 1)[0]].append((s, r, {k: lat(*v) for k, v in spans.items()}))
    print(f"## {d.name}  " + "  ".join(f"{k} {v:.0f}초" for k, v in s.items()) + f"  binlog {ev['binlogs'][1]}")
    print("  쓰기 p95/최대 ms: " + "  ".join(f"{k} {p(v, .95):.0f}/{v[-1]:.0f}" for k, v in ((k, lat(*x)) for k, x in spans.items()) if v))
    print(f"  처음 행 {'모두 일치' if all(r['처음 행 일치'].values()) else '다름 ' + str(r['처음 행 일치'])}  넣음 {r['넣은 운동']}  잃음 {r['잃은 운동']}  값 다름 {r['값이 다른 운동']}"
          f"  사라진 수정 {r['대상이 없어 사라진 수정']}  쓰기 실패 {r['실패한 쓰기']}  모르는 운동 {r['모르는 운동']}  탈퇴 회원 {r['탈퇴 회원 기록']}")
print("# 요약 — 중앙값(최소~최대)")
for a, v in arms.items():
    print(f"{a:12} {len(v)}판  " + "  ".join(f"{k} {f([x[0][k] for x in v])}초" for k in v[0][0]))
    print("             잃음 " + "  ".join(f"{k} {f([x[1]['잃은 운동'][k] for x in v])}" for k in ("지우기 전", "지우는 중", "지운 뒤")) + f"  사라진 수정 {f([x[1]['대상이 없어 사라진 수정'] for x in v])}"
          + "  쓰기 최대 " + "  ".join(f"{k} {f([x[2][k][-1] for x in v])}ms" for k in v[0][2]))
