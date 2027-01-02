variable "region" {
  description = "AWS 리전"
  type        = string
  default     = "ap-northeast-2"
}

variable "availability_zone" {
  description = "단일 노드 호스트와 데이터 볼륨이 놓일 AZ. EBS 는 AZ 에 묶이므로 둘이 같아야 한다"
  type        = string
  default     = "ap-northeast-2a"
}

variable "instance_type" {
  description = <<-EOT
    호스트 인스턴스 타입. 기본값 c7i.xlarge(4 vCPU / 8GiB)는 AI 추론 용량을 잰 계열(c7i)과
    맞춘 것이다 (loadtest/results/ai-recalibrate-2026-08-11). 이 크기에서의 동시 세션 수를
    직접 재 본 것은 아니다 — 동시 사용자 수는 가정값이다.
  EOT
  type        = string
  default     = "c7i.xlarge"
}

variable "vcpus" {
  description = "instance_type 의 vCPU 수. 컨테이너 cpus 한도로 쓰인다 (호스트 논리 코어 수를 넘지 않게 — 이슈 #570). c7i.xlarge = 4"
  type        = number
  default     = 4
}

variable "root_volume_gb" {
  description = "루트 볼륨(OS·Docker 이미지) 크기"
  type        = number
  default     = 30

  validation {
    condition     = var.root_volume_gb >= 1
    error_message = "root_volume_gb 는 1 이상이어야 한다."
  }
}

variable "data_volume_gb" {
  description = "MySQL 데이터·기준 영상용 별도 EBS 크기. 합성 1억 행을 올릴 용도가 아니라 서비스 운영 규모 기준이다"
  type        = number
  default     = 50

  validation {
    condition     = var.data_volume_gb >= 1
    error_message = "data_volume_gb 는 1 이상이어야 한다."
  }
}

variable "allowed_cidrs" {
  description = "80·443(앞단)에 접근을 허용할 CIDR. SSH 는 열지 않는다(SSM 사용)"
  type        = list(string)
  default     = ["0.0.0.0/0"]

  validation {
    condition     = alltrue([for c in var.allowed_cidrs : can(cidrnetmask(c))])
    error_message = "allowed_cidrs 는 IPv4 CIDR 이어야 한다 (예: 203.0.113.0/24)."
  }
}

variable "github_repository" {
  description = "배포 워크플로가 AWS 역할을 맡을 수 있는 저장소 (owner/name)"
  type        = string
  default     = "Shadowfit/init"
}

variable "create_github_oidc_provider" {
  description = "계정에 GitHub OIDC provider 가 이미 있으면 false (계정당 하나만 만들 수 있다)"
  type        = bool
  default     = true
}

variable "ai_mem_mib" {
  description = <<-EOT
    AI 컨테이너 메모리 한도(MiB) — AI_MEM_LIMIT. t3.medium 에서 동시 60세션까지 최댓값이 366MiB 였다
    (loadtest/results/memory-t3medium-2027-01-01). 같은 컨테이너에서 도는 기준 영상 추출은 로컬에서 약 240MiB 가
    더 들었다(docs/decisions/ai-reference-extraction-process.md). 1024 는 그 합에 여유를 둔 값이고, 여유의 크기는
    측정해서 고른 것이 아니다. 큰 영상의 추출은 재지 않았다.
  EOT
  type        = number
  default     = 1024

  validation {
    condition     = var.ai_mem_mib >= 512
    error_message = "ai_mem_mib 는 512 이상이어야 한다."
  }
}

variable "ai_worker_count" {
  description = <<-EOT
    AI 컨테이너의 워커(uvicorn 프로세스) 수 — AI_WORKER_COUNT. 파이썬 워커 하나는 1코어를 못 넘어서 좌표 경로의
    CPU 천장을 정한다(c7i.xlarge·워커 3 에서 약 200세션에 포화).
    docker-compose.prod.yml 기본값(3)과 같다.
  EOT
  type        = number
  default     = 3

  validation {
    condition     = var.ai_worker_count >= 1 && var.ai_worker_count == floor(var.ai_worker_count)
    error_message = "ai_worker_count 는 1 이상의 정수여야 한다."
  }
}

variable "backend_mem_mib" {
  description = "백엔드 컨테이너 메모리 한도(MiB). .env.example 의 개발 기본값과 같다 — 실측해서 고른 값이 아니다"
  type        = number
  default     = 2048
}

variable "innodb_buffer_pool" {
  description = "MySQL 버퍼풀 크기. docker-compose.prod.yml 기본값과 같다 — 실측해서 고른 값이 아니다"
  type        = string
  default     = "1G"
}

