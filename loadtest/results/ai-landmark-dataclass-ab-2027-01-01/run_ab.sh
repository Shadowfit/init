#!/bin/bash
# 로컬(저장소 루트)에서 실행 — 상자 띄우기 → 두 팔 빌드 → round.sh → 결과 회수 → terminate.
#   run_ab.sh <전 커밋> <후 커밋> <작업 폴더(저장소 밖)>
# 어느 단계에서 죽어도 띄운 두 대는 끈다(EXIT trap). 그래도 남으면 상한 시각에 스스로 내려간다.
set -euo pipefail
A=$1; B=$2; S=$3
R=loadtest/results/ai-landmark-dataclass-ab-2027-01-01
OUT=$R/raw/ab
mkdir -p "$OUT" "$S"
# 묶음은 상자를 띄우기 전에 만든다 — 여기서 죽으면 돈이 안 든다
git -c core.autocrlf=false archive --format=tar.gz -o "$S/arm-base.tgz" "$A"
git -c core.autocrlf=false archive --format=tar.gz -o "$S/arm-fix.tgz" "$B"
git -c core.autocrlf=false archive --format=tar.gz -o "$S/loader.tgz" "$A" loadtest/measure_pose_frames_capacity.py loadtest/calibrate_box.py frontend/lib/motion/fixtures/squat_normal_01.json
for f in target.sh load.py round.sh profile.sh docker-compose.measure.yml; do tr -d '\r' < $R/$f > "$S/$f"; done
LAUNCH=$(bash $R/launch.sh 150); echo "$LAUNCH"
ids=$(echo "$LAUNCH" | head -1)
TID=$(echo "$ids" | sed -E 's/.*target=(i-[0-9a-f]+).*/\1/'); LID=$(echo "$ids" | sed -E 's/.*loader=(i-[0-9a-f]+).*/\1/')
cleanup() {
  aws ec2 terminate-instances --instance-ids "$TID" "$LID" --query 'TerminatingInstances[].[InstanceId,CurrentState.Name]' --output text
  aws ec2 wait instance-terminated --instance-ids "$TID" "$LID" && echo "TERMINATED $TID $LID"
}
trap cleanup EXIT
T=$(echo "$LAUNCH" | grep landmark-ab-target | awk '{print $3}'); TP=$(echo "$LAUNCH" | grep landmark-ab-target | awk '{print $4}' | tr -d '\r')
L=$(echo "$LAUNCH" | grep landmark-ab-loader | awk '{print $3}')
O="-i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=no -o UserKnownHostsFile=$S/kh-ab -o ConnectTimeout=10 -o LogLevel=ERROR -o ServerAliveInterval=30"
for h in $T $L; do for _ in $(seq 1 40); do ssh $O ec2-user@$h 'test -f /var/tmp/ready' 2>/dev/null && break; sleep 8; done; echo "ready $h"; done
scp -q $O "$S/arm-base.tgz" "$S/arm-fix.tgz" "$S/target.sh" "$S/docker-compose.measure.yml" "$S/loader.tgz" "$S/profile.sh" ec2-user@$T:
scp -q $O "$S/loader.tgz" "$S/load.py" "$S/round.sh" ec2-user@$L:
ssh $O ec2-user@$L 'mkdir -p m/loadtest/results/rig out/warm && tar xzf loader.tgz -C m && mv load.py m/loadtest/results/rig/ && pip3 install -q httpx && ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub' > "$S/loader-ab.pub"
ssh $O ec2-user@$T 'cat >> ~/.ssh/authorized_keys' < "$S/loader-ab.pub"
# 박스 보정값 — 절대 수치 인용 때 같이 적는다
for pair in "target $T" "loader $L"; do set -- $pair
  ssh $O ec2-user@$2 'mkdir -p cal && tar xzf loader.tgz -C cal && python3 cal/loadtest/calibrate_box.py --tsv cal.tsv >/dev/null 2>&1; cat cal.tsv' > "$OUT/calibration-$1.tsv" || echo "calibration failed: $1"
done
ssh $O ec2-user@$T 'sg docker -c "bash target.sh build base && bash target.sh build fix" > build.log 2>&1' || { ssh $O ec2-user@$T 'tail -30 build.log'; exit 1; }
echo BUILD-DONE
ssh $O ec2-user@$L "nohup bash round.sh $TP > round.log 2>&1 &"
for _ in $(seq 1 130); do
  sleep 60
  scp -q $O "ec2-user@$L:round.log" "ec2-user@$L:out/*" "$OUT/" 2>/dev/null || true
  grep -q ROUND-DONE "$OUT/round.log" 2>/dev/null && break
done
scp -q $O -r "ec2-user@$L:out/warm" "$OUT/" 2>/dev/null || true
cat "$OUT/round.log"
grep -q ABORT "$OUT/round.log" && exit 1
# 프로파일 — 팔당 1판, 126세션
for arm in base fix; do
  ssh $O ec2-user@$T "sg docker -c 'bash target.sh up $arm' > up.log 2>&1" || { echo "UPFAIL profile $arm"; continue; }
  ssh $O ec2-user@$L "cd m && timeout 900 python3 loadtest/results/rig/load.py --target $TP --levels 126 --duration 150 --label prof-$arm --out ~/out/prof > ~/out/prof-$arm.log 2>&1" &
  ssh $O ec2-user@$T "sg docker -c 'bash profile.sh $arm'"
  wait
  mkdir -p "$R/profile/$arm"; scp -q $O "ec2-user@$T:prof/$arm/*" "$R/profile/$arm/"
done
scp -q $O -r "ec2-user@$L:out/prof" "$OUT/" || true
echo PROFILE-DONE
