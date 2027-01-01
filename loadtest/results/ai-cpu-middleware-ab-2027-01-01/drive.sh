cd "$(dirname "$0")"; . ./ips
for h in $TP $LP; do for i in $(seq 30); do ssh $O ec2-user@$h true 2>/dev/null && break; sleep 5; done; done
scp $O code.tgz c.tgz auth_before.py setup.sh run.sh tgt-run.sh docker-compose.measure.yml ec2-user@$TP: && scp $O load.tgz load-run.sh ec2-user@$LP: || exit 1
ssh $O ec2-user@$LP 'sudo dnf -y -q install python3-pip >/dev/null; sudo pip3 install -q httpx 2>&1 | tail -1; mkdir -p m && tar -xzf load.tgz -C m'
ssh $O ec2-user@$TP 'bash setup.sh' || { echo SETUP-FAILED; exit 1; }
echo SETUP-DONE $(date +%T)
mkdir -p res
for r in warm:a r1:a r2:b r3:c r4:b r5:c r6:a r7:c r8:a r9:b; do
  n=${r%:*}-${r#*:}
  ssh $O ec2-user@$TP "bash run.sh ${r#*:}" | tee res/$n.arm
  T0=$(( $(date +%s) + 45 ))
  ssh $O ec2-user@$LP "bash load-run.sh $n $T0 4 25 120" &
  ssh $O ec2-user@$TP "bash tgt-run.sh $n $T0 0 90"; wait
  mkdir -p res/$n; scp $O "ec2-user@$TP:out/$n/*" res/$n/; scp $O "ec2-user@$LP:out/$n/*" res/$n/
  echo "done $n $(date +%T) ok=$(grep -h '"sessions": [1-9]' res/$n/l*.log | wc -l)/4"
done
echo ALL-DONE
