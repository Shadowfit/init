#!/bin/bash
# 로컬(저장소 루트)에서 실행 — EC2 한 대를 띄워 run.py 를 돌리고, 결과를 가져온 뒤 terminate 한다.
#   aws.sh <작업 폴더(저장소 밖)> <시나리오...>
# 상자는 150분 뒤 스스로 내려간다(이 스크립트가 죽어도). 키·보안그룹은 기존 측정용을 쓴다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
S=$(cygpath -u "$1"); shift   # tar·scp 는 «C:» 를 원격 호스트로 읽는다
SCENARIOS="$*"
mkdir -p "$S"
# 묶음은 상자를 띄우기 전에 만든다. .env 는 git 밖이라 들어가지 않는다.
git -c core.autocrlf=false archive --format=tar -o "$(cygpath -m "$S")/src.tar" HEAD
tar -rf "$S/src.tar" --exclude=__pycache__ --exclude=empty.env loadtest/fault
gzip -f "$S/src.tar"
git rev-parse HEAD > "$S/commit.txt"

AMI=$(aws ssm get-parameters --names /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query 'Parameters[0].Value' --output text 2>/dev/null || true)
if [ -z "$AMI" ] || [ "$AMI" = None ]; then
  AMI=$(aws ec2 describe-images --owners amazon --filters 'Name=name,Values=al2023-ami-2023.*-x86_64' 'Name=state,Values=available' \
        --query 'sort_by(Images,&CreationDate)[-1].ImageId' --output text)
fi
UD=$(printf '#!/bin/bash\nshutdown -h +150\ndnf -y install docker python3-pip tar\nsystemctl enable --now docker\nusermod -aG docker ec2-user\nmkdir -p /usr/libexec/docker/cli-plugins\ncurl -fsSL https://github.com/docker/compose/releases/download/v2.39.4/docker-compose-linux-x86_64 -o /usr/libexec/docker/cli-plugins/docker-compose\ncurl -fsSL https://github.com/docker/buildx/releases/download/v0.19.3/buildx-v0.19.3.linux-amd64 -o /usr/libexec/docker/cli-plugins/docker-buildx\nchmod +x /usr/libexec/docker/cli-plugins/*\ntouch /var/tmp/ready\n')
ID=$(aws ec2 run-instances --image-id "$AMI" --instance-type c7i.xlarge --key-name shadowfit-measure \
  --security-group-ids sg-0382132d2f8b5f6ce --subnet-id subnet-0f22e466008d27262 --associate-public-ip-address \
  --instance-initiated-shutdown-behavior terminate --user-data "$UD" \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=40,VolumeType=gp3,DeleteOnTermination=true}' \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Project,Value=shadowfit-measure},{Key=Name,Value=rest-fault}]' \
    'ResourceType=volume,Tags=[{Key=Project,Value=shadowfit-measure}]' \
  --query 'Instances[0].InstanceId' --output text | tr -d '\r')
echo "$ID" > "$S/instance.txt"
echo "instance=$ID ami=$AMI"
cleanup() {
  aws ec2 terminate-instances --instance-ids "$ID" --query 'TerminatingInstances[].[InstanceId,CurrentState.Name]' --output text
  aws ec2 wait instance-terminated --instance-ids "$ID" && echo "TERMINATED $ID"
}
trap cleanup EXIT
aws ec2 wait instance-running --instance-ids "$ID"
IP=$(aws ec2 describe-instances --instance-ids "$ID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text | tr -d '\r')
O="-i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=no -o UserKnownHostsFile=$S/known_hosts -o ConnectTimeout=10 -o LogLevel=ERROR -o ServerAliveInterval=30"
for _ in $(seq 1 40); do ssh $O ec2-user@$IP 'test -f /var/tmp/ready' 2>/dev/null && break; sleep 8; done
ssh $O ec2-user@$IP 'test -f /var/tmp/ready'
echo "ready $IP"
scp -q $O "$S/src.tar.gz" ec2-user@$IP:
ssh $O ec2-user@$IP 'mkdir -p repo && tar xzf src.tar.gz -C repo && pip3 install -q httpx'
ssh $O ec2-user@$IP "cd repo && sg docker -c 'python3 loadtest/fault/run.py up' > ../up.log 2>&1" || { ssh $O ec2-user@$IP 'tail -40 up.log'; exit 1; }
echo BUILD-DONE
ssh $O ec2-user@$IP "cd repo && nohup sg docker -c 'python3 -u loadtest/fault/run.py run $SCENARIOS --out /home/ec2-user/out; echo ROUND-DONE \$?' > ../run.log 2>&1 &"
seen=0
for _ in $(seq 1 260); do
  sleep 30
  scp -q $O "ec2-user@$IP:run.log" "$S/" 2>/dev/null || true
  scp -q $O "ec2-user@$IP:out/*.json" "$S/" 2>/dev/null || true
  n=$(grep -cE '^(PASS|FAIL) ' "$S/run.log" 2>/dev/null || true)
  if [ "${n:-0}" -gt "$seen" ]; then grep -E '^(PASS|FAIL) ' "$S/run.log" | tail -n +$((seen + 1)); seen=$n; fi
  grep -q '^ROUND-DONE' "$S/run.log" 2>/dev/null && break
done
# 마지막 판의 결과를 받은 것을 확인하고 끈다.
fetched=0
for _ in $(seq 1 5); do
  scp -q $O "ec2-user@$IP:run.log" "ec2-user@$IP:out/*.json" "$S/" && { fetched=1; break; }
  sleep 15
done
# 실패한 판을 상자 없이 읽을 수 있게 로그도 가져온다(마지막 판의 것만 남아 있다).
for c in backend ai ai-nginx proxy; do
  ssh $O ec2-user@$IP "sg docker -c 'docker logs shadowfit-fault-$c 2>&1' | tail -3000" > "$S/last-$c.log" || true
done
cat "$S/run.log"
[ "$fetched" = 1 ] || { echo "결과를 다 가져오지 못했다"; exit 1; }
rc=$(awk '/^ROUND-DONE/{print $2}' "$S/run.log")
exit "${rc:-1}"
