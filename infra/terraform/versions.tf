terraform {
  # 1.10 부터 S3 backend 가 DynamoDB 없이 잠근다(use_lockfile). 아래 backend 가 그걸 쓴다.
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source = "hashicorp/aws"
      # 5.81 부터 aws_iam_openid_connect_provider 의 thumbprint_list 가 선택값이다 (GitHub OIDC 는 필요 없음)
      version = ">= 5.81, < 6.0"
    }
    # 알람 Lambda 소스를 zip 으로 묶는다 (alarm.tf)
    archive = {
      source  = "hashicorp/archive"
      version = ">= 2.4, < 3.0"
    }
  }

  # 상태 파일은 S3 에 둔다(2026-12-05 로컬에서 옮김). 한 사람 PC 에만 있으면 그 PC 가 사라질 때
  # 이 인프라를 Terraform 으로 다시는 못 다루고, 팀원이 apply 할 수도 없다.
  # 버킷은 이 Terraform 이 만들 수 없다(닭과 달걀) — AWS CLI 로 한 번 만들었다. infra/README.md «상태 백엔드».
  # 잠금은 같은 버킷의 .tflock 객체다(use_lockfile) — 두 사람이 동시에 apply 하면 뒤 사람이 막힌다.
  backend "s3" {
    bucket       = "shadowfit-tfstate-055447613012"
    key          = "shadowfit/prod/terraform.tfstate"
    region       = "ap-northeast-2"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = "shadowfit"
      ManagedBy = "terraform"
    }
  }
}
