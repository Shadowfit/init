# 서비스·호스트 알람 — outbox 알람(alarm.tf) 다음 단계. 같은 Lambda 가 같은 웹훅으로 보낸다.
#
#   1) 밖에서 본 서비스 다운   Route 53 헬스 체크 → https://api.<도메인>/health, https://ai.<도메인>/health
#   2) 인스턴스 자체 장애       EC2 StatusCheckFailed
#   3) 디스크                   ShadowFit/DiskUsedPercent (호스트 타이머, infra/host/alarm/publish-host-metrics.sh)
#   4) 백업                     ShadowFit/BackupSucceeded 가 26시간째 없음 (shadowfit-backup.service 의 ExecStartPost)
#   4-1) binlog 반출            ShadowFit/BinlogShipped 가 30분째 없음 (shadowfit-binlog-ship.service 의 ExecStartPost)
#   4-2) DB 밖 파일 반출        ShadowFit/FilesBackupSucceeded 가 30분째 없음 (shadowfit-files-backup.service 의 ExecStartPost)
#   4-3) 덤프 복원 확인         ShadowFit/RestoreVerifiedAgeDays 가 8 이상 (verify-latest-dump.sh, 매주)
#   4-4) OS 보안 업데이트       ShadowFit/OsPatchedAgeDays 가 15 이상 (infra/host/patch/os-patch.sh, 매주)
#
# 왜 밖에서 보나: 호스트 안의 타이머는 호스트가 죽으면 같이 죽는다. 그 경우 «데이터 없음» 알람이 늦게(15~20분)
# 울릴 뿐이고, 인증서 만료·보안 그룹·앞단 설정처럼 «서버는 멀쩡한데 밖에서 안 닿는» 장애는 아예 못 본다.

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
  namespace         = var.metric_namespace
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
  namespace           = var.metric_namespace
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

# 데이터 볼륨 스냅숏(storage.tf). 위와 같이 «성공이 없음» 을 본다 — 정책이 꺼지거나 대상 태그가 어긋나도 잡힌다.
# 30시간 = 하루 + 시작이 밀릴 수 있는 1시간 + 재시도 1시간 + 여유. Claude 선택(사용자 미확정).
# 만든 직후에는 스냅숏이 아직 없어 한 번 울린다. 첫 스냅숏이 끝나면 풀린다.
resource "aws_cloudwatch_metric_alarm" "snapshot_missing" {
  alarm_name          = "${var.name}-snapshot-missing"
  alarm_description   = "데이터 볼륨 스냅숏이 30시간째 만들어지지 않았다. 확인: aws dlm get-lifecycle-policy --policy-id ${aws_dlm_lifecycle_policy.data.id} · 정책을 막 만들었다면 첫 스냅숏(03:40~04:40 KST) 뒤에 풀린다"
  namespace           = "AWS/EBS"
  metric_name         = "SnapshotsCreateCompleted"
  dimensions          = { DLMPolicyId = aws_dlm_lifecycle_policy.data.id }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 30
  datapoints_to_alarm = 30
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 4-1) binlog 반출 ─────────────────────────────────────────────────────────────
# 5분마다 반출이 끝까지 성공하면 BinlogShipped=1(shadowfit-binlog-ship.service ExecStartPost). 30분 동안 한 번도 없으면 울린다.
# 반출이 멈춰도 서비스는 멀쩡하다 — 알람이 없으면 «몇 분 전까지 되살린다» 가 조용히 «어제 새벽까지» 로 바뀐다.
# 30분(2026-12-17 사용자 확정)(5분 주기 6번) — 한두 번의 일시적 실패(배포 중 MySQL 재기동 등)로는 울리지 않게.
resource "aws_cloudwatch_metric_alarm" "binlog_ship_missing" {
  alarm_name          = "${var.name}-binlog-ship-missing"
  alarm_description   = "MySQL binlog 반출이 30분째 성공하지 않았다 — 지금 호스트를 잃으면 마지막 덤프까지만 되살린다. 확인: journalctl -u shadowfit-binlog-ship"
  namespace           = var.metric_namespace
  metric_name         = "BinlogShipped"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 6
  datapoints_to_alarm = 6
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 4-2) DB 밖 파일(피드 사진·기준 영상) 반출 ──────────────────────────────────────
# binlog 반출과 같은 5분 주기·30분 창(Claude 선택, 사용자 미확정 — 근거는 scripts/backup/files-backup.sh).
resource "aws_cloudwatch_metric_alarm" "files_backup_missing" {
  alarm_name          = "${var.name}-files-backup-missing"
  alarm_description   = "피드 사진·기준 영상 반출이 30분째 성공하지 않았다 — 지금 호스트를 잃으면 새 사진을 되살릴 수 없다. 확인: journalctl -u shadowfit-files-backup"
  namespace           = var.metric_namespace
  metric_name         = "FilesBackupSucceeded"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 6
  datapoints_to_alarm = 6
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 4-3) 덤프 복원 확인(매주) ────────────────────────────────────────────────────
# 8일 = 주기 7일 + 하루(Claude 선택, 사용자 미확정). 지표가 없는 창은 판단하지 않는다 — 호스트가 꺼진 것은 다른 알람이 맡는다.
resource "aws_cloudwatch_metric_alarm" "restore_verify_stale" {
  alarm_name          = "${var.name}-restore-verify-stale"
  alarm_description   = "최근 덤프가 되살려지는 것을 8일째 확인하지 못했다 — 백업이 못 쓰는 파일일 수 있다. 확인: journalctl -u shadowfit-restore-verify · 다시: systemctl start shadowfit-restore-verify.service"
  namespace           = var.metric_namespace
  metric_name         = "RestoreVerifiedAgeDays"
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 8
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 4-4) OS 보안 업데이트(매주) ──────────────────────────────────────────────────
# 15일 = 두 번 연달아 놓침. 한 번은 저장소가 잠깐 안 되거나 배포와 겹쳐서도 놓친다. (Claude 선택, 사용자 미확정)
# 서버를 2주 넘게 꺼 뒀다 켜도 운다 — 그동안 패치를 못 받은 것이 맞다.
resource "aws_cloudwatch_metric_alarm" "os_patch_stale" {
  alarm_name          = "${var.name}-os-patch-stale"
  alarm_description   = "서버가 15일째 OS 보안 업데이트를 끝내지 못했다. 확인: journalctl -u shadowfit-os-patch · 다시(재부팅될 수 있다, API 약 1분 중단): systemctl start shadowfit-os-patch.service"
  namespace           = var.metric_namespace
  metric_name         = "OsPatchedAgeDays"
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 15
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 5) CPU 크레딧(버스터블 t 계열만) ─────────────────────────────────────────────
# 2026-12-17 운영을 t3.medium(unlimited)으로 내렸다. 기본 허용치(vCPU 당 20%)를 넘는 만큼 크레딧을 «빌려» 쓰고,
# 쉬는 동안 갚지 못하면 돈을 더 낸다. standard 모드였다면 크레딧이 바닥나 세션 10개에서 p95 0.7초까지 느려졌다
# (loadtest/results/pose-frames-capacity-burstable-2026-12-17). 측정 결론에 «크레딧 알람이 함께 가야 한다» 고 적은 것.
# t 계열이 아니면(c7i 등) 지표가 없으므로 만들지 않는다.
locals {
  burstable = startswith(var.instance_type, "t")
}

