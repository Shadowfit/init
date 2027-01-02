#!/bin/bash
# 로컬(저장소 루트)에서 실행. run.sh <커밋> <작업 폴더(저장소 밖)> — 두 대를 띄워 round.sh 를 돌리고 결과를 걷어 끈다.
set -euo pipefail
C=$1; S=$2
R=loadtest/results/ws-transport-main-2027-01-01
OUT=$R/raw
mkdir -p "$OUT" "$S"
git -c core.autocrlf=false archive --format=tar.gz -o "$S/arm-base.tgz" "$C"
git -c core.autocrlf=false archive --format=tar.gz -o "$S/loader.tgz" "$C" loadtest/measure_pose_frames_capacity.py loadtest/calibrate_box.py frontend/lib/motion/fixtures/squat_normal_01.json
for f in target.sh load.py round.sh docker-compose.measure.yml; do tr -d '\r' < $R/$f > "$S/$f"; done
LAUNCH=$(bash $R/launch.sh 150); echo "$LAUNCH"
ids=$(echo "$LAUNCH" | head -1)
TID=$(echo "$ids" | sed -E 's/.*target=(i-[0-9a-f]+).*/\1/'); LID=$(echo "$ids" | sed -E 's/.*loader=(i-[0-9a-f]+).*/\1/')
cleanup() {
  aws ec2 terminate-instances --instance-ids "$TID" "$LID" --query 'TerminatingInstances[].[InstanceId,CurrentState.Name]' --output text
  aws ec2 wait instance-terminated --instance-ids "$TID" "$LID" && echo "TERMINATED $TID $LID"
}
trap cleanup EXIT
T=$(echo "$LAUNCH" | grep ws-target | awk '{print $3}'); TP=$(echo "$LAUNCH" | grep ws-target | awk '{print $4}' | tr -d '\r')
L=$(echo "$LAUNCH" | grep ws-loader | awk '{print $3}')
O="-i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=no -o UserKnownHostsFile=$S/kh -o ConnectTimeout=10 -o LogLevel=ERROR -o ServerAliveInterval=30"
for h in $T $L; do for _ in $(seq 1 40); do ssh $O ec2-user@$h 'test -f /var/tmp/ready' 2>/dev/null && break; sleep 8; done; echo "ready $h"; done
scp -q $O "$S/arm-base.tgz" "$S/target.sh" "$S/docker-compose.measure.yml" "$S/loader.tgz" ec2-user@$T:
scp -q $O "$S/loader.tgz" "$S/load.py" "$S/round.sh" ec2-user@$L:
ssh $O ec2-user@$L 'mkdir -p m/loadtest/results/rig out/warm && tar xzf loader.tgz -C m && mv load.py m/loadtest/results/rig/ && pip3 install -q httpx websockets && ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub' > "$S/loader.pub"
ssh $O ec2-user@$T 'cat >> ~/.ssh/authorized_keys' < "$S/loader.pub"
for pair in "target $T" "loader $L"; do set -- $pair
  ssh $O ec2-user@$2 'mkdir -p cal && tar xzf loader.tgz -C cal && python3 cal/loadtest/calibrate_box.py --tsv cal.tsv >/dev/null 2>&1; cat cal.tsv' > "$OUT/calibration-$1.tsv" || echo "calibration failed: $1"
done
ssh $O ec2-user@$T 'sg docker -c "bash target.sh build base" > build.log 2>&1' || { ssh $O ec2-user@$T 'tail -30 build.log'; exit 1; }
echo BUILD-DONE
ssh $O ec2-user@$L "nohup bash round.sh $TP > round.log 2>&1 &"
for _ in $(seq 1 135); do
  sleep 60
  scp -q $O "ec2-user@$L:round.log" "ec2-user@$L:out/*" "$OUT/" 2>/dev/null || true
  grep -q ROUND-DONE "$OUT/round.log" 2>/dev/null && break
done
scp -q $O -r "ec2-user@$L:out/warm" "$OUT/" 2>/dev/null || true
cat "$OUT/round.log"
