# AI 서버 작업 요청: H2(앱에서 AI 서버 직접 호출)에 필요한 인증 미들웨어

마지막 업데이트: 2026-05-24 · 완료 확인: **2026-08-08**

대상: **ai-server 담당자**

배경: 2026-05-24에 **앱이 AI 서버를 직접 호출하는 방식(분기 H의 H2)** 을 선택했습니다([`../decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md) §11). 앱이 `POST /pose`를 부를 수 있게 AI 서버를 외부에 열어야 하는데, 이 API에 인증이 없어 인증 미들웨어가 먼저 필요했습니다.

> ## ✅ 요청 3건을 모두 구현했습니다 (2026-08-08 코드 확인)
>
> 아래 본문은 요청 당시 내용입니다. 구현 결과는 여기에만 적습니다.
>
> | 요청 | 상태 | 실제 위치 |
> |---|---|---|
> | **A.** HTTP 인증 미들웨어 추가 | ✅ | `ai-server/app/middleware/auth.py`의 `InternalAuthMiddleware` |
> | **B.** 미들웨어 등록과 CORS | ✅ | `ai-server/app/main.py:63`(`add_middleware(InternalAuthMiddleware)`), `:53`(CORS), `:15`(import) |
> | **C.** docker-compose `ports` 다시 열기 | ✅ | `docker-compose.yml:95`의 `"8000:8000"`. `:91`에 *"분기 H2 채택"* 주석도 있습니다 |
>
> ⚠️ **언제 구현했는지는 이 문서로 알 수 없습니다.** 완료 표시가 없어 2.5개월 동안 «요청 대기»로 보였습니다. [`work-log-2026-08-08.md`](./work-log-2026-08-08.md) §1에도 남은 일로 적힌 2건이 이미 끝나 있던 사례가 있습니다.
>
> ## 🔴 구현 방식의 문제: 내부 토큰이 앱 번들에 들어갔습니다
>
> 미들웨어는 요청대로 구현했지만, 앱이 토큰을 갖는 방식에 문제가 있었습니다(2026-08-08 코드 확인, [#134](https://github.com/Shadowfit/init/issues/134)).
>
> | 위치 | 확인한 내용 |
> |---|---|
> | `ai-server/app/middleware/auth.py:41` | ~~`token != settings.INTERNAL_API_TOKEN` → **Spring과 AI 서버의 gRPC와 같은 토큰**을 요구합니다~~ |
> | `frontend/services/aiService.ts:29` | ~~`process.env.EXPO_PUBLIC_INTERNAL_API_TOKEN`을 읽어 `Authorization: Bearer`로 보냅니다~~ |
>
> **2026-08-09에 위 두 가지를 해결했습니다.** 토큰 값을 둘로 나눴습니다([`ai-auth-token-flow.md`](../decisions/ai-auth-token-flow.md) ㄱ). HTTP 미들웨어는 `AI_PUBLIC_TOKEN`, 양방향 gRPC는 `INTERNAL_API_TOKEN`을 씁니다. 앱은 `EXPO_PUBLIC_AI_PUBLIC_TOKEN`을 읽습니다. **내부 토큰은 더 이상 앱 번들에 들어가지 않습니다.**
>
> 🔴 **그래도 문제가 모두 사라진 것은 아닙니다.** 새 토큰도 앱 번들에 들어가므로 앱을 가진 사람은 누구나 `/pose`를 호출할 수 있습니다. 달라진 점은 그 토큰으로 **Spring의 내부 gRPC를 호출할 수 없다**는 것입니다.
>
> **`EXPO_PUBLIC_`으로 시작하는 변수는 빌드할 때 앱 번들에 그대로 들어갑니다.** 그래서 토큰을 나누기 전에는 **설치된 모든 앱에 내부 서비스 토큰이 들어 있었습니다.** `docker-compose.yml`이 Spring과 AI 서버에 똑같이 넣어 주고, Spring의 `InternalAuthInterceptor`가 gRPC 6565 인증에 쓰는 토큰입니다.
>
> 이 요청서의 §A는 *"내부 토큰으로 인증한다"* 까지만 적고 **그 토큰이 앱에 배포된다는 점은 적지 않았습니다.** 앱이 AI 서버를 직접 호출하면 토큰은 더 이상 내부에만 있지 않습니다. 당시에는 이 점을 검토한 문서가 없었습니다.
>
> → **[#134](https://github.com/Shadowfit/init/issues/134)로 나눠 다룹니다.** 이 문서는 요청을 구현했는지까지만 다룹니다.

---

## 0. 작업 요약

| 항목 | 값 |
|------|---|
| 코드 변경량 | 약 25~40줄 |
| 예상 시간 | 1.5~2시간 |
| 우선순위 | 🔴 시연에 필요. 이 작업이 끝나야 프론트 작업을 시작할 수 있음 |
| 영향 | AI 서버의 `POST /pose`가 토큰을 검사함 |

---

## 1. 필요한 이유

1. 발표 자료의 구조는 앱이 AI 서버를 직접 호출해 영상을 실시간으로 분석하는 방식입니다. 1학기 동안 코드에는 반영되지 않았습니다.
2. `c7657f1`(2026-05-17)에서 AI 서버 포트를 `expose`로 바꿔 외부 접속을 막았습니다. **`POST /pose`에 인증이 없어** 외부에 열면 누구나 데이터를 넣을 수 있었기 때문입니다.
3. H2를 적용하려면 AI 서버에 인증 미들웨어를 넣고 docker-compose의 `ports`를 다시 열어야 합니다.

---

## 2. 코드 변경 (AI 담당자)

### A. HTTP 인증 미들웨어 추가 (★)

**방법 a: 별도 파일**(권장. 읽기 쉽고 따로 테스트할 수 있음)

`ai-server/app/middleware/auth.py`를 새로 만듭니다.

```python
from fastapi import Request, HTTPException
from starlette.middleware.base import BaseHTTPMiddleware
from app.config import settings

class InternalAuthMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # /health, /docs 등 공개 endpoint 는 예외 처리
        if request.url.path in {"/health", "/docs", "/openapi.json"}:
            return await call_next(request)

        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Missing bearer token")

        token = auth_header[7:]
        if token != settings.INTERNAL_API_TOKEN:
            raise HTTPException(status_code=401, detail="Invalid token")

        return await call_next(request)
```

**방법 b: `app/main.py` 안에 함수로 작성.** 가능하지만 방법 a를 권합니다.

### B. 미들웨어 등록과 CORS

`ai-server/app/main.py`:

```python
from fastapi.middleware.cors import CORSMiddleware
from app.middleware.auth import InternalAuthMiddleware

# 순서 중요: CORS 가 먼저, 그 다음 인증 (preflight OPTIONS 가 401 안 걸리게)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:8081", "http://localhost:19006"],  # 개발용
    allow_methods=["POST", "GET", "OPTIONS"],
    allow_headers=["*"],
)
app.add_middleware(InternalAuthMiddleware)
```

### C. 환경변수 읽기

`ai-server/app/config.py` 또는 settings를 정의한 파일:

```python
INTERNAL_API_TOKEN: str = os.getenv("INTERNAL_API_TOKEN", "")
```

> `INTERNAL_API_TOKEN` 환경변수는 이미 있습니다. `c52f677`(2026-04-27)부터 docker-compose가 양쪽 컨테이너에 넣어 줍니다. AI 서버에서 읽는 코드만 추가하면 됩니다.

### D. 기존 gRPC 인증 코드 참고

`ai-server/app/grpc/server.py`의 `AuthInterceptor`(커밋 `1a50c14`, `4a0f456`)가 gRPC metadata에서 같은 토큰을 검사합니다. HTTP에서는 헤더를 검사하도록 옮기면 됩니다.

---

## 3. 인프라 변경 (백엔드·인프라 담당, 같은 PR 또는 바로 이어지는 PR)

`docker-compose.yml`의 `shadowfit-ai` 서비스:

```diff
   shadowfit-ai:
     ...
-    # HTTP(8000)/gRPC(8585) 포트는 외부에 노출하지 않는다...
-    expose:
+    # HTTP 8000 은 인증 미들웨어 추가로 외부 노출. gRPC 8585 는 expose 유지.
+    ports:
+      - "8000:8000"
+    expose:
       - "8585"
-      - "8000"
-      - "8585"
```

**짧은 변경이지만 인증 미들웨어보다 먼저 머지하거나 배포하면 안 됩니다.** 인증 없이 외부에 열리기 때문입니다.

---

## 4. 배포 순서 (중요)

순서가 바뀌면 인증 없이 접근할 수 있는 시간이 생깁니다.

1. **AI 서버 인증 미들웨어 PR 머지**(코드만)
2. AI 컨테이너를 다시 빌드하고 재시작해 미들웨어 적용
3. **`docker-compose.yml`의 `ports`를 여는 PR 머지** 후 재시작
4. 프론트 작업 시작

가능하면 1과 3을 **같은 PR에 넣거나 30분 안에 이어서 머지합니다.**

---

## 5. 테스트 케이스 (AI 담당자)

`ai-server/tests/test_auth_middleware.py`를 새로 만듭니다(선택, 약 30줄).

| 케이스 | 입력 | 기대 결과 |
|--------|------|------|
| 올바른 토큰 | `Authorization: Bearer {INTERNAL_API_TOKEN}` | 200(`POST /pose` 정상 동작) |
| 틀린 토큰 | `Authorization: Bearer wrong-token` | 401 `Invalid token` |
| 헤더 없음 | (헤더 없음) | 401 `Missing bearer token` |
| 잘못된 형식 | `Authorization: NotBearer abc` | 401 `Missing bearer token` |
| 공개 endpoint | `GET /health`(헤더 없음) | 200(인증하지 않음) |
| CORS preflight | `OPTIONS /pose`(Origin: localhost:8081) | 200(CORS 통과, 인증하지 않음) |

---

## 6. 토큰 관리 방식 (분기 I)

현재는 **I1, `INTERNAL_API_TOKEN` 하나를 함께 쓰는 방식**을 임시로 선택했습니다([`../decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md) §5-γ).

