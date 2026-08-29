"""mediapipe-tasks-api-migration.md §3-6 — 통제 실험: 해상도만 바꿔서 원인을 좁힌다.

§3-5가 "각도보다 촬영 환경(배경·해상도)이 더 큰 변수로 보인다"는 가설을 세웠는데, 4개 영상은
각도·배경·해상도·속도가 한꺼번에 다 달라서 뭐가 원인인지 못 갈랐다. 이 스크립트는 **같은 영상,
같은 프레임**을 해상도만 낮춰가며 반복 실행한다 — 배경·각도·동작·인물이 전부 고정이라, 결과가
갈리면 해상도가 원인이라고 말할 수 있다.

기본 대상은 §3-5에서 가장 좋은 결과(12.33°)가 나온 UHD 영상이다 — 다운샘플했을 때 나빠지면
"해상도가 좋아서 잘 맞았다"는 가설이 지지된다.

읽기 전용.

사용법:
  cd ai-server && .venv/Scripts/python.exe scripts/pose_api_resolution_sweep.py <video_path> [widths...]
  기본 widths: 3840(원본) 1080(다른 세 영상과 같은 자릿수) 640(전형적 모바일 캡처 하한)
"""

from __future__ import annotations

import sys

sys.path.insert(0, ".")

from scripts.pose_api_parity_check_video import compare_frames, read_frames  # noqa: E402


def main():
    if len(sys.argv) < 2:
        print("사용법: pose_api_resolution_sweep.py <video_path> [width1 width2 ...]")
        sys.exit(1)
    video_path = sys.argv[1]
    widths = [int(w) for w in sys.argv[2:]] if len(sys.argv) > 2 else [None, 1080, 640]

    results = []
    for w in widths:
        frames, fps = read_frames(video_path, stride=1, target_width=w)
        summary = compare_frames(frames, fps=fps, stride=1)
        label = f"{w}px" if w else "원본"
        results.append((label, summary))
        print(f"[{label}] mean={summary['knee_diff_mean']:.2f}°  max={summary['knee_diff_max']:.2f}°  "
              f"가시성={summary['vis_by_side']}")

    print("\n" + "=" * 60)
    print("해상도 스윕 요약 — 같은 영상, 해상도만 바꿈")
    print("=" * 60)
    print(f"{'해상도':>10} {'mean diff':>10} {'max diff':>10}")
    for label, summary in results:
        print(f"{label:>10} {summary['knee_diff_mean']:>9.2f}° {summary['knee_diff_max']:>9.2f}°")

    means = [s["knee_diff_mean"] for _, s in results]
    if len(means) >= 2 and means[0] is not None:
        trend = "낮을수록(저해상도) 더 벌어짐 — 해상도가 원인일 가능성 지지" \
            if means[-1] > means[0] else \
            "해상도와 무관하게 비슷함 — 해상도가 주원인이 아닐 가능성"
        print(f"\n경향: {trend}")


if __name__ == "__main__":
    main()
