#!/usr/bin/env bash
# 서비스마다 실제로 적용된 한도와 지금 사용량. 시험 서버에서 root 로.
. /root/lab/stack/stack.sh
for c in $ALL; do P=$(docker inspect -f '{{.State.Pid}}' $c); echo "== $c"
  for p in $(cat "$(cgdir $c)/cgroup.procs"); do echo "  $(cat /proc/$p/comm) 파일 $(ls /proc/$p/fd | wc -l) / $(awk '/Max open files/{print $4" (최대 "$5")"}' /proc/$p/limits)"; done
  echo "  somaxconn $(nsenter -t $P -n cat /proc/sys/net/core/somaxconn) syn_backlog $(nsenter -t $P -n cat /proc/sys/net/ipv4/tcp_max_syn_backlog) 나가는 포트 $(nsenter -t $P -n cat /proc/sys/net/ipv4/ip_local_port_range | tr '\t' '-')"
  nsenter -t $P -n ss -ltnH | awk '{print "  접속 대기열 "$4" 한도 "$3}'; done
echo "== 호스트"; echo "  conntrack $(cat /proc/sys/net/netfilter/nf_conntrack_count) / $(cat /proc/sys/net/netfilter/nf_conntrack_max), file-max $(cat /proc/sys/fs/file-max), somaxconn $(cat /proc/sys/net/core/somaxconn)"
docker exec shadowfit-ai-nginx nginx -T 2>/dev/null | grep -E 'worker_(processes|connections|rlimit)'
