# 배포 가이드

`main`에 병합하면 GitHub Actions가 테스트, 이미지 빌드, 배포까지 진행합니다. 이 문서는 배포가 어떻게 이루어지는지와 문제가 생겼을 때 할 일을 설명합니다. AWS 자원을 처음 만드는 방법은 [`infra/README.md`](../infra/README.md)에 있습니다.

> 2026년 12월 23일 현재 운영 서버는 꺼 둔 상태입니다. AWS에 배포하고 롤백과 복구까지 확인했지만, 실제 사용자의 트래픽을 받은 적은 없습니다.

## 1. 구성

| 항목 | 내용 |
|---|---|
| 서버 | AWS EC2 1대에서 Docker Compose 실행 |
| 인프라 관리 | Terraform |
| 외부 접속 | nginx(edge)의 80, 443 포트만 공개. 인증서는 자동으로 발급하고 갱신 |
| 내부 포트 | 백엔드 8080, AI 8000, 관리자 웹 8090은 서버 안에서만 접속. MySQL과 gRPC 포트는 열지 않음 |
| 이미지 | GitHub Container Registry(GHCR) |
| 비밀번호와 토큰 | AWS SSM Parameter Store |
| 서버 접속 | SSH 대신 AWS SSM 사용 |
| DB 변경 | 백엔드가 시작될 때 Flyway가 적용 |
| 백업 | 매일 덤프, 5분마다 binlog를 S3로 전송 |

## 2. 배포 전 확인

### 2.1 환경 변수

운영 값은 SSM Parameter Store의 `/shadowfit/prod/` 아래에 저장합니다. 배포할 때 `deploy.sh`가 읽어 `.env`를 만듭니다. 전체 목록과 설명은 [`.env.example`](../.env.example)에 있습니다.

| 변수 | 용도 | 주의할 점 |
|---|---|---|
| `MYSQL_ROOT_PASSWORD` | MySQL 관리자 비밀번호 | |
| `MYSQL_USER` · `MYSQL_PASSWORD` | DB 스키마를 바꾸는 계정(Flyway) | |
| `DB_USERNAME` · `DB_PASSWORD` | 앱이 쓰는 DB 계정 | 위와 다른 계정으로 나눔(§6.3) |
| `JWT_SECRET` | 로그인 토큰 서명 | Base64 32바이트 이상. 환경마다 다른 값 |
| `HEALTH_DATA_KEY` | 키·몸무게 암호화 | Base64 32바이트(`openssl rand -base64 32`). **잃으면 암호화한 값을 되살릴 수 없으므로 SSM 밖에도 한 부 보관.** 지금은 값을 바꾸는 절차가 없음 |
| `INTERNAL_API_TOKEN` | 백엔드와 AI 서버 사이의 인증 | 두 서버에 같은 값 |
| `CORS_ALLOWED_ORIGINS` | 관리자 웹 주소 | `*`는 사용할 수 없음 |
| `SITE_DOMAIN` | 공개 도메인 | 도메인이 없으면 `sslip.io` 주소 사용 |
| `AI_MEM_LIMIT` · `BACKEND_MEM_LIMIT` · `BACKEND_CPU_LIMIT` | 컨테이너가 쓸 수 있는 자원 | 값이 없으면 시작하지 않음 |
| `AI_SPOOL_DIR` | AI 서버가 못 보낸 운동 결과를 남기는 폴더 | 넣지 않으면 기본 폴더 사용. 빈 값이면 보관하지 않음 |

메모리 한도를 반드시 넣게 한 이유는 한 서버에서 여러 컨테이너를 함께 실행하기 때문입니다. 한도가 없으면 AI 서버의 메모리가 늘었을 때 운영체제가 AI 서버 대신 MySQL을 종료할 수 있습니다.

`AI_MEM_LIMIT`은 Terraform 변수 `ai_mem_mib`(기본 1024MiB)로 정합니다. t3.medium에서 동시 60세션까지 AI 서버의 최댓값은 366MiB였습니다. c7i.xlarge 에서 126세션 부하 중에 1080p·1440p 영상을 추출했을 때의 최댓값은 611MiB 였습니다([`ai-load-budget.md` §9-2](decisions/ai-load-budget.md)). 추출이 성공하는 경로는 아직 재지 않았습니다.

이 값은 서버를 처음 만들 때만 들어갑니다. 이미 만든 서버는 `host.env`의 `AI_MEM_LIMIT`을 고치고 다시 배포해야 바뀝니다.

### 2.2 비밀번호와 토큰 교체

정기 교체 주기는 두지 않습니다. 유출이 의심되거나 맡은 사람이 바뀌면 SSM 값을 바꾸고 다시 배포합니다(2027-01-02 결정).

`JWT_SECRET`은 상황에 따라 바꾸는 방법이 다릅니다.

