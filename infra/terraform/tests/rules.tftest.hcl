# 깨지면 크게 잘못되는 규칙 (#1518). AWS 계정 없이 가짜 공급자로 `plan` 만 한다.
#
#   terraform init -backend=false && terraform test
#
# 여기서 못 보는 것(prevent_destroy, «나중에 추가한 포트·버킷·권한 연결»)은 ../test_rules.py 가 .tf 파일을 읽어 본다.
# 규칙 번호는 두 파일이 같이 쓴다.

# 가짜 공급자가 지어내는 값이 형식 검사에 걸리는 것만 모양을 맞춰 준다.
mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }
  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "123456789012"
    }
  }
  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/mock"
    }
  }
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = {
      arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"
    }
  }
  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:ap-northeast-2:123456789012:mock"
    }
  }
  mock_resource "aws_lambda_function" {
    defaults = {
      arn = "arn:aws:lambda:ap-northeast-2:123456789012:function:mock"
    }
  }
}

# 별칭 공급자도 따로 가짜로 둔다. 빠지면 AWS 자격 증명이 없는 CI 에서만 실패한다.
mock_provider "aws" {
  alias = "us_east_1"

  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:us-east-1:123456789012:mock"
    }
  }
}

mock_provider "archive" {}

# 정책 문서가 버킷을 가리키는지 비교하려면 ARN 이 plan 때 정해져 있어야 한다.
override_resource {
  target          = aws_s3_bucket.backup
  override_during = plan
  values = {
    id  = "mock-backup"
    arn = "arn:aws:s3:::mock-backup"
  }
}

override_resource {
  target          = aws_s3_bucket.deploy
  override_during = plan
  values = {
    arn = "arn:aws:s3:::mock-deploy"
  }
}

override_resource {
  target          = aws_s3_bucket.feed_photos
  override_during = plan
  values = {
    arn = "arn:aws:s3:::mock-feed-photos"
  }
}

override_resource {
  target          = aws_cloudwatch_log_group.containers
  override_during = plan
  values = {
    arn = "arn:aws:logs:ap-northeast-2:123456789012:log-group:mock"
  }
}

override_resource {
  target          = aws_sns_topic.alerts
  override_during = plan
  values = {
    arn = "arn:aws:sns:ap-northeast-2:123456789012:mock"
  }
}

run "rules" {
  command = plan

  # 2. 디스크 암호화
  assert {
    condition     = aws_instance.app.root_block_device[0].encrypted == true
    error_message = "[규칙 2] 루트 디스크가 암호화되지 않는다."
  }
  assert {
    condition     = aws_ebs_volume.data.encrypted == true
    error_message = "[규칙 2] 데이터 디스크가 암호화되지 않는다."
  }

  # 4. IMDSv2 만
  assert {
    condition     = aws_instance.app.metadata_options[0].http_tokens == "required"
    error_message = "[규칙 4] 서버 메타데이터가 IMDSv1 을 허용한다."
  }

  # 6. 계정 삭제 안내문(infra/edge/site/account/delete.html)의 «백업 사본 최대 37일»
  assert {
    condition = alltrue([
      for r in aws_s3_bucket_lifecycle_configuration.backup.rule :
      r.status == "Enabled" &&
      r.expiration[0].days + r.noncurrent_version_expiration[0].noncurrent_days <= 37
    ]) && length(aws_s3_bucket_lifecycle_configuration.backup.rule) > 0
    error_message = "[규칙 6] 백업 사본이 37일 넘게 남거나 지우는 규칙이 꺼져 있다."
  }
  # 만료 규칙이 덤프가 실제로 쌓이는 곳(user_data.sh.tftpl 의 mysql/)을 가리키는지
  assert {
    condition = anytrue([
      for r in aws_s3_bucket_lifecycle_configuration.backup.rule :
      r.status == "Enabled" && try(r.filter[0].prefix == "mysql/", false)
    ])
    error_message = "[규칙 6] mysql/ 아래 백업을 지우는 규칙이 없다."
  }
  assert {
    condition     = aws_s3_bucket_versioning.backup.versioning_configuration[0].status == "Enabled"
    error_message = "[규칙 6] 백업 버킷의 버전 관리가 꺼져 있다."
  }

  # 7. 데이터 디스크 매일 스냅숏, 7개
  assert {
    condition = (
      aws_dlm_lifecycle_policy.data.state == "ENABLED" &&
      aws_dlm_lifecycle_policy.data.policy_details[0].schedule[0].create_rule[0].interval == 24 &&
      aws_dlm_lifecycle_policy.data.policy_details[0].schedule[0].create_rule[0].interval_unit == "HOURS" &&
      aws_dlm_lifecycle_policy.data.policy_details[0].schedule[0].retain_rule[0].count == 7
    )
    error_message = "[규칙 7] 데이터 디스크 스냅숏이 «매일, 7개» 가 아니다."
  }
  assert {
    condition     = aws_dlm_lifecycle_policy.data.policy_details[0].target_tags["Name"] == aws_ebs_volume.data.tags["Name"]
    error_message = "[규칙 7] 스냅숏 정책이 데이터 디스크를 가리키지 않는다."
  }

  # 8. 서버는 백업 버킷에 쓰기만
  assert {
    condition = alltrue([
      for s in data.aws_iam_policy_document.host.statement :
      join(",", sort(s.actions)) == "s3:PutObject" && s.effect != "Deny"
      if anytrue([for r in s.resources : startswith(r, "arn:aws:s3:::mock-backup")])
    ])
    error_message = "[규칙 8] 서버가 백업 버킷에 쓰기 말고 다른 것을 할 수 있다."
  }
  assert {
    condition = anytrue(flatten([
      for s in data.aws_iam_policy_document.host.statement :
      [for r in s.resources : startswith(r, "arn:aws:s3:::mock-backup")]
    ]))
    error_message = "[규칙 8] 서버에 백업 쓰기 권한이 없다 (또는 시험이 백업 버킷을 못 찾는다)."
  }
  assert {
    condition = alltrue(flatten([
      for s in data.aws_iam_policy_document.host.statement : [
        for a in s.actions : !startswith(a, "s3:") && a != "*"
      ] if contains(s.resources, "*")
    ]))
    error_message = "[규칙 8] 서버에 «모든 자원» 대상의 S3 권한이 있다."
  }
  # arn:aws:s3:::*/* 같은 와일드카드로 백업에 닿지 못하게, S3 권한의 대상은 우리 버킷 셋뿐이다.
  assert {
    condition = alltrue(flatten([
      for s in data.aws_iam_policy_document.host.statement : [
        for r in s.resources : anytrue([
          for b in ["mock-backup", "mock-deploy", "mock-feed-photos"] :
          r == "arn:aws:s3:::${b}" || startswith(r, "arn:aws:s3:::${b}/")
        ])
      ] if anytrue([for a in s.actions : startswith(a, "s3") || a == "*"])
    ]))
    error_message = "[규칙 8] 서버의 S3 권한 대상이 우리 버킷 밖으로 넓다."
  }

  # 9. 배포 권한은 main 브랜치만
  assert {
    condition = length([
      for c in data.aws_iam_policy_document.github_assume.statement[0].condition : c
      if c.variable == "token.actions.githubusercontent.com:sub" &&
      c.test == "StringEquals" &&
      join(",", c.values) == "repo:Shadowfit/init:ref:refs/heads/main"
    ]) == 1 && length(data.aws_iam_policy_document.github_assume.statement) == 1
    error_message = "[규칙 9] GitHub 역할을 main 브랜치 말고도 맡을 수 있다."
  }

  # 10. AI 메모리 한도 기본값
  assert {
    condition     = var.ai_mem_mib == 1024
    error_message = "[규칙 10] 기본값의 AI 메모리 한도가 1024MiB 가 아니다."
  }
}

