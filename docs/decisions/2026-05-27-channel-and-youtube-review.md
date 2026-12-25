# 검토 기록: 실시간 채널(REST/WS) 비교와 유튜브 관절 좌표 분석 가능성

작성일: 2026-05-27
상태: **검토 기록.** 새 결정은 없습니다. 기존 결정(H2 REST, 10fps 권장)을 다시 확인하고, 나중에 다시 검토할 조건을 정리했습니다

> **2026-12-25 코드 기준 안내:** 아래 본문은 2026-05-27 당시 상태입니다.
> - 사진(base64)을 보내는 `POST /api/v1/pose`는 #1127에서 없어졌습니다. 앱이 폰에서 관절 좌표를 뽑아 초당 15장 목표로 `POST /api/v1/pose/frames`에 보냅니다. §3.3의 전송량과 §5의 JPEG 대책은 지금 구조에 맞지 않습니다.
> - 기준 좌표 추출은 구현됐습니다. 관리자가 올린 mp4 파일만 받고, 유튜브 URL은 거부합니다(이용 약관 문제를 받아들일지 정하지 않음, [`youtube-coordinate-harvest.md`](./youtube-coordinate-harvest.md)).

배경: 운동 중 분석 기능을 점검하다가 "실시간 통신 방식"과 "유튜브 기준 영상 추출" 두 주제를 자세히 검토했습니다. 다음에 결정할 때(사용자 100명 이상, 30fps 요구 등) 바로 찾아볼 수 있도록 한곳에 모아 둡니다.

관련 결정:
- [`ai-backend-coupling.md`](./ai-backend-coupling.md) §5-β 선택지 H → **H2 (프론트 → AI 직결 REST) 채택** (2026-05-24)
- [`ai-load-budget.md`](./ai-load-budget.md) — `VIDEO_PROCESS_FPS=10` 권장값 근거
- [`23-ai-tasks-detail.md`](../tasks/23-ai-tasks-detail.md) AI-01 — 유튜브 추출 작업 보류 (`project-squat-first` 정책)

---

# PART A. 실시간 채널: REST와 WebSocket 비교

## 1. 현재 결정 재확인

**채택**: H2. RN → FastAPI 직결 REST `POST /api/v1/pose`
**fps**: 권장 10, 카메라 상한 30 (당시 `ai-server/app/config.py` 17~18행)
**서버 간**: gRPC unary (E1 유지) — `SavePoseDataBatch`, `CompleteAnalysis`, `StartAnalysis`, `StopAnalysis`

전체 결합 채널:

| 구간 | 프로토콜 | 형태 | 상태 |
|---|---|---|---|
| RN → FastAPI (카메라 프레임) | **REST** | `POST /api/v1/pose` 매 프레임 | 서버 준비됨, 프론트 미구현 |
| RN → Spring (세션·리포트·로그인) | **REST** | 일반 HTTP API | 일부 구현 |
| Spring → FastAPI | **gRPC** | unary | 완성 |
| FastAPI → Spring | **gRPC** | unary | 완성 (2026-05-26 통일) |

→ **외부(클라이언트) = REST, 내부(서버 간) = gRPC**. WebSocket은 쓰는 곳이 없습니다.

## 2. 선택지 H의 네 후보 비교

### H1. 백엔드 프록시 REST
```
RN ──HTTP──▶ Spring ──HTTP──▶ FastAPI
```
- 장점: AI 외부 비노출, 트래픽 일원화, AI 무변경
- 단점: 거치는 서버가 하나 늘고, 백엔드가 base64 트래픽 통과시킴
- 변경량: Spring controller+service ~70줄

