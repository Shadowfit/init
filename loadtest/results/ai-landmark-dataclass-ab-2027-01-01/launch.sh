#!/bin/bash
# 로컬에서 실행 — 대상(c7i.xlarge)·부하기(c7i.2xlarge) 2대를 띄운다. 상한 $1 분 뒤 스스로 terminate.
# 키·보안그룹은 기존 측정용을 쓴다(shadowfit-measure-sg: 그룹 안 전부 허용 + SSH 는 운영자 IP).
set -euo pipefail
export MSYS_NO_PATHCONV=1
CAP_MIN=${1:?상한(분)}
AMI=$(aws ssm get-parameters --names /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query 'Parameters[0].Value' --output text 2>/dev/null || true)
if [ -z "$AMI" ] || [ "$AMI" = None ]; then
  AMI=$(aws ec2 describe-images --owners amazon --filters 'Name=name,Values=al2023-ami-2023.*-x86_64' 'Name=state,Values=available' \
        --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)
fi
UD=$(printf '#!/bin/bash\nshutdown -h +%s\ndnf -y install docker git python3-pip tar\nsystemctl enable --now docker\nusermod -aG docker ec2-user\nmkdir -p /usr/libexec/docker/cli-plugins\ncurl -fsSL https://github.com/docker/compose/releases/download/v2.39.4/docker-compose-linux-x86_64 -o /usr/libexec/docker/cli-plugins/docker-compose\ncurl -fsSL https://github.com/docker/buildx/releases/download/v0.19.3/buildx-v0.19.3.linux-amd64 -o /usr/libexec/docker/cli-plugins/docker-buildx\nchmod +x /usr/libexec/docker/cli-plugins/*\nmkdir -p /opt/m/feed /opt/m/ref\nchmod 777 /opt/m/feed /opt/m/ref\ntouch /var/tmp/ready\n' "$CAP_MIN")
launch() { # $1 이름 $2 타입
  aws ec2 run-instances --image-id "$AMI" --instance-type "$2" --key-name shadowfit-measure \
    --security-group-ids sg-0382132d2f8b5f6ce --subnet-id subnet-0f22e466008d27262 --associate-public-ip-address \
    --instance-initiated-shutdown-behavior terminate --user-data "$UD" \
    --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=40,VolumeType=gp3,DeleteOnTermination=true}' \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Project,Value=shadowfit-measure},{Key=Name,Value=$1}]" \
      "ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]" \
    --query 'Instances[0].InstanceId' --output text
}
T=$(launch landmark-ab-target c7i.xlarge)
L=$(launch landmark-ab-loader c7i.2xlarge)
echo "target=$T loader=$L ami=$AMI"
aws ec2 wait instance-running --instance-ids "$T" "$L"
aws ec2 describe-instances --instance-ids "$T" "$L" \
  --query 'Reservations[].Instances[].[Tags[?Key==`Name`]|[0].Value,InstanceId,PublicIpAddress,PrivateIpAddress]' --output text
