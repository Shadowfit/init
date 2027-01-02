# outbox FAILED 알람 → SNS → Lambda → Slack/Discord 웹훅.
#
# 흐름: 호스트의 shadowfit-outbox-metric.timer 가 1분마다 CloudWatch 에 ShadowFit/OutboxFailedNew 를 올리고,
#       아래 알람이 그 값을 보고 SNS 로 알린다. SNS 는 웹훅 형식을 몰라서 Lambda 가 한 번 번역한다.
#
# 웹훅 URL 은 Terraform 이 만들지 않는다 — 값이 state 에 남지 않게 하려는 것이다(iam.tf 머리말과 같은 방침).
# 사람이 넣는다(infra/README.md 「알람」). 값은 /shadowfit/prod/ 밖에 둔다: 그 아래는 deploy.sh 가 전부
# 앱 환경변수로 읽어 들이므로 웹훅 URL 이 백엔드 컨테이너로 새어 들어간다.

locals {
  alert_webhook_param = "${var.alert_param_prefix}/webhook-url"
}

resource "aws_sns_topic" "alerts" {
  name = "${var.name}-alerts"
}

# ── 웹훅 전달 Lambda ───────────────────────────────────────────────────────────
data "archive_file" "alert_forwarder" {
  type = "zip"
  dynamic "source" {
    for_each = ["alert_forwarder.py", "recent_changes.py"]
    content {
      filename = source.value
      content  = replace(file("${path.module}/lambda/${source.value}"), "\r\n", "\n") # Windows 와 CI 의 해시가 같게
    }
  }
  output_path = "${path.module}/.build/alert_forwarder.zip"

  # zip 에는 파일 권한도 들어간다. 고정하지 않으면 Windows(0666)와 리눅스 CI(0644)의 해시가 달라, 코드가 같아도
  # 매일 어긋남 점검(terraform-drift.yml)이 이 Lambda 를 «바뀔 것» 으로 알린다(2026-12-24).
  output_file_mode = "0644"
}

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "alert_forwarder" {
  name               = "${var.name}-alert-forwarder"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy_attachment" "alert_forwarder_logs" {
  role       = aws_iam_role.alert_forwarder.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

data "aws_iam_policy_document" "alert_forwarder" {
  statement {
    sid       = "ReadWebhookUrl"
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter${local.alert_webhook_param}"]
  }
  # 알람에 «최근 24시간에 바뀐 것» 을 붙인다(#1474, lambda/recent_changes.py). 둘 다 읽기만 한다.
  statement {
    sid       = "ReadChangeEvents"
    actions   = ["cloudtrail:LookupEvents"]
    resources = ["*"] # 이 API 는 리소스를 좁힐 수 없다
  }
  statement {
    sid       = "ReadAdminChangeLog"
    actions   = ["logs:FilterLogEvents"]
    resources = [aws_cloudwatch_log_group.containers.arn, "${aws_cloudwatch_log_group.containers.arn}:*"]
  }
}

resource "aws_iam_role_policy" "alert_forwarder" {
  name   = "read-webhook-url"
  role   = aws_iam_role.alert_forwarder.id
  policy = data.aws_iam_policy_document.alert_forwarder.json
}

resource "aws_lambda_function" "alert_forwarder" {
  function_name    = "${var.name}-alert-forwarder"
  role             = aws_iam_role.alert_forwarder.arn
  runtime          = "python3.12"
  handler          = "alert_forwarder.handler"
  filename         = data.archive_file.alert_forwarder.output_path
  source_code_hash = data.archive_file.alert_forwarder.output_base64sha256
  timeout          = 30 # 점검 확인 3초 + 최근 변경 읽기 9초 + 웹훅 10초
  memory_size      = 128

  environment {
    variables = {
      WEBHOOK_PARAM      = local.alert_webhook_param
      SERVICE_STATUS_URL = "https://api.${local.site_domain}/service-status.json"
      LOG_GROUP          = aws_cloudwatch_log_group.containers.name
    }
  }
}

resource "aws_lambda_permission" "sns_invoke" {
  statement_id  = "AllowSnsInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.alert_forwarder.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.alerts.arn
}

resource "aws_sns_topic_subscription" "alert_forwarder" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.alert_forwarder.arn
}

