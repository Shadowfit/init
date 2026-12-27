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
| 『JVM 밑바닥까지 파헤치기』 (저우즈밍) | 인사이트 2024 | 위와 같은 실험 때. 장별 점검은 3-1 |
| Building Evolutionary Architectures 2판 | **오레일리** 2022 | `service` 패키지의 상호 의존 5쌍을 줄일 때. 규칙 검사는 이미 `ArchitectureTest`에 있음 |
| Threat Modeling | **오레일리** 2020 | 출시 전에 [공격 지점 점검](../decisions/attack-surface-review-2026-12-09.md)을 새 기능까지 넓힐 때 |
| Observability Engineering 2판 | **오레일리** 2026 | 로그와 추적 연결([#1215](https://github.com/Shadowfit/init/issues/1215))을 운영에 넣을지 정할 때. 1판 한국어판은 『데브옵스 엔지니어를 위한 실전 관찰 가능성 엔지니어링』 |
| Implementing Service Level Objectives | **오레일리** 2020 | 실제 사용자가 생긴 뒤. 지금은 분모가 없어 [SLO 문서](../decisions/slo-baseline.md) 6절을 비워 둠 |

### 3-1. 『JVM 밑바닥까지 파헤치기』 목차 점검

2026-12-27에 [YES24 목차](https://www.yes24.com/product/goods/126114513)를 백엔드 설정·코드와 맞춰 봤습니다. 본문은 읽지 않았습니다. 순서는 Claude 제안(사용자 미확정)입니다.

| 장 | 판단 | 이 프로젝트에서 |
|---|---|---|
| 2장 메모리 영역과 메모리 오버플로 | **적용** | 메모리 부족 때 덤프를 남기고 다시 뜨게 함. 힙 75%와 힙 밖 메모리를 더하면 컨테이너 한도를 넘어 50%로 낮춤(아래) |
| 3장 GC와 메모리 할당 | **적용** | 운영 한도에서는 Serial이 골라짐. 옵션으로 명시함(아래) |
| 4장 모니터링과 문제 해결 도구 | **적용** | 이미지가 JRE라 `jcmd`·`jmap`이 없음. 서버를 멈추지 않고 보는 절차를 [알람 대응 문서](../alarm-runbook.md#백엔드-안을-들여다보기)에 넣음 |
| 5장 최적화 사례 | 일부 함 | 누수 찾기([#1221](https://github.com/Shadowfit/init/issues/1221))는 했음, 기동 시간([#1222](https://github.com/Shadowfit/init/issues/1222)) |
| 7장 클래스 로딩 | 실험 때 | 클래스 공유 아카이브로 기동 시간 줄이기(#1222) |
| 11장 JIT와 AOT | 실험 때 | 기동 직후가 느린 이유를 볼 때. 네이티브 이미지로 바꿀 계획은 없음 |
| 12장 메모리 모델, 가상 스레드 | 지금은 안 함 | 동시 DB 작업 수는 커넥션 풀이 정함. Java 21은 `synchronized` 안에서 기다리면 가상 스레드가 묶이는데 SSE 전송과 아웃박스 기록이 이 모양 |
| 13장 스레드 안전성과 락 | 점검함, 안 바꿈 | 직접 쓴 락은 두 곳. 아래 «락 점검» |
| 1·6·8·9·10장 | 해당 없음 | JDK 빌드, 클래스 파일 구조, 바이트코드, 컴파일러 플러그인. 배경 지식으로만 |

**운영과 같은 한도(1,024MB, CPU 2개)에서 확인한 결과**(2026-12-27, 개발 PC의 Docker, 각 1판. 이미지는 12-24 빌드. 운영 서버에서 본 것은 아님)

한도는 [A2 실험 스크립트](../../infra/ops-lab/a2-memory/rig.sh)가 운영과 같다고 적은 값입니다.

- **GC는 Serial입니다.** JVM은 CPU 2개 이상, 메모리 1,792MB 이상일 때만 G1을 고릅니다([Oracle 문서](https://docs.oracle.com/en/java/javase/21/gctuning/ergonomics1.html)). 1,791MB에서는 Serial, 1,792MB에서는 G1이었습니다. [G1과 ZGC 비교](../../loadtest/results/gc-compare-2026-08-26/README.md)는 2,048MB에서 쟀으므로 그 결론은 이 한도에 그대로 쓸 수 없습니다.
- **힙 75%는 1,024MB에 다 들어가지 않습니다.** 가벼운 부하 뒤 힙 밖에 잡힌 메모리가 284MiB였습니다(메타스페이스 121, 심볼 49, 코드 49 등). 힙 최대 768MiB와 더하면 한도를 넘습니다.

| 힙 비율 | 힙을 처음부터 끝까지 채우면 | 메모리 |
|---|---|---|
| 75% (바꾸기 전) | 기동 중 강제 종료(OOMKilled, 종료 코드 137) | 1,024MiB 초과 |
| 60% | 기동과 가벼운 부하를 버팀 | 944MiB. 여유 80MiB라 `/tmp` 업로드 최대치(128MiB)는 못 담음 |
| **50% (지금)** | `/tmp`까지 가득 채우고 부하를 줘도 버팀 | 979MiB. 여유 45MiB |

평소에는 드러나지 않습니다. 같은 부하에서 GC 뒤 남은 힙은 약 107MB였고, 옵션을 바꾸지 않은 컨테이너는 죽지 않았습니다. 다만 누수로 힙이 커지면 `OutOfMemoryError`가 나기 전에 컨테이너가 먼저 죽을 수 있어, 75%에서는 힙 덤프 옵션을 넣어도 덤프가 남지 않을 수 있었습니다.

진행:

1. **했음, 배포 전**(2026-12-27 사용자 확정). `docker-compose.prod.yml`에서 힙을 50%로 낮추고 GC를 `-XX:+UseSerialGC`로 명시했습니다. 백엔드 한도를 1,792MB 이상으로 올리면 GC를 다시 정합니다. 배포한 뒤 실제 메모리를 확인합니다. 여유 45MiB는 가벼운 부하에서 나온 값입니다. 3번 실험에서 부하를 더 주자 힙이 찼을 때 앱만 844~886MiB를 써, `/tmp`까지 차면 여유가 10~52MiB입니다.
2. **했음, 배포 전**(2026-12-27). 힙이 모자라면 덤프를 남기고 끝난 뒤 다시 뜹니다.
   - 처음에는 압축하지 않고 쓰게 했는데, 실제 백엔드에서는 덤프를 쓰다가 강제 종료된 적이 있어 압축하게 바꿨습니다(3번 실험).
   - 처음 확인은 같은 한도에서 메모리를 바닥내는 작은 프로그램으로 했습니다. 힙 494MiB를 다 채우자 520MB 덤프를 1.2초에 쓰고 종료 코드 3으로 끝나 다시 떴습니다. 컨테이너 강제 종료는 없었습니다. 그 뒤 두 번 더 죽었지만 덤프는 처음 것 하나만 남았습니다.
   - 덤프는 백업되지 않는 루트 디스크에 소유자만 읽게 두고 7일 뒤 지웁니다. 둘 곳과 7일은 Claude 선택(사용자 미확정)입니다.
   - 대신 큰 요청 하나가 힙을 다 써도 서버 전체가 다시 뜹니다.
3. **했음**(2026-12-27). 어떤 누수인지 가린 채 13판을 돌려 덤프와 지표만으로 모두 자리를 맞혔습니다([E3 결과](../../loadtest/results/ops-lab-e3-leak-2026-12-27/README.md)). 덤프는 서버 안에서 이름만 요약해 봅니다. 커넥션 누수를 미리 알리는 장치가 없다는 것도 확인했습니다. 그래서 운영에 HikariCP 누수 감지를 60초로 켰습니다(2026-12-27 사용자 확정).

**락 점검**(2026-12-27)

- `TrainerConnectionRegistry`: 회차 저장이 커밋된 직후, DB 연결을 돌려주기 전에 트레이너 화면으로 씁니다. 상대가 읽지 않으면 이 쓰기가 막혀 저장 스레드와 DB 연결이 묶입니다. 다만 165바이트 이벤트를 읽지 않는 상대에게 보내 보니 11,169건(약 1.8MB)이 쌓인 뒤에야 막혔습니다. 커널의 소켓 버퍼만 잰 값입니다. 운동 중에는 나오기 어려운 수라 그대로 둡니다. 좌표처럼 큰 데이터를 이 길로 보내게 되면 모임 웹소켓처럼 연결마다 전송 스레드를 나눕니다.
- `AbstractOutboxPublisher`: 보낸 결과를 묶어 기록하는 동안 락을 쥡니다. 같은 묶음을 두 번 기록하지 않으려는 것이라 그대로 둡니다.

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
