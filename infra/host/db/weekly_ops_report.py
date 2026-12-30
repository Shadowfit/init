#!/usr/bin/env python3
"""지난 7일 운영 숫자와 테이블 크기를 Discord 로 보낸다(§5-7-2·§4-9). 매주 shadowfit-weekly-ops-report.timer 가 부른다.

    weekly_ops_report.py            # 보내고, 이번 크기를 남겨 다음 주에 비교한다
    weekly_ops_report.py --dry-run  # 출력만

- **개수만** 보낸다. 이름·이메일·신고 내용은 읽지 않는다.
- pose_data 는 월 파티션을 지우므로 크기가 일정해야 정상이다 — 계속 늘면 파티션 정리 이상 신호다(§4-1).
- 이 글이 월요일에 안 오면 알람 경로(SNS → Lambda → Discord)가 끊긴 것이다 — 시험 알람(§1-7)을 겸한다.
보내기·MySQL 읽기는 옆 파일 slow_query_report.py 의 것을 쓴다. 환경 변수도 같다.
⚠️ Claude 선택(사용자 미확정, 2026-12-24): 항목 구성, 크기 상위 5개, 월 09:05 KST.
"""
import json
import os
import sys
from pathlib import Path

import slow_query_report as base

TOP = 5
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
    print(text)
    if "--dry-run" in argv:
        return 0
    base.run(["aws", "sns", "publish", "--region", os.environ["AWS_REGION"], "--topic-arn", base.topic(),
              "--message", json.dumps({"kind": "weekly-ops-report", "text": text}, ensure_ascii=False)])
    state.parent.mkdir(parents=True, exist_ok=True)
    state.write_text(json.dumps(sizes))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