| 방식 | 의미 | 적용 시점 |
|------|------|---------|
| **I1**(현재) | 백엔드, AI 서버, 앱이 같은 고정 토큰을 씁니다. 단순하지만 사용자를 구분하지 못합니다 | 시연과 베타까지 |
| I2 | 백엔드가 세션마다 만료가 짧은 토큰을 발급합니다 | 운영 단계, 외부 사용자 N명 이상 |
| I3 | JWT 서명을 함께 씁니다 | 선택지 |

→ **이번 작업은 I1 기준입니다.** 고정된 토큰 값을 비교하기만 하면 됩니다. 나중에 I2로 바꿔도 미들웨어 구조는 그대로 두고 검사하는 코드만 바꾸면 됩니다.

---

## 7. AI 담당자에게 확인할 것

작업을 시작하기 전에 확인 부탁드립니다.

1. 토큰 검사에 실패했을 때 응답에 이유(`"Invalid token"`)를 담아도 되나요? 보안을 더 신경 쓴다면 `401`만 보냅니다.
2. `/health` 말고 공개해야 하는 endpoint가 있나요? 있으면 미들웨어 예외에 추가합니다.
3. CORS `allow_origins`에 넣을 운영 도메인이 정해지면 알려 주세요.
4. 미들웨어 때문에 `POST /pose` 응답 시간이 눈에 띄게 늘어나나요? 문자열만 비교하므로 차이가 거의 없을 것으로 예상합니다.