### H2. 프론트 직결 REST ← **채택**
```
RN ──HTTP──▶ FastAPI (POST /pose, INTERNAL_API_TOKEN 인증)
```
- 장점: 거치는 서버가 하나 줄고, 백엔드 부하 분산, PPT 아키텍처 일치, AI 무변경(인증 미들웨어만)
- 단점: AI 외부 노출 → 토큰 인증 필수, 백엔드 가시성 약함
- 채택 사유: 사용자 의도(직결) + 성능 + `feedback-minimize-python-changes` 정책 부합

### H3. 백엔드 자체 MediaPipe
- 장점: AI 서버 자체 폐기 가능, 단일화
- 단점: **Java MediaPipe 사실상 없음**, 기존 AI 작업 폐기, JVM CPU 부하
- 평가: 검토할 가치가 낮음

### H4. WebSocket / gRPC streaming
```
RN ◄═WebSocket═▶ FastAPI ◄═gRPC bidi═▶ Spring
```
- 장점: 지연 가장 낮음, 30fps+, 양방향 push, binary frame
- 단점: AI 변경 큼 (정책 위반), Spring 변경 큼, 재연결 로직 직접
- 채택 안 됨 사유: AI 코드 변경 필요량 + 시연 fps 요구치는 REST 안에 있음

## 3. REST와 WebSocket의 차이

### 3.1 한 줄 정의

- **REST = "독립성"** (매 요청 독립) → 여기서 안정성·확장성·단순성이 나옵니다
- **WebSocket = "지속성"** (연결 유지) → 여기서 효율·push·순서 보장이 나옵니다

### 3.2 양방향 통신의 두 유형

| 종류 | 의미 | 누가 가능 |
|---|---|---|
| **A. 요청 묶음 양방향** | 앱 요청 → 서버 응답에 정보 실어 보냄 | REST, gRPC unary 모두 가능 |
| **B. 비요청 push** (server-initiated) | 앱이 묻지 않아도 서버가 먼저 메시지를 보냄 | WebSocket, SSE, gRPC streaming |

→ **REST가 못 하는 것은 B뿐입니다.** 우리 앱의 빨간색 관절 표시나 sync_rate 반환은 모두 A 유형이라 REST로 충분합니다.

B 유형이 필요해질 수 있는 기능(당시에는 없음):
- 운영자가 사용자 세션 원격 종료
- 점검 broadcast
- 트레이너 실시간 코칭
- 세션 timeout 즉시 통보

### 3.3 효율 비교 (1분 세션, 10fps, base64 30KB binary 가정)

| 항목 | REST | WS | 차이 |
|---|---|---|---|
| 헤더 오버헤드 | ~800B × 600 = 480KB | ~14B × 600 = 8KB | WS 50배+ 절약 |
| 페이로드 인코딩 | base64 (40KB) × 600 = 24MB | binary 30KB × 600 = 18MB | WS 33% 절약 |
| **업로드 총량** | **~25MB** | **~18MB** | **~28% 절감** |
| HTTP 파싱 CPU | ~1~3ms/요청 | ~0.1ms/메시지 | WS 우위 |

→ **시연 규모(3~10명)에서는 차이가 거의 없습니다.** MediaPipe가 CPU의 95% 이상을 쓰므로 HTTP 비용은 무시할 수준입니다. 운영 100명 이상부터 의미가 있습니다.

### 3.4 끊김 복구 비교

| 시나리오 | REST 복구 | WS 복구 |
|---|---|---|
| 짧은 블립 (1~2초) | 무료 (다음 요청 정상) | 재연결 로직 발동 |
| 백그라운드 (10~30초) | 무료 | 재연결 |
| 긴 오프라인 (분) | 세션 만료 확인 후 재시작 | 재연결 + 세션 동기화 |
| AI 재시작 | 세션 없음 응답 → 재시작 | + 재연결 |
| **코드 분량** | **~10줄** | **~50~100줄** |

→ 네트워크가 자주 끊기는 모바일에서는 REST가 구조적으로 크게 유리합니다.

### 3.5 확장성과 장애 대응: REST가 유리

