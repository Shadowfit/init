#!/usr/bin/env bash
# E26 메모리가 바닥나기 전에 정리하기 (이슈 1435) — 시험용 EC2(t3.medium, 스왑 없음)에서 root 로.  rig.sh setup <이미지 주소> | all <대응:모양:판>...
# 대응: none 없음 · prio 커널 우선순위만 · early prio + earlyoom 기본값 · safe early 와 같고 서버 살림 프로세스는 빼 줌 · oomd prio + systemd-oomd
# 모양: slow 60초에 걸쳐 · fast 5초에 걸쳐 (남은 메모리보다 300MB 더, 먹는 쪽은 아무도 못 죽인다 — A2 와 같고, 잡는 메모리 종류만 다르다(hog.py))
#       near 450MB 를 남기고 멈춤(정리하면 안 되는 상황) · plain slow 와 같은데 먹는 쪽이 보통 프로세스
# Claude 선택(사용자 미확정): 300MB·450MB, 유지 90초, earlyoom 기본값(남은 10% SIGTERM·5% SIGKILL), oomd 는 40%·10초.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=/root/e26; OUT=$W/out; mkdir -p $OUT; . /root/lab/stack/stack.sh
NORM=20; HOLD=90; REC=60
# early 는 systemd-networkd 를 거듭 죽여 systemd 가 재시작을 포기했고, 메모리가 돌아와도 밖에서 닿지 않았다(2027-01-01, 3판 중 2판). safe 는 우리 서비스만 남기고 뺀다
IGNORE='^(\(?sd-|\(|systemd|dbus|sshd|dockerd|containerd|runc|docker|chronyd|agetty|atd|irqbalance|gssproxy|lsmd|rngd|auditd|amazon-ssm|udev|bash|sh|sudo|curl|python3|timeout|sleep|setup-policy|acpid|crond|nm-|polkit|rsyslog|earlyoom|nginx|caddy)'
PEER=${PEER:-http://172.31.3.233:8099/}   # 다른 서버 하나. 밖과 통신되는지 본다
net(){ curl -s -o /dev/null -m 5 "$PEER"; }
choom -n -900 -p $$ >/dev/null
ev(){ echo -e "$(date +%s.%N | cut -c1-14)\t$*" | tee -a "$D/events.tsv"; }
avail(){ awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo; }
setup(){ stack_setup "$1"
  git clone -q --depth 1 -b v1.8.2 https://github.com/rfjakob/earlyoom $W/earlyoom; make -s -C $W/earlyoom earlyoom; $W/earlyoom/earlyoom -v 2>&1 | head -1
  dnf install -y -q systemd-oomd >/dev/null 2>&1 || true; ls /usr/lib/systemd/systemd-oomd && touch $W/HAS_OOMD || echo "systemd-oomd 패키지 없음"
  printf '[OOM]\nDefaultMemoryPressureLimit=40%%\nDefaultMemoryPressureDurationSec=10s\n' > /etc/systemd/oomd.conf
  printf '[Slice]\nMemoryAccounting=yes\nManagedOOMMemoryPressure=kill\nManagedOOMMemoryPressureLimit=40%%\n' > /etc/systemd/system/shadowfit.slice; systemctl daemon-reload
  EXTRA= stack_up; { manifest; rpm -q systemd; $W/earlyoom/earlyoom -v 2>&1 | head -1; } > $OUT/manifest.txt; touch $W/READY; }
tools_off(){ systemctl stop systemd-oomd.socket systemd-oomd earlyoom-lab oomd-guard 2>/dev/null || true; systemctl reset-failed earlyoom-lab oomd-guard 2>/dev/null || true; }
run(){ local arm=$1 shape=$2 k=$3 over=300 ramp=60 adj=-1000 hog rc=0; D=$OUT/$arm-$shape-$k; [ ! -e "$D" ] || { echo "$D 가 이미 있다"; return 1; }; mkdir "$D"
  case $shape in slow) ;; fast) ramp=5;; near) over=-450;; plain) adj=0;; *) return 1;; esac
  net || { echo "시작 전부터 밖과 통신이 안 된다"; rmdir "$D"; return 1; }
  tools_off; EXTRA=; [ $arm = none ] || EXTRA="$HERE/prio.yml"; [ $arm = oomd ] && EXTRA="$EXTRA $HERE/slice.yml"
  stack_up || stack_up || { echo "스택이 뜨지 않았다"; rm -rf "$D"; return 1; }   # run 은 || 뒤에서 불려 set -e 가 꺼진다 — 직접 본다
  case $arm in
    early) systemd-run -q --unit earlyoom-lab -p OOMScoreAdjust=-1000 $W/earlyoom/earlyoom -r 0 -p -m 10,5;;
    safe) systemd-run -q --unit earlyoom-lab -p OOMScoreAdjust=-1000 $W/earlyoom/earlyoom -r 0 -p -m 10,5 --ignore "$IGNORE";;
    oomd) systemd-run -q --unit oomd-guard -p OOMScoreAdjust=-1000 python3 "$HERE/guard.py" "$D/guard.txt"; sleep 2; [ "$(wc -l < "$D/guard.txt")" = 2 ]
          systemctl start systemd-oomd; sleep 2; oomctl > "$D/oomctl.txt";;
  esac
  python3 "$HERE/watch.py" "$D/watch.tsv" 2> "$D/watch.err" & local w=$!; sleep 10
  # A2 와 같은 방식의 1초 표본 — 비면 서버 전체가 멈춘 것
  (while [ ! -e "$D/watch.tsv.stop" ]; do echo "$(date +%s) $(timeout 5 docker inspect -f '{{.State.Status}}:{{.RestartCount}}' $ALL | paste -sd,)"; sleep 1; done) > "$D/shell.txt" & local s=$!
  ev normal; sleep $NORM; local a mb; a=$(avail); mb=$((a+over)); ev "ramp 남은 ${a}MB, 잡을 ${mb}MB"
  timeout -s KILL $((ramp+HOLD+30)) choom -n $adj -- python3 "$HERE/hog.py" $mb $HOLD $ramp > "$D/hog.log" 2>&1 & hog=$!
  wait $hog || rc=$?; ev "recover 놓음(종료 코드 $rc)"; sleep $REC; ev end
  touch "$D/watch.tsv.stop"; wait $w $s || true
  local t0; t0=$(head -1 "$D/events.tsv" | cut -d. -f1)
  journalctl -o short-unix --since "@$t0" -k | grep -E 'invoked oom-killer|Killed process' > "$D/kernel.log" || true
  journalctl -o short-unix --since "@$t0" -u earlyoom-lab -u systemd-oomd > "$D/tool.log" 2>&1 || true
  docker logs --since "$t0" shadowfit-ai 2>&1 | grep entrypoint > "$D/ai.log" || true
  docker inspect -f '{{.Name}} {{printf "%.12s" .Id}} {{.State.Status}} OOMKilled={{.State.OOMKilled}} exit={{.State.ExitCode}} 재시작={{.RestartCount}}' $ALL > "$D/containers.txt"
  tools_off; net || { touch "$D/NETLOST"; systemctl reset-failed systemd-networkd; systemctl restart systemd-networkd; for _ in $(seq 30); do net && break; sleep 2; done; }
  touch "$D/DONE"; echo "판 끝 $arm-$shape-$k"; }
case $1 in setup) setup "$2";; all) shift
  # 서버가 끝내 돌아오지 않으면 밖에서 재부팅한다(PC 의 watchdog.sh). 부팅하면 여기서부터 이어 돌고, 끝나지 않은 판은 «회복 못 함» 으로 남긴다
  for x in "$@"; do IFS=: read -r a b c <<< "$x"; d=$OUT/$a-$b-$c
    if [ -e "$d" ]; then [ -e "$d/DONE" ] || touch "$d/UNRECOVERED"; continue; fi
    run $a $b $c || echo "실패 $x"; done; touch $W/LISTDONE;;
esac
