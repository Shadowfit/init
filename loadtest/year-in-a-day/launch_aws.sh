#!/bin/bash
# 노트북에서 실행 — 1년치를 돌릴 EC2 한 대를 띄운다(#1548). 끝나면 서버가 스스로 삭제된다.
# 사용: bash launch_aws.sh [시작일] [종료일] [상한(분)]   DRY=1 이면 서버를 만들지 않고 권한만 확인한다.
set -euo pipefail
export MSYS_NO_PATHCONV=1 AWS_DEFAULT_REGION=ap-northeast-2
aws() { "${AWS_BIN:-/c/Program Files/Amazon/AWSCLIV2/aws.exe}" "$@"; }
cd "$(dirname "${BASH_SOURCE[0]}")"
FROM=${1:-2027-03-01} TO=${2:-2028-03-31} CAP=${3:-240}
SHA=$(git rev-parse HEAD)   # backend·proto·mysql 은 이 커밋, rig 은 지금 폴더의 파일을 쓴다
RUN=year-in-a-day-$(date -u +%Y%m%d-%H%M%S)
DEST=s3://shadowfit-measure-055447613012/shadowfit/$RUN
mkdir -p out/aws
sed -e "s|__CAP_MIN__|$CAP|; s|__DEST__|$DEST|; s|__SHA__|$SHA|; s|__FROM__|$FROM|g; s|__TO__|$TO|" ec2_run.sh > out/aws/ud.sh
tar cJf - docker-compose.yml clock-init.sh driver.py ./*.Dockerfile | base64 -w 76 >> out/aws/ud.sh
gzip -9 -n -c out/aws/ud.sh > out/aws/ud.gz
[ "$(stat -c %s out/aws/ud.gz)" -lt 16384 ] || { echo "user-data 가 16KB 를 넘는다"; exit 1; }
AMI=$(aws ec2 describe-images --owners amazon --filters 'Name=name,Values=al2023-ami-2023*-kernel-6.12-x86_64' 'Name=state,Values=available' \
  --query 'reverse(sort_by(Images,&CreationDate))[:1].ImageId' --output text | tr -d '\r')
ID=$(aws ec2 run-instances --image-id "$AMI" --instance-type "${TYPE:-c7i.2xlarge}" \
  --security-group-ids sg-0382132d2f8b5f6ce --subnet-id "${SUBNET:-subnet-0f22e466008d27262}" --associate-public-ip-address \
  --iam-instance-profile Name=shadowfit-measure --instance-initiated-shutdown-behavior terminate \
  --user-data fileb://out/aws/ud.gz ${DRY:+--dry-run} \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=40,VolumeType=gp3,DeleteOnTermination=true}' \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Project,Value=shadowfit-measure},{Key=RunId,Value=$RUN},{Key=Name,Value=year-in-a-day-1548}]" \
    'ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]' \
  --query 'Instances[0].InstanceId' --output text | tr -d '\r')
echo "$ID $DEST $SHA $AMI ${TYPE:-c7i.2xlarge} $FROM $TO cap=${CAP}m" | tee -a out/aws/launched.txt
