#!/usr/bin/env python3
"""지난 한 주 오래 걸린 쿼리와 안 쓰인 인덱스를 Discord 로 보낸다(§4-6). 매주 shadowfit-slow-query-report.timer 가 부른다.

    slow_query_report.py            # 보내고, 성공하면 쿼리 통계를 비워 다음 주를 새로 센다
    slow_query_report.py --dry-run  # 출력만. 보내지도 비우지도 않는다

- 값이 지워진 문장(digest)만 읽는다. slow.log 에는 이메일 같은 값이 찍힐 수 있어 쓰지 않는다(docs/decisions/slow-query-log.md §3).
- 느린 쿼리(0.5초 초과)만이 아니라 **총 시간** 순이다 — 빠르지만 너무 자주 도는 쿼리도 잡는다.
- MySQL 이 다시 뜨면 통계가 0 부터라 «언제부터 센 것인지» 를 함께 적는다.
- 보내는 길은 알람과 같다: SNS <NAME>-alerts → Lambda → Discord.

⚠️ Claude 선택(사용자 미확정, 2026-12-23): 상위 10개, 월 09:00 KST, 보낸 뒤 쿼리 통계 비우기(운영에 이 통계를 읽는 다른 것이 없다).
환경: AWS_REGION(host.env) · ALERT_TOPIC_ARN(없으면 이름 규칙으로) · NAME(기본 shadowfit-prod) · MYSQL_CONTAINER · STATE_DIR
"""
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

TOP = 10
LIMIT = 1800  # Discord 는 2000자, 전달 Lambda 는 1900자에서 자른다
KST = timezone(timedelta(hours=9))

# 앱이 아니라 덤프(mysqldump)·호스트 지표·이 보고가 만드는 문장은 뺀다 — 안 빼면 상위를 다 차지한다(실제 MySQL 8.4 로 확인).
QUERIES = f"""SELECT JSON_OBJECT('sql', DIGEST_TEXT, 'n', COUNT_STAR, 'total', SUM_TIMER_WAIT / 1e12,
  'avg_ms', AVG_TIMER_WAIT / 1e9, 'rows', SUM_ROWS_EXAMINED / COUNT_STAR)
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME = DATABASE() AND COUNT_STAR > 0 AND DIGEST_TEXT NOT LIKE 'SELECT SQL_NO_CACHE %'
  AND DIGEST_TEXT NOT REGEXP '^(SHOW|SET|USE|FLUSH|LOCK|UNLOCK) |performance_schema|information_schema|`?sys`? ?[.]'
ORDER BY SUM_TIMER_WAIT DESC LIMIT {TOP}"""
# 고유 인덱스는 조회에 안 쓰여도 중복을 막는 일을 하므로 뺀다.
UNUSED = """SELECT CONCAT(u.object_name, '.', u.index_name) FROM sys.schema_unused_indexes u
WHERE u.object_schema = DATABASE() AND EXISTS (SELECT 1 FROM information_schema.statistics s
  WHERE s.table_schema = u.object_schema AND s.table_name = u.object_name AND s.index_name = u.index_name AND s.non_unique = 1)
ORDER BY 1"""
UPTIME = "SELECT VARIABLE_VALUE FROM performance_schema.global_status WHERE VARIABLE_NAME = 'Uptime'"
RESET = "TRUNCATE TABLE performance_schema.events_statements_summary_by_digest"


def run(cmd):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout


def mysql(sql):
    shell = 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N -B --raw --default-character-set=utf8mb4 "$MYSQL_DATABASE" -e "$1"'
    out = run(["docker", "exec", os.environ.get("MYSQL_CONTAINER", "shadowfit-mysql"), "sh", "-c", shell, "sh", sql])
    return [line for line in out.splitlines() if line]


def shorten(sql, width=110):
    """Hibernate 의 긴 열 목록을 접어 어느 표의 무슨 조건인지가 보이게 한다."""
    sql = re.sub(r"\s+", " ", sql.replace("`", ""))
    sql = re.sub(r" ?\. ?", ".", sql)
    sql = re.sub(r"^SELECT .*? FROM ", "SELECT … FROM ", sql)
    return sql if len(sql) <= width else sql[: width - 1] + "…"


def build(queries, unused, since, now, uptime_days):
    days = (now - since) / 86400
    fmt = lambda t: datetime.fromtimestamp(t, KST).strftime("%m/%d %H:%M")
    head = f"📊 DB 쿼리 주간 보고 — {fmt(since)} ~ {fmt(now)} ({days:.1f}일, 총 시간 순)"
    names = ", ".join(unused[:8]) + (f" 외 {len(unused) - 8}개" if len(unused) > 8 else "")
    tail = f"안 쓰인 인덱스 {len(unused)}개(MySQL 이 뜬 뒤 {uptime_days:.1f}일 기준 — 바로 지우라는 뜻이 아니다)" + (f": {names}" if unused else "")
    lines, dropped = [], 0
    for i, q in enumerate(queries, 1):
        row = (f"{i}. {q['total']:.1f}초 · 평균 {q['avg_ms']:.1f}ms · {q['n']:,}번 · 한 번에 {q['rows']:,.0f}행\n"
               f"   {shorten(q['sql'])}")
        if dropped or len("\n".join([head, *lines, row, tail])) > LIMIT - 30:
            dropped += 1
        else:
            lines.append(row)
    if dropped:
        lines.append(f"(길이 때문에 {dropped}개 생략)")
    return "\n".join([head, *(lines or ["이 기간에 기록된 쿼리가 없다"]), tail])


def topic():
    if arn := os.environ.get("ALERT_TOPIC_ARN"):
        return arn
    account = run(["aws", "sts", "get-caller-identity", "--query", "Account", "--output", "text"]).strip()
    return f"arn:aws:sns:{os.environ['AWS_REGION']}:{account}:{os.environ.get('NAME', 'shadowfit-prod')}-alerts"


def main(argv):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    now = time.time()
    state = Path(os.environ.get("STATE_DIR", "/var/lib/shadowfit")) / "slow-query-report.at"
    uptime = float(mysql(UPTIME)[0])
    last = float(state.read_text()) if state.exists() else 0
    text = build([json.loads(r) for r in mysql(QUERIES)], mysql(UNUSED), max(last, now - uptime), now, uptime / 86400)
    print(text)
    if "--dry-run" in argv:
        return 0
    run(["aws", "sns", "publish", "--region", os.environ["AWS_REGION"], "--topic-arn", topic(),
         "--message", json.dumps({"kind": "slow-query-report", "text": text}, ensure_ascii=False)])
    mysql(RESET)  # 보낸 뒤에만 — 못 보냈으면 다음 주 보고에 이어서 담긴다
    state.parent.mkdir(parents=True, exist_ok=True)
    state.write_text(str(now))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
