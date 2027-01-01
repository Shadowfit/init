#!/usr/bin/env bash
# 부하기에서 root 로. ladder.sh <서버 IP> <결과 파일> <이름> <"서비스 방식 N [초]">...   단계 사이 10초 쉰다. 부하기 쪽 한도(파일 20만, 포트 64,511)를 먼저 넓힌다
ulimit -n 200000; sysctl -qw net.ipv4.ip_local_port_range='1024 65535'; cd "$(dirname "$0")"
IP=$1 OUT=$2 NAME=$3; shift 3
for a in "$@"; do echo "{\"run\": \"$NAME\", \"r\": $(python3.12 conns.py $IP $a)}" >> "$OUT"; sleep 10; done; touch "$OUT.$NAME.done"
