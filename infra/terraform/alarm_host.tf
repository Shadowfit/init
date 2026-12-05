# 서비스·호스트 알람 — outbox 알람(alarm.tf) 다음 단계. 같은 Lambda 가 같은 웹훅으로 보낸다.
#
#   1) 밖에서 본 서비스 다운   Route 53 헬스 체크 → https://api.<도메인>/health, https://ai.<도메인>/health
#   2) 인스턴스 자체 장애       EC2 StatusCheckFailed
#   3) 디스크                   ShadowFit/DiskUsedPercent (호스트 타이머, infra/host/alarm/publish-host-metrics.sh)
#   4) 백업                     ShadowFit/BackupSucceeded 가 26시간째 없음 (shadowfit-backup.service 의 ExecStartPost)
#
# 왜 밖에서 보나: 호스트 안의 타이머는 호스트가 죽으면 같이 죽는다. 그 경우 «데이터 없음» 알람이 늦게(15~20분)
# 울릴 뿐이고, 인증서 만료·보안 그룹·Caddy 설정처럼 «서버는 멀쩡한데 밖에서 안 닿는» 장애는 아예 못 본다.

# ── 공개 도메인 ────────────────────────────────────────────────────────────────
variable "site_domain" {
  description = "공개 도메인(SSM SITE_DOMAIN 과 같은 값). 비우면 고정 IP 의 sslip.io 이름을 쓴다"
  type        = string
  default     = ""
}

locals {
  site_domain = var.site_domain != "" ? var.site_domain : "${replace(aws_eip.app.public_ip, ".", "-")}.sslip.io"

  # 밖에서 확인할 공개 엔드포인트. 둘 다 앱이 쓰는 경로다(api.ts · aiService.ts).
  public_health_checks = {
    api = "api.${local.site_domain}"
    ai  = "ai.${local.site_domain}"
  }
}

# ── 1) 밖에서 본 서비스 다운 ──────────────────────────────────────────────────
# Route 53 헬스 체크 지표는 us-east-1 에만 생긴다(AWS 규칙). 그래서 알람과 알림 토픽도 거기 둔다.
# 토픽은 서울의 같은 Lambda 를 구독한다(SNS → 다른 리전 Lambda 구독은 지원된다).
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  default_tags {
    tags = {
      Project   = "shadowfit"
      ManagedBy = "terraform"
    }
  }
}

resource "aws_route53_health_check" "public" {
  for_each = local.public_health_checks

  type              = "HTTPS"
  fqdn              = each.value
  port              = 443
  resource_path     = "/health"
  request_interval  = 30
  failure_threshold = 3 # 30초 × 3 = 90초 연속 실패여야 «비정상». 배포 재기동(수십 초)에는 안 넘어간다

  tags = { Name = "${var.name}-${each.key}" }
}

resource "aws_sns_topic" "alerts_us_east_1" {
  provider = aws.us_east_1
  name     = "${var.name}-alerts"
}

resource "aws_lambda_permission" "sns_invoke_us_east_1" {
  statement_id  = "AllowSnsInvokeUsEast1"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.alert_forwarder.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.alerts_us_east_1.arn
}

resource "aws_sns_topic_subscription" "alert_forwarder_us_east_1" {
  provider  = aws.us_east_1
  topic_arn = aws_sns_topic.alerts_us_east_1.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.alert_forwarder.arn
}

resource "aws_cloudwatch_metric_alarm" "public_down" {
  for_each = local.public_health_checks
  provider = aws.us_east_1

  alarm_name          = "${var.name}-${each.key}-down"
  alarm_description   = "밖에서 https://${each.value}/health 가 실패한다(Route 53 헬스 체커, 여러 지역). 확인: docker ps · docker logs shadowfit-edge · 인증서·보안 그룹"
  namespace           = "AWS/Route53"
  metric_name         = "HealthCheckStatus"
  dimensions          = { HealthCheckId = aws_route53_health_check.public[each.key].id }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  # 헬스 체크 지표는 체크가 살아 있는 한 매분 온다. 끊겼다면 체크가 사라진 것이니 알린다.
  treat_missing_data = "breaching"
  alarm_actions      = [aws_sns_topic.alerts_us_east_1.arn]
  # 복구도 알린다 — «다운» 알림만 있으면 언제 돌아왔는지 사람이 다시 확인해야 한다.
  ok_actions = [aws_sns_topic.alerts_us_east_1.arn]
}

# ── 2) 인스턴스 자체 장애 ─────────────────────────────────────────────────────
# 하드웨어·하이퍼바이저(시스템) 또는 OS 부팅·네트워크(인스턴스) 점검 실패. 위 헬스 체크보다 원인을 좁혀 준다.
resource "aws_cloudwatch_metric_alarm" "instance_status" {
  alarm_name          = "${var.name}-instance-status-check"
  alarm_description   = "EC2 상태 점검 실패 — 앱이 아니라 인스턴스 문제. 콘솔의 상태 검사 탭, 필요하면 중지 후 시작(데이터 EBS 는 남는다)"
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing" # 중지 중에는 지표가 없다 — 그건 장애가 아니다
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 3) 디스크 ──────────────────────────────────────────────────────────────────
locals {
  disk_mounts = {
    root = "/"              # Docker 이미지·로그·로컬 백업
    data = "/mnt/shadowfit" # MySQL·인증서·기준 영상
  }
}

resource "aws_cloudwatch_metric_alarm" "disk" {
  for_each = local.disk_mounts

  alarm_name        = "${var.name}-disk-${each.key}"
  alarm_description = "${each.value} 사용률이 85% 를 넘었다. 루트면 docker image prune·/var/backups/shadowfit, 데이터면 볼륨 확장(data_volume_gb)."
  namespace         = "ShadowFit"
  metric_name       = "DiskUsedPercent"
  dimensions        = { MountPath = each.value }
  statistic         = "Maximum"
  period            = 300
  # 85% 는 측정에서 고른 값이 아니다. MySQL 은 꽉 차기 전에 쓰기를 멈추고, 그 전에 사람이 손쓸 시간을 남기는 통상적 여유다.
  threshold           = 85
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  datapoints_to_alarm = 2
  # 지표가 없는 창은 판단하지 않는다("missing"). 처음엔 "breaching" 이었는데, 알람을 만든 직후(2026-12-05)와
  # 인스턴스를 새로 만든 직후처럼 «아직 지표가 몇 개 없는» 때마다 사용률 17% 에서 거짓으로 울렸다.
  # 지표가 끊기는 경우(호스트·타이머 사망)는 outbox-metric-missing·*-down·instance-status-check 가 맡는다.
  treat_missing_data = "missing"
  alarm_actions      = [aws_sns_topic.alerts.arn]
  ok_actions         = [aws_sns_topic.alerts.arn]
}

# ── 4) 백업 ────────────────────────────────────────────────────────────────────
# 실패를 세지 않고 «성공이 없음» 을 본다. 백업은 하루 한 번(03:10 KST ± 5분)이고, 26시간 동안 성공이 한 번도 없으면 울린다.
# 실패해도, 타이머가 꺼져도, 호스트가 죽어도 같은 신호(성공 없음)로 잡힌다.
resource "aws_cloudwatch_metric_alarm" "backup_missing" {
  alarm_name          = "${var.name}-backup-missing"
  alarm_description   = "MySQL 백업이 26시간째 성공하지 않았다(S3 전송까지). 확인: systemctl status shadowfit-backup.service · journalctl -u shadowfit-backup"
  namespace           = "ShadowFit"
  metric_name         = "BackupSucceeded"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 26
  datapoints_to_alarm = 26
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