# ── 알람 ───────────────────────────────────────────────────────────────────────
# 1) 새 FAILED 가 생겼다.
#    OutboxFailed(누적)가 아니라 OutboxFailedNew(증가분)에 건다 — FAILED 행은 90일 보관이라 누적값은 한 번
#    오르면 계속 >0 이어서, ALARM 상태에서 생긴 두 번째 실패는 알림이 없다. 증가분은 5분 창마다 0 으로 돌아와
#    OK → ALARM 전이가 실패마다 다시 일어난다. OK 로 돌아올 때는 알리지 않는다(회복이 아니라 «조용한 창»이다).
resource "aws_cloudwatch_metric_alarm" "outbox_failed_new" {
  alarm_name          = "${var.name}-outbox-failed-new"
  alarm_description   = "outbox 이벤트가 재시도를 소진해 FAILED 가 됐다 (탈퇴 후 삭제·AI 통보 등). 확인: outbox_events WHERE status='FAILED'"
  namespace           = var.metric_namespace
  metric_name         = "OutboxFailedNew"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching" # 데이터 없음은 아래 하트비트 알람이 맡는다
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# 1-b) 있으면 안 되는 데이터 상태(§4-8) — 탈퇴 회원 삭제 지연·멈춘 IN_PROGRESS 세션·outbox 페이로드 속 이메일,
#    그리고 pose_data 파티션 정리가 멈춘 흔적(§4-1: pfuture 행·만료 달·이번/다음 달 파티션 없음).
#    백엔드 DataRuleMonitor 가 매일 04:40 에 세고, 같은 호스트 스크립트가 합계를 1분마다 올린다. 값은 다음 날 다시 셀
#    때까지 그대로라 ALARM 이 하루 이어지고, 고쳐서 0 이 되면 OK 로 돌아온다(그때도 알린다 — 해결 확인).
#    지표가 안 올라오는 경우는 아래 2번(같은 스크립트)이 잡는다.
resource "aws_cloudwatch_metric_alarm" "data_rule_violations" {
  alarm_name          = "${var.name}-data-rule-violations"
  alarm_description   = "있으면 안 되는 데이터가 있다 — 어떤 규칙인지: 백엔드 로그 «데이터 규칙 위반» 또는 /actuator/prometheus 의 shadowfit_data_rule_violations (DataRuleMonitor, §4-8)"
  namespace           = var.metric_namespace
  metric_name         = "DataRuleViolations"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# 2) 지표가 안 올라온다 — 위 알람의 눈이 멀었다는 뜻이다.
#    호스트 타이머가 죽거나 백엔드 지표를 못 읽으면 지표가 끊기고, 1번 알람은 «문제 없음»으로 남는다.
#    배포 중 백엔드 재기동(수 분)에는 울리지 않게 15분(5분×3) 연속 무데이터일 때만 올린다.
resource "aws_cloudwatch_metric_alarm" "outbox_metric_missing" {
  alarm_name          = "${var.name}-outbox-metric-missing"
  alarm_description   = "outbox FAILED 지표가 15분째 안 올라온다 — 호스트의 shadowfit-outbox-metric.timer 또는 백엔드 확인"
  namespace           = var.metric_namespace
  metric_name         = "OutboxFailed"
  statistic           = "SampleCount"
  period              = 300
  evaluation_periods  = 3
  datapoints_to_alarm = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# 3) 관리자가 볼 일 (2026-12-24, §5-7-1·§3-2·§2-2). 증가분(*New)에 건다 — 1번과 같은 이유로, 처리 전에 두 번째 건이 생겨도 다시 알린다.
#    지표는 1번과 같은 스크립트가 올리므로 끊기면 2번이 알린다.
#    ⚠️ Claude 선택(사용자 미확정, 2026-12-24): 신고 대기 12시간(ModerationMetrics 주석의 값), 문의 대기 24시간(답변 기한을 아직 안 정했다),
#    5xx 5분에 5건(잰 값이 아니다).
#    slow-response·ai-circuit-open(2026-12-26)은 1분 묶음 2번 연속이다. 기준은 Claude 선택(사용자 미확정)이지만 실험 기록에 대입해 골랐다:
#    정상일 때 가장 느린 주소가 74ms 였고, AI 3초·6초 지연을 131~172초에 잡는다(CloudWatch 집계 지연을 뺀 계산값). 2초로 올리면 6초 지연을 놓친다
#    (loadtest/results/ops-lab-d1-alarm-lag-2026-12-26). 1번만으로 울리면 1분 빠르지만 잠깐 열렸다 닫히는 서킷에도 울릴 수 있다.
locals {
  app_alarms = {
    moderation-pending = {
      metric    = "ModerationPendingNew"
      statistic = "Sum"
      threshold = 0
      ok        = false
      text      = "검토할 신고가 새로 생겼다(누적 신고로 자동 숨김된 글·응원, 신고된 회원). 관리자 웹 «신고» 에서 복구하거나 삭제한다"
    }
    moderation-overdue = {
      metric    = "ModerationOldestMinutes"
      statistic = "Maximum"
      threshold = 720
      ok        = true
      text      = "신고 하나가 12시간 넘게 검토되지 않았다 — 24시간 안에 대응하기로 했다. 관리자 웹 «신고»"
    }
    inquiry-pending = {
      metric    = "InquiryPendingNew"
      statistic = "Sum"
      threshold = 0
      ok        = false
      text      = "새 문의가 왔다. 관리자 웹 «문의» 에서 답한다"
    }
    inquiry-overdue = {
      metric    = "InquiryOldestMinutes"
      statistic = "Maximum"
      threshold = 1440
      ok        = true
      text      = "문의 하나가 24시간 넘게 답을 못 받았다. 관리자 웹 «문의»"
    }
    reference-unfinished = {
      metric    = "ReferenceUnfinishedNew"
      statistic = "Sum"
      threshold = 0
      ok        = false
      text      = "기준 영상 처리가 실패했거나 1시간 넘게 멈췄다. 관리자 웹 «운동» 상세의 실패 사유를 보고 다시 올린다"
    }
    orphan-files = {
      metric    = "OrphanFilesNew"
      statistic = "Sum"
      threshold = 0
      ok        = false
      text      = "가리키는 행이 없는 사진·영상 파일이 생겼다(탈퇴 회원 사진일 수 있다). 백엔드 로그 «파일과 DB 가 어긋난다» · «삭제 실패»"
    }
    # 정확도가 아니라 «달라졌다» 는 신호다(#1429). 회원 구성이 바뀌어도 울린다.
    judgement-drift = {
      metric    = "JudgementDriftNew"
      statistic = "Sum"
      threshold = 0
      ok        = false
      text      = "최근 7일의 스쿼트 횟수나 점수가 그 앞 28일과 크게 달라졌다. 어떤 값인지: 백엔드 로그 «판정이 달라졌다»"
    }
    http-5xx = {
      metric    = "Http5xx"
      statistic = "Sum"
      threshold = 4
      ok        = true
      text      = "백엔드가 5분 동안 5xx 를 5번 넘게 돌려줬다. 확인: docker logs --since 10m shadowfit-backend"
    }
    slow-response = {
      metric    = "SlowestUriMs"
      statistic = "Maximum"
      threshold = 1000
      period    = 60
      periods   = 2
      ok        = true
      text      = "평균 응답이 1초를 넘는 주소가 2분째 있다(5xx 가 없어도 운다). 어느 주소인지: journalctl -u shadowfit-outbox-metric --since -10min | grep SlowestUriMs"
    }
    # 앱이 AI 로 바로 보내는 요청(#1661). slow-response 는 백엔드의 응답만 본다.
    # Claude 선택(사용자 미확정): 1분에 5건. 앱은 답을 8초까지만 기다리고 한 번에 하나씩 보내므로, 한 명만 운동해도 1분에 7건쯤 걸린다.
    ai-slow-requests = {
      metric    = "AiSlowRequests"
      statistic = "Sum"
      threshold = 4
      period    = 60
      periods   = 2
      ok        = true
      text      = "AI 가 운동 화면의 좌표 요청에 1초 넘게 걸려 답한 것이 1분에 5건 이상, 2분째다. 횟수와 음성이 늦는다. 확인: docker stats --no-stream · docker logs --since 5m shadowfit-edge"
    }
    # 정상은 0 이다. Claude 선택(사용자 미확정): 1분에 10건, 2분 연속 — 잠깐 몰린 한 번으로는 울리지 않게.
    ai-rate-limited = {
      metric    = "AiRateLimited"
      statistic = "Sum"
      threshold = 9
      period    = 60
      periods   = 2
      ok        = true
      text      = "AI 앞단이 요청 제한으로 돌려보낸 것이 1분에 10건 이상, 2분째다. 같은 와이파이의 회원이면 횟수가 빠진다. 어느 주소인지: docker logs --since 5m shadowfit-edge 2>&1 | grep limiting"
    }
    ai-circuit-open = {
      metric    = "CircuitOpen"
      statistic = "Maximum"
      threshold = 0
      period    = 60
      periods   = 2
      ok        = true
      text      = "백엔드가 AI 서버 호출을 끊은 지 2분째다 — 운동 분석이 시작되지 않는다. 확인: docker ps · docker logs --tail 100 shadowfit-ai"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "app" {
  for_each = local.app_alarms

  alarm_name          = "${var.name}-${each.key}"
  alarm_description   = each.value.text
  namespace           = var.metric_namespace
  metric_name         = each.value.metric
  statistic           = each.value.statistic
  period              = try(each.value.period, 300)
  evaluation_periods  = try(each.value.periods, 1)
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = each.value.ok ? [aws_sns_topic.alerts.arn] : []
}
