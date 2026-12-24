# ShadowFit 프로젝트 개요

ShadowFit은 스마트폰 카메라로 운동 자세를 분석해 기준 동작과 비교하고, 운동하는 동안 바로 교정해 주는 홈트레이닝 앱입니다. 운동이 끝나면 싱크로율과 횟수를 정리한 리포트를 보여 줍니다.

## 분석할 수 있는 운동

| 운동 | 분석 범위 |
|---|---|
| 스쿼트 | 횟수와 싱크로율 |
| 런지 | 횟수만 |
| 플랭크 | 종목으로 등록돼 있지만 분석하지 않음 |

처음에는 데드리프트와 턱걸이도 계획했지만, 스쿼트의 분석 품질을 먼저 높이기로 하면서 제외했습니다.

## 주요 기능

1. **실시간 자세 분석**: 관절 좌표로 횟수를 세고 싱크로율을 계산합니다.
2. **음성 안내**: 횟수와 자세가 부족한 이유를 운동 중에 말해 줍니다.
3. **운동 기록**: 날짜별 기록과 메모를 남깁니다.
4. **리포트**: 자세가 무너진 구간, 이전 운동과의 차이, 주간 요약을 보여 줍니다.
5. **사용자 유형**: 초급·상급·다이어트·재활 중에서 고르면 안내 말투가 달라집니다. 자세 판정 기준은 모두 같습니다([설명](./12-persona-difficulty.md)).
6. **다음 운동 추천**: 최근 결과에 따라 목표 횟수와 휴식 시간을 조절합니다.
7. **관리자 웹**: 운동 종목, 기준 영상, 판정 기준, 회원을 관리합니다.

## 사용자 흐름

```
로그인 → 동의·사용자 유형 선택 → 홈
→ 운동 시작(카메라 준비 → 실시간 분석·음성 안내) → 결과 확인
→ 리포트·기록 → 마이페이지
```

## 전체 구조

```
[앱]                        [AI 서버]                  [백엔드]
카메라 → 관절 좌표 추출  →   횟수 계산                  회원·세션·리포트 API
화면·음성 안내         ←   싱크로율 계산         →   분석 결과 저장
                                              gRPC    주간 총평 생성(Gemini)
```

- 앱이 MediaPipe로 관절 좌표를 찾아 AI 서버로 보냅니다. 카메라 영상은 서버로 보내지 않습니다([ADR-0014](./adr/0014-detect-pose-on-device-keep-analysis-on-server.md)).
- AI 서버는 횟수를 세고, 관리자가 등록한 기준 동작과 비교해 싱크로율을 계산합니다.
- 백엔드는 AI 서버와 gRPC로 통신하며 결과를 저장하고 리포트를 만듭니다.

## 기술 스택

| 구분 | 기술 |
|---|---|
| 앱 | React Native 0.86 · Expo SDK 57 · TypeScript · MediaPipe |
| 백엔드 | Java 21 · Spring Boot 4.2.1 |
| AI 서버 | Python 3.12 · FastAPI · DTW |
| 관리자 웹 | React · Vite · TypeScript |
| 데이터베이스 | MySQL 8.4 · Flyway |
| 서비스 간 통신 | gRPC (백엔드 ↔ AI 서버) |
| 안정성 | Transactional Outbox · gRPC deadline · Resilience4j 서킷 브레이커 |
| 모니터링 | Spring Boot Actuator · Micrometer · Prometheus · Grafana |
| 음성 안내 | `expo-speech` (기기에 내장된 음성 사용) |
| 주간 총평 | Gemini API |

## 더 읽을 문서

- 실행 방법: [`14-how-to-run.md`](./14-how-to-run.md)
- 폴더 구조: [`02-folder-structure.md`](./02-folder-structure.md)
- 기능 목록과 진행 상황: [`PRD.md`](./PRD.md)
- 아키텍처: [`architecture/README.md`](./architecture/README.md)
