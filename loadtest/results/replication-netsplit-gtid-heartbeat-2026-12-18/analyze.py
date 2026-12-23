#!/usr/bin/env python3
"""rig.sh 원자료(samples.tsv · events.tsv)로 판마다 «언제 알아챘나» 를 계산한다.

신호 세 가지 — 모두 단절 시각(t_cut) 기준 초
  SBS     IO 스레드가 Yes 가 아니거나, Seconds_Behind_Source 가 NULL 이거나 THRESH_S 를 넘은 첫 표본
  HB      하트비트 지연(소스 현재 시각 − 리플리카에 반영된 하트비트 시각)이 THRESH_S 를 넘은 첫 표본
  GTID    THRESH_S 초 전의 소스 GTID 집합이 지금 리플리카 GTID 집합에 다 들어 있지 않은 첫 표본
          (= 소스가 THRESH_S 초 전에 커밋한 트랜잭션 중 아직 리플리카에 없는 것이 있다)
«Claude 선택(사용자 미확정)»: THRESH_S = 5초. 하트비트 0.5초·표본 약 1초 간격이라 평소 잡음보다 넉넉히 큰 값.
평소(pre 구간)에 같은 기준이 몇 번 울렸는지(오경보)도 같이 센다.

사용: python3 analyze.py <rig_out 디렉터리>
"""
import csv
import sys
from collections import defaultdict
from pathlib import Path

THRESH_S = 5.0


def parse_gtid(s):
    """'uuid:1-5:7,uuid2:1-3' → {uuid: [(1,5),(7,7)]}"""
    out = defaultdict(list)
    if not s or s == "NA":
        return out
    for part in s.replace("\n", "").split(","):
        part = part.strip()
        if not part:
            continue
        uuid, *ranges = part.split(":")
        for r in ranges:
            a, _, b = r.partition("-")
            out[uuid].append((int(a), int(b or a)))
    return out


def count_missing(src, rep):
    """src 에 있고 rep 에 없는 트랜잭션 수"""
    s, r = parse_gtid(src), parse_gtid(rep)
    missing = 0
    for uuid, sr in s.items():
        rr = sorted(r.get(uuid, []))
        for a, b in sr:
            n = b - a + 1
            for c, d in rr:
                lo, hi = max(a, c), min(b, d)
                if lo <= hi:
                    n -= hi - lo + 1
            missing += n
    return missing


def fnum(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def main(d):
    d = Path(d)
    samples = list(csv.DictReader(open(d / "samples.tsv", encoding="utf-8"), delimiter="\t"))
    events = list(csv.DictReader(open(d / "events.tsv", encoding="utf-8"), delimiter="\t"))
    by_trial = defaultdict(list)
    for s in samples:
        by_trial[s["trial"]].append(s)

    rows = []
    for e in events:
        ss = by_trial[e["trial"]]
        t_cut, t_heal = float(e["t_cut"]), float(e["t_heal"])
        hist = []  # (t_abs, src_gtid)
        first: dict[str, float | None] = {"sbs": None, "hb": None, "gtid": None}
        false_alarm = {"sbs": 0, "hb": 0, "gtid": 0}
        part_io, part_sbs = set(), set()
        max_missing = 0
        max_hb = 0.0
        recovered: dict[str, float | None] = {"hb": None, "gtid": None}
        for s in ss:
            t = float(s["t_abs"])
            rel = t - t_cut
            hist.append((t, s["src_gtid"]))
            old = [g for (tt, g) in hist if tt <= t - THRESH_S]
            src_old = old[-1] if old else None
            src_now, rep_hb = fnum(s["src_now"]), fnum(s["rep_hb"])
            hb_lag = (src_now - rep_hb) if (src_now is not None and rep_hb is not None) else None
            sbs = fnum(s["sbs"])
            sig = {
                "sbs": s["io"] != "Yes" or s["sbs"] in ("NULL", "", "NA") or (sbs is not None and sbs > THRESH_S),
                "hb": hb_lag is not None and hb_lag > THRESH_S,
                "gtid": src_old is not None and count_missing(src_old, s["rep_gtid"]) > 0,
            }
            missing_now = count_missing(s["src_gtid"], s["rep_gtid"])
            if s["phase"] == "pre":
                for k in sig:
                    false_alarm[k] += int(sig[k])
            if s["phase"] == "part":
                part_io.add(s["io"])
                part_sbs.add(s["sbs"])
                max_missing = max(max_missing, missing_now)
                if hb_lag is not None:
                    max_hb = max(max_hb, hb_lag)
                for k in sig:
                    if sig[k] and first[k] is None:
                        first[k] = rel
            if s["phase"] in ("post", "drain") and t >= t_heal:
                # 회복 = 해제 뒤 신호가 처음 꺼진 시각
                for k in ("hb", "gtid"):
                    if recovered[k] is None and not sig[k]:
                        recovered[k] = t - t_heal
        dur = float(e["t_stop"]) - float(e["t_load"]) - 5
        rows.append({
            "trial": e["trial"], "kind": e["kind"], "arm": e["arm"],
            "cfg": f'{e["net_timeout"]}·{e["hb_period"]}·{e["connect_retry"]}',
            "rows_per_s": round(int(e["rows_written"]) / dur) if dur > 0 else None,
            "part_io": "/".join(sorted(part_io)), "part_sbs": "/".join(sorted(part_sbs, key=str)),
            "first_sbs": first["sbs"], "first_hb": first["hb"], "first_gtid": first["gtid"],
            "fa_pre": f'{false_alarm["sbs"]}/{false_alarm["hb"]}/{false_alarm["gtid"]}',
            "max_missing_tx": max_missing, "max_hb_lag": round(max_hb, 1),
            "rec_hb": recovered["hb"], "rec_gtid": recovered["gtid"],
            "drained": e["drained"],
            "drain_after_stop": (float(e["t_drained"]) - float(e["t_stop"])) if e["t_drained"] != "NA" else None,
            "count": f'{e["src_count"]}/{e["rep_count"]}',
            "checksum_eq": e["src_checksum"] == e["rep_checksum"] and e["src_count"] == e["rep_count"],
        })

    cols = list(rows[0].keys())
    print("\t".join(cols))
    for r in rows:
        print("\t".join("-" if r[c] is None else (f"{r[c]:.1f}" if isinstance(r[c], float) else str(r[c])) for c in cols))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
