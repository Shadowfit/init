# 비슷한 포트폴리오 비교: 채울 키워드와 강조할 차별점

상태: **조사와 분석 완료. 무엇을 만들지는 사용자가 확인한 뒤 정합니다**
작성: 2026-06-14
대상: 백엔드(Spring) 신입 포지션. "DB 역량을 더 보여 주려면 무엇을 추가할까"를 정하려고 비슷한 포트폴리오가 무엇을 내세우는지 웹에서 조사했습니다. **서류에서 눈에 띄게 채울 키워드**와 **면접에서 차별점으로 설명할 깊은 경험**을 나눴습니다.
근거: deep-research(검색 5각도 → 소스 fetch → claim별 3표 적대 검증). 검증을 일부만 끝낸 상태에서 멈췄습니다(남은 claim ~60, high-confidence 84). **전체적인 결론은 믿을 수 있지만, 출처가 하나뿐인 수치(46배·23초 등)는 참고만 합니다.**
관련 문서: [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md), [`../portfolio/db-deep-dive.md`](../portfolio/db-deep-dive.md) §0.3, [`./db-portfolio-roadmap.md`](./db-portfolio-roadmap.md), [`./report-read-path.md`](./report-read-path.md), [`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md) §②b, [`./reference-style-and-caching.md`](./reference-style-and-caching.md)

> ✅=조사로 확인, 🔶=정정/주의, 🟢=드문 차별점으로 확인, ⬜=계획. **무엇을 만들지는 사용자가 확인한 뒤에만 표시합니다.**

---

## 0. 한 줄 요약

비슷한 백엔드 신입 포트폴리오는 **거의 같은 주제**(선착순 쿠폰 동시성·Redis·인덱스·N+1·부하테스트·keyset)를 내세웁니다. 이 프로젝트에 **없는 흔한 키워드는 Redis 캐싱과 keyset 페이지네이션 둘**이고, 서류에서는 있는 편이 좋습니다. **이미 더 깊게 다룬 차별점은 projection(over-fetch 측정)과 실제 문제/잠재 문제를 나눈 분류**입니다. **두 가지는 바로잡습니다.** ① MVCC/동시성은 *흔한 주제*라 문제를 찾은 과정과 솔직한 측정으로만 차별화할 수 있습니다. ② 시계열을 깊게 다룬 사례는 피트니스 분야에서 드물지만 *규모의 한계*가 있으므로 과장하지 않습니다.

**"포트폴리오에 자주 나오는 것"과 "면접에서 꼭 묻는 것"은 다릅니다.** 키워드는 *서류에서 눈에 띄기 위해* 채우고, 깊이와 솔직한 측정은 *면접에서 차별화*하는 데 씁니다.

---

## 1. (a) 채울 키워드: 둘 다 있는 편이 좋음

| 키워드 | 리서치 근거 | 판정 |
|---|---|---|
| **keyset/no-offset 페이지네이션** | 신입 포트폴리오에 자주 나옴. OFFSET 3,900만 구간 ≈23초 vs keyset ≈0.5ms(≈46배), 100만 행 page 5000 OFFSET ≈3.2초 vs 커서 ≈0.003초 일정. 데이터가 바뀔 때 OFFSET에서 생기는 중복/누락 버그도 keyset에서는 생기지 않음 | ✅ **should-have. 없으면 감점** |
| **Redis 캐싱** | 가장 흔한 주제(TTL·cache stampede·캐시-DB 정합성·분산락). cache-aside가 표준 패턴, prod 목표 hit rate 95%+ | ✅ **베이스라인** |

**주의**: Redis를 다룬 글은 대부분 **동작 원리만 쓰고 부하 검증은 TODO로 남겼습니다.** 단순 TTL 캐시만 쓰면 얕아 보입니다. **cache stampede(PER 등)와 세션 완료 시 캐시 무효화 정합성**까지 다뤄야 차별점이 됩니다. ([`./reference-style-and-caching.md`](./reference-style-and-caching.md)에서 "로컬 Caffeine 충분, 수평확장 시 Redis"라고 본 것과 이어집니다)

---

## 2. (b) 강조할 차별점: 얼마나 드문지 확인한 결과와 정정 2건

| 이 프로젝트의 강점 | 조사 결과 |
|---|---|
| **projection / fat 컬럼 over-fetch −98.7%** ([조건](../portfolio/realmysql-experiments.md#projection-98-7)) | 🟢 **드묾.** 피트니스/신입 포트폴리오의 DB는 대부분 basic CRUD까지만 다룸(복잡한 쿼리는 NativeQuery로 처리). fat JSON over-fetch를 측정한 사례는 거의 없음<br>⚠️ 말할 때는 조건도 함께 밝힘. **정상 조회에서는 이 쿼리를 쓰지 않음**(precompute·폴백 전용), 컬럼이 3개일 때의 값 |
| **실제 문제와 잠재 문제를 나눈 분류 + 절대 TPS가 아닌 변화량** | 🟢 **드묾.** 수준 높은 Redis 글도 동작 원리만 쓰고 부하 검증은 하지 않음(TODO). 측정해서 분류한 사례가 실제로 드묾 |
| **시계열 적재를 깊게 다룬 것(피트니스 분야)** | 🟢 이 분야에서는 드묾 ⚠️ **단 규모의 한계 주의**(§2.2) |
| **MVCC/lost-update 동시성** | 🔶 **정정**(§2.1) — 흔한 주제라 주제만으로는 차별화되지 않음 |

### 2.1 정정 ①: 동시성은 주제가 아니라 문제를 찾은 과정으로 차별화

MVCC·격리수준·lost-update는 **선착순 쿠폰처럼 흔한 주제**입니다. 주제를 다뤘다는 것보다 다음 두 가지가 차별점입니다.
- **(1) 선착순 쿠폰을 따로 붙이지 않고 이 서비스(여러 사용자의 세션)에서 실제로 생긴 문제를 다룬 점**
- **(2) 실제로 발생한 경우와 발생하지 않은 경우(실재/잠재)를 나눠 측정한 점**

→ 면접에서는 "MVCC 했어요"라고만 말하지 않습니다 ❌. "**선착순 쿠폰을 따로 만들지 않고, 운동 세션에서 생긴 동시성 문제를 찾아 발생한 경우와 발생하지 않은 경우를 나눠 측정했습니다**"라고 말합니다 ✅
근거: [`./report-read-path.md`](./report-read-path.md) §5, 메모리 `feedback_state_assumption_design_to_it`(DAU 1,000 가정 교차사용자 동시성).

### 2.2 정정 ②: 시계열은 드문 주제지만 규모의 한계를 밝힘

조사에서 찾은 TSDB(TimescaleDB/InfluxDB) 도입 기준은 다음과 같습니다.
- 수십억 행 / 디바이스 1,000개×10초 = **일 8,640만 행 → MySQL 2~3개월 내 붕괴**
- TSDB 네이티브 압축 **90~95% 절감**, 시간 범위 쿼리는 범용 RDB의 약점

이 프로젝트의 **~750행/세션은 이 기준보다 훨씬 작고**, 시계열 DB보다 "MySQL+JSON" 방식에 가깝습니다. → **"시계열 대용량 처리"라고 과장하지 않습니다.**
이렇게 설명합니다: *"TSDB가 자동으로 해 주는 일(다운샘플·retention·working-set/버퍼풀)을 그보다 작은 규모에서 MySQL로 직접 구현하고 측정했다"*.
근거: 메모리 `project_loadtest_env_constraint`(절대 RPS는 의미가 없고 변화량만 봄), `project_synthetic_data_distribution_limit`.

> 참고: 시계열에서 흔히 쓰는 방식은 **continuous aggregate + 단계별 retention(raw→압축→삭제)입니다**. 이 프로젝트의 **precompute + raw TTL**([`./report-read-path.md`](./report-read-path.md) §6)과 같은 생각입니다. 면접에서는 "TimescaleDB의 continuous aggregate를 MySQL에서 직접 구현한 셈"이라고 설명할 수 있습니다.

---

## 3. 키워드와 깊이는 목적이 다름

조사에서 하나 더 알게 된 것은 **"포트폴리오에 자주 나오는 것"과 "면접에서 꼭 묻는 것"이 다르다**는 점입니다. 한 면접 질문 목록에는 부하테스트·EXPLAIN·keyset·TPS·fetch join이 **질문으로 나오지 않았습니다**(스택과 포지션에 따라 다름). N+1·Redis·MSA는 개념을 설명하라는 질문으로 자주 나왔습니다.

| 방법 | 목적 | 항목 |
|---|---|---|
| **키워드 채우기** | 서류에서 눈에 띄기 | Redis 캐싱, keyset 페이지네이션 |
| **깊이+솔직한 측정** | 면접에서 차별화 | projection, 실재/잠재 분류, 서비스에서 실제로 생긴 동시성 문제 |

→ [`./report-read-path.md`](./report-read-path.md) §8의 후보에 맞춰 보면 **precompute는 깊이, Redis·keyset은 키워드**에 해당합니다.

---

## 4. 미결정 (사용자 확인 필요)

- [ ] **precompute 시작**: 차별점·깊이. ②③⑥ 동시 해결 + 주/월 집계([`./report-read-path.md`](./report-read-path.md) §8)
- [ ] **Redis 캐싱 추가**: 서류용 키워드. 단순 TTL에 그치지 않고 stampede/무효화 정합성까지
- [ ] **keyset 페이지네이션**: 서류용 키워드. 캘린더/히스토리 뷰(④ 복합 인덱스)에 넣기 좋음
- [x] **시계열 설명 정정 반영**(2026-07-16): `portfolio-narrative.md` §4·§5에 "TSDB 자동화 패턴을 임계 이하 MySQL로 측정"과 규모의 한계를 반영했습니다
- [ ] **동시성 설명 정정 반영**: 주제를 다뤘다는 것보다 서비스에서 생긴 문제를 실재/잠재로 나눈 과정으로 설명

---

## 5. 조사 결과를 어디까지 믿을 수 있나

- deep-research는 적대 검증을 일부만 끝낸 상태에서 멈췄습니다. **전체적인 결론**(자주 나오는 키워드·분야에서 드문 주제·TSDB 도입 기준)은 여러 출처를 비교해 확인했으므로 믿을 수 있습니다.
- **출처가 하나뿐인 수치**(OFFSET 46배·23초·압축 90~95%·8,640만 행/일)는 참고만 합니다. 포트폴리오나 면접에서 이 프로젝트의 수치처럼 말하지 않고, 직접 측정한 값만 인용합니다([`../portfolio/realmysql-experiments.md`](../portfolio/realmysql-experiments.md)).
- 인용을 모두 담은 리포트가 필요하면 deep-research를 이어서 할 수 있습니다(resume).

---

## 6. 관련 문서
- [`./report-read-path.md`](./report-read-path.md): 리포트 읽기 경로 점검(§6 precompute, §8 후보)
- [`../portfolio/portfolio-narrative.md`](../portfolio/portfolio-narrative.md): 포트폴리오 구성(시계열·동시성 정정을 반영할 문서)
- [`../portfolio/db-deep-dive.md`](../portfolio/db-deep-dive.md) §0.3: "차별점은 문제를 가진 게 아니라 측정한 것"
- [`./reference-style-and-caching.md`](./reference-style-and-caching.md): 캐싱(로컬 vs Redis) 검토
- [`./db-portfolio-roadmap.md`](./db-portfolio-roadmap.md): DB 포트폴리오 로드맵
