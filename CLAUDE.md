# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 저장소 개요

ShadowFit — 3개 서비스로 구성된 모노레포. 제품 소개는 [조직 프로필](https://github.com/Shadowfit) 참고, 이 문서는 **실행·개발**만 다룬다.

| 폴더 | 내용 |
|---|---|
| `frontend/` | React Native(Expo) 앱 — 카메라 촬영·TTS·리포트 UI |
| `backend/` | Spring Boot API 서버 — 회원·인증(JWT)·세션·리포트·gRPC 연동 |
| `ai-server/` | FastAPI 자세 분석 서버 — MediaPipe 관절 추출 + DTW 비교 |
| `mysql/` | 초기 스키마·시드(`dev-seed.sql`) — 운영 스키마는 Flyway가 관리 |
| `docs/` | 설계·운영 문서 (번호순 `NN-topic.md`) |
| `docs/decisions/` | 설계 분기점 — 후보·트레이드오프를 적어두고 사용자 결정을 기다리는 문서 |
| `docs/tasks/` | 로드맵·작업 배분 계획 |
| `loadtest/` | 부하 테스트(ghz/k6) + AWS EC2 무인 측정 인프라(`loadtest/aws/`) |

## 빌드·테스트·실행

### 전체 스택 (Docker Compose)
```bash
cp .env.example .env   # 값 채우기 — INTERNAL_API_TOKEN 등 필수 (앱 번들 토큰은 없다, B-4)
docker compose up -d   # mysql + backend + ai-server 전부 기동
```
- `docker compose build shadowfit-backend`(또는 `shadowfit-ai`) — **컨테이너가 떠 있어도 코드 변경 후엔 항상 재빌드**. `up -d`만으로는 캐시된 이미지를 재사용해 구코드가 조용히 돈다.
- Actuator(`/actuator/health`)는 별도 관리 포트 **9090**(`http://localhost:9090`)에 있다 — 앱 API(8080)와 분리돼 있다.
- Observability(Prometheus+Grafana)는 기본 꺼짐 — `docker compose --profile obs up -d`.

### Backend (`backend/`)
```bash
./gradlew bootRun --args='--spring.profiles.active=dev'   # 로컬 실행 — dev 가 Swagger·SQL 로그를 켠다. 프로파일 없이 띄우면 «안전 기본»(둘 다 꺼짐)
./gradlew test          # 전체 테스트 — 기본 H2 인메모리. 실 MySQL 테스트(race 프로파일)는 Docker 있으면 Testcontainers 로 자동, 없으면 건너뜀
./gradlew test --tests "ExerciseSessionFlowIntegrationTest"   # 단일 테스트
./gradlew build         # 빌드 + 테스트
```
테스트는 `src/test/resources/application.yml`을 따로 써서 MySQL 대신 H2(`MODE=MySQL`)로 뜬다 — gRPC 서버/클라이언트도 테스트 프로파일에서 비활성화된다. H2 가 원리상 못 보는 것(마이그레이션↔엔티티 정합·`JSON_TABLE`·FK 없는 파티션 표)은 `race` 프로파일 — `MySqlContainerSupport` 상속 — 이 실 MySQL 컨테이너에서 Flyway + `ddl-auto: validate` 로 검증한다. 상세: [`docs/18-testing-guide.md`](./docs/18-testing-guide.md) §2.4.

### AI Server (`ai-server/`)
```bash
pip install -r requirements.txt
uvicorn app.main:app --reload      # 실행
pip install -r requirements-dev.txt
python -m pytest tests -q          # 테스트 — venv에서 ai-server/ 를 작업 디렉터리로
```

### Frontend (`frontend/`)
```bash
npm install
npx expo start           # android/ios/web 서브커맨드도 있음
```
시험은 `npm test`(Jest), 린트는 `npm run lint`.

### 푸시 전 로컬 시험

푸시하기 전에 **바뀐 서비스의 시험을 이 PC 에서 먼저 돌리고, 통과한 것만 푸시한다**(2027-01-02 사용자 결정). CI 로 확인하려고 `wip` 커밋을 여러 번 올리지 않는다. 병합 전 최종 검사는 그대로 GitHub 의 머지 관문이 한다.

| 바뀐 곳 | 돌릴 것 |
|---|---|
| `backend/`, `proto/` | 저장소 루트에서 `./gradlew :backend:test`. 실 MySQL 시험까지 보려면 Docker Desktop 을 먼저 켠다 |
| `ai-server/`, `proto/` | Python 3.12 가상환경, `ai-server/` 에서 `python -m pytest tests -q --ignore=tests/test_camera.py` |
| `frontend/` | `npm ci` 뒤 `node scripts/gen-route-types.cjs`, `npx tsc --noEmit -p .`, `npm run lint`, `npm test -- --ci` |
| `admin-web/` | `npm ci` 뒤 `npm run typecheck`, `npm run lint`, `npm test` |
| `docs/`, `*.md` | `python .github/scripts/docs_link_check.py` |

AI 서버는 잠금 파일이 Linux 기준이라 Windows 에서 그대로 설치되지 않는다(`uvloop` 미지원). Git Bash 로 `ai-server/` 에서, Python 3.12 가상환경을 켠 뒤:

```bash
awk '/^[a-zA-Z]/{s=/^uvloop==/} !s' requirements-dev.txt > "$TEMP/req-win.txt"
pip install --no-deps --require-hashes -r "$TEMP/req-win.txt" && pip install colorama
```

`mediapipe` 는 Microsoft Visual C++ 재배포 패키지(x64)가 있어야 불러와진다(`winget install --id Microsoft.VCRedist.2015+.x64 -e`). 가상환경은 한글이 없는 경로에 만든다 — 한글 경로에서는 모델 파일을 못 연다. `tests/test_camera.py` 는 시험이 아니라 웹캠을 켜고 창을 띄우는 수동 스크립트라 로컬에서는 뺀다.

로컬에서 못 돌린 시험이 있으면 PR 본문에 무엇을 못 돌렸는지 적는다.

## 아키텍처 — 서비스 결합

```
frontend --(REST)--> backend --(gRPC)--> ai-server
                ^                            |
                └──────── (gRPC callback) ───┘
frontend --(HTTP, 관절 좌표 묶음)--> ai-server   # 분기 H2: 프론트→AI 직결
```

- **gRPC 계약은 저장소 루트 `proto/exercise.proto` 한 벌**이다 — backend 는 Gradle 이 `../proto` 에서 Java 스텁을 생성하고, ai-server 는 이미지 빌드에서 같은 파일로 생성한다. 그래서 두 Dockerfile 의 빌드 컨텍스트가 **저장소 루트**다(`context: .`). 로컬 실행·pytest 는 커밋된 `ai-server/exercise_pb2*.py` 를 import 하므로 **proto 를 고쳤으면 `cd ai-server && ./scripts/gen_proto.sh` 로 재생성해서 같이 커밋**할 것 — CI(`ai-server-test.yml`)가 원본에서 재생성한 것과 다르면 막는다. (2026-09-11 이전엔 두 서비스에 사본이 있어 손으로 맞춰야 했다.)
- **AI 서버는 멀티프로세스**(`AI_WORKER_COUNT`, 기본 3) — `entrypoint.sh`가 워커별로 다른 포트(8000/8001/8002)에 띄우고, `ai-nginx`(운영에서는 앞단 `edge` — 같은 `nginx-ai/default.conf`)가 Spring이 세션 시작 응답으로 알려준 워커 인덱스(`X-AI-Worker` 헤더)로 고정 라우팅한다. 이 구조는 GIL이 프로세스당 처리량을 직렬화한다는 실측(`docs/decisions/per-process-ceiling-cause.md`)에서 나왔다 — 스레드가 아니라 프로세스를 늘리는 이유가 여기 있다.
- **아웃박스(`OutboxEvent`/`OutboxPublisher`)는 Spring→AI 방향만** 보장한다 — `STOP_ANALYSIS`·`REATTACH_ANALYSIS` 등을 상태 변경과 같은 트랜잭션에 적재해 dual-write 유실을 없앴다. 반대 방향 **AI→Spring `CompleteAnalysis` 콜백은 아웃박스가 아니다** — AI 쪽 3회 재시도(최대 약 19초, `ai-server/app/grpc/spring_client.py`)뿐이고, 소진되면 세션은 타임아웃이 `FAILED` 로 정리한다.
- **관절 인식은 앱에서 한다**(ADR-0014) — 폰(웹은 브라우저)이 MediaPipe 로 관절 좌표를 찾아 `POST /api/v1/pose/frames` 로 묶어 보내고, AI 서버는 그 좌표로 판정만 한다. 사진을 서버로 보내던 대체 경로(`POST /pose`)와 세션별 검출기 풀은 2026-12-20 걷어냈다. 서버의 MediaPipe 는 정답지(기준 영상) 추출에만 쓴다. 앱이 실시간 분석을 못 돌리는 기기(lite 모델이 2fps 미만, 또는 모듈 없음)는 «지원하지 않는 기기» 안내를 띄운다.
- **`docs/architecture/`**는 Spring↔AI 결합을 4가지 각도(현황 스냅샷·시간순 changelog·커밋 단위·월별 로그)로 다룬다 — 결합면을 고칠 때(RPC 추가/삭제, 전달 보장, proto 밖 계약, 실패 처리, 판정 기준 변경) 반드시 같이 갱신한다.
- **`docs/decisions/`는 결정된 문서가 아니라 분기점 문서**다 — 후보와 트레이드오프까지만 적혀 있고 실제 채택은 사용자 confirm 후 별도로 박제된다. "이 문서에 뭐라고 적혀 있다"를 "이미 결정됐다"로 읽지 말 것.

## 부하 테스트 / AWS 측정 인프라 (`loadtest/`)

- `loadtest/aws/bootstrap.sh` — EC2 인스턴스를 측정 가능한 상태로 세팅. `ROLE` 환경변수로 분기(`db`=MySQL만, `ai-venv`=AI를 컨테이너 없이 venv로, `p6-target`/`p6-loader`=풀 스택 동거 측정 2대 구성).
- `loadtest/AWS-RIDE-ALONG.md` — 인스턴스를 띄울 때 "겸사겸사 잴 것" 목록. 새 EC2 라운드를 계획할 때 먼저 확인.
- 무인 라운드 규칙: bootstrap.sh는 **커밋 SHA로 고정**해서 받는다(브랜치 URL은 CDN 캐시로 옛 파일을 줄 수 있음), 인스턴스는 `--instance-initiated-shutdown-behavior terminate`로 띄우고 측정 끝나면 스스로 내려가게 만든다, 태그는 `Project=shadowfit-measure`.
- 이 프로젝트의 로컬 부하테스트 박스(i3-6100, 물리 2코어)는 **절대 처리량을 못 잰다** — 메커니즘·상대 비교·델타만 신뢰한다. 절대 천장이 필요하면 EC2로 올린다.

## 동시 세션 (#445)

이 저장소에는 에이전트 세션이 둘 이상 붙는다. 같은 체크아웃·같은 주제를 동시에 만지다 난 사고가 2026-08-23 하루에 여섯 번, 2026-09-15 에 한 번 더(#762) 있었다. 사고마다 무엇이 막고 무엇은 글뿐인지는 [`docs/51-agent-incidents.md`](./docs/51-agent-incidents.md).

- **세션마다 워크트리에서 일한다**(`git worktree add`). 같은 체크아웃을 쓰면 남의 브랜치 위에 커밋하거나(그 PR 이 커밋 0개로 자동 CLOSED), 작업 트리를 빼앗긴다.
- **새 결정 문서·측정 판을 만들기 전에** `docs/decisions/` 의 같은 주제 문서와 열린 PR(`gh pr list`)을 본다. 같은 주제면 새 파일을 만들지 말고 그 문서에 붙인다(1주제 1파일). 파일이 다르면 git 이 충돌을 못 내서 **둘 다 조용히 머지된다** — 그게 이 규칙의 이유다.
- **main 머지는 머지 큐를 거친다.** 규칙셋 «main 머지 관문» 의 머지 큐가 «최신 main + 이 PR» 커밋을 만들고, 머지 관문이 바뀐 파일에 걸리는 검사만 그 커밋에서 다시 돌린다(`.github/scripts/merge_gate.py` «머지 큐»). `gh pr merge <번호> --merge` 나 `--auto` 는 큐에 넣는 것이다. 큐가 없던 때는 PR 의 CI 초록이 낡은 결과일 수 있었다 — #755·#758 이 각자 `V21` 을 만들어 둘 다 초록으로 머지됐고 main 의 Flyway 가 깨졌다. 큐에서 다시 돌릴 검사를 늘리려면 그 워크플로에 `workflow_dispatch:` 를 넣고 `QUEUE_WORKFLOWS` 에 더한다.
- **EC2 를 손으로 끌 때** `.claude/hooks/guard-ec2-terminate.sh` 가 묻는다 — `shadowfit-measure` 태그는 소유를 못 가른다. 그 박스가 지금 무엇을 돌리는지(`pgrep -f run_arms.py` 등) 보고 허용한다. 다른 세션의 측정 박스를 같이 끄면 결과가 루트 볼륨과 함께 사라진다.

## 문서 컨벤션

- `docs/NN-topic.md` — 번호순 참조 문서(API 설계, DB 스키마, 배포 등).
- `docs/decisions/*.md` — 분기점. 다 안 읽어도 되지만, 관련 기능을 고칠 땐 같은 이름의 decision 문서가 있는지 먼저 확인.
- 이 저장소의 문서·커밋 메시지·주석은 **한국어**가 기본이다.
