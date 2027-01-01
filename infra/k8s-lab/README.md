# ShadowFit 쿠버네티스 실습 (kind, 로컬)

운영 배포용이 아니다. **compose 로 돌던 ShadowFit 을 쿠버네티스에 올리면서, 이미 실측으로 막혔던 문제들이 클러스터에서 어떻게 달라지는지**를
단계마다 직접 재 보는 실습 공간이다. 운영은 그대로 `docker-compose.prod.yml` + `infra/host`(EC2 한 대)다.

흐름: 컨테이너 → 클러스터 → 서비스 메시. 각 단계마다 «그 단계에서 무엇을 관측할 수 있게 되는가»(지표·로그)를 같이 정리한다.

## 단계

| 단계 | 하는 것 | 이 저장소의 어떤 문제와 이어지나 | 관측·로깅 |
|---|---|---|---|
| **1. 그대로 옮기기** ✅ | compose 서비스 넷(MySQL·AI·AI nginx·백엔드)을 Deployment/StatefulSet·Service·Secret·ConfigMap 으로. 구조는 안 바꾼다 | compose 의 어느 줄이 무엇이 되는지(각 매니페스트 머리 주석) | `kubectl logs` · `kubectl describe`(재시작 사유·이벤트) · 프로브 |
| **2. 쿠버네티스답게** ✅ | AI 를 «워커 하나 = Pod 하나» 로(StatefulSet, 안정된 이름 `shadowfit-ai-0/1`), entrypoint.sh 의 자체 재시작을 kubelet 에 넘긴다 | #731 재시작 원인 수집(쿠버네티스는 `OOMKilled`·RestartCount 를 기본으로 남긴다) · #591 워커당 메모리 공식(cgroup 한도 ÷ 워커 수 → Pod 당 한도) | metrics-server(`kubectl top`) ✅ · 기존 Prometheus 가 Pod 를 찾아 긁게(서비스 디스커버리 — 아직) |
| **3. 여러 개로 늘리기** ✅ | 백엔드 replicas 2, HPA | Caffeine 캐시가 Pod 마다 갈라진다 — 관리자 수정이 한 Pod 에만 반영(`docs/decisions/reference-style-and-caching.md` §6 «여러 대면 Redis») · 회원당 활성 세션 1개 제약의 경합 | 중앙 로그(Loki) ✅ — Pod 가 여러 개면 `kubectl logs` 로는 못 본다. cid(상관 ID)로 Pod 를 넘나들며 묶기 |
| **4. 서비스 메시** ✅ | 메시 하나(가벼운 쪽)로 mTLS·재시도·트래픽 분할을 «왜 필요한가» 수준으로 | AI 세션 고정 라우팅(`ai-sticky-routing.md`) — 지금은 nginx 가 `X-AI-Worker` 헤더로 고른다. 메시의 해시 기반 라우팅과 비교 | 분산 추적(OpenTelemetry) ✅ — 백엔드 → AI gRPC 를 한 추적으로(«분산 추적» 절). 앱 → nginx → AI HTTP 길은 nginx 를 계측하지 않아 아직 |

네 단계 모두 한 번씩 돌았다. 남은 것은 각 단계의 «남은 것» 목록. 중앙 로그·분산 추적은 따로 절이 있다. 각 단계는 `stageN/` 폴더와 이 표의 한 줄로 남긴다.

## 1단계 — 올리는 법

필요한 것: Docker Desktop, `kubectl`, `kind`(v0.31.0 에서 확인).

```bash
# 이미지 (레지스트리에 안 올리고 kind 노드에 직접 넣는다)
cd backend && ./gradlew bootJar -x test && cd ..
docker build -t shadowfit-lab/backend:dev -f infra/k8s-lab/images/backend.Dockerfile backend/build/libs
docker build -t shadowfit-lab/ai:dev -f ai-server/Dockerfile .
docker pull mysql:8.0.46 && docker pull nginx:1.27-alpine

bash infra/k8s-lab/up.sh
kubectl -n shadowfit get pods
```

- 백엔드 `http://127.0.0.1:30080`, AI(nginx) `http://127.0.0.1:30000` — dev compose(8080·8000)와 같이 띄워도 안 겹친다
- 비밀값(DB 비밀번호·JWT·내부 토큰)은 `up.sh` 가 처음 한 번 무작위로 만들어 Secret 에 넣는다. 저장소에는 없다
- 지우기: `kind delete cluster --name shadowfit-lab`

## 1단계 — 올려 본 결과 (2026-12-17, 이 PC: 2코어·Docker Desktop WSL2·kind v0.31.0·k8s v1.35.0)

