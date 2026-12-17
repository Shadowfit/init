# ShadowFit 쿠버네티스 실습 (kind, 로컬)

운영 배포용이 아니다. **compose 로 돌던 ShadowFit 을 쿠버네티스에 올리면서, 이미 실측으로 막혔던 문제들이 클러스터에서 어떻게 달라지는지**를
단계마다 직접 재 보는 실습 공간이다. 운영은 그대로 `docker-compose.prod.yml` + `infra/host`(EC2 한 대)다.

흐름: 컨테이너 → 클러스터 → 서비스 메시. 각 단계마다 «그 단계에서 무엇을 관측할 수 있게 되는가»(지표·로그)를 같이 정리한다.

## 단계

| 단계 | 하는 것 | 이 저장소의 어떤 문제와 이어지나 | 관측·로깅 |
|---|---|---|---|
| **1. 그대로 옮기기** ✅ | compose 서비스 넷(MySQL·AI·AI nginx·백엔드)을 Deployment/StatefulSet·Service·Secret·ConfigMap 으로. 구조는 안 바꾼다 | compose 의 어느 줄이 무엇이 되는지(각 매니페스트 머리 주석) | `kubectl logs` · `kubectl describe`(재시작 사유·이벤트) · 프로브 |
| 2. 쿠버네티스답게 | AI 를 «워커 하나 = Pod 하나» 로(StatefulSet, 안정된 이름 `shadowfit-ai-0/1`), entrypoint.sh 의 자체 재시작을 kubelet 에 넘긴다 | #731 재시작 원인 수집(쿠버네티스는 `OOMKilled`·RestartCount 를 기본으로 남긴다) · #591 워커당 메모리 공식(cgroup 한도 ÷ 워커 수 → Pod 당 한도) | metrics-server(`kubectl top`) · 기존 Prometheus 가 Pod 를 찾아 긁게(서비스 디스커버리) |
| 3. 여러 개로 늘리기 | 백엔드 replicas 2, HPA | Caffeine 캐시가 Pod 마다 갈라진다 — 관리자 수정이 한 Pod 에만 반영(`docs/decisions/reference-style-and-caching.md` §6 «여러 대면 Redis») · 회원당 활성 세션 1개 제약의 경합 | 중앙 로그(Loki 등) — Pod 가 여러 개면 `kubectl logs` 로는 못 본다. cid(상관 ID)로 Pod 를 넘나들며 묶기 |
| 4. 서비스 메시 | 메시 하나(가벼운 쪽)로 mTLS·재시도·트래픽 분할을 «왜 필요한가» 수준으로 | AI 세션 고정 라우팅(`ai-sticky-routing.md`) — 지금은 nginx 가 `X-AI-Worker` 헤더로 고른다. 메시의 해시 기반 라우팅과 비교 | 분산 추적(OpenTelemetry) — 앱 → nginx → AI, 백엔드 → AI gRPC 를 한 줄로 |

단계 2 이후는 아직 안 했다. 각 단계는 `stageN/` 폴더와 이 표의 한 줄로 남긴다.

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
