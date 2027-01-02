# 알람이 말해 주지 않는 것 — 알람 경로 자체의 고장, 처음 보는 종류의 오류, 장애 때 볼 화면.
#   1) 알람 전달 Lambda 오류 → 이메일(§1-7)
#   2) 로그의 ERROR 급증(§1-20)
#   3) 한 장 대시보드(§1-12)
#   4) 자주 쓰는 로그 조사 쿼리(§1-23)
# 번호는 docs/decisions/automation-and-data-pipeline-candidates.md.

# ── 1) 알람 경로 자체 ─────────────────────────────────────────────────────────
# 모든 알람이 alert_forwarder 하나를 거친다. 그것이 죽으면(웹훅 교체·권한) 나머지 알람이 전부 조용히 사라진다.
# 그래서 이 알람만은 Lambda 를 거치지 않는 이메일로 보낸다. 주소는 저장소가 공개라 기본값에 두지 않는다(terraform.tfvars).
variable "alert_fallback_email" {
  description = "알람 전달 Lambda 가 실패할 때 받을 이메일. 비우면 이 알람을 만들지 않는다. 적용 뒤 AWS 가 보내는 구독 확인 메일을 눌러야 온다"
  type        = string
  default     = ""
}

resource "aws_sns_topic" "alerts_fallback" {
  count = var.alert_fallback_email == "" ? 0 : 1
  name  = "${var.name}-alerts-fallback"
}

resource "aws_sns_topic_subscription" "alerts_fallback_email" {
  count     = var.alert_fallback_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alerts_fallback[0].arn
  protocol  = "email"
  endpoint  = var.alert_fallback_email
}

resource "aws_cloudwatch_metric_alarm" "alert_forwarder_errors" {
  count = var.alert_fallback_email == "" ? 0 : 1

  alarm_name          = "${var.name}-alert-forwarder-errors"
  alarm_description   = "알람을 Discord 로 보내는 Lambda 가 실패했다 — 다른 알람도 안 오고 있을 수 있다. 확인: aws logs tail /aws/lambda/${aws_lambda_function.alert_forwarder.function_name}"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.alert_forwarder.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching" # 알람이 없던 5분에는 호출도 없다
  alarm_actions       = [aws_sns_topic.alerts_fallback[0].arn]
  ok_actions          = [aws_sns_topic.alerts_fallback[0].arn]
}