| 항목 | REST | WS |
|---|---|---|
| 수평 확장 (인스턴스 추가) | stateless → 자연 | sticky session 또는 외부 상태 필수 |
| 무중단 배포 | 인스턴스를 바꿔도 사용자가 모름 | 모든 연결 끊김 → thundering herd |
| 단일 요청 실패 | 다음 요청에서 저절로 복구 | 명시적 재연결 |
| 모바일 네트워크 전환 | 사용자가 모름 | 재연결 + 재인증 + 세션 동기화 |
| 장애 격리 | 요청 단위 독립 | 연결 단위 영향 |

→ **Thundering herd(동시 재연결 폭주)가** WS의 가장 큰 약점입니다. 인스턴스 1대가 죽으면 N명이 한꺼번에 재연결하고, 그 부하로 다른 인스턴스도 차례로 죽습니다. REST에는 이 문제가 없습니다.

### 3.6 "확장성"의 두 가지 뜻

서로 다른 뜻이라 모순이 아닙니다.

| 뜻 | REST 우위 | WS 우위 |
|---|---|---|
| 수평 확장 용이성 (늘리기 쉬움) | ✅ | ❌ |
| 자원 효율 (인스턴스당 더 많은 사용자) | ❌ | ✅ |

- REST: 사용자당 비용은 크지만 인스턴스를 늘리기 쉽습니다
- WS: 사용자당 비용은 작지만 인스턴스를 늘리기 어렵습니다

→ 예를 들어 같은 1000명에 REST는 30대, WS는 5대가 드는 식입니다. **인프라 비용은 WS가 작지만 설정과 운영은 WS가 더 복잡합니다.**

## 4. FPS 설계

### 4.1 권장값 근거

- `VIDEO_MAX_FPS=30`: 카메라 상한
- `VIDEO_PROCESS_FPS=10`: 분석 권장값 (영상 전처리용. 실시간 POST 빈도는 별도)
- AI 쪽에 강제 상한은 없습니다. 앱이 조절하지 않으면 30fps도 받습니다(CPU 100%에 이를 수 있음)

### 4.2 30fps가 필요한 경우

우리 앱의 운동에서는 30fps가 필요한 경우가 거의 없습니다.

| 운동 | 1 rep 길이 | 10fps 샘플 | 30fps 필요? |
|---|---|---|---|
| 스쿼트, 런지, 푸시업 | 2~4초 | 20~40 | ❌ |
| 플랭크 (정적) | hold | — | ❌ |
| 점핑잭 | 1초 | 10 | 🟡 경계 |
| **서버점프·플라이오** | 0.5~1초 | 5~10 | ✅ |
| **복싱·격투 (펀치)** | 0.2~0.4초 | 2~4 | ✅ |

→ 계획한 운동(스쿼트·런지·플랭크)에는 30fps가 필요하지 않습니다. 빠른 동작을 추가할 때만 의미가 있습니다.

### 4.3 화면의 부드러움은 따로 해결할 수 있습니다

- 카메라 화면: 30fps 로컬 렌더
- 서버 송신: 10fps
- 관절 오버레이: 10fps 응답을 앱이 보간(lerp)해 30fps 화면에 부드럽게 그림

→ 화면을 부드럽게 하려고 30fps로 보내는 것은 과합니다.

### 4.4 DB 적재 영향: 회의록과 코드의 차이

**중요**: [`05-database-design.md`](../05-database-design.md) §데이터 저장 전략 에 "**1초당 평균값만 저장 (회의록 결정사항)**"이라고 적혀 있지만, 당시 코드(`pose.py` 107~116행)는 **rep의 모든 프레임을 그대로 묶어 보냅니다.** 둘이 다릅니다.

적재량 비교 (사용자 10명, 1년):

