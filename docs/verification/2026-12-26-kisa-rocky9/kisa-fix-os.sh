#!/bin/bash
# KISA Unix 항목 조치 (Rocky Linux 9). 사용: sudo ADMIN_CIDR=<관리자 IP/32> bash kisa-fix-os.sh
# 값(잠금 5회·10분, 비밀번호 길이 9 등)은 Claude 선택(사용자 미확정) — 원문 기준 안에서 고른 것이다.
set -euo pipefail; : "${ADMIN_CIDR:?SSH 를 허용할 주소가 필요하다}"
B=/root/kisa-backup-$(date +%Y%m%d%H%M%S); mkdir -p "$B"; cp -a /etc/{ssh,security,login.defs,pam.d,rsyslog.conf,sudoers,crontab,passwd,group,shadow} "$B/"
# U-01 root 원격 접속, U-62 경고 문구
cat > /etc/ssh/sshd_config.d/01-kisa.conf <<'X'
PermitRootLogin no
Banner /etc/issue.net
X
chmod 600 /etc/ssh/sshd_config.d/01-kisa.conf
echo "Authorized users only. All activity may be monitored and recorded." | tee /etc/issue.net /etc/motd >/dev/null
sshd -t; systemctl reload sshd
# U-02 비밀번호 정책. 이미 있는 계정은 건드리지 않는다(비밀번호가 잠긴 키 전용 계정이라 만료를 걸면 접속만 막힌다)
printf 'minlen = 9\nlcredit = -1\nucredit = -1\ndcredit = -1\nocredit = -1\n' > /etc/security/pwquality.conf.d/kisa.conf
sed -ri 's/^PASS_MAX_DAYS.*/PASS_MAX_DAYS 90/; s/^PASS_MIN_DAYS.*/PASS_MIN_DAYS 1/' /etc/login.defs
sed -ri 's/^#?\s*remember\s*=.*/remember = 4/' /etc/security/pwhistory.conf; grep -q '^remember' /etc/security/pwhistory.conf || echo 'remember = 4' >> /etc/security/pwhistory.conf
# U-03 계정 잠금
sed -ri '/^(deny|unlock_time)\s*=/d' /etc/security/faillock.conf; printf 'deny = 5\nunlock_time = 600\n' >> /etc/security/faillock.conf
authselect select minimal with-faillock with-pwhistory --force >/dev/null
# U-06 su 는 wheel 만
sed -ri 's/^#\s*(auth\s+required\s+pam_wheel.so use_uid)/\1/' /etc/pam.d/su
# U-07 안 쓰는 기본 계정
for u in lp games ftp; do id $u &>/dev/null && userdel $u; done
# U-12 유휴 종료
echo 'readonly TMOUT=600; export TMOUT' > /etc/profile.d/kisa-tmout.sh; chmod 644 /etc/profile.d/kisa-tmout.sh
# U-15 컨테이너가 쓰는 UID 10001 에 이름을 준다(로그인 불가)
getent group shadowfit-app >/dev/null || groupadd -g 10001 shadowfit-app
id shadowfit-app &>/dev/null || { useradd -u 10001 -g 10001 -M -d /var/lib/shadowfit-app -s /sbin/nologin shadowfit-app; install -d -m 700 -o 10001 -g 10001 /var/lib/shadowfit-app; }
# U-21 · U-37 · U-67 권한
chmod 640 /etc/rsyslog.conf /etc/crontab /etc/cron.d/*; rm -f /etc/cron.deny; echo root > /etc/cron.allow; chmod 640 /etc/cron.allow; chmod 750 /usr/bin/crontab
chmod 644 /var/log/{wtmp,lastlog}; chmod 600 /var/log/btmp
printf 'z /var/log/wtmp 0644 root utmp -\nz /var/log/lastlog 0644 root utmp -\nz /var/log/btmp 0600 root utmp -\n' > /etc/tmpfiles.d/zz-kisa-log.conf
sed -ri 's/create 0664 root utmp/create 0644 root utmp/; s/create 0660 root utmp/create 0600 root utmp/' /etc/logrotate.d/{wtmp,btmp}
# U-23 안 쓰는 특수 권한 (rpm 갱신 때 되돌아온다 → 정기 점검이 필요하다)
chmod u-s,g-s /usr/bin/{gpasswd,newgrp,pkexec,write}
# U-42 RPC
systemctl disable --now rpcbind.socket rpcbind.service 2>/dev/null || true; systemctl mask rpcbind.socket rpcbind.service 2>/dev/null
# U-28 호스트 방화벽. Docker 가 연 80·443 은 Docker 규칙이 따로 처리한다
dnf -y -q install firewalld dnf-automatic >/dev/null
# 순서가 중요하다: 관리자 허용 규칙을 먼저 넣고, 그 다음 «모두 허용» 을 뺀다(반대로 하면 접속이 끊긴다)
firewall-offline-cmd --zone=public --add-rich-rule="rule family=ipv4 source address=$ADMIN_CIDR service name=ssh accept" >/dev/null
for s in http https; do firewall-offline-cmd --zone=public --add-service=$s >/dev/null 2>&1; done
systemctl enable --now firewalld
for s in ssh cockpit dhcpv6-client; do firewall-cmd -q --permanent --zone=public --remove-service=$s; done
firewall-cmd -q --reload; systemctl restart docker
# 2026-12-26 첫 시험에서 http·https 가 조용히 빠진 적이 있다(원인 미확정) → 결과가 다르면 실패로 끝낸다
[ "$(firewall-cmd --zone=public --list-services)" = "http https" ] || { echo "방화벽 허용 서비스가 다르다: $(firewall-cmd --zone=public --list-services)"; exit 1; }
# U-64 보안 패치 + 자동 적용
sed -ri 's/^upgrade_type.*/upgrade_type = security/; s/^apply_updates.*/apply_updates = yes/' /etc/dnf/automatic.conf
systemctl enable --now dnf-automatic.timer
echo "백업: $B"
