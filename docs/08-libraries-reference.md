# 주요 라이브러리와 용도

어떤 라이브러리를 왜 쓰는지 정리했습니다. 2026-12-23 기준이며, 정확한 버전은 각 의존성 파일에서 확인합니다.

- 앱: [`frontend/package.json`](../frontend/package.json)
- 백엔드: [`backend/build.gradle`](../backend/build.gradle)
- AI 서버: [`ai-server/requirements.in`](../ai-server/requirements.in)

## 앱

| 분류 | 패키지 | 용도 |
|---|---|---|
| 기본 | `expo` · `react-native` · `expo-router` · `typescript` | 앱 실행과 화면 이동 |
| 자세 분석 | `@mediapipe/tasks-vision` · `expo-camera` | 관절 좌표 추출과 카메라. 스마트폰에서는 직접 만든 `modules/pose-camera` 사용 |
| 안내 | `expo-speech` · `expo-audio` · `expo-haptics` | 음성, 효과음, 진동 |
| 통신·상태 | `axios` · `@tanstack/react-query` · `zustand` · `@react-native-community/netinfo` | API 호출, 응답 캐시, 로그인 상태, 네트워크 확인 |
| 화면 | `react-native-calendars` · `react-native-chart-kit` · `react-native-svg` · `lucide-react-native` · `react-native-reanimated` | 달력, 차트, 아이콘, 애니메이션 |
| 저장 | `expo-secure-store` · `@react-native-async-storage/async-storage` | 토큰, 기기 설정 |
| 알림·공유 | `expo-notifications` · `expo-print` · `expo-sharing` · `expo-image-picker` | 푸시 알림, 리포트 내보내기, 사진 선택 |
| 오류 수집 | `@sentry/react-native` | 앱 오류 확인 |

## 백엔드

| 분류 | 의존성 | 용도 |
|---|---|---|
| 기본 | `spring-boot-starter-web` · `data-jpa` · `security` · `validation` | REST API, DB, 인증, 입력 검증 |
| 실시간 통신 | `spring-boot-starter-websocket` | 모임 실시간 알림 |
| DB | `mysql-connector-j` · `spring-boot-starter-flyway` · `flyway-mysql` | MySQL 연결과 스키마 변경 |
| 조회 | `querydsl-jpa` (`jakarta`) | 관리자 목록의 조건 검색. `jakarta`를 빠뜨리면 `javax`용 라이브러리가 설치됨 |
| AI 서버 통신 | `spring-boot-starter-grpc-client` · `spring-boot-starter-grpc-server` | 분석 요청과 결과 수신 |
| 장애 대응 | `resilience4j-spring-boot4` | AI 서버 호출에 서킷 브레이커 적용 |
| 스케줄러 | `shedlock-spring` | 서버가 여러 대일 때 같은 작업이 중복 실행되지 않게 함 |
| 캐시 | `spring-boot-starter-cache` · `caffeine` | 서버 메모리 캐시. Redis는 쓰지 않음 |
| 인증 | `jjwt` | JWT 발급과 확인 |
| 모니터링 | `spring-boot-starter-actuator` · `micrometer-registry-prometheus` | 상태 확인과 지표 |
| API 문서 | `springdoc-openapi-starter-webmvc-ui` | Swagger |
| 테스트 | `testcontainers` | 실제 MySQL로 동시성·마이그레이션 테스트 |

Gemini API는 별도 SDK 없이 HTTP로 호출합니다.

## AI 서버

| 패키지 | 용도 |
|---|---|
| `fastapi` · `uvicorn` | HTTP API |
| `pydantic` · `pydantic-settings` | 요청 검증과 환경 설정 |
| `grpcio` · `protobuf` | 백엔드와 통신 |
| `mediapipe` · `opencv` | 기준 영상에서 관절 추출 |
| `numpy` · `dtaidistance` | 각도 계산과 동작 비교 |
| `prometheus-client` | 지표 |

백엔드와 AI 서버의 protobuf 버전은 서로 다릅니다. gRPC 명세를 바꿀 때는 양쪽 테스트를 모두 실행합니다.
