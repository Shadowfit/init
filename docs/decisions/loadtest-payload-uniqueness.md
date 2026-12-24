# 부하 페이로드를 매번 다르게 만드는 방법: 멱등 키 때문에 rig의 쓰기가 저장되지 않는 문제

작성일: 2026-08-17
상태: **ㄴ 채택(2026-08-17 사용자 확인, §6)**. 같은 날 측정해 3,000요청이 모두 저장되는 것을 확인했습니다(§7)
대상: [#271](https://github.com/Shadowfit/init/issues/271)을 고치는 **방법**과 각각의 장단점
관련 문서: [`./session-spread-sweep.md`](./session-spread-sweep.md)(P5) ·
[`./pose-batch-idempotency-implementation.md`](./pose-batch-idempotency-implementation.md)(멱등 설계) ·
[`../../loadtest/AWS-RIDE-ALONG.md`](../../loadtest/AWS-RIDE-ALONG.md) ·
[#272](https://github.com/Shadowfit/init/issues/272) · [#273](https://github.com/Shadowfit/init/issues/273)

---

## 0. 문제

`uk_pose_event (session_id, rep_number, timestamp_sec, created_at)`를 추가하면서
([`V6__add_pose_data_idempotency_key.sql:66`](../../backend/src/main/resources/db/migration/V6__add_pose_data_idempotency_key.sql)),
**부하 rig이 보내는 두 번째 요청부터는 행이 저장되지 않습니다.** 네 열이 모두 상수이기 때문입니다.

| 열 | 상수인 이유 |
|---|---|
| `session_id` | 레벨에 따라 정해집니다 |
| `rep_number` | 생성기가 이 필드를 **보내지 않습니다** → proto3 기본값 **0** ([`gen_batch_multi.py`](../../loadtest/ghz/gen_batch_multi.py)) |
| `timestamp_sec` | `f*0.1` 고정. `downsample()`이 결정적이라 남는 5프레임도 같습니다 ([`PoseDataService.java:191`](../../backend/src/main/java/com/shadowfit/service/exercise/PoseDataService.java)) |
| `created_at` | **세션 시작 시각**. 세션당 값이 하나이고, 이 값으로 중복을 구분합니다 (`PoseDataService.java:87`) |

`ON DUPLICATE KEY UPDATE`는 에러가 아니라 **성공**입니다. `fail=0`이고 RPS도 정상으로 나와
표만 보면 알 수 없습니다. 자세한 내용은 [#271](https://github.com/Shadowfit/init/issues/271)에 있습니다.

🔴 **멱등을 되돌리는 방법은 다루지 않습니다.** 멱등은 [#188](https://github.com/Shadowfit/init/issues/188)에서
채택했고 파티셔닝 때문에 `created_at`이 키에 들어간 것도 이미 정한 내용입니다.
여기서는 **rig을 어떻게 고칠지**만 다룹니다.

---

## 1. 제약: 값만 바꾸면 안 되는 이유

**측정 (2026-08-17, `gen_batch_multi.py`로 직접 생성):**

| 항목 | 크기 |
|---|---:|
| 메시지 **1개**(세션 1개 · 25프레임) | **54,086 B** |
| 현행 배열(세션 100개) | **5,408,502 B** |

ghz에는 다음 성질이 있습니다(`runner/data.go`).

1. 배열은 **`RequestNumber % len(배열)`** 순서로 돌아가며 씁니다. 그래서 레벨이 순환 주기가 됩니다
2. 🔴 **데이터에 템플릿이 있으면 캐시를 쓰지 않습니다.** `ExecuteData()`를 JSON 파싱 **전에**
   실행하므로 **요청마다 데이터 전체**에 템플릿을 적용하고 다시 파싱합니다

②가 가장 큰 제약입니다. 목표 처리량을 4차 baseline **649.4 RPS**로 잡으면 다음과 같습니다.

| 데이터 크기 | 초당 템플릿·파싱량 |
|---|---:|
| 5.4MB (현행 배열) | **3.5 GB/s** ← 처리할 수 없습니다 |
| 54KB (메시지 1개) | **35 MB/s** |

**배열을 키워서 중복을 없앨 수도 없습니다.** 중복이 0이 되려면 배열 원소 수가 요청 수 이상이어야 하는데
`N_REQ=30,000`이면 **1.6GB**입니다.

---

## 2. 선택지

### ㄱ. 현행 배열 + 템플릿: ❌ 할 수 없음

배열은 그대로 두고 `repNumber`만 `{{.RequestNumber}}`로 바꿉니다. 수정은 가장 적지만
**요청마다 5.4MB를 다시 파싱**합니다(§1-②). 대상 서버보다 부하 발생기가 먼저 한계에 닿습니다.

### ㄴ. 메시지 1개 + 템플릿 라우팅: 🟢 추천

배열을 없애고 **메시지 하나**만 둡니다. 세션은 배열 순서 대신 **템플릿 계산**으로 고릅니다.
ghz는 [sprig](http://masterminds.github.io/sprig/) 함수를 지원하므로 `add`·`mod`를 쓸 수 있습니다.

```
"sessionId": {{ add 901 (mod .RequestNumber <레벨>) }}
"repNumber": {{ .RequestNumber }}
```

- **라우팅 결과가 같습니다.** `mod`로 계산하면 배열을 차례로 쓸 때와 같은 세션이 나옵니다.
  레벨 1은 `mod 1` = 항상 901이라 «단일 핫세션» 조건도 그대로 표현됩니다
- 데이터가 **54KB**라 템플릿 비용이 100배 적습니다(§1)
- `rep_number`가 요청마다 달라져 유니크 키 4열 중 하나가 **반드시 바뀝니다**

🔴 **대신 비용이 새로 생깁니다.** 초당 35MB의 템플릿·파싱이 필요합니다. 2026-08-17 §T에서
「부하기는 천장이 아니다」를 확인했지만 **템플릿이 없던 조건**이었습니다. 이번 조건에도
그대로 적용할 수 없으므로 **리허설에서 부하 발생기 CPU와 달성 rate를 먼저 봅니다.**

### ㄷ. 배열 확대 + `N_REQ` 축소: 🟡 가능하지만 측정 시간이 줄어듦

배열 원소를 「세션 × 반복」으로 늘리고 요청 수를 그만큼 줄입니다. 템플릿을 쓰지 않으므로 ghz가
데이터를 **한 번만** 파싱합니다(캐시 유지). 대신 `N_REQ`가 줄어듭니다.
`N_REQ=30,000`은 [`session-spread-sweep.md` §8](./session-spread-sweep.md)에서
**측정 시간이 스크레이프 간격보다 짧아지지 않도록** 고른 값입니다. 3,000으로 줄이면 162MB
페이로드를 매번 올려야 하고 측정 시간이 10분의 1로 짧아집니다.

### ㄹ. 유니크 키를 빼고 측정: ❌ 반대

운영에 있는 키를 없애고 재면 **다른 시스템을 재는 것**입니다. 이 키의 비용도
아직 측정하지 않았습니다([#272](https://github.com/Shadowfit/init/issues/272)).

---

## 3. 추천: ㄴ, 먼저 리허설로 확인

ㄴ만 **측정 설계를 그대로 유지**합니다(레벨·반복·`N_REQ`). 대신 새 위험이
생기므로 **본 측정 전에 작은 규모로 다음 둘을 확인합니다.**

- 부하 발생기 CPU: 템플릿·파싱이 코어를 얼마나 쓰는지
- **달성 rate vs 목표**: ghz가 요청을 제때 보내지 못하면 서버 처리량이 아니라 **부하 발생기를 재게 됩니다**

둘 중 하나라도 문제가 있으면 ㄷ으로 바꿉니다. 이때 `N_REQ`를 줄이면 **측정 시간이 짧아진다**는 것을 알고
골라야 합니다.

---

## 4. 어느 방법이든 남는 한계

🔴 **baseline 649.4 RPS와 직접 비교할 수 없습니다.** 그 값은 `uk_pose_event`가 **없던**
스키마에서 측정했습니다. 유니크 secondary index는 change buffer를 쓰지 못해 쓰기 경로에 랜덤
읽기가 생겼는데 **그 크기를 측정하지 않았습니다**([#272](https://github.com/Shadowfit/init/issues/272)).

P5에서 그리는 곡선은 **그 안에서는 유효**합니다(같은 스키마에서 레벨끼리 비교).
하지만 「4차보다 낮다/높다」고는 말할 수 없습니다.

---

## 5. 고칠 파일

| 파일 | 고칠 내용 |
|---|---|
| [`loadtest/ghz/gen_batch_multi.py`](../../loadtest/ghz/gen_batch_multi.py) | 템플릿을 남기는 출력 모드. `json.dumps`가 `{{ }}`를 문자열로 감싸므로 **후처리 치환**이 필요합니다 |
| [`sessions_sweep.sh`](../../loadtest/results/session-spread-2026-08-13/sessions_sweep.sh) | 레벨을 배열 크기가 아니라 **템플릿 인자**로 넘깁니다 |
| [`conn_ridealong.sh`](../../loadtest/results/session-spread-2026-08-13/conn_ridealong.sh) | 같은 페이로드를 쓰므로 함께 고칩니다 |
| [`gen_batch.py`](../../loadtest/ghz/gen_batch.py) | 단일 핫세션 측정에도 같은 문제가 있습니다(P2에서 씁니다) |

[#273](https://github.com/Shadowfit/init/issues/273)의 작은 결함 4건도 **같은 파일들**에 있어 한 번에 고치는 편이 쌉니다.

---

## 6. 결정 (2026-08-17 사용자 확인)

- [x] **ㄴ 채택**: 메시지 1개 + sprig 라우팅. 구현 `d2d32fe`
- [x] **리허설로 먼저 확인**: 부하 발생기 CPU · 달성 rate. 통과해야 [#271](https://github.com/Shadowfit/init/issues/271)을 닫습니다
- [x] **P2 생성기도 함께 수정**: `gen_batch.py`에도 같은 결함이 있습니다. 측정 시점은 다르지만 같은 방법을 지금 적용합니다
- [x] **[#273](https://github.com/Shadowfit/init/issues/273)도 함께 고치되 커밋은 분리**: `b0c4383`

---

## 7. 확인하지 않았던 두 가지: **2026-08-17 리허설에서 모두 확인**

[결과](../../loadtest/results/payload-uniqueness-gate-aws-2026-08-17/README.md) · `c7i.xlarge` · 커밋 `629e7f0`

- ~~**sprig `mod` 가 int64 `RequestNumber` 를 받는지**~~ ✅ **받습니다.** 3,000요청에서
  `rep_number`가 0~2999로 요청마다 늘었고 세션 100개에 고르게 나뉘었습니다.
  **저장 행 15,000 = 요청 3,000 × 5, 실패 0**으로 중복 때문에 빠진 행이 없습니다
- ~~**템플릿 실행 비용의 실제 크기**~~ ✅ **측정했습니다.** 같은 동시성에서 비교하니 **요청당 부하 발생기 CPU가
  2.2배**(1.20ms → 2.63ms)였습니다. 649 RPS로 환산하면 **약 1.7 vCPU**입니다.
  🔴 **부하 발생기는 4 vCPU여야 합니다. 2 vCPU면 85%를 써서 부하 발생기가 먼저 한계에 닿습니다**
- 🔴 **새로 확인할 것이 생겼습니다.** 이번에는 **서버 1대**에서 부하 발생기와 대상이 CPU를 함께 썼습니다.
  부하 발생기를 따로 둘 때의 절대값은 다시 확인해야 합니다(늘어난다는 방향은 믿을 만합니다)

### 7-1. 🔴 §0의 설명 하나를 정정합니다

*"`fail=0` 에 RPS 도 정상으로 찍히므로 표를 봐서는 안 보인다"*는 **동시성에 따라 다릅니다.**

| 동시성 | 이전 페이로드의 결과 |
|---|---|
| **c=1** | 300요청 모두 OK인데 행은 500개뿐입니다. **§0의 설명대로 오류가 보이지 않습니다** |
| **c=10** | **34.8%가 `[Internal]`.** 중복이 무시되는 것이 아니라 **데드락**이 생깁니다 |

P5는 c=100이라 **오류 없이 잘못 측정하는 것이 아니라 데드락이 많이** 났을 것입니다. 결과를 쓸 수 없는 것은
같지만 원인을 **잠금 문제로 잘못 봤을** 것입니다. 이 데드락은 rig에서만 생기는 문제가 아닙니다 →
[#276](https://github.com/Shadowfit/init/issues/276)
- **EC2에 배포된 버전에 V6(멱등)이 적용됐는지** 확인해야 합니다. 이 실험은 로컬에서 빌드한 jar를 올립니다. V6이 없으면
  중복이 그대로 저장되는데, 이것도 운영과 다른 조건입니다

---

## 결정 로그

- **2026-08-17: ㄴ을 채택하고 리허설 서버를 띄우기 전에 문제를 하나 더 찾았습니다.** `bootstrap.sh`는
  `REF=main`으로 빌드하는데 **당시 main에는 멱등이 없었습니다.** 그대로 띄웠으면 «멱등 없는 코드»에
  부하를 주고 「고쳐졌다」고 잘못 판단했을 것입니다. 확인하는 과정에서 **V5 번호가 두 브랜치에서 겹친 것**도
  찾았습니다([#274](https://github.com/Shadowfit/init/issues/274)). main은 `V5__feedback_log_rep_key`,
  이 브랜치는 `V5__add_pose_data_idempotency_key`였습니다. 각각은 문제가 없지만 **합치면** Flyway가
  기동을 거부합니다. 로컬 `flyway_schema_history`에 **V4까지만 적용된 것**을 확인하고
  이 브랜치 쪽을 **V6으로 올렸습니다**(적용한 이력이 없어야 안전합니다).

- **2026-08-17: 문서 작성.** P5를 실행하기 전에 설계에서 정한 것이 rig에 실제로 있는지 비교하다가
  찾았습니다. 08-13에는 설계에 있는 것이 rig에 없었고 이번에는 **반대로**
  rig은 그대로인데 **대상이 바뀌었습니다**(같은 날 들어온 [#188](https://github.com/Shadowfit/init/issues/188) 멱등 키).
  ⚠️ 미리 찾지 못한 이유는 rig의 사전 확인 다섯 개가 모두 **환경**만 보기 때문입니다
  (시드·내구성·풀·페이로드 전송·프로시저). **「보낸 요청이 실제로 행을 만드는가」를 확인하는 검사는
  하나도 없었습니다.**
