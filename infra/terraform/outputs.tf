output "instance_id" {
  description = "배포 워크플로가 SSM 명령을 보낼 대상 (GitHub 변수 DEPLOY_INSTANCE_ID)"
  value       = aws_instance.app.id
}

output "public_ip" {
  description = "고정 IP. 도메인을 사기 전에는 SSM SITE_DOMAIN 에 <이 값의 점을 하이픈으로>.sslip.io 를 넣는다"
  value       = aws_eip.app.public_ip
}

output "sslip_domain" {
  description = "도메인 없이 TLS 를 받는 임시 SITE_DOMAIN 값(sslip.io). 앱 주소는 https://api.<이 값>, https://ai.<이 값>/api/v1"
  value       = "${replace(aws_eip.app.public_ip, ".", "-")}.sslip.io"
}

output "deploy_bucket" {
  description = "배포 번들 버킷 (GitHub 변수 DEPLOY_BUCKET)"
  value       = aws_s3_bucket.deploy.bucket
}

output "backup_bucket" {
  description = "MySQL 덤프가 올라가는 버킷"
  value       = aws_s3_bucket.backup.bucket
}

output "github_deploy_role_arn" {
  description = "GitHub Actions 가 OIDC 로 맡는 역할 (GitHub 변수 AWS_DEPLOY_ROLE_ARN)"
  value       = aws_iam_role.github_deploy.arn
}

output "ssm_param_prefix" {
  description = "시크릿을 넣을 SSM Parameter Store 경로"
  value       = local.ssm_param_prefix
}

output "derived_limits" {
  description = "호스트에 주입되는 컨테이너 한도 (variables.tf 의 근거 참고)"
  value = {
    ai_mem_mib      = local.ai_mem_mib
    backend_mem_mib = var.backend_mem_mib
  }
}

output "alerts_topic_arn" {
  description = "알람·배포 결과 알림 SNS 토픽 — 저장소 변수 ALERT_TOPIC_ARN 에 넣으면 deploy.yml notify 가 이름 규칙 대신 이 값을 쓴다(선택)"
  value       = aws_sns_topic.alerts.arn
}

output "github_drift_role_arn" {
  description = "매일 plan 으로 어긋남을 보는 읽기 전용 역할 — 저장소 변수 AWS_DRIFT_ROLE_ARN 에 넣는다(terraform-drift.yml). 없으면 그 워크플로는 건너뛴다"
  value       = aws_iam_role.github_drift.arn
}
