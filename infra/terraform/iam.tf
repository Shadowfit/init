locals {
  # 시크릿은 Terraform 이 만들지 않는다 — 값이 state 에 남지 않게 하려는 것이다.
  # 사람이 `aws ssm put-parameter --type SecureString` 으로 넣는다 (infra/README.md).
  ssm_param_prefix = var.ssm_param_prefix
}

# ── 호스트(EC2)가 쓰는 역할 ────────────────────────────────────────────────────
data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "host" {
  name               = "${var.name}-host"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

# SSM Agent 가 Run Command 를 받고 세션을 맺는 데 필요한 관리형 정책.
resource "aws_iam_role_policy_attachment" "host_ssm_core" {
  role       = aws_iam_role.host.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "host" {
  statement {
    sid     = "ReadAppSecrets"
    actions = ["ssm:GetParametersByPath", "ssm:GetParameter", "ssm:GetParameters"]
    # GetParametersByPath 는 경로 자체(parameter/shadowfit/prod)에 대해 권한을 검사한다 — "/*" 만으로는 거부된다.
    # 2026-12-05 첫 실배포에서 AccessDenied 로 드러남.
    resources = [
      "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter${local.ssm_param_prefix}",
      "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter${local.ssm_param_prefix}/*",
    ]
  }

  # 쓰기 전용 — 호스트가 침해돼도 백업을 지우거나 읽어 가지 못한다. 복구는 사람이 자기 자격으로 한다.
  statement {
    sid       = "WriteBackups"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.backup.arn}/mysql/*"]
  }

  statement {
    sid       = "ReadDeployBundles"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.deploy.arn}/bundles/*"]
  }

  # 새 호스트가 첫 부팅에서 받는 도구(Docker Compose 사본, user_data.sh.tftpl). 읽기만 — 호스트가 침해돼도 바꿔치기하지 못한다.
  statement {
    sid       = "ReadHostTools"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.deploy.arn}/tools/*"]
  }

  # 새 호스트가 사람 손 없이 이어받을 것 (2026-12-05 복구 훈련, docs/21):
  #   state/ — 떠 있던 이미지 태그(state.env). caddy/ — TLS 인증서(Let's Encrypt 재발급 한도 회피).
  # 백업 버킷과 달리 읽기도 준다 — 새 호스트가 직접 내려받아야 하기 때문이다. 인증서 개인키는 이 호스트가 원래 갖는 값이다.
  statement {
    sid       = "HostCarryOverObjects"
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = ["${aws_s3_bucket.deploy.arn}/state/*", "${aws_s3_bucket.deploy.arn}/caddy/*"]
  }

  # `aws s3 sync` 는 목록을 본다 — caddy/ 아래로만.
  statement {
    sid       = "ListCaddyCopy"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.deploy.arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["caddy/", "caddy/*"]
    }
  }

  # 피드 사진(백엔드 FeedPhotoBucket). 탈퇴·관리자 삭제 때 지워야 하므로 백업 버킷과 달리 삭제 권한이 있다.
  statement {
    sid       = "FeedPhotoObjects"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.feed_photos.arn}/*"]
  }

  # 목록 권한이 없으면 S3 는 없는 사진에 404 대신 403 을 준다 — 앱에서 «없음» 과 «권한 오류» 를 가를 수 없다.
  # 매일 고아 파일 점검(OrphanFileMonitor)도 이 권한으로 목록을 읽는다.
  statement {
    sid       = "FeedPhotoMissingIs404"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.feed_photos.arn]
  }

  # 컨테이너 로그(docker awslogs 드라이버 — docker-compose.prod.yml). 스트림은 컨테이너마다 docker 가 만든다.
  statement {
    sid       = "ShipContainerLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.containers.arn}:*"]
  }

  # 쿼리 주간 보고(infra/host/db/slow_query_report.py) → 알람과 같은 토픽 → Discord. 이 토픽 하나에 발행만 한다.
  statement {
    sid       = "PublishWeeklyReport"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
  }

  # outbox FAILED 지표 발행(infra/host/alarm). PutMetricData 는 리소스 단위 제한이 없어서 네임스페이스로 좁힌다.
  statement {
    sid       = "PublishAppMetrics"
    actions   = ["cloudwatch:PutMetricData"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "cloudwatch:namespace"
      values   = [var.metric_namespace]
    }
  }
}

resource "aws_iam_role_policy" "host" {
  name   = "app-config-and-bundles"
  role   = aws_iam_role.host.id
  policy = data.aws_iam_policy_document.host.json
}

resource "aws_iam_instance_profile" "host" {
  name = "${var.name}-host"
  role = aws_iam_role.host.name
}

# ── GitHub Actions 가 맡는 역할 (OIDC, 장기 키 없음) ───────────────────────────
resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 1 : 0

  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_openid_connect_provider" "github" {
  count = var.create_github_oidc_provider ? 0 : 1
  url   = "https://token.actions.githubusercontent.com"
}

locals {
  github_oidc_arn = var.create_github_oidc_provider ? aws_iam_openid_connect_provider.github[0].arn : data.aws_iam_openid_connect_provider.github[0].arn
}

data "aws_iam_policy_document" "github_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [local.github_oidc_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    # main 브랜치의 워크플로만. PR·포크가 운영 호스트를 건드리지 못하게 한다.
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "github_deploy" {
  name               = "${var.name}-github-deploy"
  assume_role_policy = data.aws_iam_policy_document.github_assume.json
}

data "aws_iam_policy_document" "github_deploy" {
  statement {
    sid       = "UploadBundle"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.deploy.arn}/bundles/*"]
  }

  # 이 인스턴스에, 이 문서(AWS-RunShellScript)로만 명령을 보낼 수 있다.
  statement {
    sid     = "RunCommandOnHost"
    actions = ["ssm:SendCommand"]
    resources = [
      "arn:aws:ec2:${var.region}:${data.aws_caller_identity.current.account_id}:instance/${aws_instance.app.id}",
      "arn:aws:ssm:${var.region}::document/AWS-RunShellScript",
    ]
  }

  statement {
    sid       = "ReadCommandResult"
    actions   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
    resources = ["*"]
  }

  # 배포 대상 인스턴스를 태그로 찾는다 — 호스트를 교체해도 DEPLOY_INSTANCE_ID 를 손으로 안 고치게(복구 훈련 2).
  # 읽기 전용이고 리소스 단위 제한이 없는 API 다. 명령을 보낼 수 있는 대상은 위 SendCommand 가 여전히 이 인스턴스 하나로 묶는다.
  statement {
    sid       = "FindHostByTag"
    actions   = ["ec2:DescribeInstances"]
    resources = ["*"]
  }

  # 배포 결과(성공·실패·롤백)를 알람과 같은 토픽으로 보낸다 → Lambda → Discord (deploy.yml notify, §1-13).
  # 이 토픽 하나에만 발행할 수 있다 — 구독을 바꾸거나 다른 토픽에 보내지는 못한다.
  statement {
    sid       = "NotifyDeployResult"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
  }
}

resource "aws_iam_role_policy" "github_deploy" {
  name   = "deploy-via-ssm"
  role   = aws_iam_role.github_deploy.id
  policy = data.aws_iam_policy_document.github_deploy.json
}
