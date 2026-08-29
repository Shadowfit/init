"""mediapipe-tasks-api-migration.md ② — legacy(`PoseDetector`) vs 신버전(`TasksPoseDetector`)
패리티 검증.

이 스크립트는 **읽기 전용**이다 — `PoseDetector`·`angle_calculator.py`·`squat_analyzer.py`
어느 것도 안 고친다. 둘을 나란히 돌려서 같은 입력에 얼마나 다르게 반응하는지만 잰다.

왜 합성 프레임인가: `measure_ai_concurrency.py`(loadtest/)의 방식을 그대로 가져왔다 —
사람 비율로 그린 인체, 서 있는 자세부터 시작해 트래킹을 잡은 뒤 앉는다(콜드 스타트에서
완전히 앉은 자세부터 시작하면 검출 자체가 실패한다, 2026-08-09 확인 사례와 같은 이유).

무엇을 재는가:
  ① 랜드마크 33개의 x·y·z·visibility 차이(평균·최대)
  ② `calculate_angle`(legacy 코드 그대로 재사용, 안 고침)로 낸 무릎·엉덩이 각도 차이 —
     특히 #217이 지적한 z축 민감도가 API 전환에서도 재현되는지가 관심사
  ③ 검출 성공/실패 자체가 갈리는 프레임이 있는지(한쪽만 None)

사용법:
  cd ai-server && .venv/Scripts/python.exe scripts/pose_api_parity_check.py
"""

from __future__ import annotations

import statistics
import sys

import cv2
import numpy as np

sys.path.insert(0, ".")

from app.core.angle_calculator import calculate_angle  # noqa: E402  (읽기 전용 재사용)
from app.core.mediapipe_detector import PoseDetector, TasksPoseDetector  # noqa: E402
from app.models.pose import Landmark  # noqa: E402

# MediaPipe Pose 랜드마크 인덱스(공식 문서 기준) — angle_calculator 호출용.
LEFT_HIP, LEFT_KNEE, LEFT_ANKLE = 23, 25, 27


def figure(h=480, w=640, squat=0.0, skin=(180, 150, 130), bg=(230, 230, 230)):
    """`measure_ai_concurrency.py`의 합성 인체 생성 로직을 그대로 가져왔다(원본 손 안 댐)."""
    img = np.full((h, w, 3), bg, np.uint8)
    cx = w // 2
    top = int(h * 0.08)
    H = int(h * 0.87)
    bot = top + H
    head_r = int(H / 15)
    hip_y = top + int(H * (0.52 + 0.18 * squat))
    knee_y = top + int(H * (0.75 + 0.05 * squat))
    knee_x = int(H * 0.10 * squat)
    sh_y = top + int(H * 0.26)

    cv2.circle(img, (cx, top + head_r), head_r, skin, -1)
    cv2.line(img, (cx, top + 2 * head_r), (cx, hip_y), skin, int(H * 0.11))
    cv2.line(img, (cx - int(H * 0.09), sh_y), (cx + int(H * 0.09), sh_y), skin, int(H * 0.05))
    for s in (-1, 1):
        sx = cx + s * int(H * 0.09)
        cv2.line(img, (sx, sh_y), (sx + s * int(H * 0.04), sh_y + int(H * 0.16)), skin, int(H * 0.045))
        cv2.line(img, (sx + s * int(H * 0.04), sh_y + int(H * 0.16)),
                 (sx + s * int(H * 0.02), sh_y + int(H * 0.30)), skin, int(H * 0.04))
        hx = cx + s * int(H * 0.05)
        cv2.line(img, (hx, hip_y), (hx + knee_x, knee_y), skin, int(H * 0.06))
        cv2.line(img, (hx + knee_x, knee_y), (hx, bot), skin, int(H * 0.05))
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)


