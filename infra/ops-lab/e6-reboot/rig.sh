#!/usr/bin/env bash
# E6 재부팅하면 스스로 살아나나 (이슈 1224) — 시험용 EC2 한 대에서 root 로 돌린다. 운영 호스트에서 돌리면 안 된다.
#   PROD_INSTANCE_ID=<운영 ID> rig.sh setup <팔:판>...   준비하고 첫 배포까지 한 뒤 lab-e6.service 에 넘긴다
#   rig.sh boot                                        lab-e6.service 가 부팅마다 부른다: 앞 판을 마무리하고 다음 판을 시작한다
# 배포는 저장소의 deploy.sh 를 고치지 않고 돌린다(둘레만 A3 의 대역). 데이터 디스크는 운영의 user_data 처럼 따로 붙은 EBS + xfs + fstab nofail.
# 배포가 끝나면 aws 대역을 치우고, 정기 작업은 **진짜 aws CLI** 로 이 서버 안의 가짜 AWS(받아 적기만 한다)에 보낸다.
# 팔
#   control   재부팅하지 않고 같은 시간을 본다
#   patch     dnf upgrade --releasever=latest 뒤 정상 재부팅
#   graceful  systemctl reboot
#   force     sysrq-b — 디스크에 내려쓰지 않고 바로 재시작한다(전원이 끊긴 것과 비슷)
#   late      데이터 디스크가 부팅 60초 뒤에야 붙는다(fstab 줄을 잠시 빼서 흉내 낸다)
#   missed    서버가 꺼져 있어 일간·주간 작업 시각을 놓친 것처럼 만들고 정상 재부팅
#   missedfix missed 와 같되 일간·주간 작업 4개에 «실패하면 60초 뒤 다시» 를 넣는다(고칠 후보). 마지막에 돌려 덤프가 있는 상태다
# Claude 선택(사용자 미확정): 앞 관찰 40초, 부팅 뒤 330초(정기 작업의 첫 실행이 모두 들어간다)·missed 는 660초, late 의 60초, 팔별 판수.
set -uo pipefail; export PATH=/usr/local/bin:$PATH
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); E=/root/e6; REPO=/root/init; OUT=$E/out; CS="shadowfit-mysql shadowfit-ai shadowfit-ai-nginx shadowfit-backend shadowfit-admin-web shadowfit-edge"
mkdir -p "$OUT"
now(){ date +%s.%N | cut -c1-14; }
ev(){ echo -e "$(now)\t$*" >> "$D/events.tsv"; }
hit(){ curl -sk -o /dev/null -w '%{http_code}' -m 2 --resolve "$1.localhost:443:127.0.0.1" "https://$1.localhost$2" || true; }
root(){ timeout 20 docker exec -i shadowfit-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N shadowfit'; }
# 열: 시각, 부팅 뒤 초, api /health, ai /health, admin /, 데이터 디스크(1 붙음), 컨테이너마다 이름=상태:헬스:재시작
sampler(){ while :; do echo -e "$(now)\t$(cut -d' ' -f1 /proc/uptime)\t$(hit api /health)\t$(hit ai /health)\t$(hit admin /)\t$(mountpoint -q /mnt/shadowfit && echo 1 || echo 0)\t$(docker inspect -f '{{.Name}}={{.State.Status}}:{{if .State.Health}}{{.State.Health.Status}}{{end}}:{{.RestartCount}}' $CS 2>/dev/null | sed 's|/shadowfit-||' | paste -sd' ')" >> "$D/samples.tsv"; sleep 1; done; }

setup(){ set -e
  bash "$HERE/../a3-rollback/rig.sh" none   # 어느 서버인지 확인한다. 운영이면 여기서 멈춘다
  cd $REPO; docker build -q -t a1-backend:rig -f backend/Dockerfile . ; docker build -q -t a2-ai:rig -f ai-server/Dockerfile . ; docker build -q -t lab-admin:rig -f admin-web/Dockerfile .
  bash "$HERE/../a3-rollback/rig.sh" setup
  docker tag lab-admin:rig localhost:5000/init/admin-web:good1; docker push -q localhost:5000/init/admin-web:good1
  local b=/root/a3/build/bundle; cp -r infra/host/firewall $b/infra/host/; tar czf /root/a3/s3/deploy/bundles/lab.tgz -C $b .
  # 데이터 디스크: 루트가 아닌 디스크 하나 (infra/terraform/user_data.sh.tftpl 과 같은 방식)
  local dev uuid; dev=/dev/$(lsblk -dno NAME,MOUNTPOINT,TYPE | awk '$NF=="disk"{print $1}' | while read -r d; do [ "$(lsblk -no MOUNTPOINT /dev/$d | grep -c /)" = 0 ] && echo $d || true; done | head -1)
  blkid "$dev" >/dev/null || mkfs.xfs -q "$dev"; mkdir -p /mnt/shadowfit; uuid=$(blkid -s UUID -o value "$dev")
  echo "UUID=$uuid /mnt/shadowfit xfs defaults,nofail 0 2" >> /etc/fstab; systemctl daemon-reload; mount -a; mountpoint /mnt/shadowfit
  mkdir -p /mnt/shadowfit/{mysql,reference-videos,feed-photos} /opt/shadowfit
  cat > /opt/shadowfit/host.env <<'ENV'
AWS_REGION=ap-northeast-2
SSM_PREFIX=/lab
DEPLOY_BUCKET=deploy
AI_MEM_LIMIT=1630m
AI_WORKER_COUNT=2
AI_CPU_LIMIT=2
BACKEND_MEM_LIMIT=1024m
BACKEND_CPU_LIMIT=2
INNODB_BUFFER_POOL_SIZE=256M
REFERENCE_VIDEO_HOST_DIR=/mnt/shadowfit/reference-videos
FEED_PHOTO_HOST_DIR=/mnt/shadowfit/feed-photos
BACKUP_S3_URI=s3://backup/mysql
BACKUP_DIR=/var/backups/shadowfit
AWS_ENDPOINT_URL=http://127.0.0.1:4566
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
ENV
  chmod 600 /opt/shadowfit/host.env
  sed -n "/^cat > \/usr\/local\/bin\/fake-aws.py <<'PY'/,/^PY/p" infra/host/systemd/test-units.sh | sed '1d;$d' > /usr/local/bin/fake-aws-http.py; [ -s /usr/local/bin/fake-aws-http.py ]
  printf '[Unit]\nBefore=docker.service\n[Service]\nExecStart=/usr/bin/python3 /usr/local/bin/fake-aws-http.py\nRestart=always\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/lab-fake-aws.service
  printf '[Service]\nExecStart=/bin/bash %s/rig.sh boot\nKillMode=control-group\n[Install]\nWantedBy=multi-user.target\n' "$HERE" > /etc/systemd/system/lab-e6.service
  systemctl daemon-reload; systemctl enable --now lab-fake-aws.service; systemctl enable lab-e6.service
  IMAGE_REPO=localhost:5000/init bash /root/a3/build/bundle/infra/host/deploy.sh bundles/lab.tgz good1 good1 good1 > "$OUT/first-deploy.log" 2>&1 || { tail -40 "$OUT/first-deploy.log"; exit 1; }
  rm /usr/local/bin/aws; hash -r; aws --version
  local i; for i in $(seq 60); do [ "$(hit api /health)$(hit ai /health)$(hit admin /)" = 200200200 ] && break; sleep 1; done; [ "$(hit api /health)$(hit ai /health)$(hit admin /)" = 200200200 ]
  curl -fsS -H 'Content-Type: application/json' -d '{"username":"rigadmin","email":"rig@lab.invalid","password":"Rig-only-1234","sex":"MALE","birthDate":"2000-01-01"}' http://127.0.0.1:8080/member/signup >/dev/null
  { git rev-parse HEAD; uname -r; docker version -f '{{.Server.Version}}'; systemctl --version | head -1; cat /etc/system-release; rpm -q kernel6.18 kernel 2>/dev/null; free -m | sed -n 2p; swapon --show; } > "$OUT/manifest.txt" 2>&1 || true
  printf '%s\n' "$@" > $E/plan; touch $E/READY; echo 준비됨; }

meta(){ # 어느 컨테이너의 네트워크에서 메타데이터 토큰을 받을 수 있나
  docker run --rm --network "container:$1" --entrypoint python a2-ai:rig -c '
import urllib.request as u
try: print(u.urlopen(u.Request("http://169.254.169.254/latest/api/token",method="PUT",headers={"X-aws-ec2-metadata-token-ttl-seconds":"60"}),timeout=4).status)
except Exception as e: print(type(e).__name__, str(e)[:60])' 2>&1 | tail -1; }
checks(){
  { uname -r; uptime -s; docker version -f '{{.Server.Version}}'; systemd-analyze; systemctl is-system-running; systemctl --failed --no-legend; } > "$D/boot.txt" 2>&1
  local u; for u in mnt-shadowfit.mount shadowfit-imds-guard.service docker.service network-online.target; do echo "$u $(systemctl show -p ActiveState -p ActiveEnterTimestampMonotonic "$u" | paste -sd' ')"; done > "$D/order.txt"
  docker inspect -f '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}} 재시작={{.RestartCount}} 시작={{.State.StartedAt}} 종료코드={{.State.ExitCode}} {{.State.Error}}' $CS > "$D/containers.txt" 2>&1
  for u in outbox-metric binlog-ship erasure-export files-backup host-metric backup restore-verify slow-query-report slowlog-rotate weekly-ops-report; do
    echo "$u timer=$(systemctl is-active shadowfit-$u.timer) $(systemctl show -p Result -p ExecMainStatus -p ExecMainStartTimestampMonotonic shadowfit-$u.service | paste -sd' ') 성공=$(journalctl -b -u shadowfit-$u.service -o cat --no-pager | grep -c '^Finished') 실패=$(journalctl -b -u shadowfit-$u.service -o cat --no-pager | grep -c '^Failed to start')"; done > "$D/units.txt"
  systemctl list-timers 'shadowfit-*' --no-pager > "$D/timers.txt"
  journalctl -b -u 'shadowfit-*' -o short-monotonic --no-pager | tail -400 > "$D/units.log"
  { echo "backend $(meta shadowfit-backend)"; echo "ai $(meta shadowfit-ai)"; echo "edge $(meta shadowfit-edge)"; echo "mysql $(meta shadowfit-mysql)"; /opt/shadowfit/firewall/imds-guard.sh status; } > "$D/imds.txt" 2>&1
  echo "SELECT targetValue FROM (SELECT target_value AS targetValue FROM goals ORDER BY id DESC LIMIT 1) t" | root > "$D/goal.txt" 2>&1
  (python3 "$REPO/infra/host/smoke/smoke_user_flow.py" --spring http://127.0.0.1:8080 --ai http://127.0.0.1:8000 && echo 통과 || echo 실패) > "$D/flow.txt" 2>&1
  docker logs --since "$(uptime -s | tr ' ' T)" shadowfit-mysql > "$D/mysql.log" 2>&1
  docker logs --since "$(uptime -s | tr ' ' T)" shadowfit-backend 2>&1 | grep -E 'ERROR|WARN|Started ' | cut -c1-300 | head -300 > "$D/backend.log"
  journalctl -b -u docker -o short-monotonic --no-pager | tail -200 > "$D/docker.log"; free -m > "$D/mem.txt"; }

boot(){ local x arm k s obs
  if [ -e $E/cur ]; then x=$(cat $E/cur); arm=${x%:*}; D=$OUT/${x/:/-}; rm $E/cur; ev "boot 부팅 뒤 $(cut -d' ' -f1 /proc/uptime)초"; sampler & s=$!
    if [ "$arm" = late ]; then sleep "$(awk '{d=60-$1; print (d>0)?d:0}' /proc/uptime)"; find /mnt/shadowfit | head -50 > "$D/root-disk-files.txt"; mv /etc/fstab.lab /etc/fstab; systemctl daemon-reload; mount /mnt/shadowfit; ev "disk 붙음"
      obs=330; else obs=$([[ $arm = missed* ]] && echo 660 || echo 330); fi
    sleep "$(awk -v o=$obs '{d=o-$1; print (d>0)?d:0}' /proc/uptime)"; ev checks
    if [ "$arm" = late ]; then docker inspect -f '{{.Name}} {{.State.Status}} 재시작={{.RestartCount}} {{.State.Error}}' $CS > "$D/self.txt" 2>&1; docker logs --tail 5 shadowfit-mysql > "$D/self-mysql.log" 2>&1
      ev "사람이 되살린다"; docker restart $CS > "$D/restart.log" 2>&1; ev "restart $?"; sleep 150; fi
    checks; ev end; kill $s; touch "$D/DONE"; fi
  while [ -s $E/plan ]; do x=$(head -1 $E/plan); sed -i 1d $E/plan; arm=${x%:*}; D=$OUT/${x/:/-}; mkdir -p "$D"
    sampler & s=$!; ev normal; sleep 40
    if [ "$arm" = control ]; then ev "act control"; sleep 330; ev checks; checks; ev end; kill $s; touch "$D/DONE"; continue; fi
    if [ "$arm" = patch ]; then ev "dnf"; dnf upgrade -y --releasever=latest > "$D/dnf.log" 2>&1; ev "dnf 끝 $?"; sleep 60; ev "dnf 뒤 60초"; fi
    if [ "$arm" = late ]; then cp /etc/fstab /etc/fstab.lab; sed -i '/shadowfit/d' /etc/fstab; systemctl daemon-reload; fi
    if [ "$arm" = missedfix ]; then for k in restore-verify slow-query-report slowlog-rotate weekly-ops-report; do mkdir -p /etc/systemd/system/shadowfit-$k.service.d
      printf '[Service]\nRestart=on-failure\nRestartSec=60\n' > /etc/systemd/system/shadowfit-$k.service.d/lab.conf; done; systemctl daemon-reload; fi
    if [[ $arm = missed* ]]; then for k in backup restore-verify slow-query-report slowlog-rotate weekly-ops-report; do touch -d '8 days ago' /var/lib/systemd/timers/stamp-shadowfit-$k.timer; done; fi
    echo "$x" > $E/cur; ev "act $arm"; sync -f /root   # 루트 디스크만. 데이터 디스크는 그대로 둔다
    if [ "$arm" = force ]; then echo 1 > /proc/sys/kernel/sysrq; echo b > /proc/sysrq-trigger; else systemctl reboot; fi; sleep 600; exit
  done; touch $E/ALLDONE; }
case ${1:?} in setup) shift; setup "$@";; boot) boot;; *) exit 1;; esac