| 시나리오 | 1 PoseData row | 1 세션 row | 1년 row | 1년 디스크 |
|---|---|---|---|---|
| 회의록대로 1fps | 2.1KB | 100 row | 730K row | 1.5GB |
| 현재 코드 10fps | 2.1KB | 1,000 row | 7.3M row | 15GB |
| 30fps로 올리면 | 2.1KB | 3,000 row | 22M row | 46GB |

→ **30fps보다 회의록과 코드의 차이를 먼저 맞춰야 합니다.** 회의록대로 하면 fps와 상관없이 적재량이 1/10이 됩니다.

## 5. 사용자 증가 대응: REST로 버티는 방법 Tier 1~4

fps는 10으로 두고 사용자만 늘어난다고 가정한 단계별 대응입니다.

### Tier 1: 코드 몇 줄로 (10~30명)
1. **fps throttle 강제** — 한 사용자가 자원을 독차지하지 못하게 함
2. **JPEG 품질 0.8 → 0.4 + 해상도 320x240** — 페이로드 30KB → 10KB, 처리 속도 1.5~2배
3. **회의록대로 1초당 1개 저장** — DB 부담 1/10

### Tier 2: 인스턴스 한 대에서 최대한 (30~80명)
4. **HTTP/2 활성화** — 헤더 압축 (HPACK), multiplexing
5. **응답 크기 줄이기** — landmarks 핵심 6~8점만, float32, visibility 제거
6. **gzip/brotli 응답 압축** — `GZipMiddleware` 한 줄

### Tier 3: 수평 확장 (100~500명) ⭐ 핵심
7. **AI 인스턴스 다중 + sticky session** — nginx `hash $arg_session_id`. AI 코드 무변경
8. **docker-compose `replicas: 3~5`**
9. **Spring 측 캐싱** (BE-11 + Caffeine 1분 TTL)

### Tier 4: 대규모 운영 (500+)
10. **AI 세션 상태 Redis 외부화** (D2 재검토) — AI 큰 변경 필요
11. **자동 스케일링** (k8s HPA)
12. **비동기 처리** (응답 안 기다림, 결과 push)

→ **시연·베타(50명 이하)는 Tier 1+2로 충분합니다.** Tier 3도 sticky session만 쓰므로 AI는 바꾸지 않습니다.

## 6. WebSocket을 다시 검토할 조건 (fps 고정 가정)

fps가 한계 안에 있으면 WS의 장점이 크지 않습니다. 다음 신호가 2개 이상 보이면 검토합니다.

```
□ AI CPU 70%+ 일관 도달 (1차는 Tier 3 sticky session)
□ AI CPU 중 MediaPipe 외 HTTP/JSON 처리가 20%+ 점유
□ 동시 활성 세션 100명 돌파
□ 월 클라우드 대역폭 비용이 컴퓨트 비용의 10%+
□ 사용자 컴플레인 "배터리/데이터" 패턴 누적
□ server push (B 유형) 가 본질인 기능 PR (트레이너 실시간 코칭, 운영자 강제 종료)
```

→ **2개 이상이면 HTTP/2를 먼저 적용하고(싸고 효과가 큼), 4개 이상이면 WS 전환을 논의합니다.**

### 중간 단계: HTTP/2

WS로 가기 전에 거칠 단계입니다.

| 항목 | HTTP/1.1 | HTTP/2 | WS |
|---|---|---|---|
| 헤더 압축 | 매번 ~800B | HPACK ~50B | ~14B |
| 연결 재사용 | keep-alive | multiplexing | 영구 |
| Server push | ❌ | 제한적 | ✅ |
| 코드 변경 | — | 서버 설정 1줄 | 큼 |

→ **REST의 효율 문제는 HTTP/2로 절반쯤 풀립니다.** WS의 가장 큰 장점인 push가 필요 없으면 HTTP/2가 더 경제적입니다.

순서는 **HTTP/1.1 REST → HTTP/2 REST → WS**이고, 건너뛰지 않습니다.

## 7. 할 일: 채널