def ground_truth_left_knee_angle(squat: float, h=480, w=640) -> float:
    """`figure()`가 실제로 그린 좌표에서 역산한 «진짜» 왼쪽 무릎 각도(2D, z=0).

    이게 정답인 이유: 추정이 아니라 이 스크립트가 **직접 그 좌표로 그렸다** — `figure()`의
    hip_y·knee_y·knee_x·bot 계산식을 그대로 재사용한다(s=-1, 왼쪽 다리).
    z는 원리적으로 «정답이 없다» — 평면에 그린 그림이라 실제 깊이가 없고, 두 검출기가 내는
    z는 둘 다 단안 깊이 **추정**(모델이 지어낸 값)이다. 그래서 이 함수는 x·y 평면 각도만 잰다.
    """
    top = int(h * 0.08)
    H = int(h * 0.87)
    bot = top + H
    hip_y = top + int(H * (0.52 + 0.18 * squat))
    knee_y = top + int(H * (0.75 + 0.05 * squat))
    knee_x = int(H * 0.10 * squat)
    hx = w // 2 + (-1) * int(H * 0.05)  # s=-1, 왼쪽 다리

    hip = Landmark(index=LEFT_HIP, x=hx / w, y=hip_y / h, z=0.0, visibility=1.0)
    knee = Landmark(index=LEFT_KNEE, x=(hx + knee_x) / w, y=knee_y / h, z=0.0, visibility=1.0)
    ankle = Landmark(index=LEFT_ANKLE, x=hx / w, y=bot / h, z=0.0, visibility=1.0)
    return calculate_angle(hip, knee, ankle)


def flatten_to_2d(lm: Landmark) -> Landmark:
    """z를 0으로 눌러 2D 각도를 낸다 — legacy·tasks가 «평면상으로는» 얼마나 맞는지 보려고."""
    return Landmark(index=lm.index, x=lm.x, y=lm.y, z=0.0, visibility=lm.visibility)


def squat_cycle(n=20):
    """서 있음(0) → 완전히 앉음(1) → 서 있음(0). 콜드 스타트를 서 있는 자세로 둔다."""
    half = n // 2
    down = [i / half for i in range(half + 1)]
    up = [1 - i / half for i in range(1, half + 1)]
    squats = down + up
    return [figure(squat=s) for s in squats], squats


def by_index(landmarks: list[Landmark]) -> dict[int, Landmark]:
    return {lm.index: lm for lm in landmarks}