| 상황 | 방법 | 로그인 |
|---|---|---|
| 키가 유출됨 | `JWT_SECRET`만 새 값으로 바꾸고 배포. `JWT_SECONDARY_SECRET`이 있으면 삭제 | 모두 다시 로그인 |
| 정기 교체 | 아래 두 단계 | 유지 |

유출된 키는 보조 키로 두면 안 됩니다. 그 키로 만든 가짜 토큰도 함께 통과합니다.

#### 로그인을 유지하면서 `JWT_SECRET` 바꾸기

백엔드는 `JWT_SECRET`으로 토큰을 만들고, `JWT_SECONDARY_SECRET`으로 만든 토큰도 `JWT_SECONDARY_SECRET_UNTIL`까지 받습니다. 배포 중에는 옛 설정과 새 설정의 서버가 잠깐 함께 떠 있습니다. 그래서 새 키를 받을 수 있게 먼저 배포하고, 그다음에 새 키로 서명합니다. 피드 사진 주소의 서명도 같은 키를 쓰므로 함께 바뀝니다.

이 기능이 들어간 백엔드가 이미 배포돼 있어야 합니다. 아래 명령은 AWS CloudShell에서 실행합니다. 키 값은 화면에 나오지 않습니다. 창을 새로 열었다면 첫 묶음부터 다시 실행합니다.

```bash
P=/shadowfit/prod
put() { aws ssm put-parameter --overwrite --type SecureString --name "$P/$1" --value "$2" >/dev/null; }
get() { aws ssm get-parameter --with-decryption --name "$P/$1" --query Parameter.Value --output text; }
```

1. 새 키를 보조 키로 넣고 배포합니다. 서명은 아직 옛 키로 합니다.

   ```bash
   put JWT_SECONDARY_SECRET_UNTIL "$(date -u -d '+8 days' +%Y-%m-%dT%H:%M:%SZ)"
   put JWT_SECONDARY_SECRET "$(openssl rand -base64 48)"
   ```

2. 1단계 배포가 끝난 것을 확인한 뒤 두 키를 맞바꾸고 다시 배포합니다. 끝 시각도 이때부터 8일로 다시 잡습니다. refresh 토큰의 수명이 7일이어서 하루를 더했습니다. `JWT_REFRESH_EXPIRATION_TIME`을 늘렸다면 그보다 길게 잡습니다.

   ```bash
   OLD="$(get JWT_SECRET)"; NEW="$(get JWT_SECONDARY_SECRET)"
   if [ -n "$OLD" ] && [ -n "$NEW" ] && [ "$OLD" != "$NEW" ]; then
     put JWT_SECONDARY_SECRET_UNTIL "$(date -u -d '+8 days' +%Y-%m-%dT%H:%M:%SZ)"
     put JWT_SECONDARY_SECRET "$OLD"
     put JWT_SECRET "$NEW"
   fi
   unset OLD NEW
   ```

   세 값을 모두 바꾸기 전에는 배포하지 않습니다. 이 묶음은 한 번만 실행합니다. 두 번 실행하면 키가 원래대로 돌아갑니다.

3. 끝 시각이 지나면 백엔드가 옛 키를 스스로 거절합니다. 그 뒤에 두 값을 지웁니다. 다음 배포에서 설정이 정리됩니다.

   ```bash
   aws ssm delete-parameters --names "$P/JWT_SECONDARY_SECRET" "$P/JWT_SECONDARY_SECRET_UNTIL"
   ```

보조 키를 넣고 끝 시각을 빠뜨리거나 형식이 틀리면 백엔드가 시작되지 않습니다. 시작 로그의 `JWT 보조 키를 … 까지 함께 받는다`에서 끝 시각을 확인할 수 있습니다.

이 절차는 테스트로만 확인했습니다. 운영 서버에서 실제로 해 본 적은 없습니다.

### 2.3 DB 스키마 변경 — Flyway 가 맡는다

운영 DB에서 직접 `ALTER TABLE`을 실행하지 않습니다.

1. `backend/src/main/resources/db/migration/`에 다음 번호의 파일을 추가합니다.
2. JPA 엔티티를 함께 수정하고 테스트합니다.
3. 배포하면 백엔드가 시작되면서 적용합니다.

이미 적용한 파일은 수정하지 않습니다. 파일 내용이 달라지면 다음 배포에서 백엔드가 시작되지 않습니다. 되돌려야 한다면 새 파일을 추가합니다.

적용 결과는 다음 방법으로 확인합니다.

```bash
# 개발 환경
curl -s http://localhost:9090/actuator/flyway

# 운영 서버 안에서
docker exec shadowfit-backend wget -qO- http://localhost:9090/actuator/flyway

# DB에서 직접 확인
docker exec -it shadowfit-mysql mysql -u"$MYSQL_USER" -p shadowfit \
  -e "SELECT version, description, installed_on, success FROM flyway_schema_history ORDER BY installed_rank;"
```