- Pod 4개 모두 Running, 재시작 0. kind 노드 컨테이너 메모리 약 2.9GiB
- 첫 기동: MySQL 준비 약 3분, 백엔드 Flyway 43개 1분 40초(기동 전체 약 2분 20초) — startupProbe 가 없었다면 liveness 가 마이그레이션 중에 죽였을 시간이다
- 백엔드 → AI gRPC 채널 2개(`shadowfit-ai:8585`·`8586`) 연결, AI 워커마다 «검출기 풀 크기 = 1» (1536Mi ÷ 2 워커 → 최솟값 1, 운영과 같다)
- 호스트에서: 가입 → 로그인 → `GET /exercises`·`/exercises/1/feedback-templates` 200, nginx 경유 AI `/health` 워커 0·1 둘 다 200
- 막혔던 곳: `kind load` 가 공개 이미지(mysql·nginx)에서 `content digest not found` 로 실패 → 노드 안에서 `crictl pull` 로 받게 바꿨다(up.sh). 직접 만든 이미지는 `kind load` 로 들어간다
- 디스크: AI 이미지는 노드 안에서도 한 벌 더 든다. 노드에 넣은 뒤 호스트 쪽 `shadowfit-lab/backend:dev` 는 지워도 된다(up.sh 는 노드에 있으면 건너뛴다)

관리 포트(9090)는 Service 로 열지 않아서 `127.0.0.1:30080/actuator/health` 는 404 다(의도). 보려면 `kubectl -n shadowfit port-forward deploy/shadowfit-backend 9090`.

## 2단계 — 워커 하나 = Pod 하나

```bash
# 백엔드 이미지(AiChannelPool 의 {i} 주소 지원이 들어간 jar)
cd backend && ./gradlew bootJar -x test && cd ..
docker build -t shadowfit-lab/backend:stage2 -f infra/k8s-lab/images/backend.Dockerfile backend/build/libs
kind load docker-image --name shadowfit-lab shadowfit-lab/backend:stage2

# 1단계 AI(Deployment + ClusterIP Service)를 내리고 2단계로 — Service 를 headless 로 바꾸는 건 수정이 안 돼 지웠다 다시 만든다
kubectl -n shadowfit delete deployment/shadowfit-ai service/shadowfit-ai
kubectl apply -f infra/k8s-lab/stage2/
kubectl -n shadowfit rollout restart deployment/shadowfit-ai-nginx   # ConfigMap 이 바뀌어도 nginx 는 다시 안 읽는다

# 관측: metrics-server (kind 의 kubelet 인증서는 자체 서명이라 --kubelet-insecure-tls)
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/download/v0.8.0/components.yaml
kubectl -n kube-system patch deployment metrics-server --type=json \
  -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]'
```

무엇을 바꿨나
- AI: `StatefulSet` replicas 2, Pod 마다 uvicorn 하나(PID 1). headless Service 로 `shadowfit-ai-0.shadowfit-ai`·`shadowfit-ai-1.shadowfit-ai` 이름이 생긴다
- 백엔드: `AI_SERVER_HOST=shadowfit-ai-{i}.shadowfit-ai` — `AiChannelPool.workerTargets` 가 `{i}` 를 워커 인덱스로 바꾼다(기존 «포트 base+i» 는 그대로). **앱 코드 변경은 이것 하나**다. 한 Service 이름 뒤에서는 «포트 8585+i → Pod i» 를 고정할 수 없어서다
- AI nginx: `X-AI-Worker: N` → `shadowfit-ai-N.shadowfit-ai...:8000`

### 2단계 — 확인한 것 (2026-12-17)

| 확인 | 결과 |
|---|---|
| 백엔드 채널 | `채널[0] → shadowfit-ai-0.shadowfit-ai:8585`, `채널[1] → shadowfit-ai-1.shadowfit-ai:8585` |
| nginx 워커 라우팅 | 헤더 0 ×3 → ai-0 만 3건, 헤더 1 ×5 → ai-1 만 5건, 헤더 없음 → ai-0 (요청에 표시를 붙여 각 Pod 접근 로그에서 셈) |
| 세션 시작 끝까지 | 가입 → 온보딩 → `POST /exercises/sessions` 202, 응답 `aiWorkerIndex: 1` → `StartAnalysis` 가 **ai-1 Pod 에만** 도착 |
| `kubectl top` | 유휴 ai-0 230Mi, 세션 1개 연 ai-1 350Mi, 백엔드 538Mi, MySQL 443Mi (한 번 본 값, 부하 측정 아님) |
| 워커 강제 종료 | 노드에서 ai-1 의 uvicorn 에 `kill -9` → `restarts=1, lastState=Error, exitCode=137`, 이벤트에 재시작·startup 프로브 실패가 시각과 함께 남음 |
| 메모리 초과 | ai-0 안에서 1000MiB 할당(한도 768Mi) → `lastState=OOMKilled, exitCode=137` |

