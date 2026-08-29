"""mediapipe-tasks-api-migration.md §6(b) — 합성 스틱맨이 아니라 실제 스쿼트 영상으로
legacy vs tasks 패리티를 재본다.

`pose_api_parity_check.py`(합성)와 다른 점: **정답(ground truth) 각도를 모른다** — 실제
사람 동작이라 "진짜 각도"를 계산으로 낼 수 없다. 그래서 여기선 legacy·tasks 가 서로
얼마나 벌어지는지, 그리고 §3-2가 세운 가설("tasks 가 깊은 스쿼트에서 덜 굽은 것처럼
과도하게 스무딩한다")이 합성 스틱맨 특유의 현상인지 실제 동작에서도 재현되는지만 본다.

읽기 전용 — legacy API·angle_calculator 어느 것도 안 고친다.

사용법:
  cd ai-server && .venv/Scripts/python.exe scripts/pose_api_parity_check_video.py <video_path>
"""

from __future__ import annotations

import statistics
import sys

import cv2
import numpy as np

sys.path.insert(0, ".")

from app.core.angle_calculator import calculate_angle  # noqa: E402
from app.core.mediapipe_detector import PoseDetector, TasksPoseDetector  # noqa: E402
from app.models.pose import Landmark  # noqa: E402

LEFT_HIP, LEFT_KNEE, LEFT_ANKLE = 23, 25, 27
RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE = 24, 26, 28


def by_index(landmarks: list[Landmark]) -> dict[int, Landmark]:
    return {lm.index: lm for lm in landmarks}


def flatten_to_2d(lm: Landmark) -> Landmark:
    return Landmark(index=lm.index, x=lm.x, y=lm.y, z=0.0, visibility=lm.visibility)


def knee_angle(lm_by_idx: dict[int, Landmark], hip_i: int, knee_i: int, ankle_i: int, flat: bool):
    if hip_i not in lm_by_idx or knee_i not in lm_by_idx or ankle_i not in lm_by_idx:
        return None
    a, b, c = lm_by_idx[hip_i], lm_by_idx[knee_i], lm_by_idx[ankle_i]
    if flat:
        a, b, c = flatten_to_2d(a), flatten_to_2d(b), flatten_to_2d(c)
    return calculate_angle(a, b, c)


