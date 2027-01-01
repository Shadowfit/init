#!/bin/bash
# 로컬(저장소 루트)에서 실행 — 2대 띄우기 → 빌드 → round.sh → 결과 회수 → terminate. run.sh <커밋> <작업 폴더(저장소 밖)>
# 상자는 180분 뒤 스스로 terminate 한다. 스크립트가 어디서 죽어도 띄운 두 대만 끈다.
set -euo pipefail
export MSYS_NO_PATHCONV=1
A=$1; S=$2
R=loadtest/results/ai-worker-count-2026-12-31
OUT=$R/raw2
mkdir -p "$OUT" "$S"
git -c core.autocrlf=false archive --format=tar.gz -o "$S/arm-head.tgz" "$A"
git -c core.autocrlf=false archive --format=tar.gz -o "$S/loader.tgz" "$A" loadtest/measure_pose_frames_capacity.py loadtest/calibrate_box.py frontend/lib/motion/fixtures/squat_normal_01.json
for f in target.sh load.py round.sh docker-compose.measure.yml videos.sh extract.sh peak.sh round_extract.sh db.sh dbbench.py; do tr -d '\r' < $R/$f > "$S/$f"; done
LAUNCH=$(bash $R/launch.sh 180); echo "$LAUNCH"
ids=$(echo "$LAUNCH" | head -1)
TID=$(echo "$ids" | sed -E 's/.*target=(i-[0-9a-f]+).*/\1/'); LID=$(echo "$ids" | sed -E 's/.*loader=(i-[0-9a-f]+).*/\1/')
cleanup() {
  aws ec2 terminate-instances --instance-ids "$TID" "$LID" --query 'TerminatingInstances[].[InstanceId,CurrentState.Name]' --output text
  aws ec2 wait instance-terminated --instance-ids "$TID" "$LID" && echo "TERMINATED $TID $LID"
}
trap cleanup EXIT
T=$(echo "$LAUNCH" | grep ai-workers-target | awk '{print $3}'); TP=$(echo "$LAUNCH" | grep ai-workers-target | awk '{print $4}' | tr -d '\r')
L=$(echo "$LAUNCH" | grep ai-workers-loader | awk '{print $3}')
O="-i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=no -o UserKnownHostsFile=$S/kh -o ConnectTimeout=10 -o LogLevel=ERROR -o ServerAliveInterval=30"
for h in $T $L; do for _ in $(seq 1 40); do ssh $O ec2-user@$h 'test -f /var/tmp/ready' 2>/dev/null && break; sleep 8; done; echo "ready $h"; done
scp -q $O "$S/arm-head.tgz" "$S/target.sh" "$S/docker-compose.measure.yml" "$S/loader.tgz" ec2-user@$T:
scp -q $O "$S/loader.tgz" "$S/load.py" "$S/round.sh" ec2-user@$L:
ssh $O ec2-user@$L 'mkdir -p m/loadtest/results/rig out/warm && tar xzf loader.tgz -C m && mv load.py m/loadtest/results/rig/ && pip3 install -q httpx && ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub' > "$S/loader.pub"
ssh $O ec2-user@$T 'cat >> ~/.ssh/authorized_keys' < "$S/loader.pub"
for pair in "target $T" "loader $L"; do set -- $pair
  ssh $O ec2-user@$2 'mkdir -p cal && tar xzf loader.tgz -C cal && python3 cal/loadtest/calibrate_box.py --tsv cal.tsv >/dev/null 2>&1; cat cal.tsv' > "$OUT/calibration-$1.tsv" || echo "calibration failed: $1"
done
ssh $O ec2-user@$T 'sg docker -c "bash target.sh build head" > build.log 2>&1' || { ssh $O ec2-user@$T 'tail -30 build.log'; exit 1; }
echo BUILD-DONE
# 사전 확인: 6세션이 전부 열리고 오류 0 이 아니면 본 판을 돌리지 않고 끝낸다(EXIT trap 이 상자를 끈다)
ssh $O ec2-user@$T 'sg docker -c "bash target.sh up w3" > up.log 2>&1' || { ssh $O ec2-user@$T 'tail -30 up.log'; exit 1; }
ssh $O ec2-user@$L "cd m && timeout 300 python3 loadtest/results/rig/load.py --target $TP --levels 6 --duration 20 --label smoke --out /home/ec2-user/smoke > /dev/null 2>&1 && cat /home/ec2-user/smoke/smoke.json" > "$OUT/smoke.json" || { echo SMOKE-FAIL; exit 1; }
python -c "import json,sys;l=json.load(open(sys.argv[1],encoding='utf-8'))['levels'][0];ok=l['opened']==6 and l['errors']==0 and l['not_closed']==0 and l['db_status'].get('COMPLETED',{}).get('total_reps')==l['reps_client'];print('SMOKE',ok,l['opened'],l['errors'],l['reps_client']);sys.exit(0 if ok else 1)" "$OUT/smoke.json" || exit 1
scp -q $O "$S/videos.sh" "$S/extract.sh" "$S/peak.sh" "$S/db.sh" "$S/dbbench.py" ec2-user@$T:
scp -q $O ai-server/scripts/demo_videos/demo_squat.mp4 ec2-user@$T:
python loadtest/seed/gen_pose_template.py --rows 750 --out "$S/template.sql"
scp -q $O "$S/template.sql" ec2-user@$T:
scp -q $O "$S/round_extract.sh" ec2-user@$L:
ssh $O ec2-user@$T 'sg docker -c "bash videos.sh"' | tee "$OUT/videos.log"
ssh $O ec2-user@$L "nohup bash round_extract.sh $TP > round.log 2>&1 &"
for _ in $(seq 1 100); do
  sleep 60
  scp -q $O "ec2-user@$L:round.log" "$OUT/extract.log" 2>/dev/null || true
  scp -q $O -r "ec2-user@$L:out/ex" "$OUT/" 2>/dev/null || true
  grep -q EXTRACT-DONE "$OUT/extract.log" 2>/dev/null && break
done
ssh $O ec2-user@$T 'nohup sg docker -c "bash db.sh" > db.log 2>&1 &'
for _ in $(seq 1 60); do
  sleep 60
  scp -q $O "ec2-user@$T:db.log" "$OUT/db.log" 2>/dev/null || true
  grep -q DB-DONE "$OUT/db.log" 2>/dev/null && break
done
echo ALL-DONE
