#!/usr/bin/env python3
"""docker-compose.prod.yml 이 «필수 값만 채우면 올라오는 모양» 인지, 그리고 운영에서 지켜야 하는 경계가 그대로인지 점검한다.

`docker compose config` 로 파일을 해석만 한다 — 이미지를 받거나 컨테이너를 띄우지 않는다(도커 데몬이 필요 없다).
운영 compose 는 «상시 EC2 가 없어 돌려 본 적이 없다» 고 파일 머리말이 적고 있다. 그래서 조용히 깨져도 아무도 모른다.

점검하는 것:
  1. 필수 변수(`${X:?…}`) 전부에 값을 주면 해석된다.
  2. 필수 변수를 **하나씩 빼면 그 변수 이름을 말하며 실패한다** — 「필수」 가드가 그대로 살아 있는가. 가드가 사라지면
     운영에서 시크릿이 빈 값으로 뜬다(JWT_SECRET 폴백이 그 사고의 모양이다).
  3. 호스트에 게시되는 포트가 허용 목록과 정확히 같다. 3306(MySQL)·9090(관리 포트)·AI gRPC 가 열리면 실패한다.
     인터넷 쪽(0.0.0.0)은 edge(Caddy)의 80·443 뿐이고, 8080·8000 은 127.0.0.1 에만 게시돼야 한다(문서 38 C2).
  4. 백엔드의 AI_CHANNEL_POOL_SIZE 가 AI 의 AI_WORKER_COUNT 와 같은 값이다(#552 — 어긋나면 세션이 엉뚱한 워커로 간다).
  5. 백엔드·AI 에 메모리·CPU 상한이 실제로 걸린다.
  7. 관리자 웹(admin 프로파일)을 켜도 게시 포트가 루프백(127.0.0.1)에만 열린다 — TLS 없는 관리자 화면이 인터넷에 안 나가게.
  8. 백엔드가 파일을 쓰는 경로(BACKEND_WRITE_DIRS)가 모두 볼륨 안에 있다. 컨테이너 안에 쓰면 재배포 때 지워진다 —
     피드 사진이 실제로 그랬다(decisions/automation-and-data-pipeline-candidates.md §2-1).
  9. 남이 만든 이미지(mysql·nginx·caddy)는 정확한 버전 + 다이제스트로 고정돼 있다(§4-5) — 태그만 두면 배포의 pull 마다 최신이 뜬다.
  10. MySQL 버전이 운영 compose · dev compose · Testcontainers(MySqlContainerSupport) 에서 같다.
  11. 백엔드·MySQL 의 stop_grace_period 가 Spring 의 웹 종료 대기(기본 30초)보다 길다 — 짧으면 종료 도중 SIGKILL 된다.
  12. 모든 서비스가 리눅스 권한을 전부 빼고(cap_drop: ALL) ALLOWED_CAPS 에 적은 것만 되돌린다. no-new-privileges 와 읽기 전용 파일 시스템도 본다.
  13. 서비스가 붙은 네트워크가 ALLOWED_NETWORKS 와 같고, INTERNAL_NETWORKS 는 바깥으로 못 나간다(internal: true).
  16. deploy.sh 의 덮어쓰기 파일까지 합치면 릴리스 폴더 안의 파일을 마운트하는 서비스가 없다. 있으면 배포마다 경로가 바뀌어
      그 컨테이너가 다시 만들어진다(#1595, docs/postmortem).

허용 포트를 일부러 바꿀 때는 아래 ALLOWED_PUBLISHED 를 같이 고친다 — 그것이 이 점검의 목적이다(조용히 바뀌지 않게).

사용법:  python3 scripts/ci/check_prod_compose.py [compose 파일 경로]
종료 코드: 0 통과 · 1 실패
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

COMPOSE = sys.argv[1] if len(sys.argv) > 1 else "docker-compose.prod.yml"

# 호스트에 게시돼도 되는 (서비스, 호스트 포트, 공개 여부). 이 밖의 게시는 사고다.
# 공개(True) = 모든 인터페이스. 루프백(False) = 127.0.0.1 — 호스트 안 헬스 체크용.
# 8080 을 다시 공개하면 백엔드의 FORWARD_HEADERS_STRATEGY=framework 가 위조 가능한 XFF 를 믿게 된다.
ALLOWED_PUBLISHED = {
    ("edge", 80, True),
    ("edge", 443, True),
    ("shadowfit-backend", 8080, False),
    ("ai-nginx", 8000, False),
}
# 어떤 서비스에서도 게시되면 안 되는 포트와 그 이유 — 위 허용 목록과 별개로 이유를 말해 주려고 둔다.
NEVER_PUBLISHED = {
    3306: "MySQL — 인터넷에 열면 그 자체로 사고다(compose 머리말 2번)",
    9090: "관리(actuator) 포트 — 지표가 안 새는 근거가 «포트 경계» 다(application.yml 의 whitelist 주석)",
    8585: "AI gRPC — Spring 만 같은 네트워크에서 부른다",
    8586: "AI gRPC", 8587: "AI gRPC",
    8001: "AI 워커 HTTP — nginx 가 세션별로 라우팅한다", 8002: "AI 워커 HTTP",
}

# 값이 비어 있으면 운영에서 사고가 되는 변수들 — **반드시 필수(`:?`)여야 한다.** 필수 목록을 파일에서 뽑기만 하면 가드를 지운 변경이
# 목록에서도 같이 사라져 통과해 버린다(`${JWT_SECRET:-폴백}` 으로 바꾸면 «필수 변수» 가 하나 줄 뿐이다). 그래서 고정 목록으로 따로 본다.
# 새 시크릿을 추가하면 여기에도 넣을 것.
MUST_BE_REQUIRED = [
    "MYSQL_ROOT_PASSWORD", "MYSQL_PASSWORD", "DB_PASSWORD",  # DB 자격 증명
    "JWT_SECRET",                                             # 비면(또는 폴백이면) 토큰을 누구나 위조한다
    "HEALTH_DATA_KEY",                                        # 폴백이면 저장소에 공개된 키로 암호화한 것이 된다
    "INTERNAL_API_TOKEN",                                     # Spring↔AI 내부 토큰 (앱 번들 토큰은 B-4 로 없앴다)
    "BACKEND_MEM_LIMIT", "BACKEND_CPU_LIMIT", "AI_MEM_LIMIT", # 상한 없이 뜨면 호스트가 스래싱한다(#570·#214)
    "FEED_PHOTO_HOST_DIR",                                    # 기본값(상대 경로)이면 릴리스 폴더가 바뀔 때마다 사진이 빈 폴더로 간다(§2-1)
]

# 선택값(`:-` 기본 비어 있음)이라 필수 점검에는 안 걸리지만 **백엔드 환경에 전달은 돼야 하는** 변수. 전달이 빠지면 .env 에 값을 넣어도
# 컨테이너가 못 받아 «조용히 꺼진» 상태가 된다(GEMINI_API_KEY 가 실제로 그랬다 — 주간 리포트가 운영에서 항상 템플릿).
MUST_REACH_BACKEND = ["GEMINI_API_KEY", "JWT_EXPIRATION_TIME", "JWT_REFRESH_EXPIRATION_TIME",
                      "JWT_SECONDARY_SECRET", "JWT_SECONDARY_SECRET_UNTIL", "FEED_PHOTO_S3_BUCKET"]

# 백엔드가 파일을 쓰는 경로(application.yml 의 *.dir 이 읽는 환경 변수)와 그 내용. 이 경로가 볼륨 밖이면 컨테이너를 다시 만들 때
# (= 매 배포) 파일이 지워진다. application.yml 에 파일을 쓰는 경로를 새로 만들면 여기에도 넣을 것.
BACKEND_WRITE_DIRS = {
    "FEED_PHOTO_DIR": "모임 피드 사진",
    "REFERENCE_VIDEO_DIR": "관리자가 올린 기준 영상",
}

# 서비스마다 되돌려도 되는 리눅스 권한. 모두 뺀 상태에서 뜨지 않는 것을 보고 더했다(docs/19-deployment.md §6.1).
# 여기에 없는 서비스는 권한 0개여야 한다. 늘리려면 왜 필요한지 확인하고 여기도 같이 고친다.
ALLOWED_CAPS = {
    "mysql": {"CHOWN", "DAC_OVERRIDE", "SETGID", "SETUID"},
    "ai-nginx": {"CHOWN", "SETGID", "SETUID"},
}
# 파일 시스템을 읽기 전용으로 못 거는 서비스. 이유는 docker-compose.prod.yml 의 각 서비스 주석.
WRITABLE_ROOTFS = {"mysql"}

# 서비스가 붙는 네트워크. 외부 요청을 받는 쪽(edge·ai-nginx·admin-web)이 internal-db 에 붙으면 나눈 의미가 없다(docs/19-deployment.md §6.2).
# aws-api 는 백엔드만 — 붙은 컨테이너는 호스트의 AWS 역할로 운영 비밀값을 읽을 수 있다(infra/host/firewall/imds-guard.sh).
_BACKEND_NETWORKS = {"front", "internal-ai", "internal-db", "aws-api"}
ALLOWED_NETWORKS = {
    "edge": {"front"},
    "admin-web": {"front"},
    "ai-nginx": {"front", "internal-ai"},
    "shadowfit-ai": {"internal-ai"},
    "shadowfit-backend": _BACKEND_NETWORKS,
    "shadowfit-backend-surge": _BACKEND_NETWORKS,
    "mysql": {"internal-db"},
}
DEPLOY_SCRIPT = "infra/host/deploy.sh"
USER_DATA = "infra/terraform/user_data.sh.tftpl"   # 서버의 host.env 를 만든다
HEAP_DUMP_CLEANUP = "infra/host/tmpfiles/shadowfit-heapdump.conf"
INTERNAL_NETWORKS = {"internal-ai", "internal-db"}

failures = []


def fail(msg):
    failures.append(msg)
    print(f"  ✗ {msg}")


def ok(msg):
    print(f"  ✓ {msg}")


# application.yml 이 spring.lifecycle.timeout-per-shutdown-phase 를 안 정해 Spring Boot 기본값이 쓰인다. 거기서 정하면 같이 고친다.
SPRING_SHUTDOWN_SECONDS = 30


def duration_seconds(text):
    """compose 의 기간 표기(1m0s, 60s)를 초로. 없으면 0."""
    units = {"h": 3600, "m": 60, "s": 1}
    return sum(int(n) * units[u] for n, u in re.findall(r"(\d+)([hms])", text or ""))


def required_vars(text):
    """`${NAME:?…}` 로 선언된 필수 변수 이름들(중복 제거, 등장 순서 유지)."""
    seen, out = set(), []
    for m in re.finditer(r"\$\{([A-Z][A-Z0-9_]*):\?", text):
        if m.group(1) not in seen:
            seen.add(m.group(1))
            out.append(m.group(1))
    return out


def dummy(name):
    # 숫자·단위 형식이 필요한 자리는 그 형식으로 준다. 나머지는 아무 문자열이면 된다(해석만 하므로).
    if name.endswith("_CPU_LIMIT"):
        return "2"
    if name.endswith("_MEM_LIMIT"):
        return "2g"
    if name.endswith("_DIR"):
        # 볼륨 원본 자리 — 경로 모양이 아니면 compose 가 «이름 있는 볼륨» 으로 읽고 정의가 없다며 실패한다.
        return f"/tmp/dummy-{name.lower()}"
    return f"dummy-{name.lower()}"


REFERENCED = set()


def run_config(env_extra, empty_env_file, *files):
    """docker compose config 를 호스트 환경·.env 에 영향받지 않게 돌린다. (returncode, stdout, stderr)"""
    # 호스트 환경은 그대로 두되(도커 플러그인·설정 경로가 거기 있다) compose 파일이 참조하는 변수만 지운다 —
    # 개발자 PC·러너에 우연히 설정된 값 때문에 «필수 가드» 가 통과로 보이는 것을 막는다.
    env = {k: v for k, v in os.environ.items() if k not in REFERENCED}
    env.update(env_extra)
    # --env-file 로 빈 파일을 주면 프로젝트 디렉터리의 .env 를 읽지 않는다.
    cmd = ["docker", "compose", "--env-file", empty_env_file, *(files or ("-f", COMPOSE)), "config", "--format", "json"]
    p = subprocess.run(cmd, env=env, capture_output=True, text=True)
    return p.returncode, p.stdout, p.stderr


def main():
    with open(COMPOSE, encoding="utf-8") as f:
        text = f.read()
    req = required_vars(text)
    REFERENCED.update(re.findall(r"\$\{([A-Z][A-Z0-9_]*)", text))
    print(f"{COMPOSE}: 필수 변수 {len(req)}개 — {', '.join(req)}")
    if not req:
        fail("필수 변수(`${X:?…}`)가 하나도 없다 — 시크릿 가드가 사라졌거나 파일 형식이 바뀌었다")
        return

    print("\n0. 반드시 필수여야 하는 변수가 아직 필수다")
    for name in MUST_BE_REQUIRED:
        if name not in req:
            fail(f"{name} 가 더 이상 필수(`${{{name}:?…}}`)가 아니다 — 폴백이나 빈 값으로 운영에 뜰 수 있다")
    if all(n in req for n in MUST_BE_REQUIRED):
        ok(f"{len(MUST_BE_REQUIRED)}개 모두 필수")

    with tempfile.NamedTemporaryFile("w", suffix=".env", delete=False) as tf:
        empty_env = tf.name
    try:
        full = {n: dummy(n) for n in req}

        print("\n1. 필수 변수를 모두 주면 해석된다")
        rc, out, err = run_config(full, empty_env)
        if rc != 0:
            fail(f"해석에 실패했다(종료 코드 {rc}):\n{err.strip()[:600]}")
            return
        ok("해석 성공")
        cfg = json.loads(out)

        print("\n2. 필수 변수를 하나씩 빼면 그 이름을 말하며 실패한다")
        for name in req:
            rc, _, err = run_config({k: v for k, v in full.items() if k != name}, empty_env)
            if rc == 0:
                fail(f"{name} 없이도 해석된다 — 필수 가드가 사라졌다(운영에서 빈 값으로 뜬다)")
            elif name not in err:
                fail(f"{name} 없이 실패했지만 메시지에 변수 이름이 없다(원인이 가려진다): {err.strip()[:200]}")
            else:
                ok(f"{name} 없으면 거절")

        print("\n3. 호스트에 게시되는 포트")
        published = set()
        for svc, body in cfg.get("services", {}).items():
            for p in body.get("ports", []) or []:
                pub = p.get("published")
                if pub is not None and str(pub) != "":
                    host_ip = p.get("host_ip") or ""
                    published.add((svc, int(pub), host_ip not in ("127.0.0.1", "::1")))
        for svc, port, _ in sorted(published):
            if port in NEVER_PUBLISHED:
                fail(f"{svc} 가 {port} 을 호스트에 게시한다 — {NEVER_PUBLISHED[port]}")
        extra = published - ALLOWED_PUBLISHED
        missing = ALLOWED_PUBLISHED - published
        if extra:
            fail(f"허용 목록에 없는 게시 포트: {sorted(extra)} — 의도한 것이면 ALLOWED_PUBLISHED 를 같이 고칠 것")
        if missing:
            fail(f"있어야 할 게시 포트가 없다: {sorted(missing)} — 앱이 서버에 못 붙는다")
        if not extra and not missing and not any(p in NEVER_PUBLISHED for _, p, _ in published):
            ok(f"게시 포트 = {sorted(published)}")

        print("\n4. AI 채널 풀 크기 = AI 워커 수")
        backend_env = cfg["services"]["shadowfit-backend"].get("environment", {})
        ai_env = cfg["services"]["shadowfit-ai"].get("environment", {})
        pool, workers = backend_env.get("AI_CHANNEL_POOL_SIZE"), ai_env.get("AI_WORKER_COUNT")
        if pool is None or workers is None:
            fail(f"AI_CHANNEL_POOL_SIZE({pool}) 또는 AI_WORKER_COUNT({workers}) 가 해석 결과에 없다")
        elif str(pool) != str(workers):
            fail(f"어긋났다: 백엔드 AI_CHANNEL_POOL_SIZE={pool} · AI AI_WORKER_COUNT={workers}")
        else:
            ok(f"둘 다 {pool}")
        # 기본값이 아닌 값으로도 같이 움직이는가 — 한쪽만 하드코딩되면 기본값에서는 우연히 같아 보인다.
        rc, out2, _ = run_config({**full, "AI_WORKER_COUNT": "5"}, empty_env)
        if rc == 0:
            c2 = json.loads(out2)["services"]
            p5 = c2["shadowfit-backend"]["environment"].get("AI_CHANNEL_POOL_SIZE")
            w5 = c2["shadowfit-ai"]["environment"].get("AI_WORKER_COUNT")
            if str(p5) == "5" and str(w5) == "5":
                ok("AI_WORKER_COUNT=5 로 바꾸면 둘 다 5 로 따라온다")
            else:
                fail(f"AI_WORKER_COUNT=5 인데 백엔드 {p5} · AI {w5} — 한쪽이 값에 묶여 있다")
        else:
            fail("AI_WORKER_COUNT=5 로 해석하지 못했다")

        print("\n5. 메모리·CPU 상한")
        for svc in ("shadowfit-backend", "shadowfit-ai"):
            body = cfg["services"][svc]
            mem = body.get("mem_limit")
            cpus = body.get("cpus")
            if not mem or str(mem) in ("0", ""):
                fail(f"{svc} 의 mem_limit 이 걸리지 않는다(={mem})")
            elif svc == "shadowfit-backend" and not cpus:
                fail(f"{svc} 의 cpus 가 걸리지 않는다(={cpus})")
            else:
                ok(f"{svc}: mem_limit={mem}" + (f" cpus={cpus}" if cpus else ""))

        print("\n11. 종료 유예 시간")
        for svc in ("mysql", "shadowfit-backend"):
            grace = cfg["services"][svc].get("stop_grace_period")
            secs = duration_seconds(grace)
            if secs > SPRING_SHUTDOWN_SECONDS:
                ok(f"{svc}: stop_grace_period={grace}")
            else:
                fail(f"{svc} 의 stop_grace_period 가 {grace or '없음(기본 10초)'} — {SPRING_SHUTDOWN_SECONDS}초보다 길어야 한다")

        print("\n6. 선택 값이 백엔드 환경에 전달된다")
        for name in MUST_REACH_BACKEND:
            if name in backend_env:
                ok(f"{name} 전달")
            else:
                fail(f"{name} 가 shadowfit-backend 의 environment 에 없다 — .env 에 넣어도 컨테이너가 받지 못해 조용히 꺼진다")
        print("\n7. 관리자 웹(admin 프로파일)은 루프백에만 열린다")
        rc, out3, err3 = run_config({**full, "COMPOSE_PROFILES": "admin"}, empty_env)
        if rc != 0:
            fail(f"admin 프로파일로 해석하지 못했다: {err3.strip()[:300]}")
        else:
            admin = json.loads(out3)["services"].get("admin-web")
            if admin is None:
                fail("admin 프로파일을 켰는데 admin-web 서비스가 없다")
            else:
                ports = admin.get("ports", []) or []
                bad = [p for p in ports if str(p.get("host_ip", "")) not in ("127.0.0.1",)]
                if not ports:
                    fail("admin-web 이 아무 포트도 게시하지 않는다 — 앞단 프록시가 붙을 곳이 없다")
                elif bad:
                    fail(f"admin-web 이 루프백 밖으로 열린다: {bad} — TLS 가 없는 관리자 화면이 인터넷에 노출된다")
                else:
                    ok(f"admin-web 게시 = {[(p.get('host_ip'), p.get('published')) for p in ports]}")
                if not admin.get("mem_limit"):
                    fail("admin-web 의 mem_limit 이 걸리지 않는다")

        print("\n8. 백엔드가 파일을 쓰는 경로는 모두 볼륨 안이다")
        backend = cfg["services"]["shadowfit-backend"]
        targets = [str(v.get("target", "")).rstrip("/") for v in backend.get("volumes", []) or []]
        for name, what in BACKEND_WRITE_DIRS.items():
            path = str(backend_env.get(name) or "").rstrip("/")
            if not path:
                fail(f"{name}({what}) 가 shadowfit-backend 환경에 없다 — 기본값(./data/…, 컨테이너 안)에 써서 재배포 때 지워진다")
            elif not path.startswith("/"):
                fail(f"{name}={path} 가 상대 경로다 — 컨테이너 작업 폴더 안이라 볼륨으로 덮을 수 없다")
            elif not any(path == t or path.startswith(t + "/") for t in targets if t):
                fail(f"{name}={path}({what}) 가 어떤 볼륨에도 들어 있지 않다 — 재배포 때 지워진다. 볼륨 대상: {targets}")
            else:
                ok(f"{name}={path} 는 볼륨 안")
        check_hardening(full, empty_env)
        check_networks(full, empty_env)
        check_release_mounts(full, empty_env)
        check_db_accounts(full, empty_env)
        check_heap_dump(cfg)
        check_pinned_images()
        check_mysql_version_matches()
    finally:
        os.unlink(empty_env)


def check_db_accounts(full, empty_env):
    """14. 앱과 Flyway 의 DB 계정(docs/19-deployment.md §6.3). 뒤바뀌면 앱이 표를 지울 수 있는 계정으로 붙는데 겉으로는 멀쩡하다."""
    print("\n14. 앱은 DB_USERNAME, Flyway 는 MYSQL_USER 로 붙는다")
    env = {**full, "MYSQL_USER": "owner", "MYSQL_PASSWORD": "owner-pw", "DB_USERNAME": "app", "DB_PASSWORD": "app-pw", "COMPOSE_PROFILES": "surge"}
    rc, out, err = run_config(env, empty_env)
    if rc != 0:
        fail(f"해석하지 못했다: {err.strip()[:300]}")
        return
    want = {"DB_USERNAME": "app", "DB_PASSWORD": "app-pw", "FLYWAY_USERNAME": "owner", "FLYWAY_PASSWORD": "owner-pw"}
    for svc in ("shadowfit-backend", "shadowfit-backend-surge"):
        got = json.loads(out)["services"][svc].get("environment") or {}
        wrong = [k for k, v in want.items() if got.get(k) != v]
        fail(f"{svc}: 잘못 이어진 값 {wrong}") if wrong else ok(svc)


def check_heap_dump(cfg):
    """15. 힙 덤프가 볼륨에 남고, 호스트의 삭제 규칙이 그 볼륨을 가리킨다. 어긋나면 회원 정보가 든 파일이 조용히 계속 남는다."""
    print("\n15. 힙 덤프는 볼륨에 남고 삭제 규칙이 있다")
    backend = cfg["services"]["shadowfit-backend"]
    found = re.search(r"-XX:HeapDumpPath=(\S+)", (backend.get("environment") or {}).get("JAVA_OPTS") or "")
    if not found:
        fail("JAVA_OPTS 에 -XX:HeapDumpPath 가 없다 — 메모리가 모자라 죽었을 때 원인을 볼 파일이 남지 않는다")
        return
    folder = os.path.dirname(found.group(1))
    volume = next((v.get("source") for v in backend.get("volumes") or [] if v.get("target") == folder and v.get("type") == "volume"), None)
    if not volume:
        fail(f"{folder} 가 이름 있는 볼륨이 아니다 — 덤프가 컨테이너와 함께 사라지거나 써지지 않는다")
        return
    with open(HEAP_DUMP_CLEANUP, encoding="utf-8") as f:
        rules = [line for line in f if line.startswith("e ")]
    if any(f"_{volume}/_data" in line for line in rules):
        ok(f"{folder} = 볼륨 {volume}, 삭제 규칙 있음")
    else:
        fail(f"{HEAP_DUMP_CLEANUP} 에 볼륨 {volume} 의 규칙이 없다 — 회원 정보가 든 덤프가 지워지지 않는다")


def cap_names(values):
    """권한 이름을 한 모양으로(cap_chown → CHOWN)."""
    return {str(v).upper().removeprefix("CAP_") for v in values or []}


def check_hardening(full, empty_env):
    """12. 컨테이너 권한. 프로파일 뒤에 있는 서비스(admin-web·여벌 백엔드)까지 켜고 본다."""
    print("\n12. 컨테이너 권한은 꼭 필요한 것만")
    rc, out, err = run_config({**full, "COMPOSE_PROFILES": "admin,surge"}, empty_env)
    if rc != 0:
        fail(f"프로파일을 모두 켜고 해석하지 못했다: {err.strip()[:300]}")
        return
    for svc, body in sorted(json.loads(out)["services"].items()):
        problems = []
        if "ALL" not in cap_names(body.get("cap_drop")):
            problems.append("cap_drop: [ALL] 이 없다")
        extra = cap_names(body.get("cap_add")) - ALLOWED_CAPS.get(svc, set())
        if extra:
            problems.append(f"허용하지 않은 권한을 더한다: {sorted(extra)}")
        if body.get("privileged"):
            problems.append("privileged 다")
        # 도커는 «no-new-privileges» 와 «:true» 를 같게 본다.
        if not {"no-new-privileges", "no-new-privileges:true"} & set(body.get("security_opt") or []):
            problems.append("no-new-privileges 가 없다")
        if not body.get("read_only") and svc not in WRITABLE_ROOTFS:
            problems.append("read_only 가 아니다")
        if svc.startswith("shadowfit-backend") and not any(
                str(t).startswith("/tmp:") and "exec" in str(t).split(":", 1)[1].split(",") for t in body.get("tmpfs") or []):
            problems.append("/tmp 에 exec 가 없다 — gRPC 네이티브 라이브러리를 못 부르는데 헬스 체크는 통과한다")
        for p in problems:
            fail(f"{svc}: {p}")
        if not problems:
            ok(f"{svc}: 더한 권한 {sorted(cap_names(body.get('cap_add'))) or '없음'}" + ("" if body.get("read_only") else " · 쓰기 가능(예외)"))


def check_networks(full, empty_env):
    """13. 네트워크 분리. 프로파일 뒤에 있는 서비스까지 켜고 본다."""
    print("\n13. 서비스마다 정해진 네트워크에만 붙는다")
    rc, out, err = run_config({**full, "COMPOSE_PROFILES": "admin,surge"}, empty_env)
    if rc != 0:
        fail(f"프로파일을 모두 켜고 해석하지 못했다: {err.strip()[:300]}")
        return
    cfg = json.loads(out)
    for svc, body in sorted(cfg["services"].items()):
        nets = body.get("networks") or {}
        want = ALLOWED_NETWORKS.get(svc)
        if body.get("network_mode"):
            fail(f"{svc}: network_mode={body['network_mode']} — 네트워크 분리를 벗어난다")
        elif want is None:
            fail(f"{svc}: ALLOWED_NETWORKS 에 없다 — 어디에 붙어야 하는지 정하고 적을 것(지금 {sorted(nets)})")
        elif set(nets) != want:
            fail(f"{svc}: 네트워크 {sorted(nets)} — {sorted(want)} 이어야 한다")
        else:
            ok(f"{svc}: {', '.join(sorted(nets))}")
    for name in sorted(INTERNAL_NETWORKS):
        if (cfg.get("networks", {}).get(name) or {}).get("internal"):
            ok(f"{name} 는 바깥으로 못 나간다")
        else:
            fail(f"{name} 에 internal: true 가 없다 — AI·MySQL 이 인터넷으로 나갈 수 있다")
    # 여벌은 모든 네트워크에서 본체와 같은 이름으로 불려야 한다. 하나라도 빠지면 교체 중 그쪽 연결이 끊긴다.
    surge = (cfg["services"].get("shadowfit-backend-surge") or {}).get("networks") or {}
    missing = [n for n in sorted(_BACKEND_NETWORKS) if "shadowfit-backend" not in ((surge.get(n) or {}).get("aliases") or [])]
    if missing:
        fail(f"shadowfit-backend-surge: {missing} 에 shadowfit-backend 별칭이 없다")
    else:
        ok("여벌 백엔드가 모든 네트워크에서 shadowfit-backend 로 불린다")


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def deploy_override(release, out_dir):
    """deploy.sh 의 write_override 를 그대로 돌려 덮어쓰기 파일을 만든다. 손으로 베끼면 deploy.sh 와 어긋난다."""
    script = read(DEPLOY_SCRIPT)
    func = re.search(r"^write_override\(\) \{\n.*?^\}\n", script, re.M | re.S)
    # pin_conf 를 거친 변수만 고정 경로를 받는다. 거치지 않은 변수는 비어서 아래 해석이 실패한다.
    pinned = re.findall(r'^(\w+)="\$\(pin_conf ', script, re.M)
    if not func or not pinned:
        return None
    env = {**os.environ, "ROOT": out_dir, "REL": release, "IMAGE_REPO": "example",
           **{name: f"/opt/shadowfit/conf/{name}" for name in pinned}}
    subprocess.run([shutil.which("bash") or "bash", "-c", func.group(0) + "write_override b a w"], env=env, check=True)
    return os.path.join(out_dir, "override.yml")


def check_release_mounts(full, empty_env):
    """16. 릴리스 폴더(배포마다 새로 생긴다) 안의 파일을 마운트하는 서비스가 없다."""
    print("\n16. 배포마다 바뀌는 릴리스 폴더를 마운트하지 않는다")
    # 서버는 host.env 로 받는 폴더 경로. 안 주면 compose 의 상대 경로 기본값이 잡힌다.
    host_dirs = dict(re.findall(r"^([A-Z_]+_DIR)=(/\S+)$", read(USER_DATA), re.M))
    with tempfile.TemporaryDirectory() as tmp:
        release = os.path.join(os.path.realpath(tmp), "release")
        os.mkdir(release)
        override = deploy_override(release.replace(os.sep, "/"), tmp.replace(os.sep, "/"))
        if not override:
            fail(f"{DEPLOY_SCRIPT} 에서 write_override 나 pin_conf 를 못 찾았다 — 이 점검을 같이 고칠 것")
            return
        rc, out, err = run_config({**full, **host_dirs, "COMPOSE_PROFILES": "admin,surge"}, empty_env,
                                  "--project-directory", release, "-f", COMPOSE, "-f", override)
    if rc != 0:
        fail(f"덮어쓰기 파일과 합쳐 해석하지 못했다: {err.strip()[:300]}")
        return
    cfg = json.loads(out)
    # configs·secrets 의 file 도 바인드 마운트로 들어간다.
    mounts = [(svc, v["source"], v.get("target")) for svc, body in cfg["services"].items()
              for v in body.get("volumes") or [] if v.get("type") == "bind"]
    mounts += [(f"{kind}.{name}", c["file"], "-") for kind in ("configs", "secrets")
               for name, c in (cfg.get(kind) or {}).items() if c.get("file")]
    inside = [(svc, os.path.relpath(src, release), target) for svc, src, target in mounts
              if os.path.normcase(os.path.normpath(src)).startswith(os.path.normcase(release))]
    for svc, src, target in inside:
        fail(f"{svc}: ./{src.replace(os.sep, '/')} → {target} — 배포마다 컨테이너가 다시 만들어진다. "
             f"{DEPLOY_SCRIPT} 에서 pin_conf 를 거치고 write_override 에 넣을 것")
    if not mounts:
        fail("바인드 마운트를 하나도 못 읽었다 — compose 출력 모양이 바뀌었는지 볼 것")
    elif not inside:
        ok(f"바인드 마운트 {len(mounts)}개 모두 릴리스 폴더 밖")


# 우리가 만든 이미지(CI 가 굽는 것)는 IMAGE_TAG 로 커밋에 묶이므로 9번 대상이 아니다.
OWN_IMAGE = re.compile(r"\$\{|ghcr\.io/shadowfit/")
# 이름:X.Y.Z[-접미사]@sha256:64자리 — 정확한 버전과 다이제스트를 둘 다 적는다(Dependabot 이 둘을 같이 올린다).
PINNED = re.compile(r"^[\w./-]+:\d+\.\d+\.\d+(?:-[\w.]+)?@sha256:[0-9a-f]{64}$")
MYSQL_IMAGE_LINE = re.compile(r"^\s*image:\s*mysql:(\d+\.\d+\.\d+)@", re.M)
MYSQL_TESTCONTAINERS = "backend/src/test/java/com/shadowfit/support/MySqlContainerSupport.java"


def image_lines(path):
    with open(path, encoding="utf-8") as f:
        for no, line in enumerate(f, 1):
            m = re.match(r"^\s*image:\s*(\S+)", line)
            if m:
                yield no, m.group(1)


def check_pinned_images():
    """9. 남이 만든 이미지(mysql·nginx·caddy)는 정확한 버전 + 다이제스트로 고정돼 있다(§4-5).
    태그(8.0)만 두면 deploy.sh 의 `pull` 마다 그 시점의 최신이 떠서, 언제 무엇이 바뀌었는지 기록이 남지 않는다."""
    print("\n9. 외부 이미지는 정확한 버전 + 다이제스트로 고정")
    for no, image in image_lines(COMPOSE):
        if OWN_IMAGE.search(image):
            continue
        if PINNED.match(image):
            ok(f"{COMPOSE}:{no} {image.split('@')[0]}")
        else:
            fail(f"{COMPOSE}:{no} {image} — `이름:X.Y.Z@sha256:…` 로 고정할 것. 올리는 것은 Dependabot(docker-compose) PR 로")


def check_mysql_version_matches():
    """10. MySQL 버전이 운영 compose · dev compose · Testcontainers 에서 같다. 다르면 «테스트는 통과했는데 운영에서만 다르게 도는»
    일이 생긴다. Dependabot 은 compose 만 올리고 자바 문자열은 못 올리므로, 버전 PR 에서 어긋남이 바로 드러나게 한다."""
    print("\n10. MySQL 버전이 운영 · dev · Testcontainers 에서 같다")
    found = {}
    for path in (COMPOSE, "docker-compose.yml"):
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                m = MYSQL_IMAGE_LINE.search(f.read())
            found[path] = m.group(1) if m else None
    if os.path.exists(MYSQL_TESTCONTAINERS):
        with open(MYSQL_TESTCONTAINERS, encoding="utf-8") as f:
            m = re.search(r'MYSQL_IMAGE\s*=\s*"mysql:(\d+\.\d+\.\d+)"', f.read())
        found[MYSQL_TESTCONTAINERS] = m.group(1) if m else None
    missing = [p for p, v in found.items() if v is None]
    if missing:
        fail(f"MySQL 정확한 버전을 못 찾았다: {missing}")
    elif len(set(found.values())) != 1:
        fail(f"MySQL 버전이 다르다: {found} — 셋을 같은 PR 에서 같이 올릴 것")
    else:
        ok(f"mysql {next(iter(found.values()))} ({len(found)}곳)")


if __name__ == "__main__":
    main()
    print()
    if failures:
        print(f"실패 {len(failures)}건")
        sys.exit(1)
    print("통과")
