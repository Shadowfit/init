data "aws_caller_identity" "current" {}

# 배포 번들(compose·nginx 설정·host 스크립트)을 CI 가 올리고 호스트가 내려받는 곳.
# 이미지는 GHCR 에 있으므로 여기엔 작은 텍스트 파일만 들어간다.
resource "aws_s3_bucket" "deploy" {
  bucket = "${var.name}-deploy-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "deploy" {
  bucket                  = aws_s3_bucket.deploy.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "deploy" {
  bucket = aws_s3_bucket.deploy.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "deploy" {
  bucket = aws_s3_bucket.deploy.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "deploy" {
  bucket = aws_s3_bucket.deploy.id

  rule {
    id     = "expire-old-bundles"
    status = "Enabled"

    filter {
      prefix = "bundles/"
    }

    expiration {
      days = 30
    }

    noncurrent_version_expiration {
      noncurrent_days = 7
    }
  }
}

# ── 백업 버킷 ────────────────────────────────────────────────────────────────
# 호스트(와 그 EBS)를 통째로 잃어도 남아야 하므로 인스턴스 밖에 둔다.
# 논리 덤프(scripts/backup/mysql-backup.sh)가 매일 올린다. 호스트 역할은 쓰기만 되고 지우지 못한다.
resource "aws_s3_bucket" "backup" {
  bucket = "${var.name}-backup-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "backup" {
  bucket                  = aws_s3_bucket.backup.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backup" {
  bucket = aws_s3_bucket.backup.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# 버전 관리: 덮어쓰기나 (호스트 역할이 못 하지만) 실수 삭제에서도 직전 상태를 살린다.
resource "aws_s3_bucket_versioning" "backup" {
  bucket = aws_s3_bucket.backup.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "backup" {
  bucket = aws_s3_bucket.backup.id

  rule {
    id     = "expire-old-dumps"
    status = "Enabled"

    filter {
      prefix = "mysql/"
    }

    # 보관 기간은 임의로 정한 값이다 — 실제 요구(규정·복구 창)가 생기면 그때 근거와 함께 바꾼다.
    expiration {
      days = var.backup_retention_days
    }

    noncurrent_version_expiration {
      noncurrent_days = 7
    }
  }
}

# 데이터 볼륨은 인스턴스와 분리한다. 인스턴스를 교체·삭제해도 MySQL 데이터는 남는다.
# `terraform destroy`(전체)는 아래 prevent_destroy 때문에 오류로 끝난다. 계산 자원만 내리려면
# infra/README.md 의 "비용 줄이기" 절차(-target)를 쓴다.
resource "aws_ebs_volume" "data" {
  availability_zone = var.availability_zone
  size              = var.data_volume_gb
  type              = "gp3"
  encrypted         = true
  # 호스트를 내렸다 다시 올릴 때 지우기 직전 스냅숏에서 되살린다(2026-12-17 복원). 부트스트랩은 빈 볼륨일 때만
  # 포맷하므로(user_data.sh.tftpl blkid) 스냅숏의 MySQL·Caddy 데이터가 그대로 쓰인다.
  snapshot_id = var.data_snapshot_id

  tags = { Name = "${var.name}-data" }

  lifecycle {
    # 지우거나 새로 만드는(가용 영역 변경 등) 계획을 오류로 막는다. AWS 콘솔·CLI 로 직접 지우는 것과
    # 이 resource 블록을 통째로 빼는 것은 못 막는다. 일부러 지우는 법: infra/README.md «비용 줄이기».
    prevent_destroy = true
    # 만든 뒤 변수를 비우거나 바꿔도 운영 데이터 볼륨을 새로 만들지 않는다(snapshot_id 변경은 교체를 부른다).
    ignore_changes = [snapshot_id]
  }
}

resource "aws_volume_attachment" "data" {
  device_name = "/dev/sdf"
  volume_id   = aws_ebs_volume.data.id
  instance_id = aws_instance.app.id
}

# ── 데이터 볼륨 매일 스냅숏 ──────────────────────────────────────────────
# DB 덤프·binlog·파일 백업은 모두 호스트의 스크립트가 만든다. 이것은 AWS 가 볼륨째로 뜨므로 그 스크립트가 다 깨져도 남고,
# DB 가 커져 덤프를 붓는 시간이 길어져도 볼륨을 붙이기만 하면 된다. 대신 최대 하루 전 상태다 — 5분 전까지는 덤프+binlog 로 되살린다.
# 쓰는 중에 뜨므로 «전원이 갑자기 꺼진 디스크» 와 같다. MySQL 은 켜지면서 InnoDB 복구로 맞춘다.
# 되살리는 법과 탈퇴 회원 처리: docs/21-backup-and-restore.md «디스크 스냅숏으로 복구».
data "aws_iam_policy_document" "dlm_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["dlm.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "dlm" {
  name               = "${var.name}-dlm"
  assume_role_policy = data.aws_iam_policy_document.dlm_assume.json
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "data" {
  description        = "${var.name} data volume daily snapshot"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]
    # 이 정책이 만든 스냅숏만 이 정책이 지운다. 손으로 뜬 스냅숏(2026-12-12)은 그대로 남는다.
    target_tags = { Name = aws_ebs_volume.data.tags.Name }

    schedule {
      name = "daily"

      # 18:40 UTC = 03:40 KST. 이 시각부터 한 시간 안에 시작한다. 덤프(03:10 ± 5분) 뒤라 그날 덤프도 함께 담긴다.
      # Claude 선택(사용자 미확정): 시각.
      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["18:40"]
      }

      # Claude 선택(사용자 미확정): 7개 = 약 7일. 계정 삭제 안내문의 «백업 사본 최대 37일» 안이어야 한다.
      # 개수로 지우므로 정책을 끄거나 볼륨을 지우면 마지막 것들이 남는다 — 그때는 손으로 지운다.
      retain_rule {
        count = 7
      }

      tags_to_add = { Name = "${var.name}-data-daily" }
      copy_tags   = false
    }
  }

  depends_on = [aws_iam_role_policy_attachment.dlm]
}

# ── 피드 사진 버킷 ──────────────────────────────────────────────────────
# 비공개. 사진은 백엔드가 주소의 서명을 확인한 뒤 내려준다(FeedPhotoController) — S3 주소를 앱에 주지 않는다.
resource "aws_s3_bucket" "feed_photos" {
  bucket = "${var.name}-feed-photos-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "feed_photos" {
  bucket                  = aws_s3_bucket.feed_photos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "feed_photos" {
  bucket = aws_s3_bucket.feed_photos.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# files-backup.sh 는 호스트 폴더만 올리므로 여기 사진은 백업 버킷에 없다. 실수로 지운 사진은 이 버전 기록으로 살린다.
resource "aws_s3_bucket_versioning" "feed_photos" {
  bucket = aws_s3_bucket.feed_photos.id

  versioning_configuration {
    status = "Enabled"
  }
}

# Claude 선택(사용자 미확정): 7일 — 다른 버킷의 이전 판 보관과 같다. 탈퇴 회원의 사진도 이 기간 뒤 완전히 지워지며,
# 계정 삭제 안내문의 «백업 사본 최대 37일» 안이다.
resource "aws_s3_bucket_lifecycle_configuration" "feed_photos" {
  bucket     = aws_s3_bucket.feed_photos.id
  depends_on = [aws_s3_bucket_versioning.feed_photos]

  rule {
    id     = "expire-deleted-photos"
    status = "Enabled"

    filter {}

    expiration {
      expired_object_delete_marker = true
    }

    noncurrent_version_expiration {
      noncurrent_days = 7
    }
  }
}

# deploy.sh 가 이 경로의 값을 .env 로 옮긴다 — apply 뒤 «다음 배포» 부터 백엔드가 S3 를 쓴다.
resource "aws_ssm_parameter" "feed_photo_bucket" {
  name       = "${local.ssm_param_prefix}/FEED_PHOTO_S3_BUCKET"
  type       = "String"
  value      = aws_s3_bucket.feed_photos.bucket
  depends_on = [aws_iam_role_policy.host]
}
