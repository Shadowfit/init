# 구현 계획: 패턴 분석 API (BE-07)

상태: **완료. 세션1~9를 모두 끝냈습니다** (2026-08-30)
배경: 2학기에 할 일의 우선순위를 정하면서 다른 백엔드 후보([`trainer-live-monitoring.md`](./trainer-live-monitoring.md), [`multiuser-realtime-sync.md`](./multiuser-realtime-sync.md))와 비교해 **1순위로 추천한 항목**입니다. 기존에 하던 DB 쿼리·인덱스 측정([[project_db_portfolio_direction]])과 바로 이어지고, 새 인프라나 큰 리스크 없이 시작할 수 있습니다. 할지 말지가 아니라 **어떻게 할지**를 적었습니다.
관련 문서: `docs/tasks/22-backend-tasks-detail.md` §BE-07(처음 정한 범위), `docs/tasks/24-semester2-plan.md`(Week 7 배치), [[project_synthetic_data_distribution_limit]](이 기능의 가장 큰 리스크)

---

## 1. 이미 정한 범위 (22-backend-tasks-detail.md 기준)

| Endpoint | 내용 |
|---|---|
| `GET /patterns/periodicity` | 사용자가 주로 운동하는 요일/시간대 |
| `GET /patterns/intensity-trend` | 4주간 평균 syncRate·총 분 추세 |
| `GET /patterns/consistency` | 연속 운동일 수, 빠진 날 수 |

- 알고리즘: **단순 통계**(요일별 평균, 시간대별 분포): 클러스터링 아님, 이미 결정됨
- 완료 기준: 3 endpoint 응답 + 최소 4주치 데이터가 있는 사용자에게 의미 있는 결과가 나올 것
- 처음 추정: 8h+ (한 묶음로 잡은 값이라 아래에서 나눴습니다)

---

## 2. 🔴 가장 큰 리스크: 기존 합성 데이터로는 이 기능을 검증할 수 없습니다

[[project_synthetic_data_distribution_limit]]: 기존 부하테스트 rig(`gen_frames.py` 계열)는 **템플릿 하나를 반복해서 복제**하므로 값이 고르게 분포합니다. 그런데 패턴 분석은 **값이 한쪽으로 몰린 것**을 찾는 기능입니다. "특정 요일에 몰려서 운동한다", "최근 4주간 강도가 늘고 있다" 같은 결과는 세션 데이터가 **고르지 않아야** 나옵니다.

→ 기존 부하테스트용 시드 데이터를 그대로 쓰면 세 endpoint 모두 "고르게 분포함"이라는 결과만 나와 검증이 되지 않습니다. 그래서 **패턴이 있는 합성 시드**를 따로 만들어야 합니다. 예를 들어 특정 요일(화·목·토)에 세션이 몰리고 최근 2주는 syncRate가 오르는 시드입니다. 부하테스트 rig와 목적이 다른 **별도 스크립트**이고, §3에 작업 1개로 넣었습니다.

---

## 3. 세션별 구현 계획

| 세션 | 작업 | 단독 | Claude 병행 | 마일스톤 |
|---|---|:--:|:--:|---|
| 1 | 엔드포인트·DTO 설계, `PatternAnalysisController` 골격(3 endpoint) | 2h | 1.5h | 3개 endpoint가 빈 응답이라도 200 반환 |
| 2 | `PatternAnalysisService` — periodicity(요일·시간대 그룹핑 집계) | 3h | 2h | 실데이터 없어도 로직 단위 테스트로 검증 |
| 3 | `PatternAnalysisService` — intensity-trend(4주 윈도우, 주 단위 syncRate·시간 집계) | 2.5~3h | 1.5~2h | |
| 4 | `PatternAnalysisService` — consistency(연속일수·결측일 계산, 날짜 사이의 간격 계산은 윈도우 함수보다 자바 코드가 알아보기 쉬워 애플리케이션에서 하는 편이 나을 수 있음) | 3h | 2h | |
| 5 | `SessionRepository` 시계열 집계 메서드 추가 + **EXPLAIN 검증**(이 프로젝트 관례 — 기존 세션 인덱스로 커버되는지, 새 인덱스 필요한지 판단) | 2.5~3h | 1.5~2h | 쿼리 계획 확인, 풀스캔 여부 판정 |
| 6 | **"패턴이 있는" 합성 시드 스크립트**(§2) — 요일 편중·추세가 있는 4주+ 세션 데이터 생성 | 2~3h | 1.5~2h | 세 endpoint가 "고르게 분포"가 아닌 실제 패턴을 응답으로 냄 |
| 7 | 데이터 부족 시(4주 미만) mock/stub 응답 정책 구현 — 완료 기준에 이미 명시된 요구사항 | 1.5~2h | 1h | 신규 사용자도 500 대신 "데이터 부족" 안내 응답 |
| 8 | 테스트(단위 3종 + 경계 케이스: 0건·4주 미만·정확히 4주) | 3h | 2h | 회귀 방지 |
| 9 | EXPLAIN 결과 + 응답시간 측정 문서화(이 프로젝트의 다른 DB 기능들과 같은 형식, `report-query-explain-2026-08-19` 참고) | 2h | 1.5h | 측정값이 있는 포트폴리오 카드 완성 |
| **합계** | | **≈21.5~24h** | **≈14.5~16.5h** | |

