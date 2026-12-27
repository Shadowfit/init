# 운영 기본기 — 사람이 없어도 스스로 일어나기, 돈이 새면 알기, 호스트를 잃어도 로그는 남기기.
#
#   1) EC2 자동 복구·재부팅   상태 점검 실패에 알림만 하던 것(alarm_host.tf instance_status)에 «조치» 를 붙인다
#   2) 예산 알람               월 비용이 예산의 80%(실제) · 100%(예측)를 넘으면 같은 알림 채널로
#   3) 컨테이너 로그           docker-compose.prod.yml 의 awslogs 드라이버가 이 로그 그룹으로 보낸다

# ── 1) EC2 자동 복구·재부팅 ────────────────────────────────────────────────────
# 시스템 점검 실패 = AWS 쪽 하드웨어·하이퍼바이저 문제. «복구(recover)» 는 같은 인스턴스(ID·EIP·EBS·IP 그대로)를
# 다른 하드웨어로 옮겨 다시 띄운다. 데이터 EBS 가 따라가므로 앱은 부팅 후 docker 의 restart 정책으로 다시 뜬다.
# (t3 는 «간단 자동 복구» 가 기본으로 켜져 있지만, 알람으로 걸어 두면 일어났다는 알림이 같이 온다.)
resource "aws_cloudwatch_metric_alarm" "auto_recover" {
  alarm_name          = "${var.name}-auto-recover"
  alarm_description   = "EC2 시스템 점검 실패(AWS 하드웨어) — 인스턴스를 다른 하드웨어로 자동 복구한다. 복구 뒤 docker ps 로 컨테이너가 다 떴는지 볼 것"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed_System"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = ["arn:aws:automate:${var.region}:ec2:recover", aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# 인스턴스 점검 실패 = OS 쪽(커널 멈춤·메모리 고갈·네트워크 설정). 하드웨어를 옮겨도 소용없고 재부팅이 답이다.
# 5분 연속일 때만 — 부팅 직후 잠깐 실패하는 것에 재부팅을 거듭하지 않게.
resource "aws_cloudwatch_metric_alarm" "auto_reboot" {
  alarm_name          = "${var.name}-auto-reboot"
  alarm_description   = "EC2 인스턴스 점검 5분 연속 실패(OS 멈춤 등) — 자동 재부팅했다. 다시 울리면 콘솔의 «시스템 로그 가져오기» 로 원인을 볼 것"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed_Instance"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = ["arn:aws:automate:${var.region}:ec2:reboot", aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 2) 예산 알람 ───────────────────────────────────────────────────────────────
variable "monthly_budget_usd" {
  description = "월 예산(USD). 기본 220 = c7i.xlarge 상시(약 $147) + EBS·고정 IP·알람·S3(약 $13) ≈ $160. 실제 80% 알림이 $176 이라 평소엔 안 울리고 약 10% 넘게 오르면 울린다. 인스턴스를 바꾸면 같이 바꾼다"
  type        = number
  default     = 220
}

# AWS Budgets 가 알림 토픽에 쓸 수 있게 허용한다(토픽 기본 정책에는 없다).
data "aws_iam_policy_document" "alerts_topic" {
  statement {
    sid       = "AccountOwner"
    actions   = ["SNS:Publish", "SNS:Subscribe", "SNS:Receive", "SNS:GetTopicAttributes", "SNS:SetTopicAttributes", "SNS:ListSubscriptionsByTopic"]
    resources = [aws_sns_topic.alerts.arn]
    principals {
      type        = "AWS"
      identifiers = ["*"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceOwner"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }

  statement {
    sid       = "BudgetsPublish"
    actions   = ["SNS:Publish"]
    resources = [aws_sns_topic.alerts.arn]
    principals {
      type        = "Service"
      identifiers = ["budgets.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_sns_topic_policy" "alerts" {
  arn    = aws_sns_topic.alerts.arn
  policy = data.aws_iam_policy_document.alerts_topic.json
}

resource "aws_budgets_budget" "monthly" {
  name         = "${var.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # 이미 80% 를 썼다 — 남은 날을 보고 끌 것을 정할 때.
  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 80
    threshold_type            = "PERCENTAGE"
    notification_type         = "ACTUAL"
    subscriber_sns_topic_arns = [aws_sns_topic.alerts.arn]
  }

  # 이대로 가면 이번 달에 예산을 넘는다 — 실제로 넘기 전에 안다.
  notification {
    comparison_operator       = "GREATER_THAN"
    threshold                 = 100
    threshold_type            = "PERCENTAGE"
    notification_type         = "FORECASTED"
    subscriber_sns_topic_arns = [aws_sns_topic.alerts.arn]
  }

  depends_on = [aws_sns_topic_policy.alerts]
}

# ── 3) 컨테이너 로그 ───────────────────────────────────────────────────────────
# 로그가 호스트 디스크에만 있으면 호스트를 잃을 때 장애의 원인도 같이 잃는다(복구 훈련 2026-12-05).
# 컨테이너마다 스트림 하나(이름 = 컨테이너 이름). `docker logs` 는 docker 의 dual logging 으로 그대로 된다.
resource "aws_cloudwatch_log_group" "containers" {
  name = "/${var.name}/containers"
  # 보관 기간은 장애 조사 창(2주)으로 잡은 임의값. 오래 둘 근거가 생기면 늘린다.
  retention_in_days = 14
}

# 로그에 이메일이나 JWT 가 찍혀도 콘솔·조회에서 가려 보인다(자동화 후보 §1-21). 찍지 않는 것이 먼저이고 — CI 의 log_pii_check.py —
# 이것은 시험이 지나가지 않은 경로를 위한 두 번째 장치다. 찾은 곳을 따로 모으지는 않는다(FindingsDestination 비움).
# 로그를 훑는 양만큼 요금이 붙는다.
locals {
  log_mask = ["arn:aws:dataprotection::aws:data-identifier/EmailAddress", "ShadowfitJwt"]
}

resource "aws_cloudwatch_log_data_protection_policy" "containers" {
  log_group_name = aws_cloudwatch_log_group.containers.name
  policy_document = jsonencode({
    Name          = "${var.name}-mask"
    Version       = "2021-06-01"
    Configuration = { CustomDataIdentifier = [{ Name = "ShadowfitJwt", Regex = "eyJ[A-Za-z0-9_-]{8,}[.][A-Za-z0-9_-]{8,}[.][A-Za-z0-9_-]+" }] }
    Statement = [ # 둘의 DataIdentifier 는 같아야 한다
      { Sid = "audit", DataIdentifier = local.log_mask, Operation = { Audit = { FindingsDestination = {} } } },
      { Sid = "mask", DataIdentifier = local.log_mask, Operation = { Deidentify = { MaskConfig = {} } } },
    ]
  })
}
