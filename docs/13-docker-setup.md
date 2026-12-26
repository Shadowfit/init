# Docker 구성

포트, 환경 변수, 메모리 같은 설정값은 [`docker-compose.yml`](../docker-compose.yml)(개발)과 [`docker-compose.prod.yml`](../docker-compose.prod.yml)(운영)에서 확인합니다. 이 문서에는 구성과 그렇게 정한 이유를 적었습니다.

Windows에서는 Docker Desktop을 설치하고 WSL 2를 켭니다.

```bash
winget install Docker.DockerDesktop
docker compose version
```

## 서비스

| 서비스 | 컨테이너 | 역할 | 호스트 포트(개발) |
|---|---|---|---|
| `mysql` | `shadowfit-mysql` | MySQL 8.4 | 3306 |
| `shadowfit-backend` | `shadowfit-backend` | REST · gRPC · 관리 API | 8080 · 6565 · `127.0.0.1:9090` |
| `shadowfit-ai` | `shadowfit-ai` | AI 워커 3개(기본값) | 없음 |
| `ai-nginx` | `shadowfit-ai-nginx` | 세션별로 AI 워커 연결 | 8000 |

아래 모니터링 서비스는 `--profile obs`를 붙일 때만 실행됩니다.

| 서비스 | 역할 | 호스트 포트 |
|---|---|---|
| `prometheus` | 지표 수집. 7일 보관 | `127.0.0.1:9091` |
| `grafana` | 대시보드 | `127.0.0.1:3000` |
| `mysqld-exporter` | MySQL 지표 | 없음 |
| `cadvisor` · `node-exporter` | 컨테이너·서버 지표 | `127.0.0.1:8085` · `127.0.0.1:9100` |

`docker compose` 명령에는 서비스 이름을, `docker logs`와 `docker exec`에는 컨테이너 이름을 씁니다.

## 자주 쓰는 명령

```bash
docker compose up -d --build              # 전체 빌드·실행
docker compose ps                         # 상태 확인
docker compose logs -f shadowfit-backend  # 로그
docker compose restart shadowfit-ai       # 한 서비스만 재시작
docker compose stop                       # 전체 중지
```

MySQL에 접속할 때는 컨테이너에 설정된 비밀번호를 그대로 씁니다.

```bash
docker exec -it shadowfit-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" shadowfit'
```

### 주의할 명령

- `docker compose down -v`는 MySQL 데이터뿐 아니라 Prometheus와 Grafana 데이터까지 모두 지웁니다.
- `docker compose --profile obs down`은 모니터링만 끄는 명령이 아닙니다. 백엔드, AI 서버, MySQL까지 모두 내립니다([#131](https://github.com/Shadowfit/init/issues/131)).

모니터링만 켜고 끌 때는 다음 명령을 씁니다.

```bash
docker compose --profile obs up -d
docker compose --profile obs stop prometheus grafana mysqld-exporter cadvisor node-exporter
```

## 이렇게 구성한 이유

### 테이블은 백엔드가 만듭니다

예전에는 MySQL 컨테이너가 처음 켜질 때 `schema.sql`을 실행했습니다. 볼륨이 이미 있으면 다시 실행되지 않아, 나중에 추가한 컬럼이 빠진 채 오류가 났습니다([#115](https://github.com/Shadowfit/init/issues/115)). 지금은 백엔드가 시작할 때마다 Flyway가 적용하지 않은 변경만 실행합니다.

테스트 계정과 가짜 세션은 운영에 들어가면 안 되므로 Flyway에서 뺐습니다. 필요할 때 직접 넣습니다.

```bash
docker exec -i shadowfit-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" shadowfit' < mysql/dev-seed.sql
```

### AI 서버 앞에 nginx를 둡니다

앱은 관절 좌표를 AI 서버로 직접 보냅니다. 세션 정보가 워커의 메모리에 있어서 같은 세션의 요청은 같은 워커로 가야 합니다. nginx가 이 연결을 맡습니다([ADR-0002](./adr/0002-split-ai-server-into-3-processes.md)).

앱은 백엔드가 세션마다 발급한 `session_nonce`로 인증합니다. 백엔드와 AI 서버 사이의 `INTERNAL_API_TOKEN`은 앱에 넣지 않습니다. 앱에 넣은 값은 누구나 꺼낼 수 있습니다([#134](https://github.com/Shadowfit/init/issues/134)).

### 메모리와 CPU 한도를 둡니다

한도가 없으면 한 서비스가 메모리를 모두 쓸 때 운영체제가 MySQL 같은 다른 프로세스를 종료할 수 있습니다. 한도를 두면 문제가 생긴 컨테이너만 종료돼 원인을 찾기 쉽습니다. 운영에서는 값을 지정하지 않으면 컨테이너가 시작되지 않습니다.

### 모니터링은 기본으로 켜지 않습니다

개발 장비에서 모니터링까지 함께 실행하면 부하 테스트 결과에 영향을 줍니다. 필요할 때만 켭니다.

### 관리 포트는 내 컴퓨터에서만 열립니다

`/actuator`와 지표는 인증 없이 볼 수 있어 8080이 아닌 9090으로 분리했습니다. 개발 환경에서는 `127.0.0.1`로만 열고, 운영에서는 호스트 포트를 열지 않습니다. 포트를 추가할 때 `127.0.0.1:`을 빼면 같은 네트워크의 다른 사람도 접속할 수 있습니다([#128](https://github.com/Shadowfit/init/issues/128)).

## 백엔드 이미지

[`backend/Dockerfile`](../backend/Dockerfile)은 JDK 이미지에서 빌드하고, 실행에 필요한 파일만 JRE 이미지로 옮깁니다. 테스트는 이미지 빌드 대신 CI에서 실행합니다.

라이브러리는 소스보다 먼저 내려받습니다. `build.gradle`과 Gradle 설정이 그대로면 코드가 바뀌어도 다시 받지 않습니다. 완성된 jar는 라이브러리(`/app/lib`)와 우리 코드(`/app/app.jar`)로 나눠 따로 쌓습니다. 그래서 코드만 바뀐 배포에서는 서버가 `app.jar`만 새로 받습니다.

배포 전 백업([`pre-migration-backup.sh`](../scripts/backup/pre-migration-backup.sh))이 이미지의 `/app/app.jar`를 열어 새 마이그레이션이 있는지 확인합니다. 이 파일의 위치나 이름을 바꾸면 백업 스크립트도 함께 바꿔야 합니다.

## DB 연결

DB 주소의 기본값은 컨테이너 이름인 `shadowfit-mysql`입니다. 백엔드를 Docker 밖에서 직접 실행할 때는 `.env`의 `DB_HOST=localhost`를 씁니다. 여러 행을 한 번에 저장하도록 접속 주소에 `rewriteBatchedStatements=true`를 넣었습니다.
