#!/bin/bash
# 로컬에서: run2.sh 를 DB 단계에서 이어받는다 — DB 결과 회수 → 영상 추출 단계 → terminate.
set -uo pipefail
export MSYS_NO_PATHCONV=1
S=$1; TID=$2; LID=$3; T=$4; L=$5; TP=$6
R=loadtest/results/ai-worker-count-2026-12-31; OUT=$R/raw2
O="-i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=no -o UserKnownHostsFile=$S/kh -o ConnectTimeout=10 -o LogLevel=ERROR -o ServerAliveInterval=30"
cleanup() {
  aws ec2 terminate-instances --instance-ids "$TID" "$LID" --query 'TerminatingInstances[].[InstanceId,CurrentState.Name]' --output text
  aws ec2 wait instance-terminated --instance-ids "$TID" "$LID" && echo "TERMINATED $TID $LID"
}
trap cleanup EXIT
for _ in $(seq 1 60); do
  scp -q $O "ec2-user@$T:db.log" "$OUT/db.log" 2>/dev/null || true
  grep -q DB-DONE "$OUT/db.log" 2>/dev/null && break
  sleep 60
done
ssh $O ec2-user@$T 'cp u1.mp4 /opt/m/ref/u1.mp4 && chmod 644 /opt/m/ref/u1.mp4; docker run --rm --user 0 --entrypoint python -v /opt/m/ref:/v sf/ai:head -c "
import cv2,os
w=None;n=0
for _ in range(6):
    c=cv2.VideoCapture(\"/v/u1.mp4\")
    while True:
        ok,f=c.read()
        if not ok: break
        if w is None: w=cv2.VideoWriter(\"/v/u6.mp4\",cv2.VideoWriter_fourcc(*\"mp4v\"),25,(f.shape[1],f.shape[0]))
        w.write(f);n+=1
w.release();os.chmod(\"/v/u6.mp4\",0o644);print(\"u6\",n,\"frames\",os.path.getsize(\"/v/u6.mp4\")//1024,\"KiB\")
"' | tee "$OUT/video-files.log"
scp -q $O "$S/round_video.sh" ec2-user@$L:
ssh $O ec2-user@$L "nohup bash round_video.sh $TP > video.log 2>&1 &"
for _ in $(seq 1 45); do
  sleep 60
  scp -q $O "ec2-user@$L:video.log" "$OUT/video.log" 2>/dev/null || true
  scp -q $O -r "ec2-user@$L:out/video" "$OUT/" 2>/dev/null || true
  grep -q VIDEO-DONE "$OUT/video.log" 2>/dev/null && break
done
echo ALL-DONE
