# 폴더 구조

2026-12-23 기준입니다. 파일은 자주 바뀌므로 폴더와 역할 위주로 적었습니다.

## 전체

| 폴더 | 내용 |
|---|---|
| `frontend/` | React Native 앱 |
| `backend/` | Spring Boot API 서버 |
| `ai-server/` | FastAPI 자세 분석 서버 |
| `admin-web/` | 관리자 웹(React · Vite) |
| `proto/` | 백엔드와 AI 서버가 함께 쓰는 gRPC 명세. 원본은 `exercise.proto` 하나 |
| `api/` | REST API 명세. 백엔드는 `openapi.json`, 앱이 부르는 AI 서버 API는 `ai-openapi.json`. 앱과 관리자 웹의 타입을 만드는 데 사용 |
| `mysql/` | MySQL 설정과 개발용 데이터. 스키마는 백엔드의 Flyway가 관리 |
| `nginx-ai/` | 세션별로 AI 워커를 나누는 nginx 설정 |
| `infra/` | Terraform, 배포 스크립트, 알람, Kubernetes 실습 |
| `monitoring/` | Prometheus 설정과 Grafana 대시보드 |
| `loadtest/` | 부하 테스트 스크립트와 측정 결과 |
| `scripts/` · `tools/` | 백업, CI, 데모 데이터, 타입 생성, 기준 동작 제작 도구 |
| `docs/` | 프로젝트 문서 |

## frontend

```
frontend/
├── app/                  # Expo Router 화면. 파일 경로가 화면 주소
│   ├── (auth)/           # 로그인·회원가입
│   ├── (onboarding)/     # 사용자 유형 선택
│   ├── (tabs)/           # 홈·운동·기록·모임·마이페이지
│   ├── consent.tsx       # 약관·개인정보 동의
│   ├── report/  compare/ # 리포트, 이전 운동과 비교
│   └── group/   board/   # 모임, 게시판
├── components/           # 화면별 컴포넌트와 공통 UI(ui/)
├── lib/
│   ├── devicePose/       # 관절 좌표 추출 결과를 묶어 AI 서버로 전송
│   ├── motion/           # 동작 비교와 녹화 데이터 분석
│   └── speechPlayer.ts   # 음성 재생
├── modules/pose-camera/  # 카메라와 MediaPipe를 연결한 네이티브 모듈
├── services/             # 백엔드·AI 서버 API 호출
├── stores/authStore.ts   # 로그인 상태(Zustand)
├── types/  constants/  utils/
└── __tests__/
```

## backend

```
backend/src/main/
├── java/com/shadowfit/
│   ├── controller/       # REST API. 관리자용은 Admin*Controller
│   ├── service/          # 비즈니스 로직, gRPC 호출과 수신, 스케줄러
│   ├── repository/       # JPA·QueryDSL
│   ├── model/            # JPA 엔티티
│   ├── dto/              # 요청·응답
│   └── global/
│       ├── config/          # gRPC 인증, 비동기, 스케줄러 설정
│       ├── security/        # JWT와 Spring Security
│       ├── observability/   # 요청 ID, 지표, 로그
│       └── error/  util/  validation/
└── resources/
    ├── application.yml        # 기본 설정
    ├── application-dev.yml    # Swagger, SQL 로그 등 개발용 설정
    ├── application-prod.yml   # 운영 설정
    └── db/migration/          # Flyway 마이그레이션(V1, V2, …)
```

`service`, `repository`, `model`은 `exercise`, `member`, `group`, `report`, `outbox` 같은 도메인별 폴더로 나눕니다.

## ai-server

```
ai-server/
├── app/
│   ├── main.py           # FastAPI와 gRPC 서버 시작
│   ├── config.py         # 환경 설정
│   ├── api/endpoints/    # 관절 좌표 수신(pose_frames.py) 등 HTTP API
│   ├── grpc/             # 백엔드 요청 처리, 결과 전송, 세션 상태
│   ├── core/             # 횟수 계산, 싱크로율, 각도, 기준 동작 추출
│   ├── middleware/       # HTTP 인증
│   ├── observability/    # 지표
│   └── models/  utils/   # 요청·응답 모델, 관절 번호
├── reference_data/       # 기준 동작 좌표
├── scripts/              # 영상 평가, 정확도 보고서 등 도구
└── tests/
```

`ai-server/exercise_pb2*.py`는 `proto/exercise.proto`에서 만든 파일입니다. 직접 고치지 말고 `ai-server/scripts/gen_proto.sh`로 다시 만듭니다. CI에서 원본과 같은지 확인합니다.

백엔드와 AI 서버의 통신 과정은 [`architecture/ai-backend-integration.md`](./architecture/ai-backend-integration.md)에 정리했습니다.
