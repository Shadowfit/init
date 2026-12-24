# 아키텍처·설계 개선 후보 — 서버 한 대 구조와 코드 설계에서 무엇을, 언제 바꿀 것인가

작성일: 2026-12-07
상태: 🟡 **후보와 추천 순서까지. 항목별 채택은 사용자 confirm 뒤.** 확정된 것은 하나 — **RDS 는 쓰지 않는다**(비용, 2026-12-07 사용자 확정).
연관: [`./on-device-pose-detection.md`](./on-device-pose-detection.md)(A안 — 이 문서 §1 의 전제) ·
[`./architecture-review-2026-08-11.md`](./architecture-review-2026-08-11.md)(8월 회고 — 결함·다시 조립한다면) ·
[`../adr/0008-defer-redis-introduction.md`](../adr/0008-defer-redis-introduction.md) ·
[`./binlog-shipper-ops.md`](./binlog-shipper-ops.md)

---

## 0. 지금 구조

`docker-compose.prod.yml` 기준으로 mysql, shadowfit-backend, shadowfit-ai(프로세스 3개), ai-nginx, admin-web, edge(Caddy)가 **EC2 한 대**에 있다. MySQL 데이터는 별도 EBS 볼륨이다. DAU 100~1,000 규모에서는 합리적인 구성이고, 아래는 «언제 필요해지는가» 와 함께 적는다.

## 1. A안(ADR-0014)과 함께 단순해지는 것

- **AI 프로세스 3개 · ai-nginx · 스티키 라우팅(`X-AI-Worker`) · 워커별 서킷브레이커**: MediaPipe 추론이 CPU 를 많이 쓰고 Python 이 프로세스당 코어 하나만 쓰기 때문에 생긴 구조다([ADR-0002](../adr/0002-split-ai-server-into-3-processes.md), [ADR-0003](../adr/0003-split-circuit-breaker-per-ai-worker.md), [`ai-sticky-routing.md`](./ai-sticky-routing.md)). A안으로 추론이 폰으로 가면 판정은 가벼운 계산이라 **프로세스 하나로 충분할 가능성이 크다** — 실측으로 확인한 뒤 걷어낸다.
- **세션 상태 내구성**: 운동 중 상태(`SessionStateRegistry`)가 AI 프로세스 메모리에만 있다([`session-resume-and-ai-state.md`](./session-resume-and-ai-state.md), 8월 회고 «최대 결함»). 프로세스가 하나가 되면 rep 이 끝날 때마다 상태를 DB 에 남겨 재시작 뒤에도 이어 가게 만들기가 쉬워진다.
- **`joint_coordinates`**: 저장만 하고 아무도 안 읽는다([`../tasks/32-deferred-items.md`](../tasks/32-deferred-items.md) P5). A안에서 좌표 형식이 바뀔 때, 세션이 끝나면 압축 파일 하나로 S3 에 올리는 방식으로 바꾸면 DB 크기·백업 시간·디스크 비용이 준다.

## 2. 서버를 2대 이상으로 늘리기 전에 바꿀 것

Spring 에 «이 인스턴스만 아는 상태» 가 세 군데 있다.

| 위치 | 지금 | 2대가 되면 | 개선안 |
|---|---|---|---|
| 피드 사진 | 서버 디스크 `./data/feed-photos` (`FeedPhotoStorage`) | 다른 인스턴스에 올린 사진이 안 보인다 | S3 + 서명된 URL. `/feed-photos/**` 가 인증 없이 열려 있는 문제(링크가 새면 누구나 본다)도 같이 닫힌다 |
| 트레이너 실시간 연결 | 메모리 `TrainerConnectionRegistry` (SseEmitter 맵) | 다른 인스턴스에 붙은 트레이너에게 못 보낸다 | 인스턴스 간 전달(Redis pub/sub 등) |
| 로그인 시도 제한 | 메모리 `FixedWindowCounter` (Caffeine) | 인스턴스 수만큼 한도가 늘어난다 | 공유 카운터(Redis) 또는 edge(Caddy)에서 제한 |

`TrainerConnectionRegistry` 주석도 «지금 규모에서는 해당하지 않는 제약» 이라고 적고 있다. 이 셋이 ADR-0008 이 미뤄 둔 **Redis 를 다시 검토할 계기**다. 스케줄러는 이미 ShedLock 이라 여러 대여도 안전하다.

피드 사진 S3 이전은 확장과 무관하게 보안 문제를 닫으므로 지금 해도 이득이다(2~3일). → 2026-12-24 구현: 새 사진은 비공개 버킷에 저장하고, 앱에는 12~24시간 뒤 만료되는 서명 주소를 준다. 사진은 계속 백엔드가 내려준다(S3 주소를 직접 주지 않는다). 옛 사진은 옮기지 않고 디스크에서 읽으므로, 서버를 2대로 늘리기 전에는 옮겨야 한다. 버킷 생성(`terraform apply`)은 아직 안 했다.