`/actuator` 주소는 8080이 아니라 9090입니다. 운영에서는 9090을 서버 밖으로 열지 않습니다.

Flyway는 파일로 적용한 변경만 기록합니다. 누군가 DB를 직접 수정했는지는 알 수 없습니다.

## 3. 배포 절차

### 3.0 CD 파이프라인

```
main에 병합
   ↓
테스트                       backend-test.yml, ai-server-test.yml
   ↓
이미지 빌드 후 GHCR에 저장     cd-backend.yml, cd-ai-server.yml, cd-admin-web.yml
   ↓
서버에 배포                   deploy.yml → S3에 설정 업로드 → SSM으로 deploy.sh 실행
   ↓
확인                         /health, 가입부터 탈퇴까지 한 번 실행(약 15초)
   ↓
실패하면 이전 이미지로 복구
```

- 이미지는 `sha-<커밋>` 태그로 구분합니다. `latest`는 어떤 커밋인지 알 수 없어 배포에 쓰지 않습니다.
- 백엔드, AI 서버, 관리자 웹은 따로 빌드하고 바뀐 서비스만 교체합니다.
- 배포는 한 번에 하나씩 진행합니다.
- GitHub에 AWS 키를 저장하지 않습니다. `main` 브랜치에서 실행한 워크플로만 OIDC로 AWS 권한을 받습니다.
- 배포 결과는 Discord로 알립니다.
- 저장소 변수 `DEPLOY_ENABLED`가 `true`일 때만 배포합니다.

### 3.1 첫 배포