# 0 은 «1 이상» 에 걸리므로 소수는 따로 본다.
run "reject_fractional_workers" {
  command = plan

  variables {
    ai_worker_count = 1.5
  }

  expect_failures = [var.ai_worker_count]
}

# 변수에 잘못된 값이 들어오면 멈춘다.
run "reject_bad_values" {
  command = plan

  variables {
    data_volume_gb        = 0
    root_volume_gb        = 0
    ai_mem_mib            = 256
    ai_worker_count       = 0
    backup_retention_days = 31
    allowed_cidrs         = ["어디든"]
  }

  expect_failures = [
    var.data_volume_gb,
    var.root_volume_gb,
    var.ai_mem_mib,
    var.ai_worker_count,
    var.backup_retention_days,
    var.allowed_cidrs,
  ]
}

# ── 시험 환경 (#1387). 상태는 작업 공간으로 나뉘고, 운영 값과 섞이면 plan 이 멈춰야 한다.
run "test_env_names_in_prod_workspace_are_refused" {
  command = plan
  variables {
    name                        = "shadowfit-test"
    ssm_param_prefix            = "/shadowfit/test"
    alert_param_prefix          = "/shadowfit/test-alerts"
    metric_namespace            = "ShadowFitTest"
    create_github_oidc_provider = false
  }
  expect_failures = [aws_vpc.main]
}

run "test_env_must_not_share_prod_metrics" {
  command = plan
  variables {
    name               = "shadowfit-test"
    ssm_param_prefix   = "/shadowfit/test"
    alert_param_prefix = "/shadowfit/test-alerts"
  }
  expect_failures = [var.metric_namespace, aws_vpc.main]
}

run "ssm_prefix_above_prod_is_refused" {
  command = plan
  variables {
    name               = "shadowfit-test"
    ssm_param_prefix   = "/shadowfit"
    alert_param_prefix = "/shadowfit/test-alerts"
    metric_namespace   = "ShadowFitTest"
  }
  expect_failures = [var.ssm_param_prefix, aws_vpc.main]
}

run "ssm_prefix_below_prod_is_refused" {
  command = plan
  variables {
    name               = "shadowfit-test"
    ssm_param_prefix   = "/shadowfit/prod/x"
    alert_param_prefix = "/shadowfit/test-alerts"
    metric_namespace   = "ShadowFitTest"
  }
  expect_failures = [var.ssm_param_prefix, aws_vpc.main]
}

run "ssm_prefix_trailing_slash_is_refused" {
  command = plan
  variables {
    name               = "shadowfit-test"
    ssm_param_prefix   = "/shadowfit/prod/"
    alert_param_prefix = "/shadowfit/test-alerts"
    metric_namespace   = "ShadowFitTest"
  }
  expect_failures = [var.ssm_param_prefix, aws_vpc.main]
}

run "alert_prefix_under_prod_is_refused" {
  command = plan
  variables {
    name               = "shadowfit-test"
    ssm_param_prefix   = "/shadowfit/test"
    alert_param_prefix = "/shadowfit/prod/alerts"
    metric_namespace   = "ShadowFitTest"
  }
  expect_failures = [var.alert_param_prefix, aws_vpc.main]
}

run "namespace_with_space_is_refused" {
  command = plan
  variables {
    name               = "shadowfit-test"
    ssm_param_prefix   = "/shadowfit/test"
    alert_param_prefix = "/shadowfit/test-alerts"
    metric_namespace   = "ShadowFit Test"
  }
  expect_failures = [var.metric_namespace, aws_vpc.main]
}