variable "backup_retention_days" {
  description = "S3 에 보관할 덤프 일수. 요구 사항에서 유도한 값이 아니라 임의의 시작값이다"
  type        = number
  default     = 30

  validation {
    condition     = var.backup_retention_days >= 1 && var.backup_retention_days <= 30
    error_message = "backup_retention_days 는 1~30 이어야 한다 — 이전 판 7일을 더해 계정 삭제 안내문의 37일 안이어야 한다."
  }
}

variable "name" {
  description = "리소스 이름 접두사"
  type        = string
  default     = "shadowfit-prod"
}

variable "data_snapshot_id" {
  description = <<-EOT
    데이터 볼륨을 새로 만들 때 되살릴 EBS 스냅숏(없으면 빈 볼륨). 호스트를 통째로 내렸다 다시 올릴 때 쓴다 —
    S3 덤프(하루 주기)보다 최신일 수 있다. 크기는 data_volume_gb 이하여야 한다. 만든 뒤에는 무시된다(storage.tf lifecycle).
  EOT
  type        = string
  default     = null
}

# ── 환경을 가르는 값 (#1387). 기본값이 운영이고, 시험 환경은 envs/test.tfvars 로 덮는다.
variable "ssm_param_prefix" {
  description = "호스트가 읽는 앱 설정·시크릿의 SSM 경로"
  type        = string
  default     = "/shadowfit/prod"
  validation {
    condition     = can(regex("^(/[A-Za-z0-9_.-]+)+$", var.ssm_param_prefix))
    error_message = "ssm_param_prefix 는 / 로 시작하고 / 로 끝나지 않아야 한다."
  }
  validation {
    condition     = (var.ssm_param_prefix == "/shadowfit/prod") == (var.name == "shadowfit-prod")
    error_message = "/shadowfit/prod 는 name 이 shadowfit-prod 인 운영만 쓴다."
  }
  # 호스트는 이 경로 아래를 통째로 읽는다. 운영 경로의 위나 아래를 주면 시험 호스트가 운영 시크릿을 읽는다.
  validation {
    condition = var.name == "shadowfit-prod" || alltrue([
      for prod in ["/shadowfit/prod", "/shadowfit/alerts"] :
      !startswith("${var.ssm_param_prefix}/", "${prod}/") && !startswith("${prod}/", "${var.ssm_param_prefix}/")
    ])
    error_message = "운영이 아닌 환경의 ssm_param_prefix 는 운영 경로(/shadowfit/prod, /shadowfit/alerts)의 위나 아래일 수 없다."
  }
}

variable "alert_param_prefix" {
  description = "알람 웹훅과 LLM 키의 SSM 경로"
  type        = string
  default     = "/shadowfit/alerts"
  validation {
    condition     = can(regex("^(/[A-Za-z0-9_.-]+)+$", var.alert_param_prefix))
    error_message = "alert_param_prefix 는 / 로 시작하고 / 로 끝나지 않아야 한다."
  }
  validation {
    condition     = (var.alert_param_prefix == "/shadowfit/alerts") == (var.name == "shadowfit-prod")
    error_message = "/shadowfit/alerts 는 name 이 shadowfit-prod 인 운영만 쓴다."
  }
  validation {
    condition = var.name == "shadowfit-prod" || alltrue([
      for prod in ["/shadowfit/prod", "/shadowfit/alerts"] :
      !startswith("${var.alert_param_prefix}/", "${prod}/") && !startswith("${prod}/", "${var.alert_param_prefix}/")
    ])
    error_message = "운영이 아닌 환경의 alert_param_prefix 는 운영 경로의 위나 아래일 수 없다."
  }
  # 알람 값은 앱이 통째로 읽는 경로 밖에 있어야 한다 (alarm.tf).
  validation {
    condition     = !startswith("${var.alert_param_prefix}/", "${var.ssm_param_prefix}/") && !startswith("${var.ssm_param_prefix}/", "${var.alert_param_prefix}/")
    error_message = "alert_param_prefix 와 ssm_param_prefix 는 서로의 아래에 둘 수 없다."
  }
}

variable "metric_namespace" {
  description = "호스트·백엔드 지표와 알람이 쓰는 CloudWatch 이름 공간. 같으면 시험 서버의 «백업 성공» 이 운영의 백업 실패를 가린다"
  type        = string
  default     = "ShadowFit"
  # host.env 를 셸이 source 한다 — 공백이 있으면 뒤가 명령으로 실행되고 배포가 멈춘다.
  validation {
    condition     = can(regex("^[A-Za-z0-9_./-]+$", var.metric_namespace))
    error_message = "metric_namespace 는 영문·숫자와 _ . / - 만 쓴다."
  }
  validation {
    condition     = (var.metric_namespace == "ShadowFit") == (var.name == "shadowfit-prod")
    error_message = "이름 공간 ShadowFit 은 name 이 shadowfit-prod 인 운영만 쓴다."
  }
}