| 우선 | 항목 | 시점 |
|---|---|---|
| 🔴 | 프론트 카메라 프레임 송신 구현 (REST `POST /api/v1/pose` 100ms) | 시연 핵심 |
| 🔴 | 회의록 결정대로 바꾸기 (1초당 1개 저장) — `pose.py` 약 30줄 | DB 적재 1/10 효과 |
| 🟡 | Tier 1 (throttle, JPEG↓) 적용 | 베타 진입 전 |
| | 모니터링 (Prometheus + Grafana AI CPU·요청 큐 길이) | 운영 진입 전 |
| ⚪ | HTTP/2 활성화 | 동시 50명 도달 시 |
| ⚪ | sticky session + AI replicas | 동시 100명 도달 시 |
| ⚪ | WS 마이그레이션 검토 회의 | 위 조건 4개 이상일 때 |

---

# PART B. 유튜브 관절좌표 분석 가능성

## 8. 결론

**기술적으로는 가능합니다. 거의 다 만들어져 있고 "YouTube 다운로드"만 없습니다.** 법적·운영 위험과 우선순위 때문에 보류했습니다 (AI-01, [`23-ai-tasks-detail.md`](../tasks/23-ai-tasks-detail.md)).

## 9. 이미 있는 것

| 구성 요소 | 위치 | 상태 |
|---|---|---|
| Spring 진입점 | `POST /exercises/{id}/reference?youtubeUrl=` (`ExercisesController` 33행) | 동작 |
| Spring → AI gRPC | `ExerciseAnalysisService.extractReferencePoses` (72~103행) | 동작 (응답 빈 배열) |
| proto 정의 | `ExtractRequest{exercise_id, youtube_url}` / `ExtractResponse{extracted_poses[]}` | 확정 |
| DB 저장소 | `exercise_references` 테이블 + `joint_coordinates` JSON | 동작 |
| 로컬 영상 → 좌표 추출 | `video_processor.analyze_video` (cv2 + MediaPipe) | 동작 |
| rep 세그먼트 → 평균 좌표 | `reference_builder.build_reference_sequence` | 동작 (스쿼트, target_length=30) |
| 오프라인 생성 스크립트 | `scripts/generate_reference_squat.py` | 동작 — **로컬 mp4 → reference JSON** |

## 10. 없는 한 가지

당시 `exercise_servicer.py` 124~139행의 `ExtractReferenceData`는 빈 껍데기입니다. URL을 받아 빈 배열만 돌려줍니다.

## 11. 필요한 작업 (AI-01, ~6h)

1. `requirements.txt`에 `yt-dlp` 추가 (`pytube`는 차단 대응 약함)
2. `Dockerfile`에 `ffmpeg` (yt-dlp가 종종 필요)
3. `youtube_downloader.py` 신설 — URL → 임시 mp4 → finally 삭제
4. `ExtractReferenceData` 본체 = `download → analyze_video → build_reference_sequence → ExtractResponse`

→ `reference_builder`가 로컬 mp4로 잘 동작하므로 **사실상 다운로드 단계만 넣으면 됩니다.**

## 12. 영상 길이 문제

### 12.1 실제 영상 길이 분포

| 형태 | 길이 |
|---|---|
| 짧은 폼 시연 | 30초~1분 |
| 일반 가이드 영상 | 3~10분 |
| 풀 워크아웃 | 10~30분 |
| 인기 채널 정석 자세 영상 | **5~10분이 표준** |

→ 2분 상한은 비현실적입니다. 5분 영상의 처리 시간은 이렇게 추정합니다. 다운로드 10~30초 + cv2/MediaPipe 30~60초 = **1~2분**.

### 12.2 해결책: 영상 길이의 영향 없애기

기준 좌표는 정석 rep의 평균을 내는 것이 목적이라 **영상 전체를 분석할 필요가 없습니다**(`max_reps=5`면 됩니다).

대응 4가지 (조합 가능):