def read_frames(video_path: str, stride: int = 1, target_width: int | None = None):
    """§3-6 통제 실험 — `target_width`를 주면 원본 가로세로비를 유지한 채 리사이즈한다.

    같은 영상·같은 프레임을 해상도만 바꿔 넣어야 "해상도가 원인인가"를 배경·각도·동작과
    분리해서 볼 수 있다 — 그래서 크롭·재인코딩이 아니라 단순 리사이즈만 한다.
    """
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"영상을 못 열었다: {video_path}")
    fps = cap.get(cv2.CAP_PROP_FPS)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    resize_note = f" -> resize to width={target_width}" if target_width else " (원본 해상도)"
    print(f"영상: {video_path}  fps={fps:.1f}  frames={n}  원본={src_w}x{src_h}{resize_note}  stride={stride}")
    idx = 0
    frames = []
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if idx % stride == 0:
            if target_width and target_width != src_w:
                target_h = int(src_h * target_width / src_w)
                frame = cv2.resize(frame, (target_width, target_h), interpolation=cv2.INTER_AREA)
            frames.append(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        idx += 1
    cap.release()
    return frames, fps


def compare_frames(frames: list[np.ndarray], fps: float, stride: int = 1) -> dict:
    """legacy·tasks 를 프레임 시퀀스에 통과시켜 요약 통계를 낸다(출력 없음, 재사용용).

    §3-6 해상도 스윕처럼 같은 로직을 여러 해상도에 반복 적용할 때 이 함수만 부른다.

    🔴 `fps`(+`stride`)로 `TasksPoseDetector`의 VIDEO 모드 타임스탬프 간격을 실제 영상과
    맞춘다 — 안 맞추면 스무딩 필터가 프레임 속도를 오판한다(§3 `TasksPoseDetector` docstring
    "타임스탬프 버그" 참고, 2026-08-28 정정).
    """
    legacy = PoseDetector()
    tasks = TasksPoseDetector(frame_interval_ms=1000.0 * stride / fps)

    coord_diffs = {"x": [], "y": [], "z": [], "visibility": []}
    rows = []
    both_none = both_detected = only_legacy = only_tasks = 0

    for i, frame in enumerate(frames):
        r_legacy = legacy.detect(frame)
        r_tasks = tasks.detect(frame)

        if r_legacy is None and r_tasks is None:
            both_none += 1
            continue
        if r_legacy is None or r_tasks is None:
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

        for side, (h, k, a_) in (("L", (LEFT_HIP, LEFT_KNEE, LEFT_ANKLE)),
                                  ("R", (RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE))):
            l3 = knee_angle(lm_legacy, h, k, a_, flat=False)
            t3 = knee_angle(lm_tasks, h, k, a_, flat=False)
            l2 = knee_angle(lm_legacy, h, k, a_, flat=True)
            t2 = knee_angle(lm_tasks, h, k, a_, flat=True)
            if None in (l3, t3, l2, t2):
                continue
            vis_l = lm_legacy[k].visibility
            vis_t = lm_tasks[k].visibility
            rows.append((i, side, l3, t3, l2, t2, vis_l, vis_t))

    legacy.close()
    tasks.close()

    best_side = max(("L", "R"), key=lambda s: statistics.mean(
        [(r[6] + r[7]) / 2 for r in rows if r[1] == s]) if any(r[1] == s for r in rows) else -1)
    side_rows = [r for r in rows if r[1] == best_side]
    diffs2d = [abs(r[4] - r[5]) for r in side_rows]

    return {
        "n_frames": len(frames),
        "both_detected": both_detected, "both_none": both_none,
        "only_legacy": only_legacy, "only_tasks": only_tasks,
        "coord_diffs": coord_diffs,
        "best_side": best_side,
        "side_rows": side_rows,
        "knee_diff_mean": statistics.mean(diffs2d) if diffs2d else None,
        "knee_diff_max": max(diffs2d) if diffs2d else None,
        "vis_by_side": {
            s: statistics.mean([(r[6] + r[7]) / 2 for r in rows if r[1] == s])
            for s in ("L", "R") if any(r[1] == s for r in rows)
        },
    }


def main():
    video_path = sys.argv[1] if len(sys.argv) > 1 else None
    if not video_path:
        print("사용법: pose_api_parity_check_video.py <video_path>")
        sys.exit(1)

    frames, fps = read_frames(video_path, stride=1)
    summary = compare_frames(frames, fps=fps, stride=1)
    _print_summary(video_path, frames, summary)


def _print_summary(video_path, frames, summary):
    coord_diffs = summary["coord_diffs"]

    print(f"\n프레임 {summary['n_frames']}개 — 둘 다 검출 {summary['both_detected']} "
          f"· 둘 다 실패 {summary['both_none']} · legacy만 {summary['only_legacy']} "
          f"· tasks만 {summary['only_tasks']}")

    print("\n랜드마크 좌표 차이(절대값, 정규화 0~1 스케일):")
    for axis, vals in coord_diffs.items():
        if not vals:
            continue
        print(f"  {axis}: mean={statistics.mean(vals):.4f}  max={max(vals):.4f}  n={len(vals)}")

    for side, vis in summary["vis_by_side"].items():
        print(f"  {side}쪽 평균 가시성: {vis:.3f}")

    best_side = summary["best_side"]
    side_rows = summary["side_rows"]
    print(f"\n무릎 각도 시계열({best_side}쪽, 카메라가 더 잘 보는 다리) — 2D(평면) 기준, "
          f"legacy vs tasks:")
    print(f"{'frame':>6} {'legacy2d':>9} {'tasks2d':>8} {'diff':>6}")
    for i, side, l3, t3, l2, t2, vis_l, vis_t in side_rows:
        d = abs(l2 - t2)
        flag = "  <-- 10도+" if d >= 10 else ""
        print(f"{i:6d} {l2:9.2f} {t2:8.2f} {d:6.2f}{flag}")

    if summary["knee_diff_mean"] is not None:
        print(f"\n2D 무릎각도 diff — mean={summary['knee_diff_mean']:.2f}°  "
              f"max={summary['knee_diff_max']:.2f}°")

    if side_rows:
        min_legacy_idx = min(range(len(side_rows)), key=lambda j: side_rows[j][4])
        min_tasks_idx = min(range(len(side_rows)), key=lambda j: side_rows[j][5])
        print(f"\n가장 깊이 굽었다고 본 지점 — legacy: frame {side_rows[min_legacy_idx][0]}"
              f"({side_rows[min_legacy_idx][4]:.1f}°)  "
              f"tasks: frame {side_rows[min_tasks_idx][0]}({side_rows[min_tasks_idx][5]:.1f}°)")


if __name__ == "__main__":
    main()
