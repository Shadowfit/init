# 알람 원인 후보 (#1682, docs/decisions/alarm-triage-llm.md). 기본은 꺼짐 — 켜면 운영 로그가 Gemini 로 나간다.
variable "alarm_triage_enabled" {
  description = "알람이 오면 LLM 이 원인 후보를 뒤따라 보낸다. 켜기 전에 처리방침·#1513 확인"
  type        = bool
  default     = false
}

locals {
  triage_count     = var.alarm_triage_enabled ? 1 : 0
  triage_key_param = "${var.alert_param_prefix}/gemini-api-key"
}

data "archive_file" "alarm_triage" {
  count = local.triage_count
  type  = "zip"
  dynamic "source" {
    for_each = [
      "../triage/triage_lambda.py", "../triage/analyze.py", "../triage/redact.py",
      "lambda/alert_forwarder.py", "lambda/recent_changes.py",
    ]
    content {
      filename = basename(source.value)
      content  = replace(file("${path.module}/${source.value}"), "\r\n", "\n")
    }
  }
  output_path      = "${path.module}/.build/alarm_triage.zip"
  output_file_mode = "0644"
}

resource "aws_iam_role" "alarm_triage" {
  count              = local.triage_count
  name               = "${var.name}-alarm-triage"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy_attachment" "alarm_triage_logs" {
  count      = local.triage_count
  role       = aws_iam_role.alarm_triage[0].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

data "aws_iam_policy_document" "alarm_triage" {
  statement {
    sid     = "ReadWebhookAndKey"
    actions = ["ssm:GetParameter"]
    resources = [for p in [local.alert_webhook_param, local.triage_key_param] :
    "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter${p}"]
  }
  statement {
    sid       = "ReadChangeEvents"
    actions   = ["cloudtrail:LookupEvents"]
    resources = ["*"]
  }
  statement {
    sid       = "ReadContainerLogs"
    actions   = ["logs:FilterLogEvents"]
    resources = [aws_cloudwatch_log_group.containers.arn, "${aws_cloudwatch_log_group.containers.arn}:*"]
  }
}

resource "aws_iam_role_policy" "alarm_triage" {
  count  = local.triage_count
  name   = "read-logs-and-keys"
  role   = aws_iam_role.alarm_triage[0].id
  policy = data.aws_iam_policy_document.alarm_triage.json
}

resource "aws_lambda_function" "alarm_triage" {
  count            = local.triage_count
  function_name    = "${var.name}-alarm-triage"
  role             = aws_iam_role.alarm_triage[0].arn
  runtime          = "python3.12"
  handler          = "triage_lambda.handler"
  filename         = data.archive_file.alarm_triage[0].output_path
  source_code_hash = data.archive_file.alarm_triage[0].output_base64sha256
  timeout          = 90
  memory_size      = 256

  environment {
    variables = {
      WEBHOOK_PARAM      = local.alert_webhook_param
      GEMINI_KEY_PARAM   = local.triage_key_param
      LOG_GROUP          = aws_cloudwatch_log_group.containers.name
      SERVICE_STATUS_URL = "https://api.${local.site_domain}/service-status.json"
    }
  }
}

resource "aws_lambda_function_event_invoke_config" "alarm_triage" {
  count                  = local.triage_count
  function_name          = aws_lambda_function.alarm_triage[0].function_name
  maximum_retry_attempts = 0
}

resource "aws_lambda_permission" "alarm_triage_sns" {
  count         = local.triage_count
  statement_id  = "AllowSnsInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.alarm_triage[0].function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.alerts.arn
}

resource "aws_sns_topic_subscription" "alarm_triage" {
  count     = local.triage_count
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.alarm_triage[0].arn
}
