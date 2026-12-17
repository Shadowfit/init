# ShadowFit 쿠버네티스 실습 (kind, 로컬)

운영 배포용이 아니다. **compose 로 돌던 ShadowFit 을 쿠버네티스에 올리면서, 이미 실측으로 막혔던 문제들이 클러스터에서 어떻게 달라지는지**를
단계마다 직접 재 보는 실습 공간이다. 운영은 그대로 `docker-compose.prod.yml` + `infra/host`(EC2 한 대)다.

흐름: 컨테이너 → 클러스터 → 서비스 메시. 각 단계마다 «그 단계에서 무엇을 관측할 수 있게 되는가»(지표·로그)를 같이 정리한다.

## 단계

| 단계 | 하는 것 | 이 저장소의 어떤 문제와 이어지나 | 관측·로깅 |
|---|---|---|---|
| **1. 그대로 옮기기** ✅ | compose 서비스 넷(MySQL·AI·AI nginx·백엔드)을 Deployment/StatefulSet·Service·Secret·ConfigMap 으로. 구조는 안 바꾼다 | compose 의 어느 줄이 무엇이 되는지(각 매니페스트 머리 주석) | `kubectl logs` · `kubectl describe`(재시작 사유·이벤트) · 프로브 |
| **2. 쿠버네티스답게** ✅ | AI 를 «워커 하나 = Pod 하나» 로(StatefulSet, 안정된 이름 `shadowfit-ai-0/1`), entrypoint.sh 의 자체 재시작을 kubelet 에 넘긴다 | #731 재시작 원인 수집(쿠버네티스는 `OOMKilled`·RestartCount 를 기본으로 남긴다) · #591 워커당 메모리 공식(cgroup 한도 ÷ 워커 수 → Pod 당 한도) | metrics-server(`kubectl top`) ✅ · 기존 Prometheus 가 Pod 를 찾아 긁게(서비스 디스커버리 — 아직) |
| 3. 여러 개로 늘리기 | 백엔드 replicas 2, HPA | Caffeine 캐시가 Pod 마다 갈라진다 — 관리자 수정이 한 Pod 에만 반영(`docs/decisions/reference-style-and-caching.md` §6 «여러 대면 Redis») · 회원당 활성 세션 1개 제약의 경합 | 중앙 로그(Loki 등) — Pod 가 여러 개면 `kubectl logs` 로는 못 본다. cid(상관 ID)로 Pod 를 넘나들며 묶기 |
| 4. 서비스 메시 | 메시 하나(가벼운 쪽)로 mTLS·재시도·트래픽 분할을 «왜 필요한가» 수준으로 | AI 세션 고정 라우팅(`ai-sticky-routing.md`) — 지금은 nginx 가 `X-AI-Worker` 헤더로 고른다. 메시의 해시 기반 라우팅과 비교 | 분산 추적(OpenTelemetry) — 앱 → nginx → AI, 백엔드 → AI gRPC 를 한 줄로 |

단계 3 이후는 아직 안 했다. 각 단계는 `stageN/` 폴더와 이 표의 한 줄로 남긴다.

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
