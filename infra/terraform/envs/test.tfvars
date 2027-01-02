# 필요할 때만 켜는 시험 환경 (#1387, docs/decisions/test-environment.md). 비밀값은 여기 적지 않는다.
#   terraform workspace select -or-create test
#   terraform plan -var-file=envs/test.tfvars
name               = "shadowfit-test"
ssm_param_prefix   = "/shadowfit/test"
alert_param_prefix = "/shadowfit/test-alerts"
metric_namespace   = "ShadowFitTest"
# 자동으로 읽히는 terraform.tfvars 의 운영 복원 값을 이어받지 않는다 — 운영 DB 가 시험 환경에 들어온다
data_snapshot_id            = null
create_github_oidc_provider = false # 계정에 하나뿐이고 운영이 이미 만들었다
