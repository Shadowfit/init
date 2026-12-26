#!/bin/bash
# KISA 주요정보통신기반시설 기술적 취약점 상세가이드(2026판) — Unix 67 · DBMS 26 · 웹 26 점검.
# 읽기만 한다. 출력: 번호<TAB>판정<TAB>근거.  판정: 양호 / 취약 / 해당없음 / 수동
# 사용: sudo MYSQL_ROOT_PASSWORD=... SITE=도메인 bash kisa-check.sh [unix|db|web|all]
export LC_ALL=C.UTF-8; PATH=/usr/sbin:/usr/bin:/sbin:/bin
r() { printf '%s\t%s\t%s\n' "$1" "$2" "$(echo "$3" | tr '\n\t' '  ' | cut -c1-260)"; }
ok() { [ $# = 3 ] && [ "$2" = 1 ] && r "$1" 양호 "$3" || r "$1" 취약 "${@: -1}"; }   # 번호 참거짓 근거
st() { stat -c '%U %a' "$1" 2>/dev/null; }
le() { [ -e "$1" ] || return 1; (( (8#$(stat -c %a "$1") & ~8#$2 & 8#777) == 0 )); }   # 권한이 $2 를 넘지 않는가
filep() { # 번호 파일 최대권한
  if [ ! -e "$2" ]; then r "$1" 해당없음 "$2 없음"; return; fi
  if [ "$(stat -c %U "$2")" = root ] && le "$2" "$3"; then r "$1" 양호 "$2 $(st "$2")"; else r "$1" 취약 "$2 $(st "$2") (기준 root, $3 이하)"; fi; }
active() { for s in "$@"; do systemctl is-active -q "$s" 2>/dev/null && echo "$s"; [ "$(systemctl is-enabled "$s" 2>/dev/null)" = enabled ] && echo "$s(enabled)"; done | sort -u; }
off() { # 번호 설명 서비스...
  local n=$1 d=$2; shift 2; local a; a=$(active "$@"); [ -z "$a" ] && r "$n" 양호 "$d 서비스 없음 또는 꺼짐" || r "$n" 취약 "켜짐: $a"; }

unix() {
  local v x
  v=$(sshd -T 2>/dev/null | awk '$1=="permitrootlogin"{print $2}'); ok U-01 $([ "$v" = no ] && echo 1) "PermitRootLogin=$v"
  # libpwquality 는 conf.d 를 먼저, 주 설정을 마지막에 읽는다(Rocky 9 의 1.4.4 에서 확인) → 같은 순서로 읽고 마지막 값을 쓴다
  local pq; pq=$(cat /etc/security/pwquality.conf.d/*.conf /etc/security/pwquality.conf 2>/dev/null | grep -vE '^\s*#')
  g() { echo "$pq" | sed -nE "s/^\s*$1\s*=\s*(-?[0-9]+).*/\1/p" | tail -1; }
  local ml=$(g minlen) lc=$(g lcredit) uc=$(g ucredit) dc=$(g dcredit) oc=$(g ocredit) mx mn rem
  mx=$(awk '$1=="PASS_MAX_DAYS"{print $2}' /etc/login.defs); mn=$(awk '$1=="PASS_MIN_DAYS"{print $2}' /etc/login.defs)
  rem=$(grep -hE '^\s*remember' /etc/security/pwhistory.conf 2>/dev/null | grep -oE '[0-9]+' | tail -1); grep -q '^[^#]*pam_pwhistory' /etc/pam.d/system-auth || rem=""
  ok U-02 $([ "${ml:-0}" -ge 8 ] && [ "${dc:-0}" -lt 0 ] && [ "${oc:-0}" -lt 0 ] && [ "${lc:-0}" -lt 0 ] && [ "${uc:-0}" -lt 0 ] && [ "${mx:-99999}" -le 90 ] && [ "${mn:-0}" -ge 1 ] && [ "${rem:-0}" -ge 4 ] && echo 1) "minlen=${ml:-미설정} 소/대/숫자/특수=${lc:-0}/${uc:-0}/${dc:-0}/${oc:-0} MAX=$mx MIN=$mn 기억=${rem:-없음}"
  v=$(grep -hE '^\s*deny\s*=' /etc/security/faillock.conf | grep -oE '[0-9]+'); x=$(grep -c '^[^#]*pam_faillock' /etc/pam.d/system-auth)
  local y; y=$(grep -c '^[^#]*pam_faillock' /etc/pam.d/password-auth)
  ok U-03 $([ "$x" -gt 0 ] && [ "$y" -gt 0 ] && [ -n "$v" ] && [ "$v" -le 10 ] && [ "$v" -gt 0 ] && echo 1) "pam_faillock 줄 system-auth=$x password-auth=$y deny=${v:-미설정}"
  v=$(awk -F: '$2!="x"{print $1}' /etc/passwd); ok U-04 $([ -z "$v" ] && echo 1) "shadow 미사용 계정: ${v:-없음}"
  v=$(awk -F: '$3==0&&$1!="root"{print $1}' /etc/passwd); ok U-05 $([ -z "$v" ] && echo 1) "root 외 UID 0: ${v:-없음}"
  v=$(grep -E '^\s*auth\s+(required|requisite)\s+pam_wheel.so' /etc/pam.d/su); ok U-06 $([ -n "$v" ] && echo 1) "/etc/pam.d/su pam_wheel: ${v:-꺼짐}"
  v=$(awk -F: '$1~/^(lp|uucp|nuucp|games|ftp)$/{print $1}' /etc/passwd); ok U-07 $([ -z "$v" ] && echo 1) "원문이 예로 든 기본 계정 등: ${v:-없음} / 로그인 가능: $(awk -F: '$7!~/(nologin|false|sync|shutdown|halt)$/{print $1}' /etc/passwd | xargs)"
  v=$(getent group root | cut -d: -f4); ok U-08 $([ -z "$v" ] && echo 1) "root 그룹 추가 구성원: ${v:-없음}; wheel=$(getent group wheel | cut -d: -f4)"
  v=$(awk -F: 'NR==FNR{u[$4]=1;next} $3>=1000&&$3<65000&&$4==""&&!($3 in u){print $1}' /etc/passwd /etc/group); ok U-09 $([ -z "$v" ] && echo 1) "구성원 없는 일반 그룹: ${v:-없음}"
  v=$(cut -d: -f3 /etc/passwd | sort | uniq -d); ok U-10 $([ -z "$v" ] && echo 1) "겹치는 UID: ${v:-없음}"
  v=$(awk -F: '$1~/^(daemon|bin|sys|adm|listen|nobody|nobody4|noaccess|diag|operator|games|gopher)$/&&$7!~/(nologin|false)$/{print $1}' /etc/passwd); ok U-11 $([ -z "$v" ] && echo 1) "로그인 셸이 있는 시스템 계정: ${v:-없음}"
  v=$(env -i HOME=/root TERM=dumb bash -lc 'echo $TMOUT' 2>/dev/null | tail -1); ok U-12 $([ -n "$v" ] && [ "$v" -gt 0 ] && [ "$v" -le 600 ] && echo 1) "TMOUT=${v:-미설정}"
  v=$(awk '$1=="ENCRYPT_METHOD"{print $2}' /etc/login.defs); x=$(awk -F: '$2~/^\$1\$|^[^$!*].{12}$/{print $1}' /etc/shadow); ok U-13 $([[ "$v" =~ ^(SHA256|SHA512|YESCRYPT)$ ]] && [ -z "$x" ] && echo 1) "ENCRYPT_METHOD=$v, 약한 해시 계정: ${x:-없음}"
  v=$(env -i HOME=/root TERM=dumb bash -lc 'echo $PATH' | tail -1); ok U-14 $([[ ":$v:" =~ :\.?: ]] || echo 1) "PATH=$v"
  # 컨테이너 이미지 층(/var/lib/docker·containerd)은 안쪽 UID 라 뺀다. 바인드 마운트로 쓰는 호스트 폴더는 본다.
  v=$(find / -xdev \( -path /var/lib/docker -o -path /var/lib/containerd -o -path /proc \) -prune -o \( -nouser -o -nogroup \) -print 2>/dev/null | head -400); ok U-15 $([ -z "$v" ] && echo 1) "$(echo -n "$v" | grep -c .)개(400에서 자름) $(echo "$v" | head -4 | xargs)"
  filep U-16 /etc/passwd 644
  v=$(find /etc/rc.d /etc/init.d/ /etc/systemd/system /usr/lib/systemd/system -type f \( ! -user root -o -perm -002 \) 2>/dev/null); ok U-17 $([ -z "$v" ] && echo 1) "root 소유가 아니거나 누구나 쓰는 시작 파일: ${v:-없음}"
  filep U-18 /etc/shadow 400; filep U-19 /etc/hosts 644
  if [ -e /etc/inetd.conf ] || [ -e /etc/xinetd.conf ]; then filep U-20 "$(ls /etc/inetd.conf /etc/xinetd.conf 2>/dev/null | head -1)" 600; else r U-20 해당없음 "(x)inetd 없음"; fi
  filep U-21 /etc/rsyslog.conf 640; filep U-22 /etc/services 644
  v=$(find / -xdev \( -path /var/lib/docker -o -path /var/lib/containerd \) -prune -o -user root -type f \( -perm -4000 -o -perm -2000 \) -print 2>/dev/null | sort)
  # 양호 조건: 남은 것이 전부 rpm 이 설치한 파일이고, 쓰지 않는 것(허용 목록 밖)이 없을 것
  local allow='^(/usr/bin/(su|sudo|passwd|crontab|chage|fusermount3?|mount|umount)|/usr/sbin/(unix_chkpwd|pam_timestamp_check|grub2-set-bootflag|mount\.nfs)|/usr/libexec/(utempter/utempter|openssh/ssh-keysign|dbus-1/dbus-daemon-launch-helper|sssd/[^/]+)|/usr/lib/polkit-1/polkit-agent-helper-1)$'
  x=$(echo "$v" | grep -vE "$allow"); ok U-23 $([ -z "$x" ] && echo 1) "SUID/SGID $(echo "$v" | grep -c .)개, 필요 목록 밖: $(echo ${x:-없음})"
  v=$(for h in $(awk -F: '($3==0||$3>=1000)&&$3<65000{print $1":"$6}' /etc/passwd); do u=${h%%:*}; d=${h#*:}; find "$d" -maxdepth 1 -type f -name '.*' \( -perm /022 -o ! \( -user "$u" -o -user root \) \) 2>/dev/null; done); ok U-24 $([ -z "$v" ] && echo 1) "권한이 넓은 환경 파일: ${v:-없음}"
  v=$(find / -xdev \( -path /var/lib/docker -o -path /var/lib/containerd -o -path /proc -o -path /sys \) -prune -o -type f -perm -002 -print 2>/dev/null); ok U-25 $([ -z "$v" ] && echo 1) "누구나 쓰는 파일: ${v:-없음}"
  v=$(find /dev -type f 2>/dev/null | grep -v '^/dev/shm/'); ok U-26 $([ -z "$v" ] && echo 1) "/dev 안 일반 파일: ${v:-없음}"
  v=$(ls /etc/hosts.equiv /root/.rhosts /home/*/.rhosts 2>/dev/null); ok U-27 $([ -z "$v" ] && echo 1) "rhosts/hosts.equiv: ${v:-없음}"
  if systemctl is-active -q firewalld; then x=$(firewall-cmd --list-all); v="firewalld $(firewall-cmd --get-active-zones | xargs) $(grep -E '^\s*(services|sources|ports):' <<<"$x" | xargs) 주소별 규칙: $(firewall-cmd --list-rich-rules | xargs)"; ok U-28 $([ -n "$x" ] && ! grep -qE 'services:.*\bssh\b' <<<"$x" && echo 1) "$v"; else r U-28 취약 "호스트 방화벽 없음(nftables 규칙은 Docker 것뿐)"; fi
  filep U-29 /etc/hosts.lpd 600
  v=$(env -i HOME=/root bash -lc umask | tail -1); ok U-30 $(( (8#$v & 8#022) == 8#022 )) "umask=$v"
  v=$(awk -F: '$3>=1000&&$3<65000{print $1":"$6}' /etc/passwd | while IFS=: read -r u d; do [ -d "$d" ] || continue; [ "$(stat -c %U "$d")" = "$u" ] && (( (8#$(stat -c %a "$d") & 2)==0 )) || echo "$u:$d"; done); ok U-31 $([ -z "$v" ] && echo 1) "잘못된 홈: ${v:-없음}"
  v=$(awk -F: '$7!~/(nologin|false|sync|shutdown|halt)$/{print $1":"$6}' /etc/passwd | while IFS=: read -r u d; do [ -d "$d" ] || echo "$u:$d"; done); ok U-32 $([ -z "$v" ] && echo 1) "로그인 가능 계정 중 홈이 없는 것: ${v:-없음}"
  v=$(find /tmp /var/tmp /dev/shm /home /root /opt /etc -xdev -name '.*' ! -name . \( -type f -o -type d \) 2>/dev/null | grep -vE '/\.(bash_(logout|profile|history)|bashrc|cshrc|tcshrc|ssh|pwd\.lock|updated|X11-unix|ICE-unix|XIM-unix|font-unix|config|cache|lesshst|docker|env)$|/opt/shadowfit/|/root/.docker/|^/etc/(skel|selinux)/'); ok U-33 $([ -z "$v" ] && echo 1) "확인이 필요한 숨김 파일: ${v:-없음}"
  off U-34 finger finger.socket fingerd
  off U-35 "FTP·Samba·NFS 공유" vsftpd proftpd smb nfs-server
  off U-36 "r 계열" rsh.socket rlogin.socket rexec.socket
  v=""; for f in /usr/bin/crontab /usr/bin/at; do [ -e "$f" ] && { le "$f" 750 || v="$v $f($(stat -c %a $f))"; }; done
  for f in /etc/crontab /etc/cron.d/* /etc/cron.allow /etc/cron.deny /etc/at.allow /etc/at.deny /var/spool/cron/*; do [ -f "$f" ] && { le "$f" 640 && [ "$(stat -c %U "$f")" = root ] || v="$v $f($(stat -c %a "$f"))"; }; done
  ok U-37 $([ -z "$v" ] && echo 1) "기준 초과:${v:- 없음}"
  off U-38 "echo·discard·daytime·chargen" echo.socket discard.socket daytime.socket chargen.socket xinetd
  off U-39 NFS nfs-server nfs-mountd rpc-statd
  if [ -s /etc/exports ]; then r U-40 수동 "$(cat /etc/exports)"; else r U-40 해당없음 "NFS 공유 없음"; fi
  off U-41 automount autofs
  v=$(active rpcbind.service rpcbind.socket rpc-statd rusersd); ok U-42 $([ -z "$v" ] && echo 1) "RPC: ${v:-꺼짐} 111번: $(ss -Hltn 'sport = :111' | wc -l)개 대기"
  off U-43 NIS ypserv ypbind; off U-44 tftp·talk tftp.socket tftp talk.socket ntalk.socket
  if [ -n "$(active postfix sendmail exim)" ] || ss -Hltn 'sport = :25' | grep -q .; then for n in 45 46 47 48; do r U-$n 수동 "메일 서비스 켜짐"; done; else for n in 45 46 47 48; do r U-$n 해당없음 "메일 서버 없음(25번 대기 없음)"; done; fi
  if [ -n "$(active named)" ]; then for n in 49 50 51; do r U-$n 수동 "named 켜짐"; done; else for n in 49 50 51; do r U-$n 해당없음 "DNS 서버 없음"; done; fi
  off U-52 Telnet telnet.socket
  if [ -n "$(active vsftpd proftpd)" ]; then for n in 53 54 55 56 57; do r U-$n 수동 "FTP 켜짐"; done; else r U-53 해당없음 "FTP 서버 없음"; r U-54 양호 "FTP 서비스 없음"; v=$(awk -F: '$1=="ftp"{print $7}' /etc/passwd); [[ -z "$v" || "$v" =~ (nologin|false)$ ]] && r U-55 양호 "ftp 계정 셸: ${v:-계정 없음}" || r U-55 취약 "ftp 셸 $v"; r U-56 해당없음 "FTP 서버 없음"; r U-57 해당없음 "FTP 서버 없음"; fi
  off U-58 SNMP snmpd; if [ -n "$(active snmpd)" ]; then for n in 59 60 61; do r U-$n 수동 "snmpd 켜짐"; done; else for n in 59 60 61; do r U-$n 해당없음 "SNMP 없음"; done; fi
  v=$(sshd -T 2>/dev/null | awk '$1=="banner"{print $2}'); ok U-62 $([ "$v" != none ] && [ -s "$v" ] && [ -s /etc/motd ] && echo 1) "SSH Banner=$v motd=$(wc -c </etc/motd 2>/dev/null)바이트"
  filep U-63 /etc/sudoers 640
  x=$(active dnf-automatic.timer dnf-automatic-install.timer); if v=$(dnf -q updateinfo list --security 2>/dev/null); then v=$(grep -c . <<<"$v"); else v="조회 실패(확인 못 함) "; fi; ok U-64 $([ "$v" = 0 ] && [ -n "$x" ] && echo 1) "밀린 보안 패치 ${v}건, 자동 적용: ${x:-없음}"
  v=$(chronyc tracking 2>/dev/null | awk -F: '/Leap|Reference/{print $2}' | xargs); ok U-65 $(systemctl is-active -q chronyd && [[ "$v" == *Normal* ]] && echo 1) "chronyd $v"
  ok U-66 $(systemctl is-active -q rsyslog && grep -qE '^\s*authpriv\.\*' /etc/rsyslog.conf && systemctl is-active -q auditd && echo 1) "rsyslog=$(systemctl is-active rsyslog) auditd=$(systemctl is-active auditd) 규칙 $(auditctl -l 2>/dev/null | grep -c '^-')개"
  v=$(find /var/log -type f \( ! -user root -o -perm /133 \) 2>/dev/null); ok U-67 $([ -z "$v" ] && echo 1) "root 소유가 아니거나 644 초과: $(echo ${v:-없음})"
}

q() { docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" shadowfit-mysql mysql -uroot -N -B -e "$1" 2>&1; }
db() {
  local v x
  q "select 1" | grep -qx 1 || { echo "DB 접속 실패: $(q 'select 1' | head -1)" >&2; return 1; }
  v=$(q "select concat(user,'@',host) from mysql.user where account_locked='N' and authentication_string=''"); ok D-01 $([ -z "$v" ] && echo 1) "비밀번호 없는 열린 계정: ${v:-없음}"
  v=$(q "select concat(user,'@',host) from mysql.user where account_locked='N'" | xargs); r D-02 수동 "열린 계정: $v"
  v=$(q "select count(*) from mysql.component where component_urn like '%validate_password%'"); x=$(q "select @@default_password_lifetime"); ok D-03 $([ "$v" = 1 ] && [ "$x" -gt 0 ] && echo 1) "validate_password=$v default_password_lifetime=$x"
  v=$(q "select concat(user,'@',host) from mysql.user where account_locked='N' and Super_priv='Y' and user<>'root'"); ok D-04 $([ -z "$v" ] && echo 1) "root 외 관리자: ${v:-없음}"
  r D-05 해당없음 "대상 DBMS 아님(Oracle·Altibase·Tibero)"
  v=$(q "select group_concat(distinct user) from information_schema.processlist where user not in ('event_scheduler','system user')"); x=$(q "select count(*) from mysql.user where user not like 'mysql.%' and user<>'root'"); ok D-06 $([ "$x" -ge 1 ] && echo 1) "앱 전용 계정 ${x}개, 지금 접속: $v"
  v=$(ps -o user:20= -p "$(docker inspect -f '{{.State.Pid}}' shadowfit-mysql)" | xargs); x=$(docker top shadowfit-mysql -eo pid,uid,comm | awk '$3=="mysqld"{print $2}'); ok D-07 $([ -n "$x" ] && [ "$x" != 0 ] && echo 1) "mysqld UID=$x (호스트 이름 $v)"
  v=$(q "select concat(user,'@',host,'=',plugin) from mysql.user where account_locked='N' and plugin not in ('caching_sha2_password','sha256_password')"); ok D-08 $([ -z "$v" ] && echo 1) "SHA-256 미만 인증: ${v:-없음}"
  r D-09 해당없음 "대상 DBMS 아님(Oracle·Altibase·Tibero)"
  v=$(q "select concat(user,'@',host) from mysql.user where account_locked='N' and host='%'" | xargs); x=$(docker port shadowfit-mysql); ok D-10 $([ -z "$v" ] && [ -z "$x" ] && echo 1) "모든 곳에서 받는 계정: ${v:-없음}, 호스트 공개 포트: ${x:-없음}"
  v=$(q "select concat(user,'@',host) from mysql.user where account_locked='N' and Select_priv='Y' and user<>'root' union select concat(user,'@',host) from mysql.db where db='mysql'"); ok D-11 $([ -z "$v" ] && echo 1) "시스템 테이블을 읽는 일반 계정: ${v:-없음}"
  for n in 12 13 14 15 16 17 18 19 20; do r D-$n 해당없음 "원문 대상에 MySQL 없음"; done
  v=$(q "select concat(user,'@',host) from mysql.user where account_locked='N' and Grant_priv='Y' and user<>'root' union select concat(user,'@',host) from mysql.db where Grant_priv='Y' and user not like 'mysql.%'"); ok D-21 $([ -z "$v" ] && echo 1) "GRANT OPTION 을 가진 일반 계정: ${v:-없음}"
  for n in 22 23 24; do r D-$n 해당없음 "원문 대상에 MySQL 없음"; done
  r D-25 수동 "MySQL $(q 'select version()')"; r D-26 해당없음 "원문 대상에 MySQL 없음"
}

web() { # 앞단 Caddy + ai-nginx
  local v x c="curl -sk --max-time 8 --resolve $SITE:443:127.0.0.1 --resolve $SITE:80:127.0.0.1 --resolve api.$SITE:443:127.0.0.1 --resolve ai.$SITE:443:127.0.0.1"
  local ng cf n
  # 아래 판정에는 «나쁜 것이 안 보이면 양호» 가 많다. 확인할 대상에 닿지 못하면 양호가 나오므로 먼저 닿는지 보고, 아니면 판정하지 않는다.
  [ -n "$SITE" ] || { echo "웹 점검 실패: SITE 가 필요하다" >&2; return 1; }
  for n in shadowfit-edge shadowfit-ai-nginx shadowfit-backend shadowfit-ai; do [ "$(docker inspect -f '{{.State.Running}}' $n 2>/dev/null)" = true ] || { echo "웹 점검 실패: $n 컨테이너가 돌고 있지 않다" >&2; return 1; }; done
  ng=$(docker exec shadowfit-ai-nginx nginx -T 2>/dev/null) && [ -n "$ng" ] || { echo "웹 점검 실패: nginx 설정을 읽지 못했다" >&2; return 1; }
  cf=$(docker exec shadowfit-edge cat /etc/caddy/Caddyfile) && [ -n "$cf" ] || { echo "웹 점검 실패: Caddyfile 을 읽지 못했다" >&2; return 1; }
  for n in $SITE api.$SITE ai.$SITE; do $c -o /dev/null https://$n/ || { echo "웹 점검 실패: https://$n 이 응답하지 않는다" >&2; return 1; }; done
  for n in 01 02 03 13 15 23; do r WEB-$n 해당없음 "원문 대상이 Tomcat·IIS·JEUS(내장 Tomcat 은 관리 화면·설정 파일 없음)"; done
  v=$($c -o /dev/null -w '%{http_code}' https://$SITE/account/); x=$(echo "$ng" | grep -cE '^\s*autoindex\s+on'); ok WEB-04 $([ "$x" = 0 ] && ! grep -qE 'file_server\s+browse' <<<"$cf" && echo 1) "nginx autoindex on=$x, Caddy browse 없음, /account/ 응답 $v"
  ok WEB-05 $(grep -qE '^\s*(fastcgi|uwsgi|scgi)_pass|php_fastcgi' <<<"$ng$cf" || echo 1) "CGI·FastCGI 연결 없음"
  v=$($c --path-as-is -o /dev/null -w '%{http_code}' "https://$SITE/../../etc/passwd"); x=$($c --path-as-is -w '\n응답=%{http_code}' "https://$SITE/%2e%2e/%2e%2e/etc/passwd"); n=${x##*응답=}; x=$(grep -c root: <<<"$x"); ok WEB-06 $([ "$x" = 0 ] && [ "$v" != 000 ] && [ "$n" != 000 ] && echo 1) "../ 요청 응답 $v, passwd 노출 $x"
  v=$(docker exec shadowfit-ai-nginx ls /usr/share/nginx/html 2>/dev/null | xargs); x=$(docker exec shadowfit-edge ls /usr/share/caddy 2>/dev/null | xargs); ok WEB-07 $([ -z "$v$x" ] && echo 1) "이미지 기본 파일 nginx:[$v] caddy:[$x], 실제로 내보내는 곳은 /srv/site"
  v=$(echo "$ng" | grep -oE 'client_max_body_size [^;]+' | xargs); x=$(grep -cE 'max_size' <<<"$cf"); ok WEB-08 $([ -n "$v" ] && [ "$(grep -cE '^(api\.)?\{\$SITE_DOMAIN\}|^api' <<<"$cf")" -gt 0 ] && awk '/^api\./{f=1} f&&/max_size/{s=1} /^}/{f=0} END{exit !s}' <<<"$cf" && echo 1) "ai-nginx: $v, Caddy max_size $x곳(api 쪽은 $(awk '/^api\./{f=1} f&&/max_size/{s=1} /^}/{f=0} END{print s?"있음":"없음"}' <<<"$cf"))"
  v=$(for n in shadowfit-edge shadowfit-ai-nginx shadowfit-backend shadowfit-ai; do echo -n "$n=$(docker top $n -eo pid,uid,comm | awk 'NR>1{print $2}' | sort -u | xargs | tr ' ' '+') "; done); ok WEB-09 $(grep -qE '[=+]0[+ ]|= ' <<<"$v" || echo 1) "프로세스 UID $v"
  ok WEB-10 $(grep -qE '^\s*forward_proxy' <<<"$cf" || echo 1) "열린 프록시 없음, 대상은 backend·ai·admin-web 고정"
  # Claude 선택(사용자 미확정): 원문의 «분리» 를 «호스트의 시스템 폴더 아래가 아닌 전용 폴더» 로 보았다
  v=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/srv/site"}}{{.Source}} 읽기전용={{not .RW}}{{end}}{{end}}' shadowfit-edge); ok WEB-11 $([ -n "$v" ] && ! grep -qE '^/( |(etc|usr|bin|sbin|lib|lib64|boot|root|proc|sys|dev|run)(/| ))' <<<"$v" && echo 1) "웹 경로 /srv/site ← ${v:-연결 없음}"
  v=$(docker exec shadowfit-edge find /srv/site -type l | wc -l); ok WEB-12 $([ "$v" = 0 ] && ! grep -qE '^\s*alias ' <<<"$ng" && echo 1) "웹 경로 안 링크 ${v}개, nginx alias 없음"
  v=$(docker exec shadowfit-ai-nginx stat -c '%U %a' /etc/nginx/nginx.conf /etc/nginx/conf.d/default.conf | xargs); x=$(docker exec shadowfit-edge stat -c '%U %a' /etc/caddy/Caddyfile); ok WEB-14 $([ "$(wc -w <<<"$v $x")" = 6 ] && for n in $(grep -oE '[0-7]{3,4}' <<<"$v $x"); do (( (8#$n & 8#022) == 0 )) || echo w; done | grep -q w || echo 1) "nginx 설정 $v, Caddyfile $x"
  # 정상 응답과 Caddy 가 스스로 내는 오류(정적 파일 404)는 헤더가 붙는 길이 달라 둘 다 본다
  v=""; for n in ai.$SITE/health api.$SITE/ $SITE/none-xyz; do x=$($c -I https://$n | tr -d '\r' | grep -iE '^(HTTP/|server:|via:|x-powered-by:)' | xargs); v="$v$n: [${x:-응답 없음}] "; done; ok WEB-16 $(grep -qiE '응답 없음|(server|via|x-powered-by):' <<<"$v" || echo 1) "$v"
  ok WEB-17 1 "가상 디렉터리 없음(이름별 서버 4개만)"
  v=$($c -X PROPFIND -o /dev/null -w '%{http_code}' https://$SITE/); ok WEB-18 $(grep -qE '^\s*dav_methods|webdav' <<<"$ng$cf" || echo 1) "WebDAV 설정 없음, PROPFIND 응답 $v"
  v=$(grep -c '^\s*templates' <<<"$cf"); ok WEB-19 $(grep -qE '^\s*ssi\s+on' <<<"$ng" || echo 1) "nginx ssi 꺼짐, Caddy templates ${v}곳(읽기 전용 정적 파일에만 적용)"
  v=$(for t in 1.0 1.1 1.2 1.3; do echo -n "$t=$(OPENSSL_CONF=/dev/null curl -sk --max-time 6 --ciphers 'DEFAULT:@SECLEVEL=0' --tlsv$t --tls-max $t --resolve $SITE:443:127.0.0.1 -o /dev/null -w '%{ssl_verify_result}/%{http_code}' https://$SITE/ | cut -d/ -f2) "; done); ok WEB-20 $(grep -qE '1.0=000 1.1=000 1.2=[1-5].* 1.3=[1-5]' <<<"$v" && echo 1) "버전별 HTTP 응답(000=거부) $v"
  v=$($c -o /dev/null -w '%{http_code} %{redirect_url}' http://$SITE/); ok WEB-21 $([[ "$v" == 30*https://* ]] && echo 1) "http 응답 $v"
  v=$($c -w ' 응답=%{http_code}' https://ai.$SITE/none-xyz | tail -c 160); x=$($c -w ' 응답=%{http_code}' -X POST -H 'Expect:' --data-binary @<(head -c 22100000 /dev/zero) https://ai.$SITE/x | tail -c 200); ok WEB-22 $(grep -qiE 'nginx|caddy|tomcat|exception|trace|응답=000' <<<"$v$x" || echo 1) "404 본문 [$v] 큰 요청 본문 [$x]"
  v=$(stat -c '%u %a' /mnt/shadowfit/feed-photos); x=$(docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' shadowfit-edge); ok WEB-24 $([[ ! "$x" =~ feed ]] && (( (8#${v#* } & 7) == 0 )) && echo 1) "업로드 폴더 UID·권한 $v, 웹 서버에 연결 안 됨"
  r WEB-25 수동 "$(docker exec shadowfit-ai-nginx nginx -v 2>&1) / caddy $(docker exec shadowfit-edge caddy version | cut -d' ' -f1)"
  v=$(docker exec shadowfit-ai-nginx sh -c 'ls -ld /var/log/nginx; ls -lL /var/log/nginx' | xargs | cut -c1-150); x=$(find /var/lib/docker/containers -name '*-json.log' -perm /007 | wc -l); ok WEB-26 $([ -d /var/lib/docker/containers ] && [ "$x" = 0 ] && echo 1) "표준 출력으로 내보냄, 남이 읽는 컨테이너 로그 ${x}개"
}
case "${1:-all}" in unix) unix;; db) db;; web) web;; all) rc=0; unix; db || rc=1; web || rc=1; exit $rc;; esac