**순서**: 1을 먼저 하고, 2·3·4는 서로 독립이라 함께 할 수 있습니다. 5는 2~4에서 쿼리 형태를 정한 뒤, 6은 2~4의 집계 로직에 필요한 데이터를 안 뒤에 합니다. 7·8은 6 다음, 9는 마지막입니다.

**Claude 병행 기준으로 주당 8h를 쓰면 약 2주** 걸립니다. 트레이너 모니터링(17~19h)보다 작고, 다중사용자 동기화(27~35h)보다 훨씬 작습니다.

---

## 4. 처음 추정(8h+)보다 커진 이유

처음 범위를 적은 문서(`22-backend-tasks-detail.md`)의 "8h+"는 3 endpoint를 구현하는 시간만 잡은 값입니다. 늘어난 부분은 두 가지입니다.
- **§2의 합성 데이터 문제**(+2~3h): 처음 문서에 없던 리스크로, 이 문서에서 새로 찾았습니다
- **EXPLAIN 검증 + 측정 결과 문서화**(+4~5h): 이 프로젝트의 다른 DB 기능에서 해 온 절차를 똑같이 적용했습니다

이 두 가지를 빼면 처음 추정(8h+)과 거의 같습니다. **기능이 커진 것이 아니라 데이터 검증과 측정 문서화를 추가했기 때문**입니다.

---

## 5. 완료 요약 (세션1~9, 2026-08-30)

| 세션 | 결과 | 커밋/문서 |
|---|---|---|
| 1 | `PatternAnalysisController`·`Service` 골격, DTO 3종 | `100eee7` |
| 2 | periodicity(요일·시간대 집계) | `11590ef` |
| 3 | intensity-trend(주 단위 추세) | `fe990b2` |
| 4 | consistency(스트릭·결측일) | `08745cb` |
| 5 | EXPLAIN 검증 — status 조건이 없는 쿼리도 계정의 전체 이력을 읽지 않는 것을 확인, 새 인덱스 불필요 | [`report-query-explain-be07-2026-08-30`](../../loadtest/results/report-query-explain-be07-2026-08-30/README.md) |
| 6 | "패턴 있는" 합성 시드 스크립트, 실 API로 화·목·토 쏠림·상승 추세·스트릭 확인 | [`gen_pattern_seed.py`](../../loadtest/seed/gen_pattern_seed.py) |
| 7 | `sufficientData` 응답 필드(가입 4주 기준) | 서비스·DTO·컨트롤러·테스트 |
| 8 | 리포지토리 3쿼리 경계 케이스 테스트 13개 | `SessionRepositoryPatternAnalysisTest` |
| 9 | 응답시간 측정 — 16세션 vs 2,000세션 계정, 배수 1.1~1.2x(세션5 결론과 일치) | [`response-time-be07-2026-08-30`](../../loadtest/results/response-time-be07-2026-08-30/README.md) |

포트폴리오 카드: [`db-deep-dive.md §2-F`](../portfolio/db-deep-dive.md).

§2의 리스크(합성 데이터 분포 한계)는 세션6에서 전용 시드 스크립트를 만들어 해결했습니다. 기존 부하테스트 rig의 고른 데이터 대신, 화·목·토에 몰리고 4주 동안 상승하는 별도 계정으로 세 endpoint를 검증했습니다.
