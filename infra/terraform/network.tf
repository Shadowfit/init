resource "aws_vpc" "main" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = var.name }

  # 상태 파일은 작업 공간으로 나뉜다(default = 운영). 시험용 값으로 운영 상태를 고치거나 그 반대를 막는다 (#1387).
  lifecycle {
    precondition {
      condition = (terraform.workspace == "default"
        ? var.name == "shadowfit-prod"
      : var.name == "shadowfit-${terraform.workspace}" && var.name != "shadowfit-prod")
      error_message = "작업 공간과 name 이 어긋난다 — 운영은 default, 그 밖에는 name 이 shadowfit-<작업 공간> 이어야 한다(시험: test 작업 공간에서 -var-file=envs/test.tfvars)."
    }
  }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = var.name }
}

# 단일 노드라 서브넷 하나면 된다. HA 단계에서 두 번째 AZ 서브넷을 추가한다.
resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.20.1.0/24"
  availability_zone       = var.availability_zone
  map_public_ip_on_launch = false # 고정 IP 는 aws_eip 로 붙인다

  tags = { Name = "${var.name}-public" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "${var.name}-public" }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

resource "aws_security_group" "app" {
  name_prefix = "${var.name}-app-"
  description = "ShadowFit app host: HTTP 80 and HTTPS 443 (Caddy edge) only. No SSH, no MySQL."
  vpc_id      = aws_vpc.main.id

  tags = { Name = "${var.name}-app" }

  lifecycle {
    create_before_destroy = true
  }
}

# 공개 문은 edge 하나다 — 80·443 만 연다(infra/edge/nginx).
# 8080(REST)·8000(AI)은 compose 가 127.0.0.1 에만 게시하고, 여기서도 열지 않는다. 예전에는 둘을 평문으로 열었다(문서 38 C2).
# 3306(MySQL)·6565/8585(gRPC)·9090(actuator)는 처음부터 열지 않는다.
# 컨테이너끼리는 compose 네트워크 안에서 서비스 이름으로 붙는다.
#
# 80 을 닫으면 안 된다: Let's Encrypt HTTP-01 검증과 http→https 리다이렉트가 80 으로 들어온다.
resource "aws_vpc_security_group_ingress_rule" "http" {
  for_each = toset(var.allowed_cidrs)

  security_group_id = aws_security_group.app.id
  cidr_ipv4         = each.value
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
  description       = "Caddy edge: ACME HTTP-01 and redirect to https"
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  for_each = toset(var.allowed_cidrs)

  security_group_id = aws_security_group.app.id
  cidr_ipv4         = each.value
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
  description       = "Caddy edge: api./ai./admin. over TLS"
}

# 아웃바운드는 전부 연다: GHCR·SSM·S3·OpenAI·Expo 푸시 등이 모두 외부로 나간다.
resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}
