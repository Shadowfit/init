#!/usr/bin/env bash
# E27 CPU 를 어디에 쓰나 (이슈 1433) — 시험용 EC2(t3.medium)에서 root 로.
#   rig.sh setup <이미지 주소> | boot <방식> | window <이름> <방식> <세션 수>
# 방식: plain 운영 설정 그대로 · health AI 헬스체크만 바꿈 · prep 이름이 보이게 준비만 · perf prep + perf 99Hz · off prep + 기다리는 시간(offcputime)
# Claude 선택(사용자 미확정): 99Hz, 창 30초, 부하를 30초 흘린 뒤 시작
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=/root/e27; OUT=$W/out; mkdir -p $OUT; . /root/lab/stack/stack.sh
LAB_JAVA_OPTS=$(sed -n 's/^ *JAVA_OPTS: \${BACKEND_JAVA_OPTS:-\(.*\)}\r*$/\1/p' $REPO/docker-compose.prod.yml); export LAB_JAVA_OPTS
sessions(){ docker exec shadowfit-ai python -c '
import re,urllib.request
print(sum(int(float(re.search(r"^shadowfit_ai_active_sessions (\S+)",urllib.request.urlopen(f"http://localhost:{p}/metrics",timeout=5).read().decode(),re.M)[1])) for p in (8000,8001)))' 2>/dev/null || echo -1; }
cpu(){ # 컨테이너 누적 CPU(us)·실행 대기(us)·읽기 쉬운 호스트 합
  local c d t; for c in $ALL; do d=$(cgdir $c); echo "$c $(sed -n 's/^usage_usec //p' $d/cpu.stat) $(for t in $(cat $d/cgroup.threads); do cut -d' ' -f2 /proc/$t/schedstat 2>/dev/null; done | awk '{s+=$1}END{printf "%d", s/1000}') $(sed -n 's/^system_usec //p' $d/cpu.stat)"; done
  echo "host $(awk '/^cpu /{printf "%d %d %d", ($2+$3+$4+$7+$8)*10000, $9*10000, $5*10000}' /proc/stat)"; echo "time $(date +%s%6N) 0 0"; }
window(){ local D=$OUT/$1 mode=$2 n=$3 c; mkdir "$D"
  if [ "$n" -gt 0 ]; then for _ in $(seq 240); do [ "$(sessions)" = "$n" ] && break; sleep 0.5; done; [ "$(sessions)" = "$n" ] || { echo "세션 $n 개가 되지 않았다"; return 1; }; sleep 38; else sleep 60; fi
  for c in $ALL; do sed "s/^/$c /" "$(cgdir $c)/cgroup.procs"; done > "$D/pids.txt"
  cpu > "$D/before.txt"
  case $mode in plain|prep|health) sleep 30;;
    perf) perf record -q -a -e cpu-clock -F 99 -g -o "$D/perf.data" -- sleep 30 2> "$D/perf.err";;
    off) /usr/share/bcc/tools/offcputime -df -m 100 --stack-storage-size 65536 30 > "$D/off.txt" 2> "$D/off.err";; esac
  cpu > "$D/after.txt"
  if [ $mode = perf ]; then
    docker run --rm --pid container:shadowfit-backend --network none --cap-drop ALL --user 10001:10001 eclipse-temurin:21-jdk jcmd 1 Compiler.perfmap > "$D/jcmd.txt" 2>&1 || true
    perf script -i "$D/perf.data" -F comm,pid,tid,time,ip,sym,dso 2> "$D/script.err" | gzip > "$D/perf.txt.gz"; rm -f "$D/perf.data"; fi
  touch "$D/DONE"; echo "창 끝 $1"; }
case $1 in setup) stack_setup "$2"; EXTRA= stack_up; manifest > $OUT/manifest.txt; cp "$(docker volume inspect -f '{{.Mountpoint}}' "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' shadowfit-edge)")/caddy/pki/authorities/local/root.crt" /root/lab/root.crt; touch $W/READY;;
  boot) EXTRA=; if [ "$2" = health ]; then EXTRA="$HERE/health.yml"; elif [ "$2" != plain ]; then EXTRA="$HERE/prep.yml"; fi; stack_up;; window) window "$2" "$3" "$4";; esac