1. **운영자가 구간 지정** ← 가장 효과적
   - `POST /exercises/{id}/reference?youtubeUrl=...&startSec=30&endSec=90`
   - yt-dlp의 `--download-sections "*30-90"`
   - 영상 길이 무관, 처리 시간 = 지정 구간 분량
2. **화질 낮춰서 다운** — `-f "best[height<=360]"`. MediaPipe는 360p면 충분
3. **길이 상한 10분** — `--match-filter "duration < 600"`
4. **deadline 180초** — 운영자 등록 흐름이라 길게 OK

### 12.3 추천 조합

```
구간 지정 (필수) + 360p 다운로드 + 10분 cap + deadline 180초
```

→ 5분 영상의 30초 구간만 분석하면 다운로드 5초 + 분석 10초로 **15초 안에 끝납니다.** 비동기 큐는 필요 없습니다.

### 12.4 gRPC 타임아웃 / streaming 검토

긴 영상을 처리하면 gRPC deadline을 넘길 수 있습니다. **streaming으로 바꿔도 타임아웃은 해결되지 않습니다**(deadline은 전체 호출 시간에 적용). 해결책은 다음과 같습니다.

| 옵션 | 의미 | 우리 케이스 |
|---|---|---|
| A. unary + deadline 늘리기 + 길이 제한 | 단순, 운영자 한 번 기다림 | ✅ 추천 |
| B. server-streaming (progress) | 진행 상황은 보이지만 타임아웃은 그대로 | 과잉 |
| C. 비동기 작업 큐 (job_id + callback) | 시간 제한 없음 | 빈도 낮아 과잉 |

→ **A**(구간 지정 + 길이 상한 + deadline)로 충분합니다.

## 13. 휴식 구간 처리

### 13.1 자동으로 걸러지는 것

`reference_builder._segment_reps`(당시 67~121행)가 이미 처리합니다.

```python
# rep 시작
if knee_angle < 160: active = True
# bottom 도달
if knee_angle <= 100: seen_bottom = True
# rep 완료
if seen_bottom and knee_angle >= 155: rep 인정
```

그리고 점수순으로 정렬해 위에서 `max_reps=5`개만 씁니다. 휴식·설명 구간은 rep으로 잡히지 않습니다.

| 비운동 구간 | 자동 처리 |
|---|---|
| 인트로/설명 (서 있음) | ✅ rep 안 잡힘 |
| 휴식 | ✅ rep 안 잡힘 |
| 트레이너 살짝 굽힘 (가짜 시범) | ✅ bottom 못 찍으면 rep 미완성 |
| 깊이 얕은 rep | ✅ depth_score=0 → top 5에서 배제 |
| 카메라 앵글 바뀜 | ✅ landmarks 없으면 스킵 |

### 13.2 걸러지지 않는 것 (실제 위험)

| 케이스 | 대응 |
|---|---|
| MediaPipe 좌표 잡음 (옷·조명) | **visibility threshold 추가** (1h 작업) |
| 트레이너가 다른 운동 시연 (런지 등) | 운영자 책임 + 운동 종류 매칭 |
| 카메라 앵글 정면/위 | 운영자가 옆면 영상만 등록 (정책) |
| 여러 명 출연 | 운영자 책임 + `PoseTargetTracker` ROI 튜닝 |

권장 보강 (~1h):
```python
KEY_JOINTS = [23, 24, 25, 26, 27, 28]  # 엉덩이·무릎·발목
min_vis = min(lm.visibility for lm in landmarks if lm.index in KEY_JOINTS)
if min_vis < 0.7: continue  # 가려진 프레임 제외
```

## 14. 기술 외 위험

