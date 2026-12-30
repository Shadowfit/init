#!/bin/bash
# 로컬에서 실행 — c7i.xlarge 한 대를 띄운다. 상한(분) 뒤 스스로 terminate. 가짜 데이터만 쓰고 운영 서버에는 닿지 않는다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
CAP_MIN=${1:?상한(분)}
AMI=$(aws ec2 describe-images --owners amazon --filters 'Name=name,Values=al2023-ami-2023.*-x86_64' 'Name=state,Values=available' \
      --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)
UD=$(printf '#!/bin/bash\nshutdown -h +%s\ndnf -y install docker python3-pip tar\nsystemctl enable --now docker\nusermod -aG docker ec2-user\ntouch /var/tmp/ready\n' "$CAP_MIN")
I=$(aws ec2 run-instances --image-id "$AMI" --instance-type c7i.xlarge --key-name shadowfit-measure \
  --security-group-ids sg-0382132d2f8b5f6ce --subnet-id subnet-0f22e466008d27262 --associate-public-ip-address \
  --instance-initiated-shutdown-behavior terminate --user-data "$UD" \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=20,VolumeType=gp3,DeleteOnTermination=true}' \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Project,Value=shadowfit-measure},{Key=Name,Value=data-labs-e30-e31}]' \
    'ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]' --query 'Instances[0].InstanceId' --output text)
aws ec2 wait instance-running --instance-ids "$I"
echo "$I $(aws ec2 describe-instances --instance-ids "$I" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text) $AMI"
