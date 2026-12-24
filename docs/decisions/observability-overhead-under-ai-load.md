# 관측 스택을 함께 띄울 때의 비용(Q5): AI 부하에서는 아직 측정하지 않음

작성일: 2026-08-28
상태: **설계만 함. 실행 여부 미결정**
대상: AI에 부하가 걸렸을 때 `docker compose --profile obs`(`prometheus`·`grafana`·`mysqld-exporter`)가
`shadowfit-ai`의 처리량·CPU에 주는 영향
관련 문서: [`./ai-coresidency-capacity.md`](./ai-coresidency-capacity.md) §1 Q5·§3 팔 D·§11(從 R9 등록) ·
[`./ai-load-budget.md`](./ai-load-budget.md) §0 상태줄 · [`../../loadtest/AWS-RIDE-ALONG.md`](../../loadtest/AWS-RIDE-ALONG.md) §1 從 R9 ·
[[feedback_measure_design_needs_repeats]] · [[project_loadtest_env_constraint]]

---

## 0. 배경: 절반은 이미 측정함

Q5는 `ai-coresidency-capacity.md` §1에서 처음 정했습니다. *"관측 스택을 같이 올리면 얼마를 더
먹나 — 2026-08-08에 obs를 분리한 이유가 이것인데, 비용을 숫자로 적은 적이 없습니다."*

2026-08-18 세션 분산 측정에서 **쓰기 경로(HTTP 세션 시작·저장)는** 확인했습니다.
처리량 차이는 **−0.05%**(측정 간 편차보다 작음), 관측 스택 CPU는 **1% 미만**이었습니다. 하지만 그 문서 §H5에는
*"AI 부하 기준 Q5는 그대로 빈칸이다 — 두 부하는 병목이 다르다."*라고 적혀 있습니다.

**이 문서에서는 AI 부하일 때의 측정을 설계합니다.**

### 병목이 다를 수 있는 이유

쓰기 경로의 병목은 MySQL 커밋(fsync·락 대기)이라 CPU에 여유가 있습니다. 관측 스택이 CPU를 조금
더 써도 병목(디스크 I/O)에는 영향이 없습니다. AI 경로는 다릅니다. `ai-process-ceiling-cause.md` §8에서
확인했듯이 **AI 프로세스는 GIL 때문에 CPU를 거의 한계까지 씁니다**(rho≥0.939, 순수 파이썬
경로는 정확히 1.04 vCPU에서 멈춤). 이미 CPU가 병목이면 `docker stats`·
`mysqld_exporter`가 값을 수집할 때도 같은 자원(CPU 사이클, cgroup 스케줄러 큐)을 두고 AI와
경쟁합니다. 쓰기 경로의 "1% 미만"이 AI 경로에서도 그대로라고 볼 수 없습니다.

---

## 1. 새로 만들 것은 없음: 조건 D가 이미 rig에 있음

`ai-coresidency-capacity.md` §3의 비교 조건(A 유휴 동거·B ghz 부하·C CPU 제한·**D = C + 관측 스택**) 중
**조건 D(팔 D)는 이미 코드에 있습니다.**

```
# loadtest/results/coresidency-2026-08-15/coresidency_sweep.sh:183
D) $SSH "cd $REPO_DIR && docker compose -f docker-compose.yml -f docker-compose.cap.yml --profile obs up -d" ;;
```

`--profile obs`로 올라가는 서비스는 `docker-compose.yml`에 정해져 있습니다. `prometheus`(v3.1.0)·
`grafana`(v11.5.1)·`mysqld-exporter`(v0.16.0) 셋 다 `profiles: ["obs"]`입니다.

**새 rig을 만들 필요 없이, 기존의 8레벨 라틴 방격 측정에 조건 D를 켜서 다시
돌리면 됩니다.** 2026-08-16에 조건 D를 뺀 이유는 기술 문제가 아니라 **비용**이었습니다
(아래 §3).

### 부하 경로 (§2에서 정한 것을 그대로 사용)

```
부하기 ──POST /api/v1/pose (8000, AI_PUBLIC_TOKEN)──> AI 컨테이너
                                                        │ rep 완성 시
                                                        ↓ gRPC SavePoseDataBatch
                                                     Spring ──> MySQL
```

`load_ai.py`(AI 프레임 부하)와 ghz `SavePoseDataBatch`(Spring·MySQL 부하, rep 상태와 상관없이
따로 보내는 부하)를 씁니다. 둘의 비율은 §2에서 **임의로 정한 값**이고 실제 사용 비율이
아니라는 점도 같습니다.

---

## 2. 판정 기준: 측정 조건을 줄임

원래 설계의 8레벨(부하 크기) × 조건(C/D)을 모두 다시 재는 것은 Q5 하나를 확인하기에는 너무 많습니다.
"+19판·+42분"이 전체 측정에 조건 D를 넣었을 때의 추정치입니다. Q5에서 알고 싶은 것은 몇 %인지이므로
**부하 크기를 바꿔 볼 필요 없이 조건 C와 D만 비교하면** 됩니다.

