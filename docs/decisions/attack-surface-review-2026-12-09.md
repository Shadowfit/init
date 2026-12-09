# 공격 지점 점검 — 밖에서 어디로 들어와, 무엇이 막고, 어디가 비었나

작성일: 2026-12-09
상태: 🟡 **점검 결과와 추천 순서까지. 항목별 조치는 사용자 confirm 뒤.** 단, §1(AI 프레임 경로 요청 제한이 운영에서 꺼져 있을 가능성)은 후보가 아니라 결함으로 본다.
기준: `origin/main` `cae8df0`(#1010). 코드·compose·Caddy·nginx·Terraform 을 읽어 확인했다. **운영 서버에 실제로 요청을 보내 시험하지는 않았다** — 각 항목에 «확인 필요» 를 적었다.
연관: [`../tasks/38-product-readiness-improvements.md`](../tasks/38-product-readiness-improvements.md)(B·C 항목, 12-07 «보안» 표) ·
[`./reverse-proxy-and-tls.md`](./reverse-proxy-and-tls.md) ·
[`./ai-auth-token-flow.md`](./ai-auth-token-flow.md) ·
[`./token-lifecycle.md`](./token-lifecycle.md) ·
[`./automation-and-data-pipeline-candidates.md`](./automation-and-data-pipeline-candidates.md)

---

## 0. 입구는 세 개다

보안 그룹은 **80·443 만** 연다(`infra/terraform/network.tf`). SSH 는 없고 접속은 SSM 이다. 443 뒤의 앞단 Caddy(`infra/edge/Caddyfile`, #979)가 요청을 세 주소로 나눈다.

| 주소 | 넘기는 곳 | 무엇이 있나 |
|---|---|---|
| `api.<도메인>` | `shadowfit-backend:8080` | 앱 API 전부, 관리자 API(`/admin/**`), WebSocket(`/ws/**`), 피드 사진(`/feed-photos/**`) |
| `ai.<도메인>` | `ai-nginx:8000` → ai-server | 프레임 분석 `/pose`. `/metrics` 는 앞단에서 404 |
| `admin.<도메인>` | `admin-web:8090` | 관리자 웹 정적 파일 + `/api/*` 를 백엔드로 프록시 |

백엔드 8080·AI 8000·관리자 웹 8090 은 `127.0.0.1` 에만 게시된다. MySQL 은 호스트에 포트가 없다. 그래서 공격은 이 세 주소로만 들어온다.

---

## 1. 🔴 AI 프레임 경로의 요청 제한이 운영에서 꺼져 있을 가능성

`nginx-ai/default.conf` 의 `limit_req`(키당 20r/s, #943)는 **출발지 IP** 로 센다(`$binary_remote_addr`). 그리고 부하 시험용으로 **사설 대역(10.x·172.16/12·192.168.x)과 루프백은 제한하지 않는다**(`geo $ai_limit_exempt`).

12-05 에 앞단 Caddy 가 생긴 뒤로 ai-nginx 가 보는 출발지는 사용자가 아니라 **Caddy 컨테이너의 도커 내부 주소(172.x)** 다. `set_real_ip_from`·`real_ip_header` 는 설정에 없다(`grep` 0건). 그러면 모든 요청이 «사설 대역» 으로 분류돼 **제한이 걸리지 않는다.** 같은 파일 주석이 이미 이 상황을 적어 두었다 — «앞에 로드밸런서·리버스 프록시를 세우면 모든 요청의 출발지가 사설 IP 가 되어 이 제한이 조용히 꺼진다. 프록시를 세우는 날 real_ip 모듈을 같이 켤 것». 그날 켜지지 않았다.

**영향.** 세션 nonce 가 있어야 `/pose` 가 디코딩까지 가므로(B4·B5) 남의 세션을 오염시킬 수는 없다. 그러나 **정상 가입 → 세션 시작 → 프레임 쏟아붓기** 는 막는 장치가 없다. 분석은 CPU 를 많이 쓰고 서버가 한 대라, AI 가 바빠지면 같은 호스트의 API·DB 까지 느려진다.

**할 일.** `nginx-ai/default.conf` 에 `set_real_ip_from <도커 네트워크 대역>; real_ip_header X-Forwarded-For;` 를 넣는다. Caddy 는 신뢰 프록시를 설정하지 않으면 들어온 `X-Forwarded-For` 를 버리고 실제 접속 주소로 다시 쓰므로, 이 값은 위조할 수 없다. 사설 대역 면제는 부하 시험이 VPC 안에서 직접 칠 때만 필요하니 그대로 둬도 된다. **확인 필요**: 운영에서 한 IP 로 초당 20회를 넘겨 429 가 나오는지.

---

## 2. 관리자 웹 — 뚫리면 피해가 가장 크다

관리자 API 컨트롤러 8개(`Admin*Controller`)에는 모두 `@PreAuthorize("hasRole('ADMIN')")` 가 붙어 있고 `@EnableMethodSecurity` 도 켜져 있다. 권한 부여도 가입 때 자기 부여가 아니라 서버 심사다([`admin-role-provisioning.md`](./admin-role-provisioning.md)). 코드 쪽 문은 닫혀 있다.

빈 곳은 **입구가 인터넷 전체에 열려 있고 비밀번호 하나로만 막는다**는 점이다. 2단계 인증·IP 허용 목록이 없다. 관리자 계정을 가져가면 회원 정보 열람, 글·모임 삭제, 기준 영상(mp4) 업로드까지 된다. 업로드된 mp4 는 ai-server 가 OpenCV 로 연다. 관리자 API 는 `api.` 주소로도 닿는다.

**할 일(추천 순).**
1. 앞단 Caddy 의 `admin.` 블록에 IP 허용 목록(`remote_ip` matcher). 관리자가 쓰는 곳이 정해져 있으면 가장 싸고 효과가 크다.
2. 백엔드에서 `/admin/**` 를 `admin.` 주소로 들어온 요청만 받게 하거나, 앞단에서 `api.` 의 `/admin/*` 를 막는다. 그래야 1번이 우회되지 않는다.
3. 관리자 계정에 2단계 인증(TOTP). 사람이 늘어날 때.

**확인 필요 — 관리자 로그인의 IP 제한.** `admin.` 경로는 앞단 Caddy → admin-web Caddy → 백엔드로 프록시를 두 번 거친다. admin-web Caddy 에도 신뢰 프록시 설정이 없어서, 백엔드가 받는 `X-Forwarded-For` 가 사용자 주소가 아니라 **앞단 Caddy 의 내부 주소**일 수 있다. 그렇다면 관리자 웹으로 들어오는 로그인 시도는 모두 한 IP 로 세어진다. 그러면 IP 별 분당 60회 제한이 관리자 전체의 공용 한도가 되고, 누군가 그 한도를 채우면 관리자가 로그인하지 못한다. 계정별 실패 제한(분당 3회)은 그대로 동작한다. 실제로 그런지는 운영 로그에서 봐야 한다.

---

## 3. 로그인·토큰 (`api.`)

**막혀 있는 것.** `AuthRateLimitFilter` 가 IP 별로 분당 60회, `LoginAttemptLimiter` 가 계정별로 분당 실패 3회를 제한한다(`application.yml` 338~340행). 백엔드는 `127.0.0.1` 에만 열려 있고 `FORWARD_HEADERS_STRATEGY: framework` 라서 IP 를 앞단이 넣은 값으로 읽는다. 계정이 없을 때와 비밀번호가 틀렸을 때 같은 코드로 응답하고, 더미 해시로 응답 시간도 맞춘다(B2). refresh 토큰은 access 자리에서 거절된다(B1). access 30분·refresh 7일이다.

**빈 곳.**
- **남의 계정을 잠깐 잠글 수 있다.** 계정별 실패 제한이 이메일 기준이라, 남의 이메일로 일부러 틀리면 그 사람이 그 1분 동안 로그인하지 못한다. 창이 60초라 피해는 짧지만 계속 반복하면 이어진다. 비밀번호 대입을 막는 장치의 대가이고, 지금 규모에서는 받아들일 만하다.
- **가입을 많이 해도 막을 방법이 없다.** 이메일 인증이 없다. IP 별 제한은 있지만 IP 를 바꿔 가며 가입하면 계정이 계속 늘어나고, §1 과 합쳐지면 분석 부하 공격의 재료가 된다.
- **웹 버전 토큰은 localStorage 에 있다**(앱은 SecureStore). 화면에 스크립트를 심는 공격(XSS)이 한 번이라도 통하면 토큰이 나간다. 웹을 실제로 배포할 계획이 없다면 우선순위는 낮다.

---

## 4. 사용자 콘텐츠·파일

- 피드 사진은 확장자가 아니라 파일 앞 바이트로 형식을 판정하고, 10MB 상한이 있으며, 이름이 UUID 라 경로 조작이나 추측이 어렵다(`FeedPhotoStorage`).
- **`/feed-photos/**` 는 로그인 없이 열려 있다.** 앱의 `<Image>` 가 웹에서 인증 헤더를 못 실어서 그렇게 했다. 링크가 한 번 퍼지면 누구나 본다. 서명된 짧은 수명 URL 로 바꾸는 것이 정석이지만, 지금은 «UUID 를 아는 사람만» 이라는 전제로 둔다.
- **금칙어 필터가 없다**(문서 40 R5 미구현). 해킹은 아니지만 욕설·스팸이 그대로 올라가고, 스토어 심사(Apple 1.2)와 연결된다.
- 재촉하기·응원은 같은 사람에게 하루 한 번으로 묶여 있어(`NUDGE_ALREADY_SENT_TODAY`·`CHEER_ALREADY_SENT_TODAY`, UNIQUE 제약) 한 사람에게 푸시를 쏟아붓는 데 쓰기 어렵다.
- 요청 본문 상한은 백엔드 50MB(`spring.servlet.multipart`), AI 앞단 21MB 다.

---

## 5. WebSocket (모임 실시간)

`JwtHandshakeInterceptor` 가 토큰 유효성, refresh 토큰 거절, **그 모임의 활성 멤버인지**를 모두 검사한다. 남의 모임에 붙을 수는 없다. 다만 토큰을 **주소의 `?token=`** 으로 받는다. 프록시나 서버 접속 기록에 주소가 남으면 토큰도 같이 남는다. 지금 앞단 Caddy 에는 접속 기록(`log`)이 켜져 있지 않아 당장 위험은 낮다. 접속 기록을 켜는 날 토큰 값을 가리는 설정을 같이 넣어야 한다.

---

## 6. 의존성·저장소·배포 경로

| 상태 | 항목 | 비고 |
|---|---|---|
| 🔶 | spring-webmvc CRITICAL 2건(XsltView, SSE view) | 해당 기능을 안 써서 영향은 낮다. 수정본은 Spring Boot 4 |
| 🔶 | caddy:2.10-alpine(admin-web) CRITICAL | Trivy CI 6건(#995) |
| 🔶 | **GitHub secret scanning 꺼짐** | 저장소가 공개라 무료다. 키가 실수로 커밋되면 지금은 알 방법이 없다. `secret-scan.yml` 워크플로는 있지만 저장소 설정의 push protection 과는 다르다 |
| ✅ | GitHub → AWS 배포 | OIDC 라 장기 키가 없다. 자동 배포는 main 의 CD 이미지 성공 뒤에 돌고, 수동 실행(`workflow_dispatch`)은 저장소 쓰기 권한이 있는 사람만 할 수 있다 |

---

## 7. 공격받기 어려운 곳 (확인함)

- **DB**: 호스트에 포트가 없다.
- **지표·Actuator**: 관리 포트 9090 은 호스트에 매핑되지 않는다. `ai.` 의 `/metrics` 는 앞단에서 404.
- **Swagger**: 운영에서 꺼져 있다(`springdoc.swagger-ui.enabled: false`, dev 프로파일에서만 켬).
- **내부 gRPC**: 도커 네트워크 안에서만 오간다.
- **CORS**: 허용 출처를 명시해야 기동하고, 쿠키 인증을 쓰지 않는다.
- **주간 리포트 LLM**: 집계 숫자만 넣고 출력 형식을 강제해서, 프롬프트를 주입할 여지가 거의 없다.
- **AI 프레임 경로의 세션 검사**: nonce 대조를 디코딩 전에 하고, 상수 시간 비교를 쓴다(B4).

---

## 8. 추천 순서

1. **§1 nginx real_ip** — 설정 두 줄. 이미 만든 방어가 꺼져 있는 것이라 가장 먼저.
2. **§2 관리자 IP 허용 목록 + `api.` 의 `/admin/*` 차단** — 피해가 가장 큰 입구.
3. **§6 secret scanning 켜기** — 설정 클릭 한 번.
4. **§2 «확인 필요»** — 관리자 로그인이 실제로 한 IP 로 세어지는지 운영 로그로 확인하고, 그렇다면 admin-web Caddy 에 신뢰 프록시를 설정.
5. **§3 가입 남용** — 이메일 인증 또는 가입 제한 강화. 베타 전에.
6. 나머지(§4 사진 공개 URL, §5 접속 기록 가리기, §3 웹 토큰 저장 위치)는 웹 배포나 접속 기록을 켤 때.

## 9. 확인하지 못한 것

- §1·§2 의 출발지 IP 가 운영에서 실제로 어떻게 보이는지(요청을 보내 보지 않았다).
- 대량 트래픽 공격(DDoS)에 대한 대비. 앞단에 CDN·WAF 가 없고 서버가 한 대라 버틸 수단은 AWS 기본 보호(Shield Standard, 네트워크 계층)뿐이다. 비용 결정이라 이 문서에서는 적기만 한다.
- 프론트(앱) 쪽 공격 지점(딥링크, 번들 안의 값)은 이번 범위 밖이다.
