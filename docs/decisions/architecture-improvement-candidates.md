# 아키텍처 개선 후보 — 서버 한 대 구조에서 무엇을, 언제 바꿀 것인가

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

피드 사진 S3 이전은 확장과 무관하게 보안 문제를 닫으므로 지금 해도 이득이다(2~3일).

## 3. DB 는 서버에 두고 복구력을 높인다 (RDS 없이)

| RDS 로 얻었을 것 | RDS 없이 | 지금 상태 | 비용 |
|---|---|---|---|
| 사고 직전 시점 복구(PITR) | binlog 를 몇 분마다 S3 로 반출 | [`binlog-shipper-ops.md`](./binlog-shipper-ops.md) — 방향(직접 구현)만 정했고 D1~D8 미확정 | S3 몇 센트 |
| 자동 백업 | XtraBackup + S3(있음) + EBS 스냅샷 | 백업 스크립트 있음. EBS 스냅샷 자동화(DLM)는 Terraform 에 없음 | 월 $1~3 |
| 서버 교체 | 데이터 EBS 볼륨을 새 서버에 다시 붙임 | 볼륨 분리 완료, 2026-12-05 복구 훈련에서 «MySQL 먼저» 순서 자동화 | 0 |

binlog 반출기를 붙일 때는 «PITR 을 안 쓴다» 를 전제로 둔 `sync_binlog=0` 판단([`pool-cliff-vs-concurrency.md`](./pool-cliff-vs-concurrency.md))도 다시 본다.

## 4. 무중단 배포

지금은 같은 서버에서 컨테이너를 다시 띄워 배포 중 잠깐 끊긴다([`../tasks/31-production-readiness-plan.md`](../tasks/31-production-readiness-plan.md) §3-2 TODO). **서버 한 대에서도** Spring 컨테이너를 하나 더 띄우고 헬스체크 통과 뒤 Caddy upstream 을 넘기는 블루/그린으로 끊김을 없앨 수 있다. 스키마 변경은 «추가 먼저, 삭제는 다음 배포» 로 나눈다(Flyway). DB 를 옮기지 않으므로 RDS 결정과 충돌하지 않는다.

## 5. 추천 순서 (결정 아님)

1. 피드 사진 S3 이전 — 보안과 확장 준비를 한 번에, 2~3일
2. A안 진행하며 AI 구조 정리 — 프로세스 하나, 라우팅 제거, 좌표 S3
3. binlog 반출기 마무리 + EBS 스냅샷(DLM)
4. 무중단 배포(단일 호스트 블루/그린)
5. Redis — 서버가 실제로 2대 필요해질 때

## 결정 로그

- 2026-12-07: 후보 정리. **RDS 미사용 확정**(비용) — 처음 초안의 «RDS 분리» 항목을 §3 «RDS 없이 복구력 높이기» 로 바꿨다. 나머지 항목은 미결정.
