#!/bin/bash
# 로컬에서 실행 — c7i.2xlarge 1대에서 세 속도를 함께 잰다. 30분 뒤 스스로 terminate. 인자: 커밋 SHA(푸시된 것)
# SSH 키를 쓰지 않는다. 결과는 EC2 콘솔 로그로 나오고 collect.sh 가 읽는다. 보안그룹은 기존 측정용이다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
SHA=${1:?커밋 SHA}
AMI=$(aws ec2 describe-images --owners amazon --filters 'Name=name,Values=al2023-ami-2023.*-x86_64' 'Name=state,Values=available' \
      --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)
UD=$(cat <<EOF
#!/bin/bash
shutdown -h +30
exec > /var/tmp/run.log 2>&1
set -eux
export HOME=/root PYTHONUTF8=1
mkdir -p /var/tmp/out
trap 'c=\$?; [ \$c = 0 ] || tail -20 /var/tmp/run.log | sed "s/^/@@log /" > /dev/console; echo "@@exit \$c" > /dev/console' EXIT
dnf -y install git python3-pip mesa-libGL
python3 -m pip install -q uv
git clone -q --filter=blob:none https://github.com/Shadowfit/init.git /opt/init
cd /opt/init && git checkout -q $SHA && cd ai-server
/usr/local/bin/uv venv -q --python 3.12 /opt/venv
VIRTUAL_ENV=/opt/venv /usr/local/bin/uv pip install -q -r requirements.txt
PY=/opt/venv/bin/python
\$PY -m tests.landmark_noise --rate 15 --workers 4 --out /var/tmp/out/fps15.json > /var/tmp/out/fps15.md & A=\$!
\$PY -m tests.landmark_noise --rate 5 --workers 2 --out /var/tmp/out/fps5.json > /var/tmp/out/fps5.md & B=\$!
\$PY -m tests.landmark_noise --rate 2 --workers 2 --out /var/tmp/out/fps2.json > /var/tmp/out/fps2.md & C=\$!
wait \$A; wait \$B; wait \$C
cd /var/tmp/out
for f in fps15 fps5 fps2; do
  gzip -9nc \$f.json | base64 -w100 | sed "s/^/@@\$f /" > /dev/console
  echo "@@sum \$(sha256sum \$f.json)" > /dev/console
done
EOF
)
ID=$(aws ec2 run-instances --image-id "$AMI" --instance-type c7i.2xlarge \
  --security-group-ids sg-0382132d2f8b5f6ce --subnet-id subnet-0f22e466008d27262 --associate-public-ip-address \
  --instance-initiated-shutdown-behavior terminate --user-data "$UD" \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=20,VolumeType=gp3,DeleteOnTermination=true}' \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Project,Value=shadowfit-measure},{Key=Name,Value=landmark-noise-1459}]" \
    "ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]" \
  --query 'Instances[0].InstanceId' --output text)
aws ec2 wait instance-running --instance-ids "$ID"
echo "$ID $(aws ec2 describe-instances --instance-ids "$ID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text) $AMI"
