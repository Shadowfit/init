#!/usr/bin/env python3
"""회원 수와 운동 횟수를 넣으면 데이터 디스크가 얼마나 필요하고 언제 차는지 낸다(#1386).

    python3 disk_forecast.py --members 1000 --sessions-per-member-per-week 3 --exercise-seconds 600 --disk-gb 50 --used-gb 3

- 넣는 값(회원 수·운동 횟수·한 번에 좌표가 쌓이는 시간·디스크)은 전부 필수다. 근거 없는 기본값을 두지 않는다.
- 행당 바이트는 infra/ops-lab/disk-forecast/calibrate.py 로 합성 데이터에서 잰 값이다. 실제 운영 값이 아니다.
- --used-gb 는 지금 쓰는 양이다(이 계산에 든 것 말고의 몫 — OS 파일, 기준 영상, 사진 등). 지금 `df` 로 본 값을 넣는다.

계산에 넣는 것
- pose_data: 월 파티션. 이번 달과 지난달을 남기고 그 앞을 지운다(retention-buffer-months: 1) → 가장 많을 때 62일치.
- binlog: MySQL 8.4 기본 30일 보관(binlog_expire_logs_seconds).
- 큰 표를 다시 만드는 ALTER 의 임시 공간: pose_data 만큼 한 번 더.
- 지워지지 않는 것: 리포트 대표 좌표(session_report_poses), 세션 1건당 1행. 계속 쌓여 «며칠 뒤에 차는가» 를 정한다.

넣지 않는 것: 느린 쿼리 로그, 업로드 사진·영상, 거절된 시도 좌표(exercise_rejected_attempts), 다른 표. 모두 재지 않았다.
표준 라이브러리만 쓴다. 시험: test_disk_forecast.py
"""
import argparse

GB = 1024 ** 3

# calibrate.py 결과(2026-12-30, MySQL 8.4, 합성 좌표). 표는 파일 크기 기준이다.
POSE_TABLE_B = 4452
POSE_BINLOG_B = 3151
# 지금 앱은 초당 15장을 보내고 5장에 1장을 저장한다(pose-data.downsample-window) → 초당 3행.
ROWS_PER_SECOND = 3
# 리포트 대표 좌표 1행. 재지 않았다 — 좌표 JSON 한 개라 pose_data 1행 크기로 잡는다(인덱스가 적어 실제는 더 작을 것이다).
REPORT_POSE_B = POSE_TABLE_B

POSE_DAYS = 62
BINLOG_DAYS = 30


def forecast(members, sessions_per_week, exercise_seconds, disk_gb, used_gb):
    sessions_per_day = members * sessions_per_week / 7
    rows_per_day = sessions_per_day * exercise_seconds * ROWS_PER_SECOND
    pose = rows_per_day * POSE_DAYS * POSE_TABLE_B
    binlog = rows_per_day * BINLOG_DAYS * POSE_BINLOG_B
    alter = pose
    forever_per_day = sessions_per_day * REPORT_POSE_B
    steady = used_gb * GB + pose + binlog + alter
    left = disk_gb * GB - steady
    days = None if left < 0 or not forever_per_day else left / forever_per_day
    return {"rows_per_day": rows_per_day, "pose": pose, "binlog": binlog, "alter": alter,
            "forever_per_day": forever_per_day, "steady": steady, "days_after_steady": days}


def render(f, disk_gb):
    lines = [f"좌표 행: 하루 {f['rows_per_day']:,.0f}행",
             f"pose_data 가장 많을 때({POSE_DAYS}일치): {f['pose'] / GB:,.1f}GB",
             f"binlog {BINLOG_DAYS}일치: {f['binlog'] / GB:,.1f}GB",
             f"ALTER 임시 공간: {f['alter'] / GB:,.1f}GB",
             f"지워지지 않고 쌓이는 양: 한 달(30일) {f['forever_per_day'] * 30 / GB:,.2f}GB",
             f"필요한 디스크(위를 다 더하고 지금 쓰는 양 포함): {f['steady'] / GB:,.1f}GB / 디스크 {disk_gb:g}GB"]
    if f["days_after_steady"] is None and f["steady"] > disk_gb * GB:
        lines.append("→ 지금 디스크로는 모자란다.")
    elif f["days_after_steady"] is not None:
        lines.append(f"→ 양이 일정해진 뒤 남는 자리는 약 {f['days_after_steady']:,.0f}일 뒤에 찬다.")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description="데이터 디스크 필요량 계산")
    for name in ("members", "sessions-per-member-per-week", "exercise-seconds", "disk-gb", "used-gb"):
        ap.add_argument(f"--{name}", type=float, required=True)
    a = ap.parse_args(argv)
    print(render(forecast(a.members, a.sessions_per_member_per_week, a.exercise_seconds, a.disk_gb, a.used_gb), a.disk_gb))


if __name__ == "__main__":
    main()
