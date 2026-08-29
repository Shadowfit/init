"""mediapipe-tasks-api-migration.md §6 ①-확장 — legacy·tasks 각각의 랜드마크 스트림을
**실제 `StreamingSquatAnalyzer`**(수정 없이 그대로)에 통과시켜, 최종 rep 카운트·rep 완료
시점이 갈리는지 직접 잰다.

왜 이게 필요한가: raw 프레임 단위로는 BOTTOM_THRESHOLD(100°) 근처에서 11.2%가 판정이
갈렸다(threshold_check.py). 그런데 앱은 ① 최근 3프레임 평균(smooth_knee) ② 히스테리시스
(bottom 진입 100° / 이탈 150°, 50° 간격)로 이미 두 겹 방어가 있다 — raw 불일치가 실제
rep 카운트까지 영향을 주는지는 다른 질문이라 직접 시뮬레이션한다.

읽기 전용 — `squat_analyzer.py`·`session_state.py` 아무것도 안 고친다.

사용법:
  cd ai-server && .venv/Scripts/python.exe scripts/pose_api_rep_count_check.py <video_path>
"""

from __future__ import annotations

import sys

sys.path.insert(0, ".")

from app.core.mediapipe_detector import PoseDetector, TasksPoseDetector  # noqa: E402
from app.core.squat_analyzer import StreamingSquatAnalyzer  # noqa: E402
from app.grpc.session_state import SessionState  # noqa: E402
from scripts.pose_api_parity_check_video import read_frames  # noqa: E402


def simulate(detector, frames) -> tuple[int, list[int], list[float | None]]:
    """한 검출기의 랜드마크 스트림을 실제 상태머신에 통과시킨다.

    Returns: (최종 rep_count, 각 rep 완료 시점의 frame_index 목록, smooth_knee 시계열)
    """
    analyzer = StreamingSquatAnalyzer(exercise_type="squat")
    state = SessionState(session_id=0, exercise_id=1, reference_angles=[])
    rep_completion_frames = []
    smooth_series = []

    for landmarks in frames:
        _, smooth_knee, rep_event = analyzer.process_frame(state, landmarks)
        smooth_series.append(smooth_knee)
        if rep_event is not None:
            rep_completion_frames.append(state.frame_index - 1)  # process_frame이 이미 +1 함

    return state.rep_count, rep_completion_frames, smooth_series


APP_STREAM_FPS = 3.0  # 실제 앱의 실시간 스트리밍 속도(r10-loadgen-topology.md 등에서 인용).
# MAX_BOTTOM_FRAMES=15·3프레임 스무딩 둘 다 이 속도를 전제로 캘리브레이션돼 있다 — 영상
# 원본 fps(25~30)를 그대로 먹이면 "바닥 체류 프레임 수"가 8배 넘게 부풀어 정상 rep이
# "쉬었다"로 오판되고 버려진다(2026-08-28 처음 실행에서 rep_count=0으로 확인).


def main():
    video_path = sys.argv[1] if len(sys.argv) > 1 else None
    if not video_path:
        print("사용법: pose_api_rep_count_check.py <video_path>")
        sys.exit(1)

    raw_frames, src_fps = read_frames(video_path, stride=1)
    stride = max(1, round(src_fps / APP_STREAM_FPS))
    fps = src_fps / stride
    raw_frames = raw_frames[::stride]
    print(f"원본 {src_fps:.1f}fps -> stride={stride} 적용 -> 실효 {fps:.2f}fps"
          f"(앱 실사용 {APP_STREAM_FPS}fps에 맞춤), 프레임 {len(raw_frames)}개")

    legacy = PoseDetector()
    tasks = TasksPoseDetector(frame_interval_ms=1000.0 / fps)

    legacy_landmarks = [legacy.detect(f) for f in raw_frames]
    tasks_landmarks = [tasks.detect(f) for f in raw_frames]
    legacy.close()
    tasks.close()

    legacy_count, legacy_reps, legacy_series = simulate(None, legacy_landmarks)
    tasks_count, tasks_reps, tasks_series = simulate(None, tasks_landmarks)

    print(f"영상: {video_path}  프레임 {len(raw_frames)}개  fps={fps:.1f}")
    print(f"\nlegacy 스트림 기준 rep_count = {legacy_count}, 완료 시점(frame) = {legacy_reps}")
    print(f"tasks  스트림 기준 rep_count = {tasks_count}, 완료 시점(frame) = {tasks_reps}")

    if legacy_count != tasks_count:
        print(f"\n🔴 rep 카운트 자체가 다르다 — legacy={legacy_count} vs tasks={tasks_count}")
    else:
        print(f"\n✅ rep 카운트는 같다({legacy_count}개) — 남은 건 완료 '시점'의 프레임 차이뿐")
        for i, (lf, tf) in enumerate(zip(legacy_reps, tasks_reps)):
            gap = tf - lf
            print(f"  rep {i+1}: legacy frame {lf}  tasks frame {tf}  차이 {gap}프레임"
                  f"({gap/fps*1000:.0f}ms)")


if __name__ == "__main__":
    main()
