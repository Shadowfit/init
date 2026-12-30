"""사람·발목을 놓쳤을 때 회차를 지켜 줄 시간을 고른다 (#1643).

  cd ai-server && PYTHONPATH=. python ../docs/verification/2026-12-30-lost-frame-grace/sweep.py out.json

«전» 은 고치기 전 규칙(놓치면 바로 버림)이다. 방식 두 가지를 본다:
- 이어 셈: 놓친 장을 오지 않은 것으로 본다
- 다시 셈: 회차는 지키되 바닥·선 자세에 머문 시간은 다시 센다
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace
from pathlib import Path
from unittest import mock

from app.core import squat_analyzer
from app.core.squat_counter import SquatCounter, SquatThresholds
from tests import landmark_noise as ln
from tests import rep_accuracy as ra

FAULTS = ("lose_person", "lose_window", "hide_blink", "hide_one_leg")
RULES = [("전", None)] + [(way, g) for way in ("이어 셈", "다시 셈") for g in (0.2, 0.3, 0.5, 0.7)]
_lose = SquatCounter.lose


def _drop_now(self, now, message=None):
    self.last_time = now
    self.invalidate(*([message] if message else []))
    return False


def _restart_dwell(self, now, message=None):
    kept = _lose(self, now, message)
    if kept:
        self.bottom_since = self.standing_since = None
    return kept


def measure(job):
    way, grace, rate, clip = job
    lose = {"전": _drop_now, "이어 셈": _lose, "다시 셈": _restart_dwell}[way]
    full = replace(SquatThresholds(), lost_grace_sec=grace or 0.3)
    with mock.patch.dict(squat_analyzer.DEPTH_MODE_THRESHOLDS, FULL=full), mock.patch.object(SquatCounter, "lose", lose), \
            mock.patch.object(ln, "FAULTS", {k: ln.FAULTS[k] for k in FAULTS}):
        return job, ln._measure((clip, rate, ln.TRIALS))[1]


def main():
    cases = {r: ln.subjects(r) for r in ("15", "5", "2")}
    jobs = [(way, g, r, c.clip) for way, g in RULES for r in cases for c in cases[r]]
    raw = {}
    with ProcessPoolExecutor() as pool:
        for (way, g, r, clip), out in pool.map(measure, jobs):
            raw.setdefault((way, g, r), {})[clip] = out
    rows = []
    with mock.patch.object(ln, "FAULTS", {k: ln.FAULTS[k] for k in FAULTS}):
        for (way, g, r), by_clip in raw.items():
            s = ln.summarize(cases[r], by_clip)
            for k in FAULTS:
                for x in s[k]["rows"]:
                    rows.append({"way": way, "grace": g, "rate": r, "fault": k, "size": x["size"], "correct": round(x["correct"], 4),
                                 "over": round(x["over"], 4), "form_changed": x["form_changed"],
                                 "shallow": sum(by_clip["shallow_01"][k][ln.FAULTS[k].sizes.index(x["size"])]["counts"])})
    Path(sys.argv[1]).write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
