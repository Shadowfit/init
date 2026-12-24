# C4 모델

전체 시스템(Level 1)과 실행 단위(Level 2)를 그렸습니다. Spring 내부 구조는 [폴더 구조](../02-folder-structure.md)에서 설명합니다. 그림은 [Mermaid C4](https://mermaid.js.org/syntax/c4.html)로 작성했습니다.

작성일: 2026-09-01, 갱신일: 2026-12-23

## Level 1 — System Context

```mermaid
C4Context
    title ShadowFit — System Context

    Person(user, "사용자", "카메라 앞에서 운동하고 자세 안내를 받음")
    Person(admin, "관리자", "운동 종목, 시범 자세, 회원, 신고 관리")

    System(shadowfit, "ShadowFit", "운동 자세 분석과 기록")

    System_Ext(gemini, "Gemini API", "주간 총평 작성")
    System_Ext(expo, "Expo Push", "휴대폰 알림 전달")

    Rel(user, shadowfit, "운동, 기록 조회, 모임 참여", "HTTPS")
    Rel(admin, shadowfit, "시범 자세 등록, 회원·신고 관리", "HTTPS")
    Rel(shadowfit, gemini, "주간 운동 통계 전달", "HTTPS")
    Rel(shadowfit, expo, "재촉·응원 알림 전달", "HTTPS")
```

Gemini에는 주간 운동 횟수나 평균 점수 같은 집계 숫자만 보냅니다. 이름, 이메일, 관절 좌표는 보내지 않습니다. Gemini가 응답하지 않아도 기본 문장으로 주간 리포트를 보여 줍니다.

## Level 2 — Container

```mermaid
C4Container
    title ShadowFit — Container

    Person(user, "사용자")
    Person(admin, "관리자")
    System_Ext(gemini, "Gemini API")
    System_Ext(expo, "Expo Push")

    Container_Boundary(shadowfit, "ShadowFit") {
        Container(frontend, "앱", "Expo / React Native", "카메라 화면에서 관절을 찾고 결과를 음성과 화면으로 안내")
        Container(adminWeb, "관리자 웹", "React / Vite", "종목, 회원, 신고 관리")
        Container(caddy, "Caddy", "Caddy", "HTTPS 연결을 받아 각 서버로 전달")
        Container(aiNginx, "ai-nginx", "Nginx", "X-AI-Worker 헤더를 보고 AI 프로세스 선택")
        Container(backend, "백엔드", "Spring Boot 4.2 / Java 21", "회원, 세션, 기록, 모임 API")
        Container(aiServer, "AI 서버", "FastAPI + gRPC / Python 3.12", "횟수, 싱크로율, 자세 결함 판정. 프로세스 3개")
        ContainerDb(mysql, "MySQL", "MySQL 8.4", "회원, 세션, 좌표, 리포트, 전송할 메시지")
    }

    Rel(user, frontend, "사용")
    Rel(frontend, caddy, "REST, 관절 좌표", "HTTPS")
    Rel(admin, caddy, "접속", "HTTPS")
    Rel(caddy, adminWeb, "화면", "HTTP :8090")
    Rel(adminWeb, backend, "REST", "HTTP :8080")
    Rel(caddy, backend, "REST, WebSocket", "HTTP :8080")
    Rel(caddy, aiNginx, "POST /api/v1/pose/frames", "HTTP :8000")
    Rel(aiNginx, aiServer, "세션을 담당하는 프로세스로 전달", "HTTP")
    Rel(backend, aiServer, "분석 시작, 복구, 종료, 시범 좌표 추출", "gRPC :8585부터")
    Rel(aiServer, backend, "회차, 자세 결함, 완료 결과", "gRPC :6565")
    Rel(backend, mysql, "읽기, 쓰기", "JDBC")
    Rel(backend, gemini, "주간 통계", "HTTPS")
    Rel(backend, expo, "알림", "HTTPS")
```

Caddy는 운영 서버에서 씁니다. 개발 환경에서는 앱이 백엔드와 `ai-nginx`에 직접 연결합니다.

### 이 다이어그램에서만 보이는 것

**앱은 AI 서버에도 직접 요청합니다.** 운동 시작·종료와 기록 조회는 백엔드에서 처리하지만, 관절 좌표는 `ai-nginx`를 거쳐 AI 서버로 바로 보냅니다. 운동하는 동안 계속 보내는 데이터라 백엔드를 한 번 더 거치지 않게 했습니다. AI 서버는 한 회가 끝날 때마다 결과를 묶어 백엔드에 보냅니다.

**한 세션은 같은 AI 프로세스가 끝까지 처리합니다.** 분석 중인 상태가 프로세스 메모리에 있기 때문입니다. 백엔드가 세션을 시작할 때 `aiWorkerIndex`를 알려 주면 앱은 이 값을 헤더에 넣고, `ai-nginx`가 해당 프로세스로 보냅니다. 프로세스를 3개로 나눈 이유는 [원인 분석](../decisions/per-process-ceiling-cause.md)에 있습니다.

### 모니터링 도구

Prometheus, Grafana와 각종 exporter는 서비스 요청을 처리하지 않아 그림에서 뺐습니다. 구성은 [배포](../19-deployment.md)와 [모니터링](../../monitoring/README.md)에 있습니다.

## 갱신할 때

RPC, 외부 서비스, 실행 단위가 바뀌면 그림도 고칩니다. 화살표의 내용은 [백엔드·AI 연동](../architecture/ai-backend-integration.md) §2·§3과 같아야 합니다.
