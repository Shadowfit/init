data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

locals {
  # docker-compose.prod.yml 이 필수로 요구하는 한도들. AI 는 공식에서 유도한다.
  #
  # ⚠️ 2026-12-20 세션별 검출기 풀을 사진 경로와 함께 걷어냈다 — 아래 공식은 그 풀의 자리 수를 맞추던 식이라 지금은
  # 과대 추정이다(좌표 세션 실측: c7i.xlarge 세션 40개에 716MiB). 재측정 전까지 넉넉한 쪽으로 그대로 둔다.
  #
  # 워커 수를 곱한다 (2026-12-17). AI 는 워커(uvicorn 프로세스)마다 «한도 ÷ 워커 수» 를 제 몫으로 보고 그 안에서
  # 고정 몫 708 을 빼 검출기 자리를 셌다(삭제 전 mediapipe_detector.py). 예전 식(708 + 106.74 × N)은 708 을
  # 한 번만 더해서, 워커 3개·N=20 이면 2843MiB → 워커당 2자리, 합계 6자리였다(실측 로그 «검출기 풀 크기 = 2» ×3,
  # loadtest/results/pose-frames-capacity-xlarge-ceiling-2026-12-17). 세션은 워커에 고르게 나뉜다고 보고 워커마다
  # ceil(N ÷ 워커 수) 자리를 준다.
  ai_seats_per_worker = ceil(var.concurrent_sessions / var.ai_worker_count)
  ai_mem_mib          = ceil(var.ai_worker_count * (708 + 106.74 * local.ai_seats_per_worker))
}

resource "aws_instance" "app" {
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.app.id]
  iam_instance_profile   = aws_iam_instance_profile.host.name

  # IMDSv2 만 허용 — 컨테이너 안에서 SSRF 로 호스트 자격증명을 빼가는 경로를 줄인다.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 2 # 백엔드가 피드 사진 S3 에 쓴다. 다른 컨테이너는 infra/host/firewall/imds-guard.sh 가 막는다
  }

  root_block_device {
    volume_size = var.root_volume_gb
    volume_type = "gp3"
    encrypted   = true
  }

  user_data = templatefile("${path.module}/user_data.sh.tftpl", {
    region        = var.region
    data_volume   = aws_ebs_volume.data.id
    ssm_prefix    = local.ssm_param_prefix
    ai_mem_mib    = local.ai_mem_mib
    ai_workers    = var.ai_worker_count
    backend_mib   = var.backend_mem_mib
    cpus          = var.vcpus
    buffer_pool   = var.innodb_buffer_pool
    deploy_bucket = aws_s3_bucket.deploy.bucket
    backup_bucket = aws_s3_bucket.backup.bucket
  })

  tags = { Name = var.name }

  lifecycle {
    # AMI 갱신이나 부트스트랩 스크립트 수정으로 돌고 있는 호스트가 재시작·교체되지 않게 한다.
    # user_data 는 최초 부팅 때만 돈다 — 바꾸려면 호스트를 의도적으로 교체(-replace)한다.
    ignore_changes = [ami, user_data]
  }
}

resource "aws_eip" "app" {
  domain   = "vpc"
  instance = aws_instance.app.id

  tags = { Name = var.name }
}
