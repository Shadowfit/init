#!/usr/bin/env bash
# 시험용 EC2 를 띄운다: launch.sh <대수>. 3시간 뒤 스스로 종료·삭제된다. 인스턴스 프로파일은 주지 않는다(운영 자원 접근 없음).
set -euo pipefail
export AWS_PAGER="" MSYS_NO_PATHCONV=1
[ -n "${AMI:-}" ] || AMI=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query Parameter.Value --output text)
aws ec2 run-instances --image-id "$AMI" --instance-type "${TYPE:-t3.medium}" --count "${1:-1}" --key-name shadowfit-measure \
  --subnet-id "${SUBNET:?}" --security-group-ids "${SG:?}" --instance-initiated-shutdown-behavior terminate \
  --metadata-options HttpTokens=required --user-data "file://userdata.sh" \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=30,VolumeType=gp3,DeleteOnTermination=true}' \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value='"${NAME:-lab-a1-disk-full}"'},{Key=Project,Value=shadowfit-measure}]' 'ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]' \
  --query 'Instances[].InstanceId' --output text
