#!/usr/bin/env bash
# run.sh net <왕복 ms> <손실 %> <판 수>   |   run.sh okhttp
set -euo pipefail; cd "$(dirname "$0")"; HERE=$PWD; W=/tmp/e34; mkdir -p $W/tls; IMG=nginx:1.31.11-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout $W/tls/k.pem -out $W/tls/c.pem -days 3 -subj /CN=edge.test -addext subjectAltName=DNS:edge.test 2>/dev/null; chmod 644 $W/tls/*
docker run -d --name edge -v "$PWD/nginx.conf:/etc/nginx/nginx.conf:ro" -v $W/tls:/tls:ro $IMG >/dev/null; sleep 2; docker exec edge nginx -t 2>&1 | tail -1
IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' edge); PID=$(docker inspect -f '{{.State.Pid}}' edge)
if [ "$1" = okhttp ]; then M=https://repo1.maven.org/maven2; cd $W; cp "$HERE/OkProbe.java" .
  for v in "4.9.2 2.8.0 okio 1.4.10" "4.12.0 3.6.0 okio-jvm 1.8.21"; do set -- $v; d=lib-$1; mkdir -p $d
    curl -sSf -o $d/ok.jar $M/com/squareup/okhttp3/okhttp/$1/okhttp-$1.jar; curl -sSf -o $d/okio.jar $M/com/squareup/okio/$3/$2/$3-$2.jar; curl -sSf -o $d/k.jar $M/org/jetbrains/kotlin/kotlin-stdlib/$4/kotlin-stdlib-$4.jar
    java -cp "$d/*" OkProbe.java $IP "OkHttp $1" $W/tls/c.pem; done; exit; fi
RTT=$2; LOSS=$3; sudo modprobe sch_netem 2>/dev/null || { sudo apt-get -qq update; sudo apt-get -qq install -y linux-modules-extra-$(uname -r) >/dev/null; sudo modprobe sch_netem; }
I=$(docker exec edge cat /sys/class/net/eth0/iflink); H=$(ip -o link | awk -F": " -v i=$I '$1==i{split($2,a,"@"); print a[1]}'); [ -n "$H" ]
# 양쪽 끝에 지연 절반과 손실을 건다. 큰 조각 묶음(GSO)은 끈다 — 켜면 한 번에 여러 패킷이 함께 사라진다.
sudo ethtool -K $H tso off gso off gro off >/dev/null 2>&1 || true; sudo nsenter -t $PID -n ethtool -K eth0 tso off gso off gro off >/dev/null 2>&1 || true
sudo tc qdisc add dev $H root netem limit 20000 delay $((RTT/2))ms loss $LOSS%; sudo nsenter -t $PID -n tc qdisc add dev eth0 root netem limit 20000 delay $((RTT/2))ms loss $LOSS%
ping -c 20 -i 0.2 $IP | tail -2; go mod init e34 >/dev/null 2>&1 || true; go mod tidy >/dev/null 2>&1; go build -o $W/c . ; grep quic-go go.mod | head -1
O=(h1 h2 h3); for k in $(seq "$4"); do for j in 0 1 2; do p=${O[$(( k%2 ? (j+k)%3 : (2-j+k)%3 ))]}
  $W/c $p https://$IP/api/v1/pose/frames 60 40 1400 | sed "s/^{/{\"rtt\":$RTT,\"loss\":$LOSS,\"round\":$k,/" | tee -a $W/out.jsonl; done; done
sudo tc -s qdisc show dev $H | head -3
