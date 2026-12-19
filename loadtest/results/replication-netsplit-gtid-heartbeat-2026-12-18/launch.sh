#!/bin/bash
# 이 라운드의 EC2 2대(t3.medium, 같은 AZ)를 띄운다 — db1(소스) · db2(리플리카 + 지휘)
# «Claude 선택(사용자 미확정)»: t3.medium 2대는 포트폴리오 사례 2와 같은 조건으로 맞춘 것.
# rig.sh 는 공개 저장소가 아니라 user-data 에 넣어 보낸다(푸시 없이 돌리려고).
# 사용: bash launch.sh                      본 라운드 (버림 1 + 팔마다 3판)
#       TRIALS="B A" bash launch.sh         스모크
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TRIALS=${TRIALS:-"B A B A B A B"}
RUN_ID=netsplit-ec2-$(date -u +%Y%m%d-%H%M%S)
REGION=ap-northeast-2
AMI=$(aws ec2 describe-images --region $REGION --owners amazon \
  --filters "Name=name,Values=al2023-ami-2023*-kernel-6.12-x86_64" "Name=state,Values=available" \
  --query "reverse(sort_by(Images,&CreationDate))[:1].ImageId" --output text)
SUBNET=subnet-0f9ea5dacb7260d34      # ap-northeast-2d (이전 라운드와 같은 AZ)
SG=sg-0382132d2f8b5f6ce
CAP_MIN=${CAP_MIN:-90}
PW=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
S3=s3://shadowfit-measure-055447613012/shadowfit/$RUN_ID
echo "RUN_ID=$RUN_ID AMI=$AMI TRIALS=$TRIALS CAP_MIN=$CAP_MIN"
# 로컬 자격 증명에는 S3 쓰기 권한이 없다 → rig.sh 를 gzip+base64 로 user-data 에 넣는다(16KB 한도 확인)
RIG_B64=$(tr -d '\r' < "$HERE/rig.sh" | gzip -9 | base64 -w0)

launch() {  # $1 이름 $2 user-data 파일 → 인스턴스 ID 와 사설 IP
  aws ec2 run-instances --region $REGION --image-id "$AMI" --instance-type t3.medium \
    --key-name shadowfit-measure --security-group-ids $SG --subnet-id $SUBNET \
    --iam-instance-profile Name=shadowfit-measure \
    --instance-initiated-shutdown-behavior terminate \
    --block-device-mappings '[{"DeviceName":"/dev/xvda","Ebs":{"VolumeSize":30,"VolumeType":"gp3","DeleteOnTermination":true}}]' \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Project,Value=shadowfit-measure},{Key=RunId,Value=$RUN_ID},{Key=Name,Value=$RUN_ID-$1}]" \
                         "ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]" \
    --user-data "$(cat "$2")" --query 'Instances[0].[InstanceId,PrivateIpAddress]' --output text
}
fill() { sed -e "s|@@RUN_ID@@|$RUN_ID|" -e "s|@@CAP_MIN@@|$CAP_MIN|" -e "s|@@PW@@|$PW|" "$@" | tr -d '\r'; }

ud=$(mktemp); fill "$HERE/src_userdata.sh" > "$ud"
grep -qE '@@[A-Z_0-9]+@@' "$ud" && { echo "채우지 않은 자리표시자 (db1)"; exit 1; }
read -r id1 ip1 < <(launch db1 "$ud"); echo "db1 → $id1 $ip1"
ud=$(mktemp); fill -e "s|@@DB1@@|$ip1|" -e "s|@@TRIALS@@|$TRIALS|" -e "s|@@RIG_B64@@|$RIG_B64|" "$HERE/rep_userdata.sh" > "$ud"
grep -qE '@@[A-Z_0-9]+@@' "$ud" && { echo "채우지 않은 자리표시자 (db2)"; exit 1; }
[ "$(wc -c < "$ud")" -lt 16000 ] || { echo "user-data 가 16KB 를 넘는다 ($(wc -c < "$ud")B)"; exit 1; }
read -r id2 ip2 < <(launch db2 "$ud"); echo "db2 → $id2 $ip2"
echo "RUN_ID=$RUN_ID"
