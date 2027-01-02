cd "$(dirname "$0")"; . ./ips
O="-i $SSH_KEY -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=kh -o ConnectTimeout=10 -o ServerAliveInterval=15 -o LogLevel=ERROR"
for h in $TP $LP; do for i in $(seq 40); do ssh $O ec2-user@$h true 2>/dev/null && break; sleep 5; done; done
scp $O a.tgz b.tgz setup.sh deps.sh run.sh tgt-run.sh docker-compose.measure.yml ec2-user@$TP: && scp $O load.tgz load-run.sh ec2-user@$LP: || exit 1
ssh $O ec2-user@$LP 'sudo dnf -y -q install python3-pip >/dev/null; sudo pip3 install -q httpx 2>&1 | tail -1; mkdir -p m && tar -xzf load.tgz -C m'
ssh $O ec2-user@$TP 'bash setup.sh' || { echo SETUP-FAILED; exit 1; }
echo SETUP-DONE $(date +%T)
mkdir -p res
load(){ ssh $O ec2-user@$LP "TI=$TI bash load-run.sh $1 $2 4 $3 $4"; }
for r in ${RUNS:-warm:a:0 r1:a:0 r2:b:0 r3:b:0 r4:a:0 r5:a:0 r6:b:0 p7:a:1 p8:b:1}; do
  IFS=: read id arm prof <<< "$r"; n=$id-$arm
  ssh $O ec2-user@$TP "bash run.sh $arm" | tee res/$n.arm
  load pre-$n 0 10 30 >/dev/null 2>&1   # 백엔드 JIT 예열
  sleep 5
  T0=$(( $(date +%s) + 45 ))
  load $n $T0 25 120 &
  ssh $O ec2-user@$TP "bash tgt-run.sh $n $T0 $prof 90"; wait
  mkdir -p res/$n; scp $O "ec2-user@$TP:out/$n/*" res/$n/; scp $O "ec2-user@$LP:out/$n/*" res/$n/
  echo "done $n $(date +%T) ok=$(grep -h '"sessions": [1-9]' res/$n/l*.log | wc -l)/4"
done
echo ALL-DONE
