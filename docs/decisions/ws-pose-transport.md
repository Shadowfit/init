# 앱 → AI 좌표 전송을 WebSocket 으로 바꿀까

작성일: 2027-01-01
상태: **미결정.** 채택과 아래 «정할 것» 은 사용자가 정한다.

## 1. 지금

앱은 좌표 5장(약 330ms)마다 `POST /api/v1/pose/frames` 를 보내고, 응답을 받은 뒤 다음 묶음을 보낸다. 실패하면 2초 안에서 같은 묶음을 다시 보낸다(`frontend/lib/devicePose/resend.ts`).

## 2. 잰 것과 그 한계

[main `41e2c7e6` 기준 측정](../../loadtest/results/ws-transport-main-2027-01-01/README.md)(c7i.xlarge, 팔당 3판):

| 세션 | AI CPU(코어) HTTP → WebSocket | 호스트 사용률 | p95(ms) |
|---|---|---|---|
| 168 | 1.44 → 1.02 (−29%) | 58% → 43% | 21 → 8 |
| 252 | 2.54 → 1.69 (−33%) | 89% → 62% | 404 → 19 |

- HTTP 는 252세션에서 포화했고 WebSocket 은 아니었다.
- 시험판은 재연결·연결당 상한·지표가 없고 HTTP 에만 걸리는 검사·로그를 거치지 않는다. 다 붙인 뒤의 절감폭은 모른다.
- WebSocket 의 한계 세션 수와 실제 폰·모바일망은 안 쟀다.
- 측정 뒤 main 에 좌표 본문 gzip 압축이 들어갔다(#1744, HTTP 만). 두 팔 다 압축 없이 잰 값이다. WebSocket 으로 가면 압축을 어떻게 할지 따로 정해야 하고, 압축을 켠 비교는 안 했다.
- [첫 측정](../../loadtest/results/ws-transport-2027-01-01/README.md)(36~41%)은 인증 미들웨어를 바꾸기 전 서버라 인용하지 않는다.

## 3. 선택지

| 안 | 내용 | 얻는 것 | 내는 것 |
|---|---|---|---|
| ㄱ. HTTP 유지 | 안 바꾼다 | 새 코드 없음 | CPU 절감 포기 |
| ㄴ. WebSocket + HTTP 대체 | 앱은 WebSocket 을 쓰고, 안 되면 HTTP | 절감, 옛 앱·막힌 망도 동작 | 경로 두 벌을 유지 |
| ㄷ. WebSocket 만 | HTTP 경로 제거 | 경로 한 벌 | 옛 앱이 끊긴다(최소 버전 강제 필요), 대체 수단 없음 |

Claude 의 추천: **ㄴ**. main 에서 다시 재도 차이가 남았다(§2). 다만 지금 인원에 서버 여유가 있으면 ㄱ 으로 두고 늘려야 할 때 하는 것도 된다.

## 4. ㄴ 의 설계

### 4.1 주소와 라우팅

- `GET /api/v1/pose/stream?worker=<aiWorkerIndex>` (업그레이드).
- 지금 라우팅은 `X-AI-Worker` 헤더다. **브라우저 WebSocket 은 헤더를 붙일 수 없다**(웹 빌드가 있다). nginx 가 쿼리 값을 읽게 한다: 헤더가 없으면 `$arg_worker`.
- 이 location 에만 `Upgrade`/`Connection` 헤더를 넣는다. 바깥 Caddy 는 추가 설정 없이 통과시킨다.

### 4.2 메시지

- 요청 한 건 = 지금의 요청 본문 JSON, 응답 한 건 = 지금의 응답 JSON. 판정 코드는 HTTP 와 같은 함수를 부른다.
- 앱은 지금처럼 **한 번에 한 묶음**만 보낸다. 그래서 응답에 짝 번호가 필요 없다. 응답 시간 초과는 지금의 8초를 쓰고, 넘으면 연결을 버리고 다시 연다.
- 다시 보낸 묶음은 서버가 촬영 시각으로 건너뛰므로 두 번 세지 않는다(지금과 같다).

### 4.3 인증

- 메시지마다 `session_id` + `session_nonce` 대조를 그대로 한다(판정 함수 안에 있다).
- 연결을 여는 것 자체는 누구나 할 수 있다. 남는 위험은 «빈 연결을 붙잡기» 라 다음 둘로 막는다: 첫 메시지가 정해진 시간 안에 안 오면 닫기, 대조에 실패한 메시지가 오면 닫기.
- nonce 를 주소(쿼리)에 넣지 않는다. 접속 로그에 남는다.

### 4.4 남용 방어

| 지금 | WebSocket 에서 |
|---|---|
| nginx `limit_req` 120r/s (주소별) | **연결을 여는 요청만 센다.** 메시지는 못 센다 |
| nginx `limit_conn` 60 | 열린 연결 수를 센다. 한 사람에 하나라 그대로 쓴다 |
| 세션당 2초에 60장 | 판정 함수 안이라 그대로 적용 |
| 본문 64KB (`content-length`) | 헤더가 없다. 메시지 길이 검사 + uvicorn `--ws-max-size` |

새로 필요한 것: 연결당 메시지 수 상한. 거절당하는 메시지(없는 세션 등)는 세션당 상한에 안 걸리기 때문이다. §4.3 의 «실패하면 닫기» 로 대신할 수 있다.

### 4.5 끊김과 대체

- 연결이 끊기면 지금의 재전송 규칙(2초 예산) 안에서 그 묶음을 HTTP 로 보내고, WebSocket 은 뒤에서 다시 연다.
- 업그레이드가 실패하는 망에서는 HTTP 로 계속 간다.
- 앱이 백그라운드로 가거나 세션이 끝나면 닫는다.
- nginx `proxy_read_timeout`(기본 60초) 동안 아무것도 안 오면 끊긴다. 운동 중에는 330ms 마다 보내므로, 멈춘 동안 끊기면 다시 열면 된다.

### 4.6 배포

- 이 이미지는 설치 목록에서 `websockets` 를 뺀다(`ai-server/Dockerfile`). 다시 넣는다.
- AI 컨테이너가 내려가면 uvicorn 이 연결을 닫는다. 세션 상태가 메모리에만 있어 재부착이 필요한 것은 지금과 같다. 앱이 끊김을 재부착 흐름(`SessionLinkGrace`)에 태우는지 시험해야 한다.
- 순서: 서버(두 경로 다 염) → 앱. 옛 앱은 그대로 HTTP 를 쓴다.

### 4.7 관측

- nginx 접속 로그는 **연결 하나에 한 줄**이 된다. 느린 좌표 요청 알람(`AiSlowRequests`, `/pose/frames` 의 `urt` 1초 이상)은 WebSocket 요청을 **하나도 못 본다.**
- AI 서버에서 직접 재야 한다: 처리 시간 분포, 1초 넘은 건수, 열린 연결 수, 비정상 종료 수. 알람도 그 값으로 옮긴다.
- 한도 초과(`AiRateLimited`)는 연결 거절만 잡는다.
- 상관 ID 는 HTTP 요청에만 붙는다(`CorrelationHttpMiddleware`). WebSocket 메시지의 로그에 ID 를 붙이는 코드가 따로 필요하다.

## 5. 손댈 곳

`ai-server/app/api`(엔드포인트, 지표) · `ai-server/Dockerfile` · `nginx-ai/default.conf` · `infra/host/alarm/publish-outbox-failed.sh` · `frontend/services/aiService.ts` · `usePoseFrameStream.ts` · `docs/architecture/`.

## 6. 순서 (ㄴ 일 때)

1. 서버: 인증·상한·지표. 시험판은 [`prototype.patch`](../../loadtest/results/ws-transport-main-2027-01-01/prototype.patch).
2. 앱: 연결·HTTP 대체.
3. 같은 조건으로 다시 재서 검사를 붙인 뒤의 절감폭을 확인한다.
4. 실제 폰에서 와이파이↔모바일 전환, 백그라운드 복귀, 서버 재시작.

## 7. 정할 것

1. ㄱ / ㄴ / ㄷ.
2. 채택 기준. CPU 가 얼마나 줄면 경로를 하나 더 둘 만한가 — 지금은 근거가 없어 비워 둔다.
3. 첫 메시지 대기 시간과 연결당 메시지 상한 값.

## 관련

- [`architecture-review-2026-08-11.md`](./architecture-review-2026-08-11.md) §2 — 폰 → AI 는 WebSocket 이라는 당시 의견
- [`ai-sticky-routing.md`](./ai-sticky-routing.md) — 프레임 라우팅에서 WebSocket 이 후보였던 곳
- [`on-device-landmarks-input-design.md`](./on-device-landmarks-input-design.md) — 지금 좌표 경로의 설계
