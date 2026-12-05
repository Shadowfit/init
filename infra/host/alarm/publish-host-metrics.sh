#!/usr/bin/env bash
# 호스트 디스크 사용률을 CloudWatch 로 올린다. 5분마다 shadowfit-host-metric.timer 가 부른다.
#
# 지표: ShadowFit/DiskUsedPercent, 차원 MountPath
#   /                루트 볼륨 — Docker 이미지·컨테이너 로그·로컬 백업(/var/backups/shadowfit)이 쌓인다
#   /mnt/shadowfit   데이터 볼륨 — MySQL 데이터·인증서·기준 영상
#
# EC2 기본 지표에는 디스크가 없다(하이퍼바이저는 파일 시스템 안을 못 본다). CloudWatch 에이전트를 까는 대신
# 이 스크립트 하나로 끝낸다 — 필요한 건 두 숫자뿐이고, 호스트 역할은 이미 ShadowFit 네임스페이스에 쓸 수 있다(iam.tf).
#
# 마운트가 없으면(데이터 볼륨이 안 붙음) 그 자체가 장애라 실패로 끝낸다 — 이때 MySQL 도 못 떠서 *-down 알람이 울린다.
# 환경: AWS_REGION(host.env). 시험용으로 MOUNTS 를 바꿀 수 있다.
set -euo pipefail

MOUNTS="${MOUNTS:-/ /mnt/shadowfit}"
NAMESPACE="ShadowFit"

log() { echo "[host-metric] $*"; }
trap 'rc=$?; log "예상 못 한 실패: 줄 $LINENO, 종료 코드 $rc: $BASH_COMMAND" >&2' ERR

region_args=()
[[ -n "${AWS_REGION:-}" ]] && region_args=(--region "$AWS_REGION")

data=()
summary=()
for m in $MOUNTS; do
  if [[ "$m" != "/" ]] && ! mountpoint -q "$m"; then
    log "$m 이 마운트돼 있지 않다 — 지표를 올리지 않는다" >&2
    exit 1
  fi
  # df 의 Use% 는 예약 블록을 빼고 계산한 값이라 «꽉 찼다» 의 체감과 같다.
  used="$(df --output=pcent "$m" | tail -1 | tr -dc '0-9')"
  if [[ -z "$used" ]]; then
    log "$m 사용률을 읽지 못했다" >&2
    exit 1
  fi
  data+=("MetricName=DiskUsedPercent,Dimensions=[{Name=MountPath,Value=$m}],Value=$used,Unit=Percent")
  summary+=("$m=${used}%")
done

aws cloudwatch put-metric-data "${region_args[@]}" --namespace "$NAMESPACE" --metric-data "${data[@]}"
log "DiskUsedPercent ${summary[*]}"