# ── 2) ERROR 급증 ──────────────────────────────────────────────────────────────
# 따로 알람이 없는 새로운 종류의 장애를 잡는 가장 넓은 그물. 필터 둘이 같은 지표 LogErrors 에 더한다:
#   글자 — MySQL «[ERROR]», 그리고 JSON 전환(§1-19) 배포 전의 백엔드 « ERROR »·ai-server «[ERROR]»
#   JSON — 백엔드·ai-server 의 level 필드. JSON 줄은 «"level":"ERROR"» 라 위 글자 필터에 겹쳐 걸리지 않는다.
# 둘 다 두므로 배포와 apply 의 순서는 상관없다.
resource "aws_cloudwatch_log_metric_filter" "log_errors" {
  name           = "${var.name}-log-errors"
  log_group_name = aws_cloudwatch_log_group.containers.name
  pattern        = "?\" ERROR \" ?\"[ERROR]\""

  metric_transformation {
    name          = "LogErrors"
    namespace     = var.metric_namespace
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_log_metric_filter" "log_errors_json" {
  name           = "${var.name}-log-errors-json"
  log_group_name = aws_cloudwatch_log_group.containers.name
  pattern        = "{ $.level = \"ERROR\" || $.level = \"CRITICAL\" }"

  metric_transformation {
    name          = "LogErrors"
    namespace     = var.metric_namespace
    value         = "1"
    default_value = "0"
  }
}

variable "log_error_threshold" {
  # ⚠️ Claude 선택(사용자 미확정, 2026-12-23): 평소 ERROR 수를 잰 적이 없어 임의로 잡은 값이다. 켠 뒤 LogErrors 를 1~2주 보고 다시 정한다.
  description = "5분 동안 ERROR 줄이 이 수를 넘으면 알린다"
  type        = number
  default     = 10
}

resource "aws_cloudwatch_metric_alarm" "log_errors" {
  alarm_name          = "${var.name}-log-errors"
  alarm_description   = "ERROR 로그가 5분에 ${var.log_error_threshold}줄을 넘었다. 확인: CloudWatch Logs Insights 저장 쿼리 «${var.name}/최근 ERROR»"
  namespace           = var.metric_namespace
  metric_name         = "LogErrors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = var.log_error_threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 3) 대시보드 ────────────────────────────────────────────────────────────────
# 호스트 타이머가 이미 올리는 지표만 모은다 — 새 지표를 만들지 않는다.
locals {
  dashboard_widgets = [
    { title = "CPU (%)", metrics = [["AWS/EC2", "CPUUtilization", "InstanceId", aws_instance.app.id]], stat = "Average" },
    { title = "디스크 사용률 (%)", metrics = [for m in values(local.disk_mounts) : [var.metric_namespace, "DiskUsedPercent", "MountPath", m]], stat = "Maximum" },
    { title = "컨테이너 재시작 · OOM", metrics = [[var.metric_namespace, "ContainerRestarts"], [var.metric_namespace, "OomKills"], [var.metric_namespace, "AiWorkerRestarts"]], stat = "Sum" },
    { title = "ERROR 로그", metrics = [[var.metric_namespace, "LogErrors"]], stat = "Sum" },
    { title = "outbox 실패 · 데이터 규칙 위반", metrics = [[var.metric_namespace, "OutboxFailed"], [var.metric_namespace, "DataRuleViolations"]], stat = "Maximum" },
    { title = "느린 쿼리", metrics = [[var.metric_namespace, "SlowQueries"]], stat = "Sum" },
    { title = "MySQL 가장 오래된 트랜잭션 (초)", metrics = [[var.metric_namespace, "DbOldestTrxSeconds"]], stat = "Maximum" },
    { title = "MySQL 접속 (한도의 %)", metrics = [[var.metric_namespace, "DbConnectionsPercent"]], stat = "Maximum" },
    { title = "MySQL 잠금 실패 · 교착", metrics = [[var.metric_namespace, "DbLockTimeouts"], [var.metric_namespace, "DbDeadlocks"]], stat = "Sum" },
    { title = "AI 활성 세션 · DB 커넥션 대기", metrics = [[var.metric_namespace, "AiActiveSessions"], [var.metric_namespace, "DbPoolWaiting"]], stat = "Maximum" },
    { title = "AI 가 1초 넘게 걸린 좌표 요청", metrics = [[var.metric_namespace, "AiSlowRequests"]], stat = "Sum" },
    { title = "AI 앞단이 요청 제한으로 막은 수", metrics = [[var.metric_namespace, "AiRateLimited"]], stat = "Sum" },
    { title = "비동기 작업 넘침", metrics = [[var.metric_namespace, "AsyncOverflow"]], stat = "Sum" },
    { title = "캐시 적중률 (%)", stat = "Sum", metrics = [
      [{ expression = "100 * h / (h + m)", label = "적중률", id = "e" }],
      [var.metric_namespace, "CacheHits", { id = "h", visible = false }], [var.metric_namespace, "CacheMisses", { id = "m", visible = false }],
    ] },
    { title = "주간 리포트: LLM · 정해진 문구", metrics = [[var.metric_namespace, "WeeklyReportLlm"], [var.metric_namespace, "WeeklyReportFallback"]], stat = "Sum" },
    { title = "백업 · binlog 반출 성공", metrics = [[var.metric_namespace, "BackupSucceeded"], [var.metric_namespace, "BinlogShipped"]], stat = "Sum" },
    { title = "알람 전달 Lambda 오류", metrics = [["AWS/Lambda", "Errors", "FunctionName", aws_lambda_function.alert_forwarder.function_name]], stat = "Sum" },
  ]
}

resource "aws_cloudwatch_dashboard" "overview" {
  dashboard_name = "${var.name}-overview"
  dashboard_body = jsonencode({
    widgets = [for i, w in local.dashboard_widgets : {
      type   = "metric"
      x      = (i % 2) * 12
      y      = floor(i / 2) * 6
      width  = 12
      height = 6
      properties = {
        title   = w.title
        metrics = w.metrics
        stat    = w.stat
        period  = 300
        region  = var.region
        view    = "timeSeries"
      }
    }]
  })
}

# ── 4) 저장 쿼리 ───────────────────────────────────────────────────────────────
locals {
  saved_queries = {
    "최근 ERROR"      = "fields @timestamp, @logStream, @message | filter level in ['ERROR', 'CRITICAL'] or @message like / ERROR |\\[ERROR\\]/ | sort @timestamp desc | limit 100"
    "cid 로 요청 따라가기" = "fields @timestamp, @logStream, @message | filter @message like 'cid값' | sort @timestamp asc | limit 500"
    "컨테이너별 로그 양"    = "stats count(*) as lines by @logStream, bin(5m) | sort lines desc | limit 100"
  }
}

resource "aws_cloudwatch_query_definition" "saved" {
  for_each        = local.saved_queries
  name            = "${var.name}/${each.key}"
  log_group_names = [aws_cloudwatch_log_group.containers.name]
  query_string    = each.value
}