def main():
    legacy = PoseDetector()
    tasks = TasksPoseDetector()

    frames, squats = squat_cycle(n=20)

    coord_diffs = {"x": [], "y": [], "z": [], "visibility": []}
    knee_angle_pairs: list[tuple[float, float]] = []
    ground_truth_rows: list[tuple[float, float, float, float, float]] = []  # gt, legacy3d, tasks3d, legacy2d, tasks2d
    both_none = both_detected = only_legacy = only_tasks = 0

    for frame, squat in zip(frames, squats):
        r_legacy = legacy.detect(frame)
        r_tasks = tasks.detect(frame)

        if r_legacy is None and r_tasks is None:
            both_none += 1
            continue
        if r_legacy is None or r_tasks is None:
            (only_legacy if r_tasks is None else only_tasks)  # 아래서 카운트
            if r_legacy is None:
                only_tasks += 1
            else:
                only_legacy += 1
            continue

        both_detected += 1
        lm_legacy, lm_tasks = by_index(r_legacy), by_index(r_tasks)
        for idx in lm_legacy:
            if idx not in lm_tasks:
                continue
            a, b = lm_legacy[idx], lm_tasks[idx]
            coord_diffs["x"].append(abs(a.x - b.x))
            coord_diffs["y"].append(abs(a.y - b.y))
            coord_diffs["z"].append(abs(a.z - b.z))
            coord_diffs["visibility"].append(abs(a.visibility - b.visibility))

        if LEFT_HIP in lm_legacy and LEFT_KNEE in lm_legacy and LEFT_ANKLE in lm_legacy \
                and LEFT_HIP in lm_tasks and LEFT_KNEE in lm_tasks and LEFT_ANKLE in lm_tasks:
            angle_legacy = calculate_angle(lm_legacy[LEFT_HIP], lm_legacy[LEFT_KNEE], lm_legacy[LEFT_ANKLE])
            angle_tasks = calculate_angle(lm_tasks[LEFT_HIP], lm_tasks[LEFT_KNEE], lm_tasks[LEFT_ANKLE])
            knee_angle_pairs.append((angle_legacy, angle_tasks))

            gt = ground_truth_left_knee_angle(squat)
            angle_legacy_2d = calculate_angle(
                flatten_to_2d(lm_legacy[LEFT_HIP]), flatten_to_2d(lm_legacy[LEFT_KNEE]),
                flatten_to_2d(lm_legacy[LEFT_ANKLE]))
            angle_tasks_2d = calculate_angle(
                flatten_to_2d(lm_tasks[LEFT_HIP]), flatten_to_2d(lm_tasks[LEFT_KNEE]),
                flatten_to_2d(lm_tasks[LEFT_ANKLE]))
            ground_truth_rows.append((gt, angle_legacy, angle_tasks, angle_legacy_2d, angle_tasks_2d))

    legacy.close()
    tasks.close()

    print(f"프레임 {len(frames)}개 — 둘 다 검출 {both_detected} · 둘 다 실패 {both_none} "
          f"· legacy만 {only_legacy} · tasks만 {only_tasks}")

    print("\n랜드마크 좌표 차이(절대값, 정규화 0~1 스케일):")
    for axis, vals in coord_diffs.items():
        if not vals:
            continue
        print(f"  {axis}: mean={statistics.mean(vals):.4f}  max={max(vals):.4f}  n={len(vals)}")

    print("\n왼쪽 무릎 각도(legacy vs tasks, °) — #217의 z축 민감도가 재현되는지 확인:")
    for i, (a, b) in enumerate(knee_angle_pairs):
        flag = "  <-- 10도 이상 차이" if abs(a - b) >= 10 else ""
        print(f"  frame {i:2d}: legacy={a:7.2f}  tasks={b:7.2f}  diff={abs(a - b):6.2f}{flag}")

    if knee_angle_pairs:
        diffs = [abs(a - b) for a, b in knee_angle_pairs]
        print(f"\n  무릎각도 diff — mean={statistics.mean(diffs):.2f}° max={max(diffs):.2f}°")

    print("\n" + "=" * 78)
    print("정답 대조 — 합성 인체를 그린 좌표에서 역산한 «진짜» 2D 각도 vs 두 API")
    print("(z는 평면 그림이라 정답이 없다 — 3D는 참고용, 2D 줄이 진짜 정확도 비교다)")
    print("=" * 78)
    print(f"{'gt(2D)':>8} {'legacy3d':>9} {'tasks3d':>8} | {'legacy2d':>9} {'tasks2d':>8} | 더 가까운 쪽(2D)")
    legacy2d_errs, tasks2d_errs = [], []
    for gt, l3, t3, l2, t2 in ground_truth_rows:
        e_l, e_t = abs(l2 - gt), abs(t2 - gt)
        legacy2d_errs.append(e_l)
        tasks2d_errs.append(e_t)
        winner = "legacy" if e_l < e_t else ("tasks" if e_t < e_l else "동률")
        print(f"{gt:8.2f} {l3:9.2f} {t3:8.2f} | {l2:9.2f} {t2:8.2f} | {winner} (오차 legacy={e_l:.2f} tasks={e_t:.2f})")

    if legacy2d_errs:
        print(f"\n2D 평균절대오차(정답 대비) — legacy: {statistics.mean(legacy2d_errs):.2f}°"
              f"  tasks: {statistics.mean(tasks2d_errs):.2f}°")
        wins_legacy = sum(1 for e_l, e_t in zip(legacy2d_errs, tasks2d_errs) if e_l < e_t)
        wins_tasks = sum(1 for e_l, e_t in zip(legacy2d_errs, tasks2d_errs) if e_t < e_l)
        print(f"프레임별 승수 — legacy 더 정확: {wins_legacy}  tasks 더 정확: {wins_tasks}"
              f"  동률: {len(legacy2d_errs) - wins_legacy - wins_tasks}")


if __name__ == "__main__":
    main()
