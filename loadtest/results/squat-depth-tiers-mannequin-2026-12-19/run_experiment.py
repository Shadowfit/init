"""깊이 단계 마네킹 실험 — 단계별 기준(하프·패러렐·풀)을 마네킹으로 만들고, 여러 깊이의 «가짜 사용자» 반복을
실제 AI 코드(SquatCounter · compute_sync_rate)로 세고 채점한다.

    cd ai-server && .venv/Scripts/python ../loadtest/results/squat-depth-tiers-mannequin-2026-12-19/run_experiment.py

어떻게 마네킹 동작을 다시 만드나
  앱의 마네킹(frontend/components/exercise/mannequin/sceneHtml.ts poseSquat)은 매 순간 «깊이 값» dp(0~1) 하나로
  골반 내림·뒤로 빼기·몸통 숙임을 정하고(전부 dp 에 비례) 무릎은 2-링크 IK 로 푼다. 발목은 고정이다.
  그래서 관절 위치는 dp 만의 함수다. 기준 픽스처(frontend/lib/motion/fixtures/reference_squat.json — 지금 운영 기준을
  만든 그 샘플)의 각 샘플 시각에서 dp 를 계산하면 «dp → 관절» 표가 나오고, 최고 깊이 D 인 반복은 dp' = D·dp(t) 로
  그 표를 읽어 만든다. 장면을 다시 돌리지 않고 장면이 낸 값을 보간한다(보간 오차는 출력 맨 위에 찍는다).

가짜 사용자
  · 최저 무릎각 K = 60~155°(5° 간격)가 되게 D 를 고른 반복
  · 3fps 로 찍는다(앱 온디바이스 경로와 같은 빈도), 찍는 위상 3가지
  · 관절 좌표에 가우스 잡음(σ, 정규화 좌표) · 카메라 방향 0°(측면)·30°·45°
  · 같은 마네킹 몸이라 무릎·고관절이 함께 움직이는 비율이 기준과 똑같다 — 실제 사람은 다르다(한계)
"""
import json
import math
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "ai-server"))
from app.core.angle_calculator import extract_angles  # noqa: E402
from app.core.dtw_calculator import compute_sync_rate  # noqa: E402
from app.core.squat_counter import DEPTH_MODE_THRESHOLDS, SquatCounter  # noqa: E402
from app.models.pose import Landmark  # noqa: E402

SQUAT_DEPTH = [(0.9, 0, 0), (1.3, 0, 1), (0.5, 1, 1), (1.2, 1, 0), (0.3, 0, 0)]  # sceneHtml.ts SQUAT.depth
PERIOD = sum(s[0] for s in SQUAT_DEPTH)
IDX = {"lShoulder": 11, "rShoulder": 12, "lHip": 23, "rHip": 24, "lKnee": 25, "rKnee": 26, "lAnkle": 27, "rAnkle": 28}
NAMES = list(IDX)


