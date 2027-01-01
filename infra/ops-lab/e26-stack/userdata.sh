#!/bin/bash
# 180분 뒤 스스로 종료·삭제. 재부팅하면 shutdown 예약이 사라지므로 마감 시각을 파일에 두고 부팅마다 다시 건다(E6 과 같은 방식).
echo $(( $(date +%s) + 180*60 )) > /root/DEADLINE
cat > /etc/systemd/system/lab-deadline.service <<'U'
[Service]
OOMScoreAdjust=-1000
ExecStart=/bin/sh -c 'n=$(( $(cat /root/DEADLINE) - $(date +%%s) )); [ $n -gt 0 ] && sleep $n; systemctl poweroff'
[Install]
WantedBy=multi-user.target
U
systemctl daemon-reload && systemctl enable --now lab-deadline.service
dnf install -y docker git python3-pip gcc make perf bcc-tools && systemctl enable --now docker
mkdir -p /usr/local/lib/docker/cli-plugins
curl -sSfL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose
BX=$(curl -sSfI https://github.com/docker/buildx/releases/latest | tr -d '\r' | sed -n 's#^location:.*/tag/##p')
curl -sSfL https://github.com/docker/buildx/releases/download/$BX/buildx-$BX.linux-amd64 -o /usr/local/lib/docker/cli-plugins/docker-buildx
chmod +x /usr/local/lib/docker/cli-plugins/*
git clone -q --depth 1 https://github.com/Shadowfit/init /root/init
touch /root/BOOTED
