#!/usr/bin/env bash
# launch.sh <종류> <이름> <대수> — 시험용 EC2. 180분 뒤 스스로 종료·삭제. 인스턴스 프로파일 없음(운영 자원 접근 없음). 지울 때는 ../finish.sh
set -euo pipefail
export AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")"
aws ec2 run-instances --image-id "${AMI:?}" --instance-type "$1" --count "$3" --key-name shadowfit-measure --subnet-id "${SUBNET:?}" --security-group-ids "${SG:?}" \
  --instance-initiated-shutdown-behavior terminate --metadata-options HttpTokens=required --user-data file://userdata.sh \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=30,VolumeType=gp3,DeleteOnTermination=true}' \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=lab-$2},{Key=Project,Value=shadowfit-measure}]" 'ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]' \
  --query 'Instances[].InstanceId' --output text