## 3. DB 는 서버에 두고 복구력을 높인다 (RDS 없이)

| RDS 로 얻었을 것 | RDS 없이 | 지금 상태 | 비용 |
|---|---|---|---|
| 사고 직전 시점 복구(PITR) | binlog 를 몇 분마다 S3 로 반출 | [`binlog-shipper-ops.md`](./binlog-shipper-ops.md) — 방향(직접 구현)만 정했고 D1~D8 미확정 | S3 몇 센트 |
| 자동 백업 | XtraBackup + S3(있음) + EBS 스냅샷 | 백업 스크립트 있음. EBS 스냅샷 자동화(DLM)는 Terraform 에 없음 | 월 $1~3 |
| 서버 교체 | 데이터 EBS 볼륨을 새 서버에 다시 붙임 | 볼륨 분리 완료, 2026-12-05 복구 훈련에서 «MySQL 먼저» 순서 자동화 | 0 |

binlog 반출기를 붙일 때는 «PITR 을 안 쓴다» 를 전제로 둔 `sync_binlog=0` 판단([`pool-cliff-vs-concurrency.md`](./pool-cliff-vs-concurrency.md))도 다시 본다.

## 4. 무중단 배포

지금은 같은 서버에서 컨테이너를 다시 띄워 배포 중 잠깐 끊긴다([`../tasks/31-production-readiness-plan.md`](../tasks/31-production-readiness-plan.md) §3-2 TODO). **서버 한 대에서도** Spring 컨테이너를 하나 더 띄우고 헬스체크 통과 뒤 Caddy upstream 을 넘기는 블루/그린으로 끊김을 없앨 수 있다. 스키마 변경은 «추가 먼저, 삭제는 다음 배포» 로 나눈다(Flyway). DB 를 옮기지 않으므로 RDS 결정과 충돌하지 않는다. → 2026-12-24 구현: Caddy upstream 을 바꾸는 대신, 새 이미지의 여벌을 같은 네트워크 이름으로 먼저 띄우고 본체를 교체한다([`../19-deployment.md`](../19-deployment.md) §3.3). 운영 서버에서는 아직 돌려 보지 않았고, 여벌을 띄울 메모리가 남는지도 그때 확인한다.

## 5. 추천 순서 (결정 아님)

1. 피드 사진 S3 이전 — 보안과 확장 준비를 한 번에, 2~3일
2. A안 진행하며 AI 구조 정리 — 프로세스 하나, 라우팅 제거, 좌표 S3
3. binlog 반출기 마무리 + EBS 스냅샷(DLM)
4. 무중단 배포(단일 호스트 블루/그린)
5. Redis — 서버가 실제로 2대 필요해질 때

## 6. 코드 설계 — 프론트·백엔드·AI 서버

2026-12-07 에 코드로 확인했다. §1~5 의 인프라 이야기와 겹치지 않는 것만 적는다.

### 프론트엔드

- **운동 화면이 파일 하나·함수 하나에 몰려 있다.** `frontend/app/(tabs)/exercise.tsx` 가 1,147줄이고 거의 전부가 `ExerciseScreen` 함수 하나다. 1~55줄 import·종목 판별, 56~655줄 로직(상태 28개, effect 15개, ref 12개 — 카메라 촬영, 프레임 전송 반복, 세션 시작·종료·재개, 음성 안내, 오류 처리), 656~887줄 JSX, 888~1147줄 스타일. 문제는 서로의 상태를 참조하는 로직 600줄이다. 역할별 훅(`useExerciseSession`, `useFrameSender`, `useVoiceFeedback`)으로 나누고, 세션 흐름(준비 → 시작 중 → 운동 중 → 종료 중 → 완료/오류)은 `useReducer` 상태 머신으로 바꿔 불가능한 상태를 없앤다. `useFrameSender` 를 사진 전송·좌표 전송 두 구현으로 두면 A안의 두 경로 병행이 훅 교체로 끝난다. 보고서 `report/[id].tsx`(802줄)와 홈 `(tabs)/index.tsx`(735줄)도 같은 패턴이다.
- **React Query 를 설정만 하고 안 쓴다.** `lib/queryClient.ts` 만 있고 `useQuery` 를 쓰는 화면이 0개다. 화면마다 `useEffect` 로 직접 불러와 캐시·재요청·로딩·오류 처리를 따로 만든다. UX 점검의 «데이터 오기 전 0일·0% 로 보임» 도 여기서 나온다. 조회는 `useQuery` 로, 운동 종료 뒤엔 관련 쿼리를 한 번에 무효화한다. → 2026-12-24: 홈·모임·마이는 그 사이 `queryClient.fetchQuery` 로 캐시를 쓰고 있었다. 로딩·실패·재시도를 묶은 `lib/useFocusQuery.ts`(`useQuery` 기반)를 만들어 다음 운동 추천·운동 약속·리포트를 옮겼다. 나머지 화면은 손볼 때 옮긴다.
- **API 타입을 손으로 쓴다.** `types/` 822줄. 백엔드 응답이 바뀌면 조용히 어긋난다. springdoc 이 이미 있으니 CI 에서 dev 프로파일로 OpenAPI 명세를 뽑아 TypeScript 타입을 생성(openapi-typescript 등)하면 어긋남이 빌드 오류가 된다.
- **디자인 토큰이 없다.** UX 점검에서 라임색 직접 사용 159곳, 접근성 역할이 빠진 공용 Button, 팔레트 밖 색이 나왔다. 색·글자 크기를 토큰으로 묶고 공용 컴포넌트를 정리하면 그 지적들이 함께 고쳐진다.
- **테스트가 7개다**(백엔드 192, AI 43). 훅으로 나누면 운동 화면 로직부터 붙이기 쉬워진다.