# 빌려 쓰는 상태가 한 시간 이어진다 = 평소 부하가 허용치를 넘는다. 요금이 붙기 전에 알린다.
# 부팅·배포로 빌리는 건 15분 안팎이다(2026-12-17 재기동 실측: 최대 1.4 크레딧, 15분 뒤 0) — 한 시간은 그보다 넉넉히 길게 잡은 값이다.
resource "aws_cloudwatch_metric_alarm" "cpu_borrowing" {
  count = local.burstable ? 1 : 0

  alarm_name          = "${var.name}-cpu-credit-borrowing"
  alarm_description   = "${var.instance_type} 가 한 시간째 CPU 크레딧을 빌려 쓰고 있다(기본 허용치 초과가 계속됨). 동시 세션 증가인지 확인하고, 계속되면 c7i.large 로 올린다(variables.tf instance_type). 지표: CPUSurplusCreditBalance"
  namespace           = "AWS/EC2"
  metric_name         = "CPUSurplusCreditBalance"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 12
  datapoints_to_alarm = 12
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# 실제로 추가 요금이 붙었다. 빌린 크레딧을 24시간 안에 못 갚았거나 빌릴 수 있는 한도를 넘은 경우다. 0 이 기준이다 — 한 번이라도 붙으면 알린다.
resource "aws_cloudwatch_metric_alarm" "cpu_surplus_charged" {
  count = local.burstable ? 1 : 0

  alarm_name          = "${var.name}-cpu-credit-charged"
  alarm_description   = "${var.instance_type} 에 CPU 크레딧 추가 요금이 붙었다(CPUSurplusCreditsCharged). 평소 부하가 허용치를 넘는다 — c7i.large 가 더 쌀 수 있다(loadtest/results/pose-frames-capacity-burstable-2026-12-17)."
  namespace           = "AWS/EC2"
  metric_name         = "CPUSurplusCreditsCharged"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching" # 요금이 없으면 지표가 0 이거나 없다
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 6) 컨테이너 재시작·OOM ──────────────────────────────────────────────────────
# mem_limit 을 넘은 컨테이너는 커널이 죽이고 Docker 가 몇 초 만에 다시 띄운다 — 헬스 체크(*-down)로는 안 보이고 진행 중이던
# 운동 세션만 끊긴다. 지표는 infra/host/alarm/publish-host-metrics.sh 가 5분마다 올린다(지난 실행 이후 증가분).
# 0 이 기준이다 — 운영에서 컨테이너가 저절로 다시 뜨거나 프로세스가 메모리 부족으로 죽는 일은 한 번이라도 원인을 봐야 한다.
# 배포는 컨테이너를 새로 만들 뿐 RestartCount 를 늘리지 않으므로 배포만으로는 울리지 않는다.
locals {
  container_health = {
    restarts = {
      metric      = "ContainerRestarts"
      description = "컨테이너가 저절로 다시 떴다(restart: unless-stopped). 확인: journalctl -u shadowfit-host-metric 에 어느 컨테이너인지, docker inspect <이름> --format '{{.State.OOMKilled}} {{.State.ExitCode}}', docker logs --since 15m <이름>"
    }
    ai-worker = {
      metric      = "AiWorkerRestarts"
      description = "AI 워커 하나가 죽어 그 워커만 다시 떴다. 그 워커에 붙어 있던 운동 세션이 잠시 끊겼다. 확인: docker logs --since 15m shadowfit-ai 에서 «종료 status=» 줄과 그 앞의 오류"
    }
    oom = {
      metric      = "OomKills"
      description = "커널이 메모리 부족으로 프로세스를 죽였다. 확인: journalctl -k | grep -i 'out of memory' (어느 컨테이너·프로세스인지), docker stats --no-stream. 반복되면 한도(variables.tf backend_mem_mib·ai_mem_mib·ai_worker_count)나 인스턴스 크기를 본다"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "container_health" {
  for_each = local.container_health

  alarm_name          = "${var.name}-container-${each.key}"
  alarm_description   = each.value.description
  namespace           = var.metric_namespace
  metric_name         = each.value.metric
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  # 지표가 끊기는 경우(호스트·타이머 사망)는 disk·*-down·instance-status-check 가 맡는다.
  treat_missing_data = "notBreaching"
  alarm_actions      = [aws_sns_topic.alerts.arn]
  ok_actions         = [aws_sns_topic.alerts.arn]
}

# ── 7) CPU 가 오래 높다 (2026-12-24, §1-11) ─────────────────────────────────────
# 용량 신호다 — AI 서버의 한계는 결국 CPU 다(docs/decisions/ai-load-budget.md).
# 크레딧 알람(cpu_borrowing)은 «돈이 나가기 시작했다» 이고 이것은 «느려지고 있다» 라 따로 둔다.
# ⚠️ Claude 선택(사용자 미확정, 2026-12-24): 90% · 15분. 운영에서 잰 값이 아니다 — 평소 값을 보고 조정한다.
resource "aws_cloudwatch_metric_alarm" "cpu_high" {
  alarm_name          = "${var.name}-cpu-high"
  alarm_description   = "CPU 가 15분째 90% 를 넘는다 — 동시 운동 세션이 한계에 가깝거나 무언가 돌고 있다. 확인: docker stats --no-stream"
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 90
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}

# ── 8) MySQL 안의 상태 (2026-12-27) ─────────────────────────────────────────────
# 지표는 publish-host-metrics.sh 가 5분마다 올린다. MySQL 이 꺼지면 지표가 끊기지만 그것은 api-down 이 맡는다.
# 기준값은 2026-12-27 사용자 확정. 운영에서 잰 값은 아니다:
#   600초  B3 실험의 제안값. 10분 열어 두면 종료 알림 조회 p95 가 12 → 21ms, 60분이면 53ms 였다. 순간값이라 실제로는 10~15분에 운다.
#   50%    151개 중 76개. 앱은 풀 15개, 배포 때 겹쳐도 30개라 넘을 일이 없다 — 넘으면 누군가 밖에서 접속을 쌓는 것이다. 100% 면 새 접속이 거절된다.
#   0번    50초를 기다리다 실패한 것이라 한 번이라도 봐야 한다.
# 교착(DbDeadlocks)은 앱이 다시 시도하는 것까지 세므로 알람 없이 대시보드에만 둔다.
locals {
  db_alarms = {
    long-transaction = {
      metric    = "DbOldestTrxSeconds"
      statistic = "Maximum"
      threshold = 599
      text      = "MySQL 에 10분 넘게 열려 있는 트랜잭션이 있다. 두면 종료 알림 조회가 계속 느려지고, 행을 잠갔다면 다른 요청이 막힌다. 접속 번호: journalctl -u shadowfit-host-metric --since -15min | grep '오래 열린'"
    }
    connections-high = {
      metric    = "DbConnectionsPercent"
      statistic = "Maximum"
      threshold = 49
      text      = "MySQL 접속이 한도의 절반을 넘었다(앱은 많아야 30개를 쓴다). 100% 면 새 접속이 거절된다. 누가 쌓고 있는지 접속 목록을 본다"
    }
    lock-timeout = {
      metric    = "DbLockTimeouts"
      statistic = "Sum"
      threshold = 0
      text      = "행 잠금을 50초 기다리다 실패한 쿼리가 있다(ERROR 1205). 무언가가 행을 오래 잡고 있다. 확인: docker logs --since 15m shadowfit-backend | grep -i 'lock wait timeout'"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "db" {
  for_each = local.db_alarms

  alarm_name          = "${var.name}-db-${each.key}"
  alarm_description   = each.value.text
  namespace           = var.metric_namespace
  metric_name         = each.value.metric
  statistic           = each.value.statistic
  period              = 300
  evaluation_periods  = 1
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
