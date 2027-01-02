#!/bin/sh
# 시험용 인증 기관(Pebble)의 설정과 자체 인증서를 만든다: pebble.sh <폴더> <인증서 유효 초>
mkdir -p "$1"; cd "$1" || exit 1
[ -f cert.pem ] || MSYS_NO_PATHCONV=1 openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj "/CN=pebble" -addext "subjectAltName=DNS:pebble" -keyout key.pem -out cert.pem 2>/dev/null
chmod 644 key.pem
cat > config.json <<X
{"pebble": {"listenAddress": "0.0.0.0:14000", "managementListenAddress": "0.0.0.0:15000", "certificate": "/pebble/cert.pem", "privateKey": "/pebble/key.pem",
 "httpPort": 80, "tlsPort": 443, "ocspResponderURL": "", "externalAccountBindingRequired": false, "retryAfter": {"authz": 1, "order": 1},
 "profiles": {"default": {"description": "시험", "validityPeriod": $2}}}}
X
