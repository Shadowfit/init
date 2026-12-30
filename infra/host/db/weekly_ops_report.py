#!/usr/bin/env python3
"""지난 7일 운영 숫자와 테이블 크기를 Discord 로 보낸다(§5-7-2·§4-9). 매주 shadowfit-weekly-ops-report.timer 가 부른다.

    weekly_ops_report.py            # 보내고, 이번 크기를 남겨 다음 주에 비교한다
    weekly_ops_report.py --dry-run  # 출력만

- **개수만** 보낸다. 이름·이메일·신고 내용은 읽지 않는다.
- pose_data 는 월 파티션을 지우므로 크기가 일정해야 정상이다 — 계속 늘면 파티션 정리 이상 신호다(§4-1).
- 데이터 디스크의 사용량을 매주 남겨, 남긴 기록 사이의 증가 속도로 며칠 뒤에 차는지 낸다(#1386). 85% 는 디스크 알람 값이다
  (infra/terraform/alarm_host.tf). pose_data·binlog 는 일정 기간 뒤 더 늘지 않으므로 처음 두 달의 값은 실제보다 이르게 나온다.
  회원 수로 미리 계산하는 것은 disk_forecast.py 다.
- 이 글이 월요일에 안 오면 알람 경로(SNS → Lambda → Discord)가 끊긴 것이다 — 시험 알람(§1-7)을 겸한다.
보내기·MySQL 읽기는 옆 파일 slow_query_report.py 의 것을 쓴다. 환경 변수도 같다.
⚠️ Claude 선택(사용자 미확정, 2026-12-24): 항목 구성, 크기 상위 5개, 월 09:05 KST.
⚠️ Claude 선택(사용자 미확정, 2026-12-30): 디스크 기록 9개(8주) 보관.
"""
import json
import os
import shutil
import sys
from datetime import date
from pathlib import Path

import slow_query_report as base

TOP = 5
KEEP = 9
ALARM = 0.85
WEEK = "NOW() - INTERVAL 7 DAY"
COUNTS = [
    ("가입", f"SELECT COUNT(*) FROM users WHERE created_at >= {WEEK}"),
    ("탈퇴", f"SELECT COUNT(DISTINCT aggregate_id) FROM outbox_events WHERE event_type = 'PURGE_MEMBER_DATA' AND created_at >= {WEEK}"),
    ("운동한 회원", f"SELECT COUNT(DISTINCT member_id) FROM exercise_sessions WHERE start_time >= {WEEK}"),
    ("운동 세션", f"SELECT COUNT(*) FROM exercise_sessions WHERE start_time >= {WEEK}"),
    ("완료한 세션", f"SELECT COUNT(*) FROM exercise_sessions WHERE start_time >= {WEEK} AND status = 'COMPLETED'"),
    ("신고", f"SELECT COUNT(*) FROM content_reports WHERE created_at >= {WEEK}"),
    ("검토 전 신고(지금)", "SELECT COUNT(*) FROM content_reports WHERE status = 'OPEN'"),
    # 어제까지 7일 중 성공 기록이 없는 (작업, 날짜). 기록이 처음 생긴 날부터만 센다(#1453).
    ("못 돈 새벽 작업", "SELECT COALESCE(SUM(DATEDIFF(CURDATE(), GREATEST(first_date, CURDATE() - INTERVAL 7 DAY)) - ok), 0) FROM ("
     "SELECT MIN(target_date) AS first_date, COUNT(DISTINCT CASE WHEN status = 'SUCCESS' AND target_date < CURDATE() "
     "AND target_date >= CURDATE() - INTERVAL 7 DAY THEN target_date END) AS ok FROM job_runs GROUP BY job_name) j"),
    ("outbox 실패", f"SELECT COUNT(*) FROM outbox_events WHERE status = 'FAILED' AND created_at >= {WEEK}"),
]
COUNT_SQL = " UNION ALL ".join(f"SELECT {i} AS i, ({sql}) AS n" for i, (_, sql) in enumerate(COUNTS)) + " ORDER BY i"
# information_schema 의 크기는 하루까지 묵은 캐시일 수 있어 이 연결에서만 새로 읽게 한다.
SIZE_SQL = ("SET SESSION information_schema_stats_expiry = 0; SELECT TABLE_NAME, DATA_LENGTH + INDEX_LENGTH FROM information_schema.TABLES "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'")


def mb(n):
    return f"{n / 1048576:,.1f}MB"


def disk_line(history, total):
    """history: [[날짜, 사용 바이트], …] 오래된 것부터. 마지막이 이번 값."""
    used = history[-1][1]
    line = f"데이터 디스크 {used / total:.0%} ({used / 1024 ** 3:,.1f}/{total / 1024 ** 3:,.0f}GB)"
    days = (date.fromisoformat(history[-1][0]) - date.fromisoformat(history[0][0])).days
    if days <= 0:
        return line + " · 증가 속도는 다음 주부터"
    rate = (used - history[0][1]) / days
    if rate <= 0:
        return line + f" · 최근 {days}일 동안 늘지 않았다"
    until = lambda target: "넘었다" if used >= target else f"{(target - used) / rate:,.0f}일 뒤"
    return line + f" · 최근 {days}일 하루 +{mb(rate)} → {ALARM:.0%} {until(total * ALARM)}, 가득 {until(total)}"


def build(counts, sizes, before):
    lines = ["📋 주간 운영 요약 (지난 7일)", " · ".join(f"{name} {n:,}" for (name, _), n in zip(COUNTS, counts))]

    def change(now, prev):
        return "" if prev is None else f" ({'+' if now >= prev else '-'}{mb(abs(now - prev))})"
    total_before = sum(before.values()) if before else None
    lines.append(f"DB 크기 {mb(sum(sizes.values()))}{change(sum(sizes.values()), total_before)}")
    for name, size in sorted(sizes.items(), key=lambda x: -x[1])[:TOP]:
        lines.append(f"• {name} {mb(size)}{change(size, before.get(name) if before else None)}")
    lines.append("괄호는 지난 보고 뒤 변화" if before else "다음 주부터 지난 보고와 비교한다")
    return "\n".join(lines)


def main(argv):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    state = Path(os.environ.get("STATE_DIR", "/var/lib/shadowfit")) / "table-sizes.json"
    counts = [int(row.split("\t")[1]) for row in base.mysql(COUNT_SQL)]
    sizes = {name: int(size) for name, size in (row.split("\t") for row in base.mysql(SIZE_SQL))}
    text = build(counts, sizes, json.loads(state.read_text()) if state.exists() else {})
    disk_state = state.with_name("disk-usage.json")
    history = None
    try:
        usage = shutil.disk_usage(os.environ.get("DATA_MOUNT", "/mnt/shadowfit"))
        today = date.today().isoformat()
        old = json.loads(disk_state.read_text()) if disk_state.exists() else []
        history = ([row for row in old if row[0] != today] + [[today, usage.used]])[-KEEP:]
        text += "\n" + disk_line(history, usage.total)
    except OSError as e:   # 디스크를 못 읽어도 나머지 요약은 보낸다
        text += f"\n데이터 디스크 사용량을 못 읽었다({type(e).__name__})"
    print(text)
    if "--dry-run" in argv:
        return 0
    base.run(["aws", "sns", "publish", "--region", os.environ["AWS_REGION"], "--topic-arn", base.topic(),
              "--message", json.dumps({"kind": "weekly-ops-report", "text": text}, ensure_ascii=False)])
    state.parent.mkdir(parents=True, exist_ok=True)
    state.write_text(json.dumps(sizes))
    if history:
        disk_state.write_text(json.dumps(history))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