[`infra/README.md`](../infra/README.md)의 «처음 켜는 순서»를 따릅니다. 배포한 뒤 다음을 확인합니다.

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://api.<도메인>/health
curl -s -o /dev/null -w '%{http_code}\n' https://ai.<도메인>/health
```

두 주소 모두 200이면 정상입니다. 백엔드의 `/health`는 DB 연결만 확인합니다. AI 서버의 문제를 백엔드 장애로 알리지 않기 위해서입니다.

운동 종목과 안내 문구는 Flyway가 넣습니다. 테스트 계정과 가짜 세션은 운영 DB에 넣지 않습니다.

### 3.2 코드 업데이트

`main`에 병합하면 자동으로 배포합니다. 특정 버전을 배포하려면 GitHub Actions에서 «Deploy — prod 호스트»를 선택하고 `Run workflow`에 이미지 태그를 입력합니다. 태그를 비운 서비스는 현재 버전을 유지합니다.

### 3.3 무중단 배포

무중단 배포는 출시 전에 갖춥니다. AI 서버는 운동 중인 사람이 없을 때 교체하기로 했고(2027-01-02), **확인 장치는 아직 없습니다.**

백엔드만 겹쳐서 교체합니다. 새 이미지로 여벌(`shadowfit-backend-surge`)을 먼저 띄우고, 정상이 되면 본체를 교체한 뒤 여벌을 내립니다. 여벌은 본체와 같은 네트워크 이름을 쓰므로 앞단 설정은 바뀌지 않습니다. 구현은 `infra/host/rollout/backend-surge.sh`입니다.

다음 경우에는 여벌 없이 바로 교체하므로 짧게 끊깁니다. 이유는 배포 로그에 남습니다.

- 새 DB 마이그레이션이 있거나, 있는지 확인하지 못했을 때 (옛 코드와 새 스키마가 겹치지 않게)
- 컨테이너 네트워크 구성이 바뀔 때 (새 네트워크에 뜬 여벌이 옛 네트워크의 DB를 찾지 못하므로)
- 서버에 남은 메모리가 백엔드 상한(`BACKEND_MEM_LIMIT`)보다 적을 때
- 지금 백엔드가 정상이 아닐 때 (첫 배포 포함)

여벌이 180초 안에 정상이 되지 않으면 본체는 그대로 두고 배포를 실패로 끝냅니다. 그룹 실시간 연결은 교체 중 끊겼다가 앱이 다시 연결합니다. AI 서버, MySQL, 앞단이 바뀌는 배포는 그 컨테이너를 바로 교체합니다.

개발 PC에서 운영 compose와 당시 앞단이던 Caddy로 교체하며 요청을 계속 보낸 결과입니다(2026-12-24, 방식마다 1회, PC가 다른 작업으로 바쁜 상태).

| 방식 | 요청 | 실패 | 실패가 이어진 시간 | 교체 시간 |
|---|---|---|---|---|
| 바로 교체 | 2,953 | 2,270 | 119초 | 164초 |
| 겹쳐서 교체 | 5,459 | 1 | 0.1초 | 344초 |

2027-01-02에 운동 20개가 이어지는 동안 CI에서 다시 쟀습니다(#1357, 조건마다 3판). 운영 서버에서는 아직 재지 않았습니다.

| 방식 | 조건 | 실패한 조회 | 교체 시간 | 잃은 운동·반복 |
|---|---|---|---|---|
| 겹쳐서 교체 | CPU 4개 | 0 | 31~38초 | 0 |
| 겹쳐서 교체 | CPU 2개·메모리 3.4GB | 0 | 55~66초 | 0 |
| 바로 교체 | CPU 4개 | 368 | 14~18초 | 0 |
| 바로 교체 | CPU 2개·메모리 3.4GB | 386 | 14~21초 | 0 |

바로 교체하면 9~16초쯤 끊기고, 그 직후 한동안 다음 운동을 시작하지 못합니다. 마이그레이션이 있는 배포는 운동하는 사람이 적을 때 합니다. 방법과 한계는 [`e9-backend-swap`](../infra/ops-lab/e9-backend-swap/README.md)에 있습니다.

2026-12-24 결과에 남은 1건은 Caddy가 재사용하던 연결을 옛 백엔드가 닫는 순간에 걸린 POST입니다. Caddy는 POST를 다시 보내지 않으므로 502가 나갑니다. 연결 재사용을 끄면 없앨 수 있지만 평소 요청마다 연결을 새로 맺게 되어 그대로 둡니다.

2027-01-02에 앞단을 nginx 하나로 바꿨습니다. 가짜 뒷단으로 세 번 교체했을 때 1,278번 중 2번, 운영 위치로 옮긴 뒤 한 번 더 교체했을 때 450번 중 2번 실패했습니다(504). 막 내려간 주소로 연결하다 난 것으로 보입니다([측정](../loadtest/results/ops-lab-e28-conn-limits-2027-01-01/README.md)).

앞단 설정이 잘못되면 API, AI, 관리자 웹이 함께 멈추고 이미지 롤백으로는 고쳐지지 않습니다. 그래서 배포 스크립트가 교체 전에 설정 문법을 확인하고, 틀리면 떠 있는 것을 그대로 둡니다.

설정 파일이 바뀌지 않은 MySQL과 앞단(edge)은 다시 시작하지 않습니다.

### 3.4 AI 워커 수 바꾸기

`AI_WORKER_COUNT`를 바꿔 평소처럼 배포합니다. 백엔드와 AI가 같은 값을 쓰므로 따로 바꾸지 않습니다.

- **늘릴 때**: 하던 운동은 원래 워커로 다시 이어집니다.
- **줄일 때**: 되도록 운동하는 사람이 없을 때 합니다. 없어진 워커를 쓰던 운동은 앱이 10초 뒤 재연결해 새 워커로 옮깁니다. 이 규칙은 2027-01-02에 앱에 들어갔으므로, 그 전 앱은 운동을 다시 시작할 때까지 횟수를 세지 못합니다.
- 어느 쪽이든 AI가 재시작하므로 운동마다 3~4회쯤 세지 못합니다.

측정은 [`e52-worker-count`](../infra/ops-lab/e52-worker-count/README.md)에 있습니다(#1559). 운영 서버에서는 재지 않았습니다.

## 4. 롤백

### 4.1 코드

이미지에 고칠 수 있는 CRITICAL 취약점이 있으면 이미지 워크플로가 실패하고 배포하지 않습니다. 고친 버전으로 올리거나, 해당 없는 것이면 `.trivyignore.yaml`에 이유와 기한을 적어 병합합니다. 급하면 위처럼 이미지 태그를 넣어 직접 배포할 수 있습니다.

배포 후 확인에 실패하면 이전 이미지로 자동 복구합니다. 없는 이미지로 배포해 본 훈련에서는 복구까지 약 51초가 걸렸습니다.

직접 되돌리려면 `Run workflow`에 이전 이미지 태그를 입력합니다.

배포는 태그에 이미지 다이제스트를 붙인 `sha-<커밋>@sha256:<다이제스트>` 참조를 씁니다. 다이제스트는 이미지 워크플로가 올릴 때 `image-digest` 아티팩트로 남기고(90일), 서버는 이 참조를 `state.env`와 릴리스 기록에 그대로 적습니다. 자동 복구는 직전에 성공한 참조로 되돌립니다. 태그만 입력해도 배포 워크플로가 다이제스트를 찾아 붙이고, 아티팩트가 없으면 경고한 뒤 태그로 배포합니다. 실제 서버 배포로는 아직 확인하지 않았습니다(2026-12-30).

운영에 뜬 이미지가 어느 커밋에서 나왔는지는 릴리스 기록이나 `state.env`의 `sha-<커밋>` 부분으로 찾습니다.

### 4.2 DB

이미지를 되돌려도 이미 적용한 DB 변경은 남습니다. 이전 코드가 새 스키마에서도 동작하도록 변경을 나눠 배포합니다.

1. 새 컬럼을 추가합니다.
2. 코드가 새 컬럼을 쓰게 합니다.
3. 더 이상 쓰지 않는 컬럼을 삭제합니다.

데이터를 잃었을 때는 [백업·복구](./21-backup-and-restore.md)를 따릅니다. 운영에서 `docker compose down -v`를 실행하지 않습니다.

## 5. 모니터링과 로그

| 영역 | 개발 환경 | 운영 환경 |
|---|---|---|
| 서버와 서비스 상태 | Prometheus, Grafana | CloudWatch 알람 → Discord |
| 세션, outbox, AI 지표 | Prometheus, Grafana | outbox 실패 등 필요한 지표만 CloudWatch로 전송 |
| MySQL 지표 | mysqld_exporter | 없음 |
| 로그 | `docker compose logs` | CloudWatch Logs(14일 보관) |
| 요청 추적 | 로그의 correlation id로 두 서버의 기록을 연결 | 같음 |

운영에서는 다음 상황에 알람을 보냅니다.

- 외부에서 `/health`에 접속하지 못함
- 서버가 응답하지 않거나 디스크 사용량이 85%를 넘음
- 컨테이너가 재시작되거나 메모리 부족으로 종료됨
- 백업이 26시간, binlog 전송이 30분 동안 성공하지 못함
- outbox 이벤트가 끝내 전송되지 못함
- 있어서는 안 되는 데이터가 발견됨
- 서버의 정기 작업이 실패함([§5-2](#5-2-정기-작업과-실패-알림))

아직 응답 시간의 목표를 정하지 않아 느려진 상황은 알람으로 받지 않습니다.

### 5-1. 운영에 Prometheus를 두지 않은 이유

서버가 한 대라 모니터링 도구를 함께 실행하면 서비스와 CPU, 메모리를 나눠 써야 합니다. 부하 실험에서도 같은 서버에 두면 측정값이 달라져 별도 서버로 분리했습니다. 운영에서는 필요한 지표만 CloudWatch로 보냅니다.

### 5-2. 정기 작업과 실패 알림

서버의 정기 작업(systemd 타이머)이 실패하면 둘 중 한 길로 알립니다. **CloudWatch 알람**이 이미 보는 작업은 그 알람만, 나머지는 **실패 알림**(`OnFailure` → `notify-job-failed.sh` → Discord)이 맡습니다. 같은 일로 두 번 울리지 않게 하려는 것입니다.

| 작업 | 시각(KST) | 제한 시간 | 실패하면 | 서버가 꺼져 놓쳤으면 |
|---|---|---|---|---|
| `backup` | 매일 03:10 | 1시간 | `backup-missing` | 켜질 때 돎 |
| `binlog-ship` | 5분마다 | 15분 | `binlog-ship-missing` | 다음 차례 |
| `files-backup` | 5분마다 | 1시간 | `files-backup-missing` | 다음 차례 |
| `restore-verify` | 일 04:30 | 1시간 | `restore-verify-stale` | 켜질 때 돎 |
| `os-patch` | 일 05:30 | 2시간 | `os-patch-stale` | 다음 주(낮에 재부팅하지 않게) |
| `outbox-metric` | 1분마다 | 1분 | `outbox-metric-missing` | 다음 차례 |
| `host-metric` | 5분마다 | 2분 | 실패 알림(20분에 3번부터) | 다음 차례 |
| `erasure-export` | 5분마다 | 2분 | 실패 알림(20분에 3번부터) | 다음 차례 |
| `slowlog-rotate` | 매일 00:00 | 5분 | 실패 알림 | 켜질 때 돎 |
| `slow-query-report` | 월 09:00 | 5분 | 실패 알림 | 켜질 때 돎 |
| `weekly-ops-report` | 월 09:05 | 5분 | 실패 알림 | 켜질 때 돎 |
| `imds-guard` | 부팅할 때, 배포할 때 | 1분 | 실패 알림 | 해당 없음 |

⚠️ Claude 선택(사용자 미확정): 제한 시간(`os-patch`와 `restore-verify`는 원래 값), 20분에 3번, 같은 작업은 24시간에 한 번. **운영에서 실제로 걸린 시간은 재지 않았습니다.** 배포한 뒤 `journalctl`로 보고 고칩니다.

**겹칠 때.** `restore-verify`는 `backup`이, `os-patch`는 둘 다 끝난 뒤에 시작합니다(`After=`). 그래서 패치 뒤의 재부팅이 백업이나 복원 확인을 끊지 않습니다. 백업이 실패해 다시 하기를 기다리는 60초 사이에는 이 순서가 지켜지지 않습니다.

**도중에 재부팅되면.** 5분마다 도는 작업은 다음 차례가 이어서 합니다. 하루나 한 주에 한 번 도는 작업은 **그 번에는 다시 돌지 않습니다**. `Persistent`는 시작조차 못 한 번만 채우기 때문입니다. 백업은 26시간 알람이 잡지만, 주간 보고 둘과 느린 쿼리 기록 회전은 알림 없이 한 번 빠집니다. 전원이 갑자기 꺼지면 `/var/backups/shadowfit`에 `.partial` 파일이 남을 수 있습니다. 이것은 덤프로 세지 않지만 저절로 지워지지도 않습니다.

**실패 알림이 못 잡는 것.** 타이머가 꺼진 것, 서버가 꺼진 것, SNS나 Discord 쪽 장애입니다. 타이머가 켜져 있는지는 [서버 표준 확인](./32-server-standard.md)이 일부 봅니다.

새 작업에 제한 시간이나 알릴 길이 없으면 `scripts/ci/check_host_units.py`가 PR을 막습니다. 작업마다 한 번씩 실패시켜 알림이 가는지는 `infra/host/systemd/test-units.sh`가 봅니다(AWS는 가짜 서버).

## 6. 보안

### 적용한 것

- [x] 외부에는 80, 443 포트만 공개
- [x] HTTPS 인증서 자동 발급과 갱신
- [x] 백엔드와 AI 서버 사이의 gRPC에 내부 토큰 사용
- [x] 앱이 AI 서버로 보내는 요청은 세션마다 발급한 값으로 확인. 앱에 공용 토큰을 넣지 않음
- [x] access token 30분, refresh token 7일. 재발급할 때마다 refresh token을 교체하고, 이미 쓴 토큰이 다시 오면 차단
- [x] 로그인과 가입 요청 횟수 제한(계정, IP), AI 요청 횟수 제한(IP)
- [x] 관리자 웹 주소만 CORS 허용
- [x] 비밀번호와 토큰은 SSM Parameter Store에 저장
- [x] PR마다 토큰 노출과 보안 취약점 검사
- [x] 컨테이너의 리눅스 권한을 모두 빼고 꼭 필요한 것만 허용(§6.1)
- [x] 외부 요청을 받는 컨테이너와 DB의 네트워크를 분리(§6.2)
- [x] 서버의 AWS 권한은 백엔드 컨테이너만 사용(§6.2)
- [x] 서버의 정기 작업마다 쓸 수 있는 폴더와 권한을 제한(§6.3)
- [x] 매주 일요일 05:30에 OS 보안 업데이트를 받고, 바뀐 것이 있으면 재부팅(`infra/host/patch/os-patch.sh`, 배포해야 적용)

### 남은 것

- [ ] 앱의 DB 계정 나누기는 코드만 준비됐습니다. SSM 값 두 개를 바꾸고 배포해야 적용됩니다(§6.3).
- [ ] WebSocket에 연결할 때 JWT를 주소에 넣고 있어 접속 로그에 남을 수 있습니다. 한 번만 쓰는 토큰으로 바꿔야 합니다.
- [ ] 모임 사진은 주소를 알면 로그인하지 않아도 볼 수 있습니다. 주소에 추측하기 어려운 UUID를 쓰지만 만료되지는 않습니다.
- [x] 비밀번호와 토큰은 유출 의심·담당 변경 때 바꿉니다(2027-01-02).

### 6.1 컨테이너 권한

도커는 컨테이너에 리눅스 권한(capability) 14개를 기본으로 줍니다. 운영 compose는 이를 모두 빼고(`cap_drop: ALL`), 없으면 뜨지 않는 것만 되돌립니다. 모든 컨테이너에 `no-new-privileges`를 걸어 실행 중에 권한을 다시 얻지 못하게 합니다.

| 컨테이너 | 되돌린 권한 | 파일 시스템 | 이유 |
|---|---|---|---|
| backend, ai-server, admin-web | 없음 | 읽기 전용 | 처음부터 일반 사용자(10001)로 실행 |
| edge(nginx) | CHOWN, DAC_READ_SEARCH, SETGID, SETUID | 읽기 전용 | root로 시작해 캐시 폴더 소유자를 바꾸고 일반 사용자로 내려감. CHOWN이 없으면 시작하지 못함. DAC_READ_SEARCH가 없으면 저장한 인증서를 못 읽어 다시 시작할 때마다 새로 발급받음 |
| mysql | CHOWN, DAC_OVERRIDE, SETGID, SETUID | 쓰기 가능 | 시작 스크립트가 root로 데이터 폴더 소유자를 맞춤. DAC_OVERRIDE가 없으면 시작하지 못함. 정렬과 ALTER의 임시 파일은 디스크에 둠 |

MySQL은 시작 스크립트만 이 권한을 쓰고, `mysqld`는 권한 없이 실행됩니다(`/proc/1/status`의 `CapEff`가 0).

읽기 전용 컨테이너의 `/tmp` 같은 임시 폴더는 메모리에 있으므로 컨테이너의 메모리 상한에 포함됩니다. 백엔드의 `/tmp`에는 `exec`가 필요합니다. gRPC가 네이티브 라이브러리를 여기에 풀어 불러오기 때문입니다. `exec`가 없어도 서버는 정상으로 뜨고 INFO 로그만 남아, 헬스 체크로는 알 수 없습니다.

AI 서버는 못 보낸 운동 결과를 `ai_spool` 볼륨에 씁니다. 루트 디스크에 있어 컨테이너를 다시 만들어도 남고, 데이터 디스크의 매일 스냅숏에는 들어가지 않습니다([AI 결과 파일 보관](decisions/ai-result-spool.md)).

백엔드는 힙이 모자라면 `backend_dump` 볼륨에 덤프를 남기고 끝난 뒤 다시 뜹니다. 덤프도 같은 이유로 루트 디스크에 두고 7일 뒤 지웁니다. 보는 방법은 [알람 대응 문서](alarm-runbook.md#백엔드-안을-들여다보기)에 있습니다.

새 컨테이너에 이 설정을 빠뜨리거나 권한을 더하면 `scripts/ci/check_prod_compose.py`가 PR을 막습니다. 매일 도는 전체 스택 시험도 운영과 같은 권한과 네트워크로 실행합니다.

### 6.2 컨테이너 네트워크

운영 컨테이너를 네 네트워크로 나눕니다. 외부 요청을 받는 앞단이 뚫려도 DB에 바로 접속하지 못하게 하기 위해서입니다.

| 네트워크 | 붙는 컨테이너 | 인터넷으로 나가기 |
|---|---|---|
| `front` | edge, admin-web, backend | 가능 (인증서 발급, 푸시 알림, 메일, S3) |
| `internal-ai` | edge, backend, ai-server | 불가 |
| `internal-db` | backend, mysql | 불가 |
| `aws-api` | backend | 가능. 서버의 AWS 권한을 쓸 수 있는 유일한 길 |

DB에 닿는 것은 백엔드뿐입니다. AI 서버와 MySQL은 인터넷으로 나가지 못하므로, 뚫리더라도 데이터를 밖으로 직접 보낼 수 없습니다.

서버의 방화벽은 `aws-api`에서 나온 요청만 EC2 메타데이터로 보냅니다. 그래서 `front`에 있는 컨테이너가 뚫려도 서버의 AWS 권한을 빌리지 못합니다. 이유와 방법은 [공격 지점 점검 §8-7](./decisions/attack-surface-review-2026-12-09.md)에 있습니다. `aws-api`가 없는 옛 버전으로 되돌리면 백엔드도 막혀 피드 사진이 열리지 않으므로, 그때는 `imds-guard.sh remove`를 실행합니다.

남은 한계가 있습니다. 같은 네트워크 안에서는 포트를 가리지 않습니다. `front`에 있는 컨테이너는 백엔드의 관리 포트(9090)와 gRPC 포트(6565)에도 닿습니다. 백엔드가 뚫리면 DB에도 닿습니다. 앞단은 `internal-ai`에도 붙어 있어, 뚫리면 AI 서버의 모든 포트에 닿습니다. AI 앞단을 따로 두던 때에는 한 단계를 더 거쳐야 했습니다.

어떤 컨테이너가 어디에 붙을 수 있는지는 `scripts/ci/check_prod_compose.py`의 `ALLOWED_NETWORKS`에 적혀 있고, 다르면 PR이 막힙니다. `infra/host/firewall/test-container-network.sh`는 모든 컨테이너 조합을 실제로 두드려 봅니다.

### 6.3 정기 작업의 권한

백업, 지표, 보고 같은 서버의 정기 작업(systemd)은 예전에 모두 제한 없는 root로 돌았습니다. 스크립트 하나가 잘못되면 서버 어디든 지우거나 바꿀 수 있었습니다. 이제 작업마다 서버 전체를 읽기 전용으로 보고, 아래에 적은 곳에만 씁니다. 이 설정은 `os-patch`를 뺀 모든 유닛에 들어갑니다. `os-patch`는 시스템 폴더를 바꾸는 것이 일이라 격리할 수 없습니다.

| 작업 | 실행 계정 | 쓸 수 있는 곳 | 남긴 리눅스 권한 |
|---|---|---|---|
| `files-backup` (사진·영상 전송) | 실행할 때만 있는 임시 계정 | 자기 상태 폴더 | 없음 |
| `backup` (DB 덤프) | root | `/var/backups/shadowfit` | 없음 |
| `binlog-ship` | root | `/var/lib/shadowfit` | 남의 파일 읽기(binlog가 MySQL 소유) |
| `slowlog-rotate` | root | `/mnt/shadowfit/mysql` | 남의 파일 쓰기(slow.log가 MySQL 소유) |
| `imds-guard` (방화벽) | root | 없음 | 네트워크 설정 |
| `os-patch` (OS 보안 업데이트) | root | 서버 전체(격리하지 않음) | 전부 |
| 나머지 7개 | root | `/var/lib/shadowfit` | 없음 |

**root로 남긴 이유.** `files-backup`을 뺀 작업은 `docker` 명령을 씁니다(`imds-guard`는 방화벽 때문에 root가 필요합니다). `docker.sock`을 쓸 수 있으면 컨테이너를 띄워 서버 전체를 바꿀 수 있으므로, 일반 계정으로 돌려도 막는 것이 없습니다. 그래서 이 제한은 **스크립트 실수와 오작동의 피해를 줄이는 것**이지, 작업이 해킹됐을 때를 막아 주지는 못합니다. 모든 작업은 서버의 AWS 권한도 그대로 씁니다.

**조심할 것**

- 새 작업에 이 설정을 빠뜨리면 `scripts/ci/check_host_units.py`가 PR을 막습니다.
- 스크립트가 새 폴더에 쓰게 되면 유닛의 `ReadWritePaths`도 함께 고칩니다. 빠뜨리면 작업이 실패합니다.
- `infra/host/systemd/test-units.sh`는 Amazon Linux 2023의 systemd에서 모든 작업을 실제로 한 번씩 돌립니다. AWS는 가짜 서버를 씁니다.
- 이 구성을 처음 배포하면 `files-backup`의 상태 폴더가 바뀌어, 사진과 영상을 S3로 한 번 모두 다시 보냅니다.

### 6.3 DB 계정

DB 계정을 둘로 나눕니다. SQL 주입 같은 결함으로 앱이 뚫려도 표를 지우거나 구조를 바꾸지 못하게 하기 위해서입니다.

| 계정 | SSM 값 | 권한 | 쓰는 곳 |
|---|---|---|---|
| 스키마 변경용 | `MYSQL_USER`, `MYSQL_PASSWORD` | DB 전체의 모든 권한 | 백엔드가 시작할 때 Flyway만 |
| 앱용 | `DB_USERNAME`, `DB_PASSWORD` | 조회, 추가, 수정, 삭제. `pose_data` 표만 ALTER, CREATE, DROP | 백엔드의 모든 쿼리 |

`pose_data`의 권한은 새벽에 오래된 파티션을 지우는 작업에 필요합니다. 권한 목록은 [`app-user.sql`](../infra/host/db/app-user.sql) 한 곳에만 있고, 배포와 CI와 백엔드 시험이 모두 이 파일을 읽습니다. 앱 코드가 새 권한을 요구하면 백엔드 시험이 `command denied`로 실패합니다.

**운영을 나누는 방법.** 두 SSM 값이 지금처럼 같은 계정이면 배포해도 바뀌는 것이 없습니다.

1. SSM의 `DB_USERNAME`을 `shadowfit_app`으로, `DB_PASSWORD`를 새 비밀번호로 바꿉니다. `MYSQL_USER`와 `MYSQL_PASSWORD`는 그대로 둡니다. 비밀번호에 작은따옴표와 역슬래시는 쓸 수 없습니다.
2. 배포합니다. `deploy.sh`가 백엔드를 바꾸기 전에 계정을 만들고 접속까지 확인합니다. 실패하면 백엔드를 건드리지 않고 멈춥니다.
3. 다음 날 새벽 4시 뒤에 백엔드 로그에 `유지보수 중 에러`가 없는지 봅니다.

되돌리려면 `DB_USERNAME`과 `DB_PASSWORD`를 `MYSQL_USER`, `MYSQL_PASSWORD`와 같은 값으로 바꾸고 다시 배포합니다.

**남은 한계**

- 두 계정의 비밀번호가 모두 백엔드 컨테이너의 환경 변수에 있습니다. SQL 주입은 막지만, 컨테이너 안에서 명령을 실행할 수 있게 되면 스키마 변경 계정도 쓸 수 있습니다. 막으려면 Flyway를 별도 컨테이너로 옮겨야 합니다.
- 앱 계정은 모든 표의 내용을 읽고 지울 수 있고, `pose_data` 표는 통째로 지울 수 있습니다.
- 백업과 지표 수집은 여전히 MySQL root를 씁니다.

## 7. 자주 쓰는 명령

SSM으로 서버에 접속한 뒤 실행합니다.

```bash
# 컨테이너 상태
docker ps

# 로그
docker logs -f shadowfit-backend
docker logs -f shadowfit-ai

# MySQL 접속
docker exec -it shadowfit-mysql mysql -u shadowfit -p shadowfit

# 백업 상태
systemctl list-timers 'shadowfit-*'
```

## 8. 정해야 할 것

- 운영 도메인. `shadowpose.com`을 샀지만(2026-12-31) DNS(Cloudflare)에 서버 주소를 아직 넣지 않아 IP로 만든 `sslip.io` 주소를 씁니다.
- 응답 시간 목표와 알람 기준
- 직접 수정한 DB 스키마를 찾아내는 방법

## 관련 문서

- [인프라 구성과 첫 배포](../infra/README.md)
- [Docker 구성](./13-docker-setup.md)
- [백업·복구](./21-backup-and-restore.md)
- [테스트](./18-testing-guide.md)