def ease(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def track(t):
    t = t % PERIOD
    for length, a, b in SQUAT_DEPTH:
        if t <= length:
            return a + (b - a) * ease(t / length)
        t -= length
    return SQUAT_DEPTH[-1][2]


# ── dp → 관절 표 ────────────────────────────────────────────────
fixture = json.loads((ROOT / "frontend/lib/motion/fixtures/reference_squat.json").read_text(encoding="utf-8"))["cycles"][0]
T0 = fixture.get("t0", 0.0)
rows = []
for s in fixture["samples"]:
    dp = track(T0 + s["t"])
    rows.append((dp, np.array([s["joints"][n] for n in NAMES], dtype=float)))  # (8, 3) [x 좌우, y 높이, z 앞뒤]
# 내려가는 구간(0.9~2.2초)만 쓴다 — 올라오는 구간도 같은 dp 면 같은 자세라 겹치지만, 표는 한 번만 있으면 된다
desc = [(dp, j) for (dp, j), s in zip(rows, fixture["samples"]) if 0.85 <= (T0 + s["t"]) % PERIOD <= 2.25]
desc.sort(key=lambda r: r[0])
DP = np.array([r[0] for r in desc])
J = np.stack([r[1] for r in desc])


def joints_at(dp):
    out = np.empty((8, 3))
    for i in range(8):
        for k in range(3):
            out[i, k] = np.interp(dp, DP, J[:, i, k])
    return out


def project(j, view_deg=0.0, noise=0.0, rng=None):
    """시상면 투영(make-ref-sql.cjs 와 같은 배율 0.45). view_deg 만큼 카메라를 정면 쪽으로 돌린다(0 = 측면)."""
    th = math.radians(view_deg)
    lms = []
    for n, (x, y, z) in zip(NAMES, j):
        u = z * math.cos(th) + x * math.sin(th)
        px, py = 0.5 + u * 0.45, 0.95 - y * 0.45
        if noise and rng is not None:
            px += rng.normal(0, noise)
            py += rng.normal(0, noise)
        lms.append(Landmark(index=IDX[n], x=px, y=py, z=0.0, visibility=1.0))
    return lms


def knee_of(lms):
    a = extract_angles(lms, "squat", 1.0)
    return (a[0] + a[1]) / 2


def min_knee_for(D, view=0.0):
    return min(knee_of(project(joints_at(D * track(t)), view)) for t in np.arange(0.9, 2.8, 0.01))


def depth_for_knee(target, view=0.0):
    lo, hi = 0.0, 1.0
    for _ in range(40):
        mid = (lo + hi) / 2
        if min_knee_for(mid, view) > target:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def reference_angles(D):
    return [extract_angles(project(joints_at(D * track(T0 + t))), "squat", 1.0) for t in np.arange(0, PERIOD + 1e-9, 0.1)]


def user_rep(D, *, view, noise, phase, slow, rng):
    """한 반복(3fps). 반환: (각도 목록, 시각 목록, 랜드마크 목록) — 시작·끝 선 자세 포함."""
    dt = 1 / 3
    frames = []
    t = phase
    while t <= PERIOD * slow + 1e-9:
        lms = project(joints_at(D * track(t / slow)), view, noise, rng)
        frames.append((t, lms))
        t += dt
    return frames


def run_counter(mode, reps):
    c = SquatCounter(DEPTH_MODE_THRESHOLDS[mode])
    t_off = 0.0
    for frames in reps:
        for t, lms in frames:
            c.update(lms, t_off + t, 1.0)
        t_off += frames[-1][0] + 1 / 3
    return c.rep_count


def rep_sync(ref, frames):
    """분석기처럼 «선 자세를 떠난 프레임 ~ 다시 선 프레임» 을 반복 프레임으로 본다(무릎 155° 아래를 움직임으로)."""
    ang = [extract_angles(l, "squat", 1.0) for _, l in frames]
    times = [t for t, _ in frames]
    moving = [i for i, a in enumerate(ang) if (a[0] + a[1]) / 2 < 155]
    if not moving:
        return float("nan")
    i0, i1 = max(0, moving[0] - 1), min(len(ang) - 1, moving[-1] + 1)
    return compute_sync_rate(ref, ang[i0:i1 + 1], user_times=times[i0:i1 + 1])


def main():
    # 0) 보간 확인: D=1 로 다시 만든 반복이 픽스처 원본과 얼마나 다른가
    errs = [np.abs(joints_at(track(T0 + s["t"])) - np.array([s["joints"][n] for n in NAMES])).max() for s in fixture["samples"]]
    print(f"보간 확인 — 픽스처 {len(fixture['samples'])}샘플, 관절 위치 최대 오차 {max(errs) * 1000:.1f} mm, "
          f"D=1 최저 무릎 {min_knee_for(1.0):.1f}° (운영 기준 71.2°)")

    tiers = {"하프": 125.0, "패러렐": 95.0, "풀": None}
    refs = {}
    for name, knee in tiers.items():
        D = 1.0 if knee is None else depth_for_knee(knee)
        refs[name] = (D, reference_angles(D))
        ra = np.array(refs[name][1])
        print(f"기준 {name}: D={D:.3f}  최저 무릎 {((ra[:, 0] + ra[:, 1]) / 2).min():.1f}°  최저 고관절 {((ra[:, 2] + ra[:, 3]) / 2).min():.1f}°")

    out = {"refs": {k: {"D": v[0], "min_knee": float(np.min((np.array(v[1])[:, 0] + np.array(v[1])[:, 1]) / 2))} for k, v in refs.items()},
           "rows": []}
    rng = np.random.default_rng(20261219)
    knees = list(range(60, 156, 5))
    conds = [("측면", 0.0), ("30°", 30.0), ("45°", 45.0)]
    NOISE = 0.004
    for cname, view in conds:
        print(f"\n== 카메라 {cname}, 잡음 σ={NOISE} (정규화 좌표), 3fps, 위상 3가지 × 속도 2가지(1.0·1.4배 느리게) 평균")
        print(f"{'목표 K':>6} {'실제 K':>6} | {'하프 기준':>8} {'패러렐 기준':>10} {'풀 기준':>8} | 셈 HALF  FULL")
        for K in knees:
            D = depth_for_knee(K)  # 측면 기준으로 고른 깊이 — 다른 각도에서는 같은 동작을 다르게 본다
            scores = {n: [] for n in refs}
            reps_for_count = []
            seen = []
            for phase in (0.0, 0.11, 0.22):
                for slow in (1.0, 1.4):
                    frames = user_rep(D, view=view, noise=NOISE, phase=phase, slow=slow, rng=rng)
                    reps_for_count.append(frames)
                    seen.append(min(knee_of(l) for _, l in frames))
                    for n, (_, ref) in refs.items():
                        scores[n].append(rep_sync(ref, frames))
            half_n = run_counter("HALF", reps_for_count)
            full_n = run_counter("FULL", reps_for_count)
            m = {n: float(np.nanmean(v)) for n, v in scores.items()}
            print(f"{K:>6} {np.mean(seen):>6.1f} | {m['하프']:>8.1f} {m['패러렐']:>10.1f} {m['풀']:>8.1f} | "
                  f"{half_n:>2}/6  {full_n:>2}/6")
            out["rows"].append({"camera": cname, "target_knee": K, "seen_knee": float(np.mean(seen)),
                                "sync": m, "sync_min": {n: float(np.nanmin(v)) for n, v in scores.items()},
                                "count_half": half_n, "count_full": full_n, "reps": 6})
    (Path(__file__).parent / "results.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=1).replace("NaN", "null"), encoding="utf-8")


if __name__ == "__main__":
    main()
