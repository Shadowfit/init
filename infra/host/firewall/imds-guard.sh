#!/bin/bash
# 컨테이너가 EC2 메타데이터(169.254.169.254)에서 호스트 역할의 자격 증명을 받아 가지 못하게 한다. 백엔드만 예외다.
#
#   imds-guard.sh apply    규칙을 넣는다(여러 번 돌려도 같다)
#   imds-guard.sh status   규칙과 막은 횟수를 보여준다. 규칙이 없으면 실패
#   imds-guard.sh remove   규칙을 뺀다
#
# 왜: 호스트 역할은 운영 비밀값(SSM) 전체를 읽고 피드 사진을 지울 수 있다(infra/terraform/iam.tf). hop_limit 이 2 라
# 아무 컨테이너나 그 자격 증명을 받을 수 있었다. 1 로 낮추면 모두 막히는데, 백엔드는 사진을 S3 에 두느라 필요하다.
#
# 백엔드를 IP 로 가리지 않는 이유: 컨테이너 IP 는 다시 만들 때마다 바뀌고, 놓인 IP 를 다른 컨테이너가 받을 수 있다.
# 대신 백엔드만 붙는 네트워크(docker-compose.prod.yml 의 aws-api)의 브리지 이름으로 가린다.
#
# 호스트 자신의 요청(aws CLI·SSM Agent·로그 드라이버)은 FORWARD 를 지나지 않아 영향이 없다.
set -euo pipefail

IMDS=169.254.169.254/32
BRIDGE=sf-aws            # docker-compose.prod.yml 의 com.docker.network.bridge.name 과 같아야 한다
CHAIN=SHADOWFIT-IMDS

apply() {
  # Docker 보다 먼저 돌 수도 있다(부팅). Docker 는 이미 있는 DOCKER-USER 를 비우지 않고 그대로 쓴다.
  iptables -w -n -L DOCKER-USER >/dev/null 2>&1 || iptables -w -N DOCKER-USER
  # 한 번에 갈아 끼운다 — 규칙이 비어 있는 순간이 없다.
  iptables-restore -w --noflush <<RULES
*filter
:$CHAIN - [0:0]
-A $CHAIN -i $BRIDGE -j RETURN
-A $CHAIN -j REJECT
COMMIT
RULES
  iptables -w -C DOCKER-USER -d $IMDS -j $CHAIN 2>/dev/null || iptables -w -I DOCKER-USER 1 -d $IMDS -j $CHAIN
}

status() {
  iptables -w -C DOCKER-USER -d $IMDS -j $CHAIN && iptables -w -C $CHAIN -j REJECT && iptables -w -nvL $CHAIN
}

remove() {
  while iptables -w -D DOCKER-USER -d $IMDS -j $CHAIN 2>/dev/null; do :; done
  iptables -w -F $CHAIN 2>/dev/null && iptables -w -X $CHAIN || true
}

case "${1:-}" in
  apply|status|remove) "$1" ;;
  *) echo "사용법: $0 apply|status|remove" >&2; exit 2 ;;
esac