---

## 8. 완료 체크리스트

작업한 사람이 직접 확인합니다.

- [ ] `app/middleware/auth.py` 추가(또는 `main.py` 안에 함수로 작성)
- [ ] `main.py`에 미들웨어 등록과 CORS 추가
- [ ] `config.py`에서 `INTERNAL_API_TOKEN` 환경변수 읽기
- [ ] 단위 테스트 5~6개 통과
- [ ] 로컬에서 `Authorization: Bearer {INTERNAL_API_TOKEN}` 헤더로 `POST /pose` 호출 성공
- [ ] 헤더 없이 호출하면 401 응답
- [ ] `/health`가 있다면 401을 반환하지 않음
- [ ] PR 머지 후 docker-compose `ports`를 열어도 된다고 인프라·백엔드 담당자에게 알림

---

## 관련 문서

- [`../decisions/ai-backend-coupling.md`](../decisions/ai-backend-coupling.md): §5-β(분기 H), §5-γ(분기 I), §11(2026-05-24 결정 기록)
- [`../architecture/ai-backend-monthly-log.md`](../architecture/ai-backend-monthly-log.md): `c52f677`(gRPC 토큰 검사, 같은 토큰을 쓰는 환경변수), `c7657f1`(`expose`로 외부 접속을 막은 결정)
- 기존 gRPC 인증 코드: `ai-server/app/grpc/server.py`(참고용)
