# 필요할 때만 켜는 시험 환경 (#1387, docs/decisions/test-environment.md). 비밀값은 여기 적지 않는다.
#   terraform workspace select -or-create test
#   terraform plan -var-file=envs/test.tfvars
name                        = "shadowfit-test"
ssm_param_prefix            = "/shadowfit/test"
alert_param_prefix          = "/shadowfit/test-alerts"
metric_namespace            = "ShadowFitTest"
create_github_oidc_provider = false # 계정에 하나뿐이고 운영이 이미 만들었다