읽을 거리
- **#731 과의 관계**: 강제 종료와 OOM 이 둘 다 exit 137 인데, 쿠버네티스는 `Error` / `OOMKilled` 로 **이유를 나눠 남긴다**. compose 에서 이 구분을 얻으려고 재시작 원인 수집을 따로 만들었던 자리다. 1단계 구조(entrypoint.sh 가 워커를 되살림)에서는 워커가 죽어도 컨테이너는 살아 있어서 이 기록이 안 생긴다(코드 구조상 그렇다 — 이 클러스터에서 1단계로 따로 재 보지는 않았다)
- **OOM 은 컨테이너 전체를 죽였다**: 메모리를 잡은 건 `kubectl exec` 로 띄운 다른 프로세스인데 uvicorn(PID 1)까지 같이 죽었다. cgroup v2 에서 kubelet 이 컨테이너 단위 OOM(`memory.oom.group`)을 켜기 때문이다. 워커 2개를 한 컨테이너에 둔 1단계·compose 였다면 한 워커의 메모리 폭주가 **다른 워커 세션까지** 끊었을 것이다 — Pod 를 나눈 이유가 하나 더 생긴다
- **#591 공식과 실제**: 유휴 워커 230Mi 는 공식의 기본값 708MiB(c7i 실측)보다 훨씬 작고, 세션 1개로 약 +120Mi 였다(공식의 세션당 106.74MiB 와 비슷). 한 번 본 값이라 공식을 바꿀 근거는 아니다 — 이 환경에서 다시 재 볼 거리
- **세션이 걸린 워커가 죽으면**: ai-1 을 죽일 때 세션 1 이 그 워커에 있었다. 백엔드의 재부착(#581) 반응은 이번에 보지 않았다

### 2단계에서 남은 것
- `AI_CHANNEL_POOL_SIZE`(백엔드)와 AI `replicas` 를 여전히 손으로 맞춘다
- Prometheus 가 Pod 를 찾아 긁게(쿠버네티스 서비스 디스커버리) — 아직
- 기준 영상 공유 볼륨 — 아직 안 옮김

## 3단계 — 백엔드 여러 개

```bash
kubectl apply -f infra/k8s-lab/stage3/40-backend.yaml      # replicas 2
bash infra/k8s-lab/stage3/experiments.sh                   # 실험 1~4 (Pod 마다 port-forward 로 «A 로 / B 로» 를 고른다)
kubectl apply -f infra/k8s-lab/stage3/50-backend-hpa.yaml  # HPA min 2 / max 3, CPU 60%
TOKEN=<로그인 토큰> k6 run infra/k8s-lab/stage3/hpa-load.js  # 초당 120건 4분
```

먼저 코드에서 «Pod 마다 따로 들고 있는 것» 을 찾았다.

| 무엇 | 여러 개가 되면 | 이미 대비돼 있나 |
|---|---|---|
| `@Scheduled` 넷(세션 타임아웃·파티션·고아 감시·아웃박스 정리) | Pod 마다 같이 돈다 | ✅ ShedLock(#420, `SchedulerLockConfig`) — 실험 4 |
| 아웃박스 발행기 | 여러 Pod 가 같은 행을 집을 수 있다 | ✅ `FOR UPDATE SKIP LOCKED` 로 행 단위로 나눠 잡는다 |
| Caffeine 캐시 3종 | 관리자 수정이 한 Pod 에서만 비워진다 | ❌ 실험 1 |
| 로그인 실패 제한(`FixedWindowCounter`) | Pod 마다 따로 센다 | ❌ 실험 3 |
| WebSocket(`GroupSocketRegistry`)·트레이너 SSE(`TrainerConnectionRegistry`) | 다른 Pod 에 붙은 사람에게 안 간다 | ❌ 코드 주석에 «다중 인스턴스면 Redis 구독» 으로 적혀 있다. 이번엔 재현 안 함 |

### 3단계 — 결과 (2026-12-17)

**실험 1 — 캐시가 갈라진다 (재현됨)**

관리자가 Pod A 로 종목 1 의 «분석 지원» 을 끄고, 바로 세션을 시작했다.

| | Pod A | Pod B |
|---|---|---|
| 끄기 전 | 202 | 202 |
| 끈 뒤 | **400** (막힘 — 맞다) | **202** (옛 캐시로 통과) |

B 는 캐시 만료(1시간)까지 꺼진 종목의 세션을 계속 받는다. 처음엔 임계값(85/65)으로 해 봤는데 안 갈라졌다 — 세션 시작 응답과 AI 로 보내는 임계값은
세션 저장 뒤 DB 에서 다시 읽혀서다. **캐시 값을 그대로 쓰는 판단은 «분석 지원» 과 «횟수만 세기» 플래그다.** 관리자 화면이 «수정 즉시 반영» 처럼
보이는 건 Pod 가 하나일 때뿐이다.

**실험 2 — 회원당 활성 세션 1개 제약이 동시 요청을 못 막는다 (재현됨, 쿠버네티스와 무관)**

같은 회원으로 세션 시작을 동시에 두 번 보냈다.

| | 결과 (5회) |
|---|---|
| Pod A 와 Pod B 로 | 5/5 회 둘 다 202, 세션 행 2개 |
| **같은 Pod A 로 두 번** | 5/5 회 둘 다 202, 세션 행 2개 |

Pod 가 하나여도 똑같다 — **서버 한 대인 지금 운영에서도 «시작» 두 번 누르기로 생길 수 있다.** 회원 행을 `FOR UPDATE` 로 잠그는데도 뚫린다.
유력한 원인(코드·설정으로 본 추정, 고쳐서 확인하지는 않았다): `ExerciseAnalysisService.startAnalysis` 가 `@Transactional` 로 먼저
`memberRepository.findById`(잠그지 않는 읽기)를 해서 MySQL REPEATABLE READ 의 **읽기 스냅숏이 그때 고정**된다. 그 뒤 `createSession` 이
회원 행 잠금을 기다렸다 얻어도, 이어지는 `existsByMemberIdAndStatus`(잠그지 않는 읽기)는 옛 스냅숏을 봐서 먼저 커밋된 세션을 못 본다.
(DB 격리 수준은 `REPEATABLE-READ` 로 확인.) 이 실습에서는 AI 풀이 차서 두 세션 다 곧 FAILED 가 됐지만, 여유가 있으면 둘 다 진행된다.

→ **고침: [#1115](https://github.com/Shadowfit/init/pull/1115)** — 활성 세션 확인을 잠그는 읽기(`FOR SHARE`)로. 실 MySQL 재현 테스트가 수정 전 실패·수정 후 통과했고, 이 클러스터에 수정본(`shadowfit-lab/backend:racefix`)을 올려 다시 돌리니 다른 Pod 5회·같은 Pod 5회 모두 202 하나 + 409 하나, 세션 1개.

**실험 3 — 로그인 실패 제한이 Pod 수만큼 느슨해진다 (재현됨)**

계정당 60초에 3번 틀리면 막히는 설정(`account-failures-per-window: 3`)으로 틀린 비밀번호를 8번 보냈다.

| | 응답 |
|---|---|
| Pod A 로만 | 401 401 401 **429** 429 429 429 429 — 4번째부터 막힘 |
| A·B 번갈아 | 401 401 401 401 401 401 **429** 429 — **7번째**부터 막힘(3 × Pod 2개) |

Service 가 요청을 Pod 에 나눠 보내면 무차별 대입 한도가 Pod 수에 비례해 늘어난다.

**실험 4 — 스케줄 잠금은 Pod 를 넘어 작동한다**

`shedlock` 테이블의 `locked_by` 에 `sessionTimeout` 은 Pod A, `outboxRetention` 은 Pod B 이름이 찍혀 있었다 — 작업마다 한 Pod 만 잡는다.

**HPA — 늘리기로는 «결정» 은 빨랐고 «도움» 은 늦었다**

초당 120건 4분(실제 처리 105건/초, 못 보낸 것 14건/초):

| 시각 | CPU(요청 대비) | Pod |
|---|---|---|
| 부하 시작 +0초 | 9% | 2 |
| +17초 | 152% → HPA 가 3개로 결정 | 2 + 새 Pod 1(준비 안 됨) |
| +35초 ~ 부하 끝(4분) | 340~520% | 새 Pod 는 **계속 준비 안 됨** |
| 부하 끝 +27초 | 197% | 새 Pod 가 그제서야 Ready |

- 새 Pod 의 Spring 기동이 **222초** 걸렸다. 노드가 하나(2코어)라 새 Pod 가 부하와 같은 CPU 를 나눠 써서다. 늘어난 Pod 가 부하를 덜어 주지 못했다
- 응답: p50 402ms, p95 2.49s, 최대 6.98s, 실패 0
- 읽을 거리: 실제 클러스터에서 HPA 가 도움이 되려면 «새 Pod 가 놓일 여유 노드»(클러스터 오토스케일러·여유 용량)와 «짧은 기동 시간» 이 같이 있어야 한다.
  JVM 기동이 긴 앱은 CPU 가 이미 찬 뒤에 늘리면 늦는다 — 목표치를 낮게 잡거나 미리 늘려 두는 이유
- 부하가 끝나도 5분 동안은 줄지 않는다(기본 축소 안정화 창)

### 3단계에서 남은 것
- ~~중앙 로그~~ → 아래 «중앙 로그 (Loki)»
- WebSocket·SSE 가 다른 Pod 의 사용자에게 안 가는 것 재현
- ~~실험 2 의 원인 확인과 수정~~ → #1115

## 4단계 — 서비스 메시 (Linkerd)

```bash
# CLI: https://github.com/linkerd/linkerd2/releases (edge-26.12.3 에서 확인, 받은 파일 해시를 릴리스 기록과 대조)
kubectl apply --server-side -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.6.3/standard-install.yaml
linkerd check --pre
linkerd install --crds | kubectl apply -f -
linkerd install | kubectl apply -f -
linkerd check

kubectl apply -f infra/k8s-lab/stage4/00-namespace.yaml     # linkerd.io/inject: enabled
kubectl -n shadowfit rollout restart statefulset/shadowfit-mysql statefulset/shadowfit-ai \
  deployment/shadowfit-ai-nginx deployment/shadowfit-backend   # 이미 떠 있던 Pod 에는 안 붙으므로 다시 띄운다
kubectl apply -f infra/k8s-lab/stage4/40-ai-route.yaml       # 실험용 Service 셋
kubectl apply -f infra/k8s-lab/stage4/41-ai-httproute.yaml   # 헤더 라우팅 규칙
```

Gateway API CRD 는 Linkerd 가 더는 같이 깔지 않는다 — `linkerd check --pre` 가 먼저 깔라고 막았다. 컨트롤 플레인은 Pod 3개, 이미지는 컨트롤러 32MB·프록시 22MB.

### 4단계 — 결과 (2026-12-17)

**앱은 그대로 돈다** — 모든 Pod 가 `2/2`(앱 + 프록시). 가입 → 세션 시작(워커 0 배정) → `StartAnalysis` 가 ai-0 에 도착, nginx 경유 AI 둘 다 200. 앱 코드·설정 변경 없음.

**1. 서비스 사이 암호화(mTLS)가 코드 없이 켜진다**

프록시 지표(`linkerd diagnostics proxy-metrics`)의 연결 라벨:

| 구간 | 지금(메시 전) | 메시 안 |
|---|---|---|
| 백엔드 → AI gRPC(8585) | 평문 gRPC + 내부 토큰 | `tls="true"`, AI 쪽이 상대 신원(`client_id=...serviceaccount...`)까지 안다 |
| 백엔드 → MySQL(3306) | 평문(`useSSL=false`) | `tls="true"` |
| nginx → AI(8000) | 평문 | `tls="true"` |
| 휴대폰 → nginx(밖에서 들어옴) | — | `no_tls_from_remote` — 메시 밖 구간은 메시가 못 덮는다. 운영은 Caddy 가 HTTPS 를 맡는 자리 |

모든 Pod 가 같은 서비스 계정(`default`)이라 «누가 누구를 불러도 되나» 정책(AuthorizationPolicy)은 아직 못 건다 — Pod 마다 서비스 계정을 나눠야 그다음이 된다.

**2. nginx 의 고정 라우팅을 쿠버네티스 규칙으로 옮길 수 있다**

`nginx-ai/default.conf` 의 «`X-AI-Worker` 헤더 → 워커 N» 을 Gateway API `HTTPRoute`(41-ai-httproute.yaml)로 썼다. 메시에 든 nginx Pod 안에서 `shadowfit-ai-lb`(AI Pod 전부를 묶은 Service)로 10번씩 보냈다.

| | ai-0 | ai-1 |
|---|---|---|
| 규칙 없이, 헤더 1 | 4 | 6 — 헤더를 무시하고 아무 데나 |
| 규칙 넣고, 헤더 1 | 0 | **10** |
| 규칙 넣고, 헤더 0 | **10** | 0 |

- 지금 nginx 는 `map` 과 `resolver` 와 Pod 별 DNS 이름을 손으로 들고 있다. 규칙으로 옮기면 워커가 늘 때 YAML 한 덩이만 늘리면 되고, 라우팅이 지표에 «규칙 이름·백엔드 이름» 으로 찍힌다(아래 3)
- 한계: 이 규칙은 **메시 안에서 보내는 쪽** 프록시가 적용한다. 휴대폰은 메시 밖이라 앞에 nginx(또는 메시에 든 게이트웨이)가 여전히 있어야 한다. 그리고 메시가 «세션 → 워커» 를 정해 주지는 않는다 — 워커를 고르는 건 여전히 Spring(세션 시작 때 기록, `ai-sticky-routing.md`)이고, 메시는 정해진 헤더대로 보내 줄 뿐이다
- Linkerd 는 헤더 «값» 일치로 나누기만 한다. «헤더 해시로 자동 분산(consistent hash)» 은 Istio 쪽 기능이라, 워커 수만큼 규칙을 적어야 한다

**3. 요청 단위 지표가 코드 없이 생긴다**

nginx 프록시가 남긴 것(일부): `parent=shadowfit-ai-lb, route=shadowfit-ai-by-worker, backend=shadowfit-ai-w1 → 10건`, 대상 Pod 별 `status_code=200, classification=success` 건수, 지연 히스토그램. 앱에 Micrometer 를 안 붙인 nginx·MySQL 구간도 «몇 건·성공률·지연» 이 보인다.

**4. 비용**

| | |
|---|---|
| 프록시 메모리 | Pod 당 3~4Mi(유휴, `kubectl top --containers`) |
| 프록시 CPU | 1~6m(유휴) |
| 지연 추가 | **안 쟀다** — 이 PC(2코어, 노드 하나)에선 부하기와 클러스터가 CPU 를 나눠 의미 있는 숫자가 안 나온다 |

### 4단계에서 남은 것
- 서비스 계정을 Pod 마다 나누고 AuthorizationPolicy 로 «AI gRPC 는 백엔드만» 을 걸기(지금은 내부 토큰이 그 역할)
- 재시도·타임아웃을 메시에 맡기기 — 백엔드는 이미 서킷브레이커·데드라인(5초)을 갖고 있어 겹치지 않게 설계해야 한다
- 분산 추적(OpenTelemetry) — 앱 → nginx → AI, 백엔드 → AI gRPC 를 한 줄로
- 지연 추가분 측정(EC2 처럼 부하기를 떼어 놓을 수 있는 곳에서)

## 중앙 로그 (Loki) — 3단계의 남은 것

```bash
kubectl apply -f infra/k8s-lab/logging/10-loki.yaml        # Loki 단일 바이너리, observability 네임스페이스
kubectl apply -f infra/k8s-lab/logging/20-fluent-bit.yaml  # 노드마다 수집기, shadowfit 네임스페이스 컨테이너 로그 → Loki

# 찾기 (Grafana 없이 HTTP API)
kubectl -n observability port-forward svc/loki 13100:3100
curl -G http://127.0.0.1:13100/loki/api/v1/query_range \
  --data-urlencode 'query={namespace="shadowfit"} |= "<요청 ID>"' --data-urlencode 'direction=forward'
```

앱은 그대로다 — 표준 출력에 쓰던 로그를 수집기가 노드에서 읽어 Pod 정보(namespace·app·pod·container)를 라벨로 붙인다.
백엔드는 원래 모든 로그 줄에 `[cid|세션|회원]` 을, AI 는 `[cid]` 를 찍고(백엔드가 gRPC 메타데이터로 cid 를 넘긴다),
앱이 `X-Request-Id` 헤더를 보내면 그 값을 cid 로 이어받는다(`CorrelationIdFilter`). 그래서 **라벨을 새로 만들지 않고 본문 검색 하나로** 묶인다.

### 결과 (2026-12-17)

**요청 하나를 Pod 를 넘어 따라가기** — `X-Request-Id: labreq-210836` 을 붙여 세션을 시작하고, Loki 에 그 문자열로 한 번 물었다.

| 시각 | 앱 | Pod | 로그 |
|---|---|---|---|
| 21:08:38.037 | backend | `…dkg6j` | 운동 분석 요청 시작 - userId: 62 |
| 21:08:38.313 | backend | `…dkg6j` | 비동기 분석 요청 시작 - 세션 ID: 69 |
| 21:08:39.012 | ai | `shadowfit-ai-1` | StartAnalysis 수신 (session=69 …) |
| 21:08:39.024 | ai | `shadowfit-ai-1` | reference 좌표에 영상 비율 표식이 없다 (WARNING) |
| 21:08:39.200 | backend | `…dkg6j` | FastAPI 응답 수신 - 세션: 69 |
| 21:08:39.203 | backend | `…dkg6j` | FastAPI 전송 완료 |

백엔드 Pod 2개·AI Pod 2개 중 실제로 이 요청을 맡은 둘이 시간순으로 한 화면에 나온다(약 1.2초). `kubectl logs` 로는 Pod 4개를 각각 열어 시각을 맞춰야 했다.

**지운 Pod 의 로그** — 위 요청을 맡은 백엔드 Pod 를 지웠다. `kubectl logs` 는 `NotFound`, Loki 에는 그 Pod 의 해당 줄 4줄이 그대로 있다.
2단계에서 본 «재시작 이유(OOMKilled 등)» 와 합치면, 죽은 Pod 가 «왜·직전에 무엇을 하다» 죽었는지 둘 다 남는다.

**LogQL 집계** — `sum by (app) (count_over_time({namespace="shadowfit"} |~ "ERROR|WARN" [1h]))` 같은 질의로 앱별 경고·오류 수를 셀 수 있다.
이번엔 수집기를 띄운 지 몇 분이라 AI 1건뿐이었다 — 수집기는 **띄운 뒤에 쓰인 줄부터** 읽는다(기존 파일 앞부분은 안 읽음).

### 남은 것
- 자바 예외 스택(여러 줄)이 줄마다 따로 들어간다 — multiline 파서
- Grafana 화면, 그리고 «오류가 N건 넘으면 알림»(Loki ruler) — 지금 운영은 CloudWatch→SNS 알림이 있다
- 로그 보관 비용·기간 설계(지금은 72시간·1Gi 학습용 값)
- 분산 추적(OpenTelemetry) — 로그는 «무엇이 일어났나», 추적은 «어디서 시간이 갔나» 를 준다. cid 로 묶는 지금 방식은 그 일부다

## 분산 추적 (OpenTelemetry + Jaeger)

중앙 로그(Loki)는 «무슨 일이 있었나» 를 시각순으로 보여 주지만 «어디서 얼마나 걸렸나» 는 못 보여 준다. 추적은 요청 하나를
스팬(구간) 나무로 남긴다 — 백엔드 HTTP 처리 → JPA·JDBC → 커밋 → @Async → gRPC → AI 처리까지, 서비스를 건너도 한 traceId 로 이어진다.

앱 코드는 고치지 않았다. 자동 계측만 붙였다.

| 쪽 | 붙인 것 | 보내는 길 |
|---|---|---|
| 백엔드 | OTel 자바 에이전트 v2.34.0 (`JAVA_TOOL_OPTIONS=-javaagent:…`, 이미지 `backend:otel`) | OTLP HTTP → `jaeger.observability:4318` |
| AI | `opentelemetry-instrument uvicorn …` (distro·grpc·fastapi 계측 0.67b2, 이미지 `ai:otel`) | Zipkin JSON → `jaeger.observability:9411` |
| 저장·조회 | Jaeger v2.23.0 올인원, 메모리 저장 | 조회 API `/api/v3/…`, 화면 16686 |

```bash
# 이미지 — README «이미지» 의 :dev 두 개를 먼저 만든 뒤 (에이전트 받는 법·해시는 tracing/backend-otel.Dockerfile 머리)
docker build -t shadowfit-lab/backend:otel -f infra/k8s-lab/tracing/backend-otel.Dockerfile <에이전트 jar 폴더>
docker build -t shadowfit-lab/ai:otel -f infra/k8s-lab/tracing/ai-otel.Dockerfile infra/k8s-lab/tracing
kind load docker-image --name shadowfit-lab shadowfit-lab/backend:otel
kind load docker-image --name shadowfit-lab shadowfit-lab/ai:otel

kubectl apply -f infra/k8s-lab/tracing/10-jaeger.yaml
kubectl -n shadowfit delete deployment shadowfit-ai; kubectl -n shadowfit delete svc shadowfit-ai   # 1단계 → 2단계 구조(headless 는 고쳐 쓸 수 없다)
kubectl apply -f infra/k8s-lab/tracing/30-ai.yaml -f infra/k8s-lab/stage2/35-ai-nginx.yaml -f infra/k8s-lab/tracing/40-backend.yaml
bash infra/k8s-lab/tracing/trace-demo.sh     # 세션 시작 하나를 보내고 그 추적을 나무로 찍는다
kubectl -n observability port-forward svc/jaeger 26686:16686   # 화면: http://127.0.0.1:26686
```

### 결과 (2026-12-18)

세션 시작(`POST /exercises/sessions`) 한 번 = 스팬 40개, 서비스 둘(backend·ai)이 한 traceId 로 이어졌다. 줄인 나무(세 번 중 첫 번째):

```
   0.0ms +205.9ms  [backend] POST /exercises/sessions                    ← 클라이언트에 202 를 돌려주기까지
   6.8ms   +5.7ms    MemberRepository.findByEmail → SELECT users
  40.2ms   +3.3ms    MemberRepository.findByIdForUpdate                  ← 회원 행 잠금
  43.6ms   +2.9ms    SessionRepository.findIdsByMemberIdAndStatusLocking ← #1115 의 잠그는 읽기
  73.6ms  +15.9ms    SessionRepository.save → INSERT exercise_sessions
  92.9ms +108.2ms    Transaction.commit                                  ← 응답 시간의 절반
 208.0ms +131.6ms    ExerciseService/StartAnalysis (gRPC 클라이언트, @Async — 응답 뒤에 돈다)
 238.7ms  +98.2ms      [ai-1] /ExerciseService/StartAnalysis (gRPC 서버)
 386.3ms  +16.6ms    SessionRepository.saveAndFlush → UPDATE (AI 주소 기록)
 403.7ms  +12.4ms    OutboxEventRepository.save → INSERT outbox_events
 416.1ms  +88.7ms    Transaction.commit
```

| | 1회 | 2회 | 3회 |
|---|---|---|---|
| HTTP 처리(서버) | 206ms | 266ms | 274ms |
| 그중 첫 커밋 | 108ms | 138ms | 142ms |
| gRPC StartAnalysis (백엔드 쪽 / AI 쪽) | 132 / 98ms | 115 / 68ms | 78 / 49ms |
| 백엔드가 부른 뒤 AI 가 받기까지 | 31ms | 33ms | 16ms |
| AI 워커 | ai-1 | ai-0 | ai-1 |

읽은 것:

- **커밋이 응답 시간의 절반이다 — 단, 이 PC 디스크 탓이다.** 같은 MySQL 에서 따로 재 보니 autocommit INSERT 한 건이 75ms,
  INSERT 20건을 한 트랜잭션으로 묶으면 전체 84ms 였다. `innodb_flush_log_at_trx_commit=1`·`sync_binlog=1` 이라 커밋마다
  디스크 동기화가 두 번 일어나는데, kind 노드 → Docker Desktop 가상 디스크(vhdx) → E 드라이브를 거쳐 느리다.
  운영(EBS)에서 같은 비율이라고 말할 수 없다 — 운영 수치는 운영에서 따로 재야 한다
- **AI 호출은 응답 뒤에 돈다.** HTTP 스팬이 끝난(206ms) 다음에 gRPC 스팬이 시작한다(208ms). @Async 로 넘어가도 에이전트가
  문맥을 넘겨서 같은 추적 아래 붙는다. 그래서 사용자가 체감하는 시간(202 까지)에는 AI 처리가 안 들어간다
- **백엔드 → AI 는 gRPC 메타데이터의 `traceparent` 로 이어진다.** AI 코드는 손대지 않았다. 어느 워커(ai-0/ai-1)로 갔는지도
  스팬의 Pod 이름으로 보인다 — 2단계에서 로그로 확인하던 «세션이 붙은 워커» 를 추적에서 바로 본다
- AI 쪽 스팬은 gRPC 처리 하나뿐이다. 그 안(모델 준비·기준 영상 읽기 등)을 나누려면 코드에 수동 스팬을 넣어야 한다

### 남은 것

- ~~추적에 `X-Request-Id`(우리 상관 ID)가 안 들어간다~~ → 2027-01-01 에 에이전트 환경 변수만으로 이었다. 요청 번호 하나로
  로그와 추적을 63건 모두 찾았다([결과](../../loadtest/results/ops-lab-d2-log-trace-link-2027-01-01/README.md), #1215). `tracing/` 의 매니페스트에는 아직 넣지 않았다
- 아웃박스 발행·스케줄러(`OutboxPublisher.dispatchPending`·`SessionTimeoutScheduler`)는 요청이 아니라서 따로 새 추적이 된다.
  «세션 시작 → 나중에 아웃박스가 보낸 이벤트» 를 이으려면 아웃박스 행에 traceparent 를 저장해야 한다
- 프로브(`GET /actuator/health/**`)도 스팬이 된다(백엔드). AI 는 `/health` 를 뺐다
- AI 가 OTLP 를 못 쓴다 — mediapipe 가 protobuf 4.25 에 묶여 있어서(`tracing/ai-otel.Dockerfile`)
- 메모리 저장이라 Jaeger Pod 가 다시 뜨면 추적이 사라진다
- ~~에이전트를 붙인 비용(기동 시간·메모리·지연)은 재지 않았다~~ → 백엔드 메모리 약 100MB, 기동 4~7초([결과](../../loadtest/results/ops-lab-d2-log-trace-link-2027-01-01/README.md))

## 1단계 — compose 와 달라진 것 (그대로 옮기면 안 도는 자리)

| 자리 | compose | k8s | 왜 |
|---|---|---|---|
| AI nginx 의 DNS | `resolver 127.0.0.11` | `resolver kube-dns.kube-system.svc.cluster.local` + 전체 이름 | 127.0.0.11 은 도커 내장 DNS. nginx 는 변수 proxy_pass 에서 search 도메인을 안 쓴다 |
| 헬스 | 백엔드는 healthcheck 없음 | startup·liveness·readiness 셋 | readiness(트래픽 받을지)와 liveness(죽일지)가 나뉜다. Flyway 첫 기동이 길어 startup 으로 liveness 를 미룬다 |
| MySQL 볼륨 | 이름 있는 볼륨 | StatefulSet + PVC | Pod 가 다시 떠도 같은 볼륨에 붙어야 한다 |
| 비밀값 | `.env` | Secret | 저장소·매니페스트에 값이 안 들어간다 |
| 서비스 이름 | `container_name` | Service 이름 | `shadowfit-mysql`·`shadowfit-ai` 로 맞춰 백엔드 기본값(`DB_HOST`·`AI_SERVER_HOST`)을 그대로 쓴다 |

## 1단계에서 남은 한계 (2단계 과제)

- AI 는 «컨테이너 하나에 워커 2개» 그대로다. 워커가 죽으면 entrypoint.sh 가 되살리고 쿠버네티스는 모른다
- AI Deployment 를 2개로 늘리면 세션이 깨진다(세션이 워커에 붙어 있고 Service 는 아무 Pod 로 보낸다)
- `AI_CHANNEL_POOL_SIZE`(백엔드)와 `AI_WORKER_COUNT`(AI)를 손으로 맞춘다 — compose 는 변수 하나였다
- 기준 영상 업로드용 공유 볼륨(compose 의 AI·백엔드 공유 폴더)은 안 옮겼다 → 관리자 영상 추출은 이 클러스터에서 안 된다

## Claude 선택 (사용자 미확정)

각 매니페스트 머리 주석에 같은 내용이 있다. 한곳에 모으면:

- kind 노드 1개, 호스트 포트 30080·30000
- 백엔드 이미지를 호스트에서 만든 jar 로 굽는다(도커 안 gradle 빌드 생략 — 디스크 절약). 실행 모양은 `backend/Dockerfile` 과 같다
- MySQL 버퍼풀 512M·한도 1Gi·PVC 2Gi, 백엔드 한도 1Gi, AI 워커 2·한도 1536Mi(compose 와 같음)·CPU limit 없음, nginx 1.27-alpine
- 프로브 시간(startup 최대 3분·5분 등) — 이 PC 에서 본 기동 시간에 여유를 둔 값
- 2단계: AI Pod 당 한도 768Mi(1단계 1536Mi ÷ 2, 풀 크기 결과를 1단계와 같게), `podManagementPolicy: Parallel`, 백엔드 주소의 `{i}` 자리표시 방식(새 설정 키 대신), metrics-server v0.8.0
- 중앙 로그: Loki 3.7.11 단일 바이너리·파일 저장·보관 72h·PVC 1Gi, 수집기 Fluent Bit 5.2.2, shadowfit 네임스페이스만, 라벨 넷(namespace·app·pod·container), Grafana 없음, observability 는 메시 밖
- 4단계: 메시는 Linkerd(edge-26.12.3) — Istio 보다 가벼워서. 실험용 Service 셋·HTTPRoute 는 nginx 설정을 바꾸지 않고 «길을 하나 더» 만든 것
- 3단계: 백엔드 replicas 2, HPA min 2 / max 3 · CPU 60%, 부하 초당 120건 4분, 경합 5회·로그인 실패 8회
- 분산 추적: Jaeger v2.23.0 올인원·메모리 저장, Collector 없이 앱이 바로 보냄, 백엔드 에이전트 v2.34.0 을 이미지에 굽기, AI 패키지는 버전만 고정(해시 없음)·Zipkin JSON 내보내기(protobuf 충돌 회피), 백엔드 replicas 1, 지표·로그 내보내기 끔, 샘플링 전부, AI `/health` 제외, 조회 포트 26686
