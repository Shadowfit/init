#!/bin/bash
# 로컬에서 두 대를 몬다. usage: drive.sh 판이름 초 프로세스당세션...
cd "$(dirname "$0")"; . ./ips
O="-i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -o LogLevel=ERROR"
r=$1; D=$2; shift 2; mkdir -p res/$r
ssh $O ec2-user@$TP 'bash fresh.sh' || exit 1
ssh $O ec2-user@$TP "pkill -f '[s]ample.sh'"
ssh $O ec2-user@$TP "nohup bash sample.sh samples.txt < /dev/null > /dev/null 2>&1 &"
for per in "$@"; do
  echo "$r N=$((per*6)) $(date +%T) $(ssh $O ec2-user@$LP "bash stage.sh $r-$((per*6)) $TI $per $D")"
done
sleep 30
ssh $O ec2-user@$TP "pkill -f '[s]ample.sh'"
ssh $O ec2-user@$TP "bash after.sh" | tee res/$r/after.txt
scp $O -q ec2-user@$TP:samples.txt res/$r/; scp $O -q -r "ec2-user@$LP:out/$r-*" res/$r/
echo "ROUND-DONE $r $(date +%T)"
