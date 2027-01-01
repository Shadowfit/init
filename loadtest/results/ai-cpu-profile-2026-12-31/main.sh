S=${S:?작업 폴더}; . $S/ips   # TP=대상 공인IP LP=부하기 공인IP TI=대상 사설IP
SSHO="-q -i $HOME/.ssh/shadowfit-measure.pem -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=$S/kh2 -o ServerAliveInterval=15"
mkdir -p $S/res2
run(){ # name procs per prof
  T0=$(( $(date +%s) + 80 ))
  ssh $SSHO ec2-user@$LP "bash load-run.sh $1 $T0 $2 $3 120" &
  ssh $SSHO ec2-user@$TP "bash tgt-run.sh $1 $T0 $4 90"; wait
  mkdir -p $S/res2/$1; scp $SSHO "ec2-user@$TP:out/$1/*" $S/res2/$1/; scp $SSHO "ec2-user@$LP:out/$1/*" $S/res2/$1/
  echo "done $1 $(date +%T) raw=$(ls $S/res2/$1/*.raw 2>/dev/null | wc -l) ok=$(grep -h '"sessions": [1-9]' $S/res2/$1/l*.log | wc -l)/$2"
}
run g1 4 25 1; run g2 4 25 1; run g3-135 5 27 1
echo ALL-DONE
