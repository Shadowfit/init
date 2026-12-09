# 앱 화면 흐름 시험 (Maestro)

사람이 폰으로 확인하던 핵심 흐름을 안드로이드 에뮬레이터에서 자동으로 돌린다.
배경: [`docs/decisions/automation-and-data-pipeline-candidates.md`](../../docs/decisions/automation-and-data-pipeline-candidates.md) §6-4.

| 순서 | 파일 | 확인하는 것 |
|---|---|---|
| 1 | `flows/01-signup-onboarding-exercise.yaml` | 가입(필수 약관 동의) → 온보딩 4단계(건강정보 동의) → 홈 → 운동 탭에서 «운동 시작» 버튼까지 |
| 2 | `flows/02-login-existing.yaml` | 앱 데이터를 지운 뒤 1번 계정으로 로그인하면 온보딩 없이 바로 홈 |
| 3 | `flows/03-exercise-camera-denied.yaml` | 카메라 권한을 거부하면 운동 탭이 권한 안내 화면을 보여 준다 |

순서가 의미 있다 — 1번이 만든 계정을 2·3번이 쓴다(`config.yaml` 의 `flowsOrder`). 계정은 `run.sh` 가 실행마다 새로 만든다.

**보지 않는 것.** 운동 세션 시작·카메라 분석·리포트. 에뮬레이터 카메라로는 자세 분석이 제대로 안 되고, 시험에 AI 서버를 띄우지 않는다.
그 흐름은 §6-2(풀스택 E2E, 고정 관절 좌표 입력)의 몫이다.

## 화면 요소를 찾는 방법

글자 대신 `testID` 로 찾는다(안드로이드에서는 resource-id). 문구를 고쳐도 시험이 깨지지 않게 하려는 것이다.
붙인 곳: 로그인·가입 입력칸과 버튼(`login-*`, `signup-*`), 온보딩 선택지와 «다음»(`onboarding-*`), 탭 버튼(`tab-*`),
홈 화면(`home-screen`), 운동 화면(`exercise-record-button`, `exercise-permission*`). `testID` 를 지우거나 바꾸면 여기 흐름도 같이 고친다.

## CI

`.github/workflows/app-e2e.yml` — main 머지(frontend 변경), 이 폴더나 워크플로를 고친 PR, 손으로 실행(workflow_dispatch).
한 러너 안에서 백엔드(docker compose: mysql + backend), 디버그 APK, Metro, 에뮬레이터를 모두 띄운다. 실패하면 Maestro 스크린샷·
JUnit 리포트·Metro 로그·백엔드 로그가 `maestro-results` 산출물로 올라간다.

왜 디버그 빌드인가: 릴리스 빌드는 `EXPO_PUBLIC_API_BASE_URL` 로 **https 주소만** 받는다(`services/api.ts`). 러너 안의 백엔드는 http 라
릴리스 빌드로는 붙을 수 없다. 디버그 빌드는 JS 를 Metro 에서 받아 오므로 Metro 를 같이 띄운다.

시험 빌드는 패키지 이름을 `com.shadowfit.e2e` 로 쓴다(`E2E_ANDROID_PACKAGE`, `app.config.ts`). 실제 bundle id·package 가 아직
미정이라서다(문서 39 D-2) — 스토어용 이름이 아니다.

## 로컬에서 돌리기

필요한 것: Android SDK·에뮬레이터(AVD 하나), JDK 17, Docker, [Maestro CLI](https://maestro.mobile.dev). 윈도우는 Git Bash 기준.

```bash
# 1) 백엔드 — 저장소 루트
docker compose up -d mysql shadowfit-backend

# 2) 시험 빌드 — frontend/ (android/ 는 .gitignore 에 있다. prebuild 가 package.json 의 scripts 를 고치니 되돌린다)
E2E_ANDROID_PACKAGE=com.shadowfit.e2e npx expo prebuild --platform android --no-install
git checkout -- package.json
(cd android && ./gradlew assembleDebug -PreactNativeArchitectures=x86_64)

# 3) 에뮬레이터를 켠 뒤
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8081 tcp:8081

# 4) Metro — 다른 터미널에서
EXPO_PUBLIC_E2E=1 EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8080 npx expo start --port 8081

# 5) 시험
.maestro/run.sh                                   # 셋 다
.maestro/run.sh --include-tags core                # 태그로 고르기
```

흐름 하나만 손볼 때는 `maestro test -e E2E_EMAIL=... -e E2E_PASSWORD=... -e E2E_USERNAME=... flows/02-login-existing.yaml` 처럼
값을 직접 넘긴다. 화면에서 요소를 찾을 때는 `maestro studio` 가 편하다.
