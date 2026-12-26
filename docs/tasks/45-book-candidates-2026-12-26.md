# 45. 책에서 가져와 적용할 후보

작성: 2026-12-26. **후보 목록입니다. 무엇을 할지는 아직 정하지 않았습니다.** 순서는 Claude 제안(사용자 미확정)입니다.

`main`(`3100f056`)의 문서와 코드에서 빈 곳을 먼저 찾고, 그 주제를 다루는 책을 붙였습니다. 책은 소개 글과 목차만 확인했고 본문은 읽지 않았습니다. 그래서 «적용할 일»은 책을 인용한 것이 아니라 이 프로젝트에 맞춘 제안입니다.

## 1. 이미 적용한 책

| 책 | 적용한 것 | 남은 것 |
|---|---|---|
| 『Real MySQL 8.0』 | 인덱스, 락, 파티션, JSON, 옵티마이저 실험([실험 기록](../portfolio/realmysql-experiments.md)) | 압축·암호화는 하지 않음. 수치는 8.0에서 잰 값 |
| 김영한 JPA · 토비의 스프링(관점 점검) | 동시 수정 덮어쓰기와 모임 N+1([#1299](https://github.com/Shadowfit/init/pull/1299)), 계층 규칙 검사([#1301](https://github.com/Shadowfit/init/pull/1301)), 테스트 DB 분리([#1312](https://github.com/Shadowfit/init/pull/1312)) | 관리자 신고 목록 N+1, `ExerciseAnalysisService`의 AI 호출 분리 |

`docs`에 이름이 나오는 책은 『Real MySQL 8.0』뿐입니다. 오레일리 책을 근거로 적은 문서는 찾지 못했습니다.

## 2. 먼저 볼 책

| 순서 | 책 | 출판 | 이 프로젝트의 빈 곳 |
|---|---|---|---|
| 1 | Designing Data-Intensive Applications 2판 (Kleppmann, Riccomini) | **오레일리** 2026 | AI 서버가 재시작하면 보내지 못한 운동 결과를 잃음 |
| 2 | 『머신러닝 시스템 설계』 (칩 후옌) | **오레일리** 2022 / 한빛미디어 2023 | 정확도 검사 영상이 적고 한쪽으로 치우침 |
| 3 | 『Release의 모든 것』 2판 (마이클 나이가드) | Pragmatic 2018 / 한빛미디어 2023 | 재시도 상한과 과부하 때 요청을 덜어 내는 기준이 없음 |
| 4 | 『단위 테스트』 (블라디미르 코리코프) | Manning 2020 / 한국어판 있음 | 테스트는 많지만 버그를 잡는 힘은 재지 않음 |

### 2-1. DDIA 2판: 결과를 잃지 않고 전달하기

- **근거**: [A5 실험](../../loadtest/results/ops-lab-a5-result-loss-2026-12-24/README.md)에서 백엔드가 끊긴 사이 AI 서버가 죽거나 재시작하자 기다리던 결과 135건을 모두 잃었습니다. 정상 배포로 재시작해도 같았습니다.
- **지금**: 백엔드 → AI 방향은 아웃박스가 지킵니다. AI → 백엔드 방향은 메모리에서만 재시도합니다.
- **적용할 일**: 보낼 결과와 좌표를 AI 서버에서 파일로 남기고, 다시 뜨면 이어 보냅니다. 실험에서 파일 저장은 한 건에 중앙값 2ms였고, 완료 결과만 남겨서는 부족했습니다.
- **끝난 기준**: A5를 다시 돌려 유실이 0건이고, 같은 결과가 두 번 와도 한 번만 반영됩니다.
- **설계**: [AI 결과 파일 보관](../decisions/ai-result-spool.md)(2026-12-27 구현, 배포 전). 좌표를 두는 기간과 지우는 시점도 여기에 있습니다.

### 2-2. 『머신러닝 시스템 설계』: 정확도 검사를 믿을 수 있게 만들기

- **근거**: 횟수 검사 영상 20개가 모두 스쿼트입니다. `normal_01`·`normal_02`는 횟수 세기를 고칠 때 쓴 영상이라 새 영상에서의 정확도를 보여 주지 못합니다.
- **적용할 일**
  1. `cases.csv`에 «개발용»과 «평가용»을 나누는 칸을 두고 결과를 따로 냅니다.
  2. 전체 비율 대신 촬영 방향, 조명, 맨몸·바벨 같은 조건별로 봅니다. 촬영 방향별 결과는 [문서 44](44-improvement-candidates-2026-12-26.md) 2절에 있습니다.
  3. 틀린 자세 영상([#1304](https://github.com/Shadowfit/init/issues/1304))과 런지([#1305](https://github.com/Shadowfit/init/issues/1305))를 찍을 때 이 구분을 처음부터 넣습니다.
- **주의**: [판정 오류 신고](../decisions/verdict-report.md)는 틀렸다고 느낀 회차만 모입니다. 정확도를 내는 데 섞지 않습니다.
- 모델 학습과 배포를 다루는 장은 지금 필요 없습니다. 판정은 학습 모델이 아니라 각도 규칙으로 합니다.

### 2-3. 『Release의 모든 것』: 장애가 번지지 않게 하기

원서의 안정성 패턴을 지금 상태와 맞춰 봤습니다. 문서와 메모를 훑은 결과이며 코드 전체를 점검한 것은 아닙니다.

| 패턴 | 지금 |
|---|---|
| Timeouts | 있음. [DB 소켓 타임아웃](../decisions/db-socket-timeout.md), gRPC 호출 제한 5초 |
| Circuit Breaker | 있음. [워커별 서킷](../adr/0003-split-circuit-breaker-per-ai-worker.md) |
| Steady State | 있음. [아웃박스 정리](../decisions/outbox-retention-cleanup.md), 좌표 파티션 |
| Shed Load | 로그인 같은 일부 기능의 요청 제한은 있음. 서버 전체가 과부하일 때 덜어 내는 기준은 찾지 못함 |
| Governor | 자동 작업의 속도 제한. 따로 점검하지 않음 |

- **근거**: [A6 실험](../../loadtest/results/ops-lab-a6-reconnect-2026-12-24/README.md)에서 실패할 때마다 끝없이 재시도하면 서버가 다시 켜져도 관찰한 약 125초 안에 회복하지 못했습니다(8판 모두). 사람이 직접 다시 여는 방식은 62~65초에 회복했습니다.
- **적용할 일**: 앱에 자동 재시도를 넣기 전에 «최대 2~3번, 무작위 간격, 그 뒤에는 사람이 누르기»를 규칙으로 적습니다. 지금 앱은 대부분의 조회에 자동 재시도가 없어 급하지는 않습니다.
- **하지 않을 것**: 느린 호출로 서킷을 여는 기준. [A4 실험](../../loadtest/results/ops-lab-a4-slow-ai-2026-12-24/README.md)에서 3초 지연 때 실패가 0건에서 24건으로 늘었습니다.

### 2-4. 『단위 테스트』: 테스트가 버그를 잡는지 보기

- **근거**: 커버리지는 보고만 하고, 코드를 일부러 틀리게 바꿔 테스트가 실패하는지 보는 도구(PIT 등)는 의존성에 없습니다.
- **적용할 일**: 횟수 세기나 추천 계산처럼 입력과 출력이 분명한 코드 한 곳에만 이 검사를 돌려 봅니다. 살아남은 변경을 보고 테스트를 더하거나 지웁니다. 이 검사는 책이 아니라 Claude가 고른 방법입니다.
- **끝난 기준**: 한 묶음의 결과와 걸린 시간을 보고 넓힐지 정합니다. CI에는 바로 넣지 않습니다.

## 3. 필요할 때 볼 책

| 책 | 출판 | 언제 |
|---|---|---|
| Optimizing Cloud Native Java 2판 | **오레일리** 2024 | 누수 찾기([#1221](https://github.com/Shadowfit/init/issues/1221))와 기동 시간([#1222](https://github.com/Shadowfit/init/issues/1222)) 실험 때. 운영 설정에서 힙 덤프 옵션을 찾지 못했음 |
| Building Evolutionary Architectures 2판 | **오레일리** 2022 | `service` 패키지의 상호 의존 5쌍을 줄일 때. 규칙 검사는 이미 `ArchitectureTest`에 있음 |
| Threat Modeling | **오레일리** 2020 | 출시 전에 [공격 지점 점검](../decisions/attack-surface-review-2026-12-09.md)을 새 기능까지 넓힐 때 |
| Observability Engineering 2판 | **오레일리** 2026 | 로그와 추적 연결([#1215](https://github.com/Shadowfit/init/issues/1215))을 운영에 넣을지 정할 때. 1판 한국어판은 『데브옵스 엔지니어를 위한 실전 관찰 가능성 엔지니어링』 |
| Implementing Service Level Objectives | **오레일리** 2020 | 실제 사용자가 생긴 뒤. 지금은 분모가 없어 [SLO 문서](../decisions/slo-baseline.md) 6절을 비워 둠 |

## 4. 지금은 권하지 않는 책

- **Efficient MySQL Performance(오레일리)**: 인덱스, 트랜잭션, 복제 지연은 『Real MySQL 8.0』 실험과 복제 실험에서 이미 다뤘습니다.
- **쿠버네티스, 카프카, 마이크로서비스 책**: 운영은 서버 한 대와 Docker Compose입니다. 책에 맞추려고 구조를 키우게 됩니다.

## 5. 책을 적용하는 방법

1. 빈 곳이나 실험 결과를 먼저 적고, 그 주제의 장만 읽습니다.
2. 바꾸기 전에 «끝난 기준»을 정합니다.
3. 결과 문서에 책 이름과 장, 책과 다르게 한 점을 적습니다. 읽지 않은 장은 적지 않습니다.

## 6. 책 정보를 확인한 곳

2026-12-26에 확인했습니다. 『단위 테스트』 한국어판의 출판사는 확인하지 못했습니다. 오레일리 사이트에는 «AI를 사용하여 번역» 이라고 적힌 한국어판도 있으니(DDIA 2판, Threat Modeling) 살 때 번역자를 확인합니다. 다른 책의 한국어판은 검색에서 찾지 못했다는 뜻이지 없다는 뜻은 아닙니다.

- [DDIA 2판 저자 소개](https://martin.kleppmann.com/2026/03/24/designing-data-intensive-applications-2e.html) · [오레일리 한국어판(AI 번역)](https://www.oreilly.com/library/view/-/0642572336219/)
- [머신러닝 시스템 설계](https://www.oreilly.com/library/view/-/9791169210850/)
- [Release It! 2판 목차](https://pragprog.com/titles/mnee2/release-it-second-edition/) · [Release의 모든 것 2판](https://ridibooks.com/books/443001250)
- [Unit Testing](https://www.manning.com/books/unit-testing) · [한국어판을 소개한 글](https://yozm.wishket.com/magazine/detail/2206)
- [Optimizing Cloud Native Java](https://oreilly.com/library/view/optimizing-cloud-native/9781098149338)
- [Building Evolutionary Architectures](https://www.thoughtworks.com/insights/books/building-evolutionaryarchitectures-second-edition)
- [Threat Modeling](https://oreilly.com/library/view/threat-modeling/9781492056546) · [Observability Engineering 2판](https://www.oreilly.com/library/view/observability-engineering-2nd/9781098179915/)
- [Implementing Service Level Objectives](https://www.oreilly.com/library/view/implementing-service-level/9781492076803) · [Efficient MySQL Performance](https://www.oreilly.com/library/view/efficient-mysql-performance/9781098105082/)
