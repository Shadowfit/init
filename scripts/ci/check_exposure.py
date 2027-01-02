#!/usr/bin/env python3
"""막아 둔 주소가 다시 열리지 않았는지 밖에서 본다 (#1403).

    check_exposure.py --domain example.com                 # 운영: 주소 · 인증서 · 열린 포트 · 보안 헤더
    check_exposure.py --domain check.internal --edge-only  # CI: 운영 앞단 설정 + 가짜 뒷단

요청 제한 시험은 하지 않는다. 종료 코드: 0 통과 · 1 다르다 · 3 서버에 닿지 않아 확인하지 못했다.
"""
import argparse
import datetime
import http.client
import socket
import ssl
import sys
from pathlib import Path

LIST = Path(__file__).resolve().parents[2] / "infra" / "edge" / "blocked-paths.txt"
# 앞단이 여는 것은 80·443 뿐이다(infra/terraform/network.tf).
CLOSED_PORTS = (22, 3306, 6565, 8000, 8080, 8090, 9090)
# 지금 앞단은 api·ai·admin 에 안 붙인다(attack-surface-review-2026-12-09 §8-5). 정하기 전에는 알리기만 한다.
HEADERS = ("strict-transport-security", "x-content-type-options")
CERT_DAYS = 14


def host_of(prefix, domain):
    return domain if prefix == "root" else f"{prefix}.{domain}"


def rules(path):
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        where, prefix, url_path, expected = line.split("|")
        yield where, prefix, url_path, {int(code) for code in expected.split(",")}


def request(host, path, context):
    """경로를 정규화하지 않고 그대로 보낸다 — 겹친 빗금·퍼센트 인코딩 우회를 봐야 한다."""
    conn = http.client.HTTPSConnection(host, timeout=10, context=context)
    try:
        conn.request("GET", path, headers={"User-Agent": "exposure-check"})
        response = conn.getresponse()
        response.read()
        return response.status, {k.lower() for k, _ in response.getheaders()}
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--domain", required=True)
    parser.add_argument("--edge-only", action="store_true", help="edge 줄만. 인증서·포트는 안 본다")
    parser.add_argument("--list", type=Path, default=LIST)
    args = parser.parse_args()

    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2  # 낡은 버전만 받는 앞단이면 연결이 실패해 FAIL 이 된다
    if args.edge_only:  # CI 의 앞단은 시험용 인증 기관(Pebble)을 쓴다
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE

    api = host_of("api", args.domain)
    if not args.edge_only:
        try:
            socket.create_connection((api, 443), timeout=10).close()
        except OSError as e:
            # 서버가 꺼진 것은 다른 알람이 본다. 여기서 «열렸다» 고 울리지 않는다.
            print(f"SKIP {api}:443 에 닿지 않는다({e})")
            return 3

    failures = 0

    def report(ok, message):
        nonlocal failures
        failures += not ok
        print(("OK   " if ok else "FAIL ") + message)

    checked = 0
    for where, prefix, path, expected in rules(args.list):
        if args.edge_only and where != "edge":
            continue
        checked += 1
        host = host_of(prefix, args.domain)
        try:
            status, _ = request(host, path, context)
        except (OSError, http.client.HTTPException) as e:
            report(False, f"{host}{path} — 확인하지 못했다: {e}")
            continue
        report(status in expected, f"{host}{path} — {status} (기대 {sorted(expected)})")
    if not checked:
        report(False, "목록에서 확인할 줄을 하나도 못 읽었다")

    if not args.edge_only:
        for prefix in ("api", "ai"):
            host = host_of(prefix, args.domain)
            try:
                with socket.create_connection((host, 443), timeout=10) as sock, \
                        context.wrap_socket(sock, server_hostname=host) as tls:
                    ends = datetime.datetime.fromtimestamp(
                        ssl.cert_time_to_seconds(tls.getpeercert()["notAfter"]), datetime.timezone.utc)
                    days = (ends - datetime.datetime.now(datetime.timezone.utc)).days
                    report(days >= CERT_DAYS, f"{host} 인증서 {days}일 남음")
                    report(True, f"{host} {tls.version()}")
            except (OSError, ssl.SSLError) as e:
                report(False, f"{host} TLS 확인 실패: {e}")
        for port in CLOSED_PORTS:
            try:
                socket.create_connection((api, port), timeout=3).close()
                report(False, f"{api}:{port} 가 밖에 열려 있다")
            except OSError:
                report(True, f"{api}:{port} 닫힘")
        try:
            _, headers = request(api, "/health", context)
            for name in HEADERS:
                if name not in headers:
                    print(f"WARN {api} 응답에 {name} 헤더가 없다")
        except (OSError, http.client.HTTPException) as e:
            report(False, f"{api}/health — {e}")

    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
