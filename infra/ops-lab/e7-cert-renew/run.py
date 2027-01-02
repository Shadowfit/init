"""인증 기관에 못 닿아 HTTPS 인증서 갱신이 계속 실패할 때 (#1225). CI 전용.   python3 run.py <control|wait|restart>

운영과 같은 Caddy 이미지와 infra/edge/Caddyfile 을 쓰고, 인증 기관만 시험용(Pebble)으로 바꾼다. 인증서 유효 기간은 5분이다.
control: 막지 않는다 / wait: 갱신 전에 막고 만료를 넘긴 뒤 풀고 기다린다 / restart: 같은데 푼 뒤 Caddy 를 다시 띄운다.
"""
import importlib.util, json, os, re, socket, ssl, subprocess, sys, time, urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]; MODE = sys.argv[1]; W = Path("/tmp/e7"); W.mkdir(exist_ok=True); LIFE = 300; HOST = "api.lab.test"
def sh(*a, check=True): return subprocess.run(a, text=True, capture_output=True, check=check)
(W / "pebble.json").write_text(json.dumps({"pebble": {"listenAddress": "0.0.0.0:14000", "managementListenAddress": "0.0.0.0:15000", "certificate": "test/certs/localhost/cert.pem", "privateKey": "test/certs/localhost/key.pem",
    "httpPort": 80, "tlsPort": 443, "ocspResponderURL": "", "externalAccountBindingRequired": False, "profiles": {"default": {"description": "5분", "validityPeriod": LIFE}}}}))
sh("docker", "run", "-d", "--name", "pebble", "--network", "host", "-e", "PEBBLE_VA_ALWAYS_VALID=1", "-e", "PEBBLE_VA_NOSLEEP=1", "-e", "PEBBLE_WFE_NONCEREJECT=0", "-v", f"{W}/pebble.json:/p.json", "ghcr.io/letsencrypt/pebble:latest", "-config", "/p.json"); time.sleep(3)
sh("docker", "cp", "pebble:/test/certs/pebble.minica.pem", str(W / "ca.pem"))
c = (ROOT / "infra/edge/Caddyfile").read_text(encoding="utf-8"); assert c.count("admin off") >= 1
c = re.sub(r"(?m)^(\s*)admin off\s*$", r"\1admin off\n\1acme_ca https://pebble:14000/dir\n\1acme_ca_root /ca.pem\n\1renew_interval 5s", c, count=1); (W / "Caddyfile").write_text(c, encoding="utf-8")
image = re.search(r"caddy:2[^ ]*@sha256:[0-9a-f]*", (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")).group(0)
r = sh("docker", "run", "-d", "--name", "edge", "--add-host", "pebble:host-gateway", "-e", "SITE_DOMAIN=lab.test", "-e", "SUPPORT_EMAIL=a@lab.test", "-v", f"{W}/Caddyfile:/etc/caddy/Caddyfile:ro", "-v", f"{W}/ca.pem:/ca.pem:ro", image, check=False); assert r.returncode == 0, r.stderr
EDGE = sh("docker", "inspect", "-f", "{{.NetworkSettings.Networks.bridge.IPAddress}}", "edge").stdout.strip()   # 러너의 443 은 다른 프로그램이 쓰고 있을 때가 있어 컨테이너 주소로 본다
sh("bash", "-c", f"echo '{EDGE} {HOST} ai.lab.test admin.lab.test lab.test' | sudo tee -a /etc/hosts")
def look():
    """(남은 초, 일련번호 앞부분). 인증서를 못 받으면 None."""
    o = subprocess.run(f"echo | timeout 5 openssl s_client -connect {EDGE}:443 -servername {HOST} 2>/dev/null | openssl x509 -noout -enddate -serial", shell=True, text=True, capture_output=True).stdout
    m = re.search(r"notAfter=(.*)\n.*serial=(\w+)", o)
    return ((datetime.strptime(m.group(1).strip(), "%b %d %H:%M:%S %Y GMT").replace(tzinfo=timezone.utc) - datetime.now(timezone.utc)).total_seconds(), m.group(2)[-6:]) if m else None
t0 = time.time(); say = lambda *a: print(f"{time.time() - t0:4.0f}초 ", *a, flush=True)
while not (v := look()): time.sleep(1); assert time.time() - t0 < 150, sh("docker", "logs", "--tail", "20", "edge").stderr
say("첫 인증서", v); last = v[1]; expired = False; rule = ["INPUT", "-i", "docker0", "-p", "tcp", "--dport", "14000", "-j", "REJECT"]
def watch(until, stop_on_new=False):
    global last, expired
    while time.time() - t0 < until:
        v = look()
        if v:
            if v[1] != last: say("새 인증서", v); last = v[1]; expired = False; 
            if v[0] < 0 and not expired: say("만료된 인증서를 계속 내보낸다"); expired = True
            if stop_on_new and v[1] != first: return time.time()
        time.sleep(2)
if MODE == "control": watch(660)
else:
    watch(60); [sh("sudo", x, "-I", *rule) for x in ("iptables",)]; say("인증 기관 막음"); watch(400)
    first = last; [sh("sudo", x, "-D", *rule) for x in ("iptables",)]; t = time.time(); say("인증 기관 풀림")
    if MODE == "restart": sh("docker", "restart", "edge"); say("Caddy 다시 띄움")
    done = watch(time.time() - t0 + 900, True); say(f"복구까지 {done - t:.0f}초" if done else "15분 안에 복구되지 않음")
logs = [json.loads(l) for l in sh("docker", "logs", "edge").stderr.splitlines() if l.startswith("{")]
print("\n갱신과 관련된 Caddy 로그(종류별 처음 것):"); seen = {}
for l in logs:
    if l.get("logger", "").startswith("tls") and l["level"] in ("error", "warn") or "will retry" in l["msg"] or "renew" in l["msg"]:
        k = (l["level"], l["msg"]); seen.setdefault(k, []).append(l)
for (lv, m), ls in seen.items(): print(f"  {len(ls)}번 [{lv}] {m} | {str(ls[0].get('error', ''))[:140]} | 다음 시도 {[round(x['retrying_in']) for x in ls if 'retrying_in' in x][:12]}")
if MODE == "control":
    sp = importlib.util.spec_from_file_location("x", ROOT / ".github/scripts/expiry_check.py"); x = importlib.util.module_from_spec(sp); sp.loader.exec_module(x)
    os.environ["SSL_CERT_FILE"] = str(W / "root.pem")  # 루트는 15000 에서 받는다
    (W / "root.pem").write_bytes(urllib.request.urlopen("https://localhost:15000/roots/0", context=ssl._create_unverified_context()).read())
    print("\nexpiry_check.cert_expiry 가 읽은 만료일:", x.cert_expiry(HOST))
    row = [dict(zip(x.HEADER, ["HTTPS 인증서", "자동", "-", "-", "-", "-"]))]; today = date.today()
    for left in (30, 15, 14, 3, 0): print(f"  {left}일 남음 →", [(d[0], f'{d[3]}일 단계') for d in x.check(row, today, "lab.test", lambda h: today + timedelta(days=left))[0]] or "알리지 않음")
    def bad(h): raise ssl.SSLCertVerificationError("expired")
    print("  이미 만료 →", x.check(row, today, "lab.test", bad)[1])
