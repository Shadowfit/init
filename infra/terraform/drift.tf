# Terraform 코드와 실제 AWS 가 어긋났는지 매일 본다 (.github/workflows/terraform-drift.yml).
#
# 2026-12-07~12-11 배포 중단은 «코드에는 있는데 AWS 에는 apply 안 된» 상태에서 시작했다. 그걸 아는 방법이
# 사람이 PC 에서 plan 을 돌려 보는 것뿐이었다. 이 역할은 **보기만** 한다 — apply 는 여전히 사람이 한다.
#
# 권한 = AWS 관리형 ReadOnlyAccess − 데이터를 읽는 API(아래 Deny). ReadOnlyAccess 는 S3 객체·로그 내용까지 읽을 수 있어
# DB 백업(덤프)·앱 로그가 보인다. plan 에 필요한 건 리소스 «설정» 이지 «내용» 이 아니므로 내용 읽기는 막는다.
# 상태 파일만 예외다 — plan 이 그걸 읽어야 한다. 잠금(.tflock 쓰기)은 안 하므로(-lock=false) 쓰기 권한이 없다.

locals {
  # versions.tf 의 backend "s3" 와 같은 값이어야 한다(backend 블록은 변수를 못 쓴다).
  tfstate_object_arn = "arn:aws:s3:::shadowfit-tfstate-${data.aws_caller_identity.current.account_id}/shadowfit/prod/terraform.tfstate"
}

resource "aws_iam_role" "github_drift" {
  name               = "${var.name}-github-drift"
  assume_role_policy = data.aws_iam_policy_document.github_assume.json # main 브랜치의 워크플로만(iam.tf)
}

resource "aws_iam_role_policy_attachment" "github_drift_readonly" {
  role       = aws_iam_role.github_drift.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

data "aws_iam_policy_document" "github_drift" {
  # 상태 파일 말고는 S3 객체 내용을 못 읽는다 — 백업 버킷의 DB 덤프, 배포 번들.
  statement {
    sid           = "NoObjectContentExceptState"
    effect        = "Deny"
    actions       = ["s3:GetObject", "s3:GetObjectVersion", "s3:GetObjectAttributes", "s3:GetObjectTorrent"]
    not_resources = [local.tfstate_object_arn]
  }

  # 그 밖에 «내용» 을 돌려주는 읽기 API. 이 프로젝트가 안 쓰는 서비스도 계정 전체에 걸리므로 같이 막는다.
  statement {
    sid    = "NoDataReads"
    effect = "Deny"
    actions = [
      "logs:GetLogEvents", "logs:FilterLogEvents", "logs:StartQuery", "logs:GetQueryResults", "logs:StartLiveTail",
      "ssm:GetCommandInvocation", "ssm:ListCommandInvocations",
      "secretsmanager:GetSecretValue",
      "ec2:GetConsoleOutput", "ec2:GetConsoleScreenshot", "ec2:GetPasswordData",
      "dynamodb:GetItem", "dynamodb:BatchGetItem", "dynamodb:Query", "dynamodb:Scan",
      "athena:GetQueryResults",
    ]
    resources = ["*"]
  }

  # 이 계정의 파라미터(비밀번호·토큰·웹훅 주소)는 못 읽는다. 예외는 아래 둘뿐이다.
  #   1. 공개 AMI 파라미터(계정 칸이 빈 ARN) — ec2.tf 의 data 가 plan 때 읽는다.
  #   2. 피드 사진 버킷 이름 — Terraform 이 만든 값이라 plan 이 실제 값과 비교한다. 비밀이 아니다.
  #      막아 두면 plan 이 AccessDenied 로 끝나 어긋남을 하나도 못 본다(2026-12-24 첫 실행).
  # Terraform 으로 파라미터를 더 만들면 여기에도 더한다. 비밀값은 Terraform 으로 만들지 않는다.
  statement {
    sid     = "NoAccountParameters"
    effect  = "Deny"
    actions = ["ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath", "ssm:GetParameterHistory"]
    not_resources = [
      "arn:aws:ssm:*::parameter/aws/service/*",
      aws_ssm_parameter.feed_photo_bucket.arn,
    ]
  }

  # 어긋남을 알람과 같은 토픽으로 보낸다 → Lambda → Discord.
  statement {
    sid       = "NotifyDrift"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
  }
}

resource "aws_iam_role_policy" "github_drift" {
  name   = "drift-limits-and-notify"
  role   = aws_iam_role.github_drift.id
  policy = data.aws_iam_policy_document.github_drift.json
}
