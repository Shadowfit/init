# ShadowFit

**스마트폰 카메라로 운동 자세를 분석해 기준 동작과 비교하고, 운동하는 동안 바로 교정해 주는 홈트레이닝 앱입니다.**

[![Backend tests](https://github.com/Shadowfit/init/actions/workflows/backend-test.yml/badge.svg)](https://github.com/Shadowfit/init/actions/workflows/backend-test.yml)
[![AI server tests](https://github.com/Shadowfit/init/actions/workflows/ai-server-test.yml/badge.svg)](https://github.com/Shadowfit/init/actions/workflows/ai-server-test.yml)
[![Frontend type check](https://github.com/Shadowfit/init/actions/workflows/frontend-test.yml/badge.svg)](https://github.com/Shadowfit/init/actions/workflows/frontend-test.yml)

<!-- 데모 영상/GIF 는 실기기에서 한 번 끝까지 돌려 본 뒤 여기에 넣는다. -->

앱이 MediaPipe로 관절 좌표를 찾아 AI 서버로 보냅니다. AI 서버는 운동 횟수를 세고, DTW로 기준 동작과 비교해 **싱크로율**을 계산합니다.
운동 중에는 횟수를 세고 깊이가 부족한 동작을 화면과 음성으로 알려 주며, 운동이 끝나면 리포트를 보여 줍니다.

| 항목 | 내용 |
| :--- | :--- |
| 구성 | React Native 앱 · Spring Boot 백엔드 · FastAPI AI 서버 · 관리자 웹 |
| 팀 | 3명 |
| 담당 | 백엔드·DB: [@Khyojae](https://github.com/Khyojae)(팀장) / AI 서버와 앱 화면: 팀원 ([역할 분담](./docs/PRD.md)) |
| 현재 상태 | 스토어 출시 준비 중. 실제 사용자는 아직 없음 |

---

## 주요 기능

코드에 만들어져 있는 기능입니다. 실제 휴대폰에서 어디까지 확인했는지는 [현재 한계](#현재-한계)에 적었습니다.

| 기능 | 설명 |
| :--- | :--- |
| **실시간 자세 분석** | 스쿼트는 횟수와 싱크로율, 깊이 점수를 보여 줍니다. 전방 런지는 횟수를 세고 리포트에서 깊이·상체·보폭 점수를 보여 주며, 싱크로율은 계산하지 않습니다. 푸시업은 횟수 세기를 만들었지만 실제 영상으로 확인하기 전이라 꺼 두었습니다 |
| **운동 중 안내** | 횟수를 음성으로 알려 주고, 깊이가 부족해 세지 않은 스쿼트는 이유를 안내합니다. 허리 숙임·뒤꿈치 들림 같은 자세 문제도 알려 주는데, 이 판정 기준은 임시 값입니다. 네트워크가 끊기면 분석을 멈췄다가 다시 연결되면 이어서 진행합니다 |
| **리포트** | 자세가 가장 많이 무너진 구간, 이전 운동과의 차이, 주간 요약을 보여 줍니다. 주간 총평은 Gemini가 쓰고, 출력 검증에 실패하면 미리 준비한 문장을 보여 줍니다 |
| **개인정보 보호** | 운동 중 촬영한 영상은 서버로 보내지 않고 관절 좌표만 보냅니다. 회원이 탈퇴하면 좌표와 사진까지 삭제하고, 실패하면 다시 시도합니다 |
| **관리자 웹** | 운동 종목과 기준 영상, 판정 기준을 관리하고 회원·세션·통계를 조회합니다. 문의 답변, 공지, 신고된 글 처리도 합니다 |
| **모임** | 초대 코드로 모임을 만들고 활동 피드, 응원, 알림을 주고받습니다. 첫 출시 버전에서는 숨겨 둡니다 |

플랭크는 종목으로 등록돼 있지만 분석 기능이 없어 운동을 시작할 수 없습니다.

---

## 아키텍처

```mermaid
flowchart TB
    App["📱 앱 (React Native)<br/>MediaPipe로 관절 좌표 추출"]
    Admin["🖥 관리자 웹"]
    API["Spring Boot API<br/>인증 · 세션 · 리포트 · 모임"]
    NG["nginx<br/>세션별 워커 라우팅"]
    AI["FastAPI AI 서버<br/>워커 3개(기본값) · 횟수 · DTW"]
    DB[("MySQL 8.4<br/>Flyway · 월별 파티션 · outbox")]

    App -->|"REST · JWT"| API
    Admin -->|"REST"| API
    App -->|"관절 좌표 묶음"| NG
    NG --> AI
    API -->|"gRPC · 분석 시작 / 중단 / 재연결"| AI
    AI -->|"gRPC · 좌표 저장 / 완료 결과"| API
    API --- DB
    API -.-> G["Gemini<br/>주간 총평"]
    API -.-> E["Expo Push"]
    API -.-> M["Prometheus · Grafana"]
```

- **관절 좌표는 앱에서 추출합니다.** 처음에는 사진을 서버로 보냈지만, 실기기에서 사진 간격이 1.3~2초까지 벌어져 운동 횟수를 놓쳤습니다. 지금은 앱이 좌표만 보내고 서버가 자세를 판정합니다([ADR-0014](./docs/adr/0014-detect-pose-on-device-keep-analysis-on-server.md)).
- **AI 서버는 프로세스를 여러 개 띄웁니다.** Python GIL 때문에 프로세스 하나로는 CPU 코어를 하나밖에 쓰지 못합니다. 같은 세션의 요청은 nginx가 항상 같은 워커로 보냅니다([ADR-0002](./docs/adr/0002-split-ai-server-into-3-processes.md)).
- **세션 종료 알림은 Transactional Outbox로 보냅니다.** AI 서버가 잠시 멈춰도 알림이 사라지지 않고 다시 전송됩니다([ADR-0001](./docs/adr/0001-use-transactional-outbox-for-session-end-notification.md)).

서비스 연동 구조는 [`docs/architecture/`](./docs/architecture/README.md), 설계 결정은 [`docs/adr/`](./docs/adr/README.md)에 정리했습니다.

---

## 대표 문제 해결 3가지

### 1. AI 서버가 멈춰도 운동 종료 알림이 사라지지 않게 함

- **문제**: 운동을 끝내면 AI 서버에 알려야 결과를 받습니다. 그 순간 AI 서버와 연결이 끊기면 알림이 사라지고, 끝낸 운동이 실패로 남을 수 있었습니다.
- **해결**: 세션 종료와 알림을 한 트랜잭션에 저장하고, 별도 작업이 성공할 때까지 간격을 늘려 가며 다시 보냅니다(Transactional Outbox). 10번 모두 실패하면 관리자가 다시 보냅니다.
- **결과**: AI 서버를 멈춘 채 운동을 끝내도 종료 요청은 0.14초 안에 끝났습니다. AI 서버를 되살리자 10초 안에 알림이 전달되고 운동이 정상 완료됐습니다.
- **한계**: 멈춘 것이 아니라 재시작된 AI 서버는 세션을 잊습니다. 이때는 알림이 전달돼도 결과를 받지 못합니다. 운동 중에 재시작된 경우는 3번에서 다룹니다.

[ADR-0001](./docs/adr/0001-use-transactional-outbox-for-session-end-notification.md) · [장애 실험](./docs/decisions/outbox-reliable-messaging.md)

### 2. 쓰기가 느린 원인이 디스크가 아니라 락 대기인 것을 찾음

- **문제**: 부하를 늘려도 자세 데이터의 저장 속도가 오르지 않았습니다. `fsync`를 줄이면 3.47배 빨라져 디스크가 원인이라고 결론 냈습니다.
- **원인**: 부하 테스트가 모든 요청을 세션 하나에 보내고 있었습니다. 요청 30,000건 중 29,999건이 같은 행의 락을 기다렸습니다.
- **결과**: 실제 사용처럼 10개 세션으로 나누자 락을 기다린 요청은 40건으로 줄고, 처리량은 초당 **267건에서 1,013건**이 됐습니다. 코드가 빨라진 것이 아니라 측정을 바로잡은 결과입니다.
- **판단**: 여러 세션에서는 `fsync`를 줄여도 1.03배 차이뿐이었습니다. 데이터를 잃을 위험이 있는 이 설정은 적용하지 않았습니다.

[세션 분산 측정](./loadtest/results/session-spread-aws-2026-08-17/README.md) · [정정 과정(#166)](https://github.com/Shadowfit/init/issues/166)

### 3. 운동 중 AI 워커가 죽어도 이어서 셀 수 있게 함

- **문제**: 운동 중에 AI 워커를 강제로 종료해 봤습니다. 워커는 몇 초 만에 다시 떴지만 세션은 45초가 지나도 돌아오지 않았습니다. 첫 실험에서는 이미 끝낸 2회까지 결과에서 사라졌습니다.
- **원인**: 좌표는 앱에서 AI 서버로 바로 갑니다. 백엔드는 장애를 알 수 없어, 만들어 둔 세션 재연결 기능이 한 번도 실행되지 않았습니다.
- **해결**: 장애를 알 수 있는 앱이 재연결을 요청합니다. «세션 없음»이 5초 이어지면 요청하고, 세 번 해도 안 되면 멈추고 알려 줍니다.

| 로컬에서 각 30회 실험(앱의 재연결 코드 사용) | 기다리기만 함 | 재연결 요청 |
| :--- | :--- | :--- |
| 세션 회복 | 45초 동안 못 함 | 종료 후 **8.1초**(가장 느릴 때 9.1초) |
| 다음 회차를 셈 | 못 함 | 종료 후 **11.5초**(가장 느릴 때 12.1초) |
| 앱이 센 회차 | 종료 전까지만 남음 | 모두 한 번씩 기록 |

- **한계**: 끊긴 동안 쉬지 않고 계속하면 4~6회를 놓칩니다. 실기기에서는 아직 재지 않았습니다.

[실험 기록](./loadtest/results/ai-worker-kill-app-2027-01-02/README.md) · [첫 실험](./loadtest/results/ai-worker-kill-session-2026-12-06/README.md)

---

## 그 밖의 측정과 해결

| 작업 | 결과 | 기록 |
| :--- | :--- | :---: |
| 온라인 스키마 변경 | 쓰기가 멈추는 시간 **69초 → 0.36초** (EC2 · 1,000만 행) | [결과](./loadtest/results/online-ddl-aws-2026-08-12/README.md) |
| 오래된 데이터 삭제 | 파티션 삭제로 약 800만 행 **18.6분 → 1.8초** (로컬 · 1억 행) | [조건](./docs/portfolio/realmysql-experiments.md#drop-partition-625x) |
| 백업 복구 | 논리 백업 **21분**, 물리 백업 **174초** (EC2 · 1억 행) | [결과](./loadtest/results/backup-restore-aws-2026-08-13/README.md) |
| 동시 세션 | **135개까지 p95 0.2초 이내**, 200개에서 포화 (EC2 · AI 워커 3개) | [결과](./loadtest/results/pose-frames-capacity-xlarge-ceiling-2026-12-17/README.md) |
| 운동 시작 중복 | 동시에 두 번 눌러도 세션은 하나. 이전 스냅숏 대신 최신 값을 읽도록 `FOR SHARE` 적용 | [테스트](./backend/src/test/java/com/shadowfit/service/exercise/SessionStartSnapshotRaceTest.java) |
| AI 워커 장애 전파 | 워커별로 서킷 브레이커를 나눠, 한 워커의 장애가 다른 워커 호출을 막지 않음 | [ADR-0003](./docs/adr/0003-split-circuit-breaker-per-ai-worker.md) |

> 성능은 모두 합성 데이터로 측정했습니다. DB 측정은 MySQL 8.0에서 진행했으며, 시간은 장비에 따라 달라집니다. 복제와 저장량 축소를 포함한 전체 결과와 조건은 [성능 측정 요약](./docs/portfolio/one-pager.md)에, 다른 장애 사례는 [장애 유형 정리](./docs/portfolio/failure-modes.md)에 있습니다.

---

## 배포와 운영

- **배포**: `main`에 병합하면 GitHub Actions가 테스트와 이미지 빌드를 거칩니다. 저장소 변수 `DEPLOY_ENABLED`를 켜 두면 AWS EC2에 배포합니다. 배포 후 상태 확인에 실패하면 이전 버전으로 되돌립니다.
- **인프라**: EC2 1대와 네트워크, 권한, 알람을 Terraform으로 관리합니다. HTTPS는 nginx가 처리하고, SSH 포트는 열지 않습니다.
- **백업**: 매일 덤프를 만들고 5분마다 binlog를 S3로 보냅니다. 서버를 잃은 상황을 가정한 복구 훈련에서는 6분 16초가 걸렸습니다. 당시 DB는 거의 비어 있었습니다([백업·복구](./docs/21-backup-and-restore.md)).
- **모니터링**: Prometheus와 Grafana로 세션, outbox, AI 워커 상태를 확인합니다. 서비스 중단, 디스크 부족, 백업 누락은 알람으로 받습니다([`monitoring/`](./monitoring/README.md)).
- **Kubernetes 실습**: 같은 서비스를 로컬 클러스터에 올려 백엔드 2대 구성, 중앙 로그, 분산 추적을 실험했습니다. 운영 환경에는 쓰지 않습니다([`infra/k8s-lab/`](./infra/k8s-lab/README.md)).

배포 구성과 절차는 [`infra/README.md`](./infra/README.md)에 있습니다.

---

## 현재 한계

- **실제 사용자가 없습니다.** AWS에 배포하고 롤백과 복구까지 확인했지만, 사용자 트래픽을 받아 본 적은 없습니다.
- **횟수를 적게 세는 경우가 있습니다.** 정답을 사람이 센 평가용 스쿼트 영상 16개를 초당 15·5·2장으로 분석한 48판 중 30판이 정확했고, 나머지는 실제보다 적게 셌습니다. 정면에서 찍은 영상 9판은 모두 틀렸습니다. 영상이 적고 좌표를 휴대폰이 아닌 PC에서 뽑았으므로 일반 사용자의 정확도로 읽을 수 없습니다([자료와 다시 돌리는 방법](./ai-server/tests/fixtures/rep_accuracy/README.md)). 자세 판정의 정확도는 아직 측정하지 못했습니다.
- **실제 휴대폰 확인이 부족합니다.** 지금 구조(앱에서 관절 추출)에서 실제 횟수와의 비교, 발열·배터리, 세트·휴식, 자세 안내를 휴대폰에서 아직 확인하지 않았고 저가형 기기도 마찬가지입니다([#1303](https://github.com/Shadowfit/init/issues/1303)). 관절 추출 속도가 초당 2장보다 느린 기기에는 지원하지 않는다고 안내합니다.
- **출시 전에 할 일이 남아 있습니다.** 비밀번호 재설정과 공지·문의는 만들었지만, 재설정 메일을 보낼 SMTP 업체와 운영 도메인을 아직 정하지 않았습니다. 개인정보 처리방침과 약관은 법률 검토를 받지 않은 [초안](./docs/legal/README.md)입니다. 남은 일은 [출시 준비 문서](./docs/tasks/38-product-readiness-improvements.md)에 있습니다.

---

## 기술 스택

| 영역 | 사용 기술 |
| :--- | :--- |
| 앱 | React Native · Expo · TypeScript · Zustand · TanStack Query · MediaPipe |
| 백엔드 | Java 21 · Spring Boot 4.2 · MySQL 8.4 · Flyway · gRPC · Micrometer |
| AI 서버 | Python · FastAPI · DTW(dtaidistance) · MediaPipe(기준 영상 분석) · gRPC |
| 관리자 웹 | React · Vite · TypeScript |
| 인프라 | AWS EC2 · Terraform · Docker Compose · nginx · GitHub Actions · Prometheus · Grafana |

---

## 실행하기

백엔드와 AI 서버, MySQL은 Docker Compose로 한 번에 실행합니다.

```bash
git clone https://github.com/Shadowfit/init.git
cd init
cp .env.example .env   # JWT_SECRET, INTERNAL_API_TOKEN 등 필요한 값 입력
docker compose up -d
```

앱은 따로 실행합니다. 브라우저에서 확인하는 방법이 가장 간단합니다.

```bash
cd frontend
npm ci
npm run web
```

스마트폰에서는 네이티브 모듈을 쓰기 때문에 Expo Go로 자세를 분석할 수 없습니다. [개발용 앱 빌드 가이드](./docs/20-eas-build-guide.md)를 참고해 주세요.
설치부터 실행까지 전체 과정은 [`docs/14-how-to-run.md`](./docs/14-how-to-run.md)에 있습니다.

<details>
<summary>서비스별로 실행하기</summary>

```bash
# 백엔드 (dev 프로파일에서만 Swagger와 SQL 로그가 켜짐)
cd backend && ./gradlew bootRun --args='--spring.profiles.active=dev'
# Swagger: http://localhost:8080/swagger-ui.html

# AI 서버
cd ai-server && pip install -r requirements.txt && uvicorn app.main:app --reload

# 관리자 웹
cd admin-web && npm ci && npm run dev

# Prometheus · Grafana (기본 실행에는 포함되지 않음)
docker compose --profile obs up -d
```

</details>

---

## 테스트

| 영역 | 실행 명령 |
| :--- | :--- |
| 백엔드 | `cd backend && ./gradlew test` |
| AI 서버 | `cd ai-server && python -m pytest tests` |
| 앱 화면 | `cd frontend && npm test` |

최신 실행 결과는 맨 위의 CI 배지에서 확인합니다. 백엔드는 기본적으로 H2로 테스트하고, 동시성과 마이그레이션은 Testcontainers로 띄운 MySQL에서 확인합니다.
PR을 올리면 변경한 영역의 테스트와 보안 검사가 실행되고, 모두 통과해야 `main`에 병합할 수 있습니다. 자세한 내용은 [테스트 가이드](./docs/18-testing-guide.md)에 있습니다.

---

## 폴더 구조

| 폴더 | 내용 |
| :--- | :--- |
| `frontend/` | React Native 앱 |
| `backend/` | Spring Boot API 서버 |
| `ai-server/` | FastAPI 자세 분석 서버 |
| `admin-web/` | 관리자 웹 |
| `api/` | REST API 명세(OpenAPI). 앱과 관리자 웹의 타입을 만드는 데 사용 |
| `proto/` | 백엔드와 AI 서버가 함께 쓰는 gRPC 명세 |
| `infra/` | Terraform, 배포 스크립트, 알람, Kubernetes 실습 |
| `mysql/` | MySQL 설정과 개발용 데이터. 스키마 변경 이력은 백엔드의 Flyway로 관리 |
| `nginx-ai/` | AI 워커 라우팅 설정 |
| `monitoring/` | Prometheus·Grafana 설정과 대시보드 |
| `loadtest/` | 부하 테스트 스크립트와 측정 결과 |
| `docs/` | 설계·결정·운영 문서 |

---

## 더 읽을 문서

| 문서 | 내용 |
| :--- | :--- |
| [성능 측정 요약](./docs/portfolio/one-pager.md) | 측정 결과와 수치별 조건 |
| [장애 유형 정리](./docs/portfolio/failure-modes.md) | 서비스별로 생길 수 있는 장애와 영향 범위 |
| [ADR](./docs/adr/README.md) · [결정 과정](./docs/decisions/) | 설계 결정과 검토한 대안 |
| [API 설계](./docs/07-api-design.md) · [DB 설계](./docs/05-database-design.md) · [에러 코드](./docs/17-error-codes.md) | 백엔드 참고 문서 |
| [제품 요구사항](./docs/PRD.md) | 기능 목록과 진행 상황 |
