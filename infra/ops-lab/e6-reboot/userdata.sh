#!/bin/bash
# 시험용 서버의 첫 부팅. 재부팅하면 shutdown 예약이 사라지므로, 마감 시각을 파일에 두고 부팅마다 다시 건다(마감이 되면 스스로 종료·삭제된다).
echo $(( $(date +%s) + 220*60 )) > /root/DEADLINE
cat > /etc/systemd/system/lab-deadline.service <<'U'
[Service]
ExecStart=/bin/sh -c 'n=$(( $(cat /root/DEADLINE) - $(date +%%s) )); [ $n -gt 0 ] && sleep $n; systemctl poweroff'
[Install]
WantedBy=multi-user.target
U
systemctl daemon-reload && systemctl enable --now lab-deadline.service
touch /root/BOOTED