| 위험 | 정도 | 대응 |
|---|---|---|
| YouTube 이용 약관(ToS)이 모호함 | 🟡 | "운영자가 직접 등록한 영상만 허용" 정책 |
| 저작권 | 🟡 | 위와 같음 |
| YouTube가 yt-dlp를 계속 차단 | 🟡 | 버전 고정 + 운영 단계 주기 업데이트 |
| 운동별 처리 (스쿼트 외) | | 스쿼트만이면 즉시 가능. 다른 운동 시 AI-02 선행 |

## 15. 보류한 이유

기술은 준비됐지만 우선순위가 낮습니다. 이유는 두 가지입니다.

1. **`project-squat-first`** — 스쿼트 reference는 `generate_reference_squat.py`로 오프라인 생성 후 DB 시드 가능. 유튜브 URL 등록 시나리오 아직 필요 없음
2. **`feedback-minimize-python-changes`** — ai-server는 원작자 영역. 손대기 전 협의 필요

## 16. 추천: 유튜브 추출

| 시나리오 | 추천 |
|---|---|
| 시연용 | 안 해도 됨. 오프라인 스크립트로 스쿼트 reference DB 시드 |
| 포트폴리오용 | **운영자 등록 흐름만** 6h 작업으로 가능. AI 원작자와 협의하고 약관 관련 정책을 정해야 함 |
| 새 운동 (런지·플랭크) 추가 시 | 어차피 필요. AI-02 (분석기 분리)와 묶어서 |

권장 구현 형태 (실행 시):
```
운영자 화면:
  ① 유튜브 URL 입력 + 프리뷰 (YoutubePlayer)
  ② 슬라이더로 reference 구간 지정 (예: 0:30~1:30)
  ③ "등록" → 15~30초 대기 → 완료

서버 흐름:
  yt-dlp --download-sections "*30-90" -f "best[height<=360]" URL
  → analyze_video → build_reference_sequence (visibility 보강 적용)
  → ExtractResponse → Spring 이 exercise_references 테이블 저장
```

---

# 할 일 요약

| 우선 | 영역 | 항목 |
|---|---|---|
| 🔴 | 채널 | 프론트 카메라 프레임 송신 구현 (REST `POST /api/v1/pose` 100ms 간격) |
| 🔴 | 채널 | 회의록 결정대로 바꾸기 — `pose.py` 1초당 1개 저장으로 변경 (~30줄) |
| 🟡 | 채널 | Tier 1 (throttle + JPEG↓) 베타 진입 전 |
| | 채널 | 모니터링 인프라 (Prometheus + Grafana) |
| ⚪ | 채널 | HTTP/2 활성화 — 동시 50명+ 시 |
| ⚪ | 채널 | sticky session + AI replicas — 동시 100명+ 시 |
| ⚪ | 채널 | WS 마이그레이션 검토 회의 — §6 조건 4개 이상일 때 |
| ⚪ | 유튜브 | AI-01 보류 유지 — 새 운동 추가 결정까지 |
| ⚪ | 유튜브 | 실행 결정 시 AI-02 (분석기 분리)와 묶기 |

---

# 관련 문서

- [`ai-backend-coupling.md`](./ai-backend-coupling.md) — 선택지 H (채택 결정), D (AI 세션 상태), E (프로토콜)
- [`ai-load-budget.md`](./ai-load-budget.md) — fps 권장값 근거
- [`session-end-trigger.md`](./session-end-trigger.md) — ET-H 결정
- [`tts-design.md`](./tts-design.md) — TTS 페르소나·BT-SET 결정
- [`05-database-design.md`](../05-database-design.md) — 회의록 "1초당 평균값" 결정 (당시 코드와 다름)
- [`23-ai-tasks-detail.md`](../tasks/23-ai-tasks-detail.md) — AI-01 (유튜브) 작업 명세, 현재 보류
- [`20-feature-roadmap.md`](../tasks/20-feature-roadmap.md) — 전체 기능 매핑
- [`22-backend-tasks-detail.md`](../tasks/22-backend-tasks-detail.md) — BE-10·11·12 (H2 부속)