| | 값 |
|---|---|
| 부하 수준 | **하나로 고정.** 8레벨 측정의 plateau 근처(조건 B가 267.6~316.5 fps로 포화된 수준). CPU 경합이 가장 심해 관측 스택의 비용도 가장 잘 보입니다. 부하가 낮으면 차이가 없어도 관측 스택이 가벼워서인지 CPU에 여유가 있어서인지 구분할 수 없습니다 |
| 조건 | **C**(CPU 제한 있음, obs 없음) vs **D**(CPU 제한 있음, obs 있음). [#212](https://github.com/Shadowfit/init/issues/212)·[#214](https://github.com/Shadowfit/init/issues/214) 적용 상태를 그대로 씁니다. CPU 제한이 없는 A/B는 필요 없습니다 |
| 반복 | **조건마다 최소 3회, 순서를 바꿔서**(C D / D C / C D). [[feedback_measure_design_needs_repeats]]. 원래 측정에서 조건 A의 값이 2시간 동안 +16% 달라졌으므로, 순서를 바꾸지 않으면 시간에 따른 변화와 조건 차이를 구분할 수 없습니다 |
| 지표 | AI 처리량(fps, `load_ai.py` 자체 카운터) · AI CPU%(`docker stats`) · (있으면) `frame_path` 계측 구간별 지연 |
| 유효 조건 | 8레벨 측정과 같음. 검출 성공률 단언, setup_fail 0 |

이렇게 줄이면 **3~4회 × 회당 수 분 = 총 20~30분** 정도로 예상합니다(8레벨 전체 측정의
"+19판·+42분"보다 훨씬 작습니다). 계산한 값이고 측정한 값은 아닙니다. 정확한 시간은
`coresidency_sweep.sh`의 회당 지속시간 설정을 확인해야 알 수 있습니다.

---

## 3. 할 만한가: 하지 않는 것도 선택지

**이 측정이 없어서 정하지 못하는 것은 지금 없습니다.** `ai-coresidency-capacity.md`의 다른 다섯 질문(Q1~Q4,
그리고 §6의 "2라운드 판정")은 모두 끝났습니다. 실제 배포(`docker-compose.prod.yml`)에서는
이미 관측 스택을 `--profile obs`로 분리해 필요할 때만 켭니다.
이 실험은 그 결정을 다시 확인하거나 바꾸려는 것이 아니라
**빠진 숫자 하나를 채우는 것**입니다.

도움이 되는 경우:
- **포트폴리오**: "AI CPU가 이미 GIL로 포화된 워크로드에서 관측 오버헤드를 측정으로
  검증했다"고 쓸 수 있습니다. 근거 없이 "관측 스택은 가볍다"고 적은 곳이 있다면 측정값으로 바꿀 수 있습니다
- **운영 판단**: 부하가 plateau 근처까지 올라갔을 때(장애 대응 중 관측 스택을 평소보입니다
  많이 볼 때 등) 관측 때문에 AI가 더 느려지는지 측정값으로 답할 수 있습니다

도움이 적은 경우:
- 쓰기 경로 결과(−0.05%, 1% 미만)를 보면 관측 스택은 이미 가벼운 편입니다.
  AI 경로에서도 결과가 크게 다르지는 않을 것으로 봅니다(차이가 있더라도 정도의
  문제일 가능성이 높습니다)
- AWS 측정을 새로 준비하는 시간(부트스트랩·시딩·리허설)이 실제 측정 시간(20~30분)보다
  깁니다. 다른 측정(예: [`ai-worker-load-soak-experiment.md`](./ai-worker-load-soak-experiment.md))과
  **함께** 하면 준비 시간을 나눌 수 있지만, 이것만 하기에는 준비가 더 큽니다

**추천: 따로 하지 말고, 다음에 같은 사양(CPU 제한이 있는 c7i.4xlarge 또는 비슷한 서버)의 EC2를
띄울 때 從 항목으로 함께 측정합니다.** [`AWS-RIDE-ALONG.md`](../../loadtest/AWS-RIDE-ALONG.md) §1 從 R9로
이미 등록했습니다. 이 문서는 등록한 항목의 실행 설계이고, 서버를 새로 켤 근거는 아닙니다.

---

## 4. 미결정 (사용자 확인 필요)

- [ ] **실행 여부**: §3에서 추천한 대로 다음 從 측정과 함께 할지, 지금 따로
  할지
- [ ] **서버 사양**: 원래 측정(c7i.4xlarge, 16 vCPU)과 사양이 같아야 조건 C의 CPU 제한 설정
  (`AI_CPUS`/`MYSQL_CPUS`/`BACKEND_CPUS` 비율 4:2:2)이 그대로 의미가 있습니다. 최근에는
  c7i.2xlarge(8 vCPU)로 옮겨 측정했으므로(#570 컨테이너 CPU 제한 이후) 이 실험만 원래
  사양으로 돌아갈지 정해야 합니다
- [ ] **부하 수준**: §2의 "8레벨 스윕의 plateau 근방"이 정확히 어느 레벨인지는
  `coresidency_sweep.sh`의 레벨 정의를 다시 확인해 정해야 합니다(이 문서에서는 방향만 정했습니다)

---

## 결정 로그

- 2026-08-28: 설계 초안. 새 rig이 필요 없다는 것(조건 D가 `coresidency_sweep.sh`에 이미
  있음)과 "+19판·+42분"이라는 기존 추정이 8레벨 전체 측정 기준이라는 것을
  확인했습니다. Q5만 확인하려면 조건 C와 D를 3~4회(부하 수준 하나) 비교하면 충분하다고 보고
  조건을 줄였습니다. 이 실험이 없어서 정하지 못하는 것은 없다고 §3에 적고,
  다음 從 측정과 함께 하는 쪽을 추천했습니다(결정은 아님).