### 백엔드

- **현재 체중과 목표 체중이 구분되지 않는다.** `CalorieEstimator` 는 `members.weight` 를 현재 체중으로 쓰는데 온보딩은 이 값을 «목표 몸무게» 로 묻는다. UX 점검 1순위 문제의 원인은 문구가 아니라 데이터 모델이다. 현재·목표 체중을 나누고 가능하면 체중 기록을 남긴다. → 2026-12-23 앱이 «현재 몸무게» 를 묻게 고쳐 칼로리 오류는 없앴다. 목표 체중 컬럼과 체중 기록은 그 기능을 만들 때로 남긴다.
- **AI 연동 서비스가 크다.** `ExerciseAnalysisService` 913줄, 의존성 13개 — 세션 시작·종료·재개, 기준 영상 추출, 워커 도달 확인, outbox 재전송을 다 한다. 메서드 이름 `sendAnalysisRequestToFastApi` 는 실제론 gRPC 다. «AI 와 통신하는 부분(인터페이스)» 과 «세션 흐름 조율» 을 나누면 B안처럼 AI 서버가 없어질 때 구현만 바꿔 끼운다.
- **패키지가 기술 기준으로만 나뉜다.** `service/exercise` 에 약 45개 클래스(운동 목록, 출석, outbox, 포즈 데이터 파티션, 기준 영상, 관리자)가 섞여 있고, `service/Analysis` 처럼 대문자 패키지도 있다. 세션·포즈 데이터·출석·기준 영상·outbox(공통 인프라) 같은 도메인 단위로, 파일을 손댈 때마다 조금씩 옮긴다.

### AI 서버

- **종목을 늘리려면 코드를 짜야 한다.** 분석기가 종목마다 클래스(`squat_analyzer`, `lunge_analyzer`)이고, `analyzer_registry.py` 에 `{1: "squat", 2: "lunge"}` 매핑이 박혀 있어 DB 에 있는 플랭크는 분석할 수 없다. 종목을 «어떤 관절 각도가 어느 범위를 오가면 1회» 같은 규칙 데이터로 정의하고 공통 분석기가 읽게 하며, 매핑은 Spring 이 세션 시작 때 DB 값을 넘긴다. 종목 추가가 «규칙 정의 + 기준 영상» 이 되어 출시에 필요한 종목 확장(10개 안팎)의 전제가 된다. B안으로 가도 같은 규칙 데이터를 폰이 읽는다. → 2026-12-24 일부 구현: 종목별 차이를 `analyzer_registry.py` 의 규칙표로 모으고, 각도 범위만으로 횟수를 세는 공통 분석기(`angle_cycle_analyzer.py`)를 더했다. 새 종목은 아직 켜지 않았다 — 각도 기준을 실촬영으로 확인해야 한다. 기준 영상 추출과 백엔드 깊이 분석은 여전히 종목이 박혀 있다.
- **통신 경로가 세 갈래다** — 앱 → AI(HTTP, 프레임), Spring → AI(gRPC, 세션 제어), AI → Spring(gRPC, 결과 콜백). 지금은 필요해서 생긴 구조이고, A안 이후 AI 서버가 가벼워지면 §1 과 함께 단순화 후보다.

### 추천 순서 (결정 아님)

| 순서 | 항목 | 이유 |
|---|---|---|
| 1 | 체중 모델 분리 | UX 1순위 문제의 원인, 작업이 작다 |
| 2 | 종목을 규칙 데이터로 | 출시에 필요한 종목 확장의 전제 |
| 3 | 운동 화면 분리 | A안 작업의 발판 |
| 4 | React Query 적용, 타입 자동 생성 | 화면 품질과 계약 안정성 |
| 5 | 디자인 토큰, 백엔드 서비스·패키지 정리 | 기능 작업하며 조금씩 |

## 결정 로그

- 2026-12-07: 후보 정리. **RDS 미사용 확정**(비용) — 처음 초안의 «RDS 분리» 항목을 §3 «RDS 없이 복구력 높이기» 로 바꿨다. 나머지 항목은 미결정.
- 2026-12-07: §6 코드 설계 후보(프론트·백엔드·AI 서버) 추가. 모두 미결정.
