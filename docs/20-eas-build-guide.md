# 개발용 앱 빌드 가이드

ShadowFit은 스마트폰에서 관절을 찾기 위해 직접 만든 네이티브 모듈을 사용합니다. Expo Go에는 이 모듈이 없어 카메라 분석을 실행할 수 없습니다. EAS Build로 개발용 앱을 만들어 스마트폰에 설치하는 방법을 정리했습니다.

- [1. Expo Go와 개발용 앱](#1-expo-go와-개발용-앱)
- [2. 준비](#2-준비)
- [3. 빌드와 설치](#3-빌드와-설치)
- [4. 개발할 때](#4-개발할-때)
- [5. 다시 빌드해야 하는 경우](#5-다시-빌드해야-하는-경우)
- [6. 배포용 빌드](#6-배포용-빌드)
- [7. 자주 나는 오류](#7-자주-나는-오류)

## 1. Expo Go와 개발용 앱

| | Expo Go | 개발용 앱 |
|---|---|---|
| 설치 | 앱 스토어 | EAS에서 빌드한 파일 |
| 네이티브 모듈 | Expo Go에 포함된 것만 사용 | 프로젝트의 모든 모듈 사용 |
| 카메라 자세 분석 | 불가능 | 가능 |
| 코드 수정 반영 | 바로 반영 | 바로 반영 |

개발용 앱을 한 번 설치하면 화면 코드를 고칠 때는 다시 빌드하지 않아도 됩니다.

## 2. 준비

[expo.dev](https://expo.dev/signup)에 가입한 뒤 EAS CLI를 설치하고 로그인합니다.

```powershell
npm install -g eas-cli
eas login
```

Google로 가입한 계정은 비밀번호가 없어 터미널에서 로그인할 수 없습니다. expo.dev의 설정에서 비밀번호를 먼저 만듭니다.

EAS 무료 요금제에는 월 빌드 횟수 제한이 있습니다. 현재 한도는 [요금 안내](https://expo.dev/pricing)에서 확인합니다.

## 3. 빌드와 설치

`frontend` 폴더에서 실행합니다.

```powershell
npm ci
eas build --profile development --platform android
```

빌드가 끝나면 설치 링크가 나옵니다. 스마트폰 브라우저에서 링크를 열어 APK를 설치합니다. 팀원에게도 같은 링크를 보내면 됩니다. 지난 빌드는 expo.dev의 프로젝트 화면에서 찾을 수 있습니다.

앱 ID는 `com.shadowpose.app`이고 `eas.json`의 preview·production 프로파일에 들어 있습니다. 개발 빌드처럼 값이 없는 프로파일에서 앱 ID가 없다는 오류가 나면 환경 변수 `ANDROID_PACKAGE`에 시험용 값을 넣습니다.

## 4. 개발할 때

```powershell
npm start -- --dev-client
```

스마트폰에서 개발용 앱을 열고 QR 코드를 스캔합니다. 컴퓨터와 스마트폰은 같은 Wi-Fi에 연결합니다. 방화벽 설정은 [실행 가이드](./14-how-to-run.md#스마트폰에서-보기)를 참고합니다.

## 5. 다시 빌드해야 하는 경우

| 변경 | 다시 빌드 |
|---|:---:|
| `app`, `components`, `services`의 화면 코드와 로직 | |
| 이미지와 JavaScript 라이브러리 | |
| `modules/pose-camera`나 네이티브 라이브러리 | O |
| `app.json`의 플러그인이나 권한 | O |
| Expo SDK 버전 | O |

## 6. 배포용 빌드

`frontend/eas.json`에 빌드 종류를 정의했습니다.

| 프로파일 | 용도 |
|---|---|
| `development` | 개발용 앱 |
| `preview` | 팀에서 시험할 APK |
| `production` | 스토어에 올릴 앱. 빌드 번호를 자동으로 올림 |
| `ios-simulator` | iOS 시뮬레이터에서 컴파일 확인 |

### 필요한 값

`preview`와 `production` 빌드는 시작하기 전에 [`check-release-env.cjs`](../frontend/scripts/check-release-env.cjs)가 다음 값을 확인합니다. 빠지거나 잘못된 값이 있으면 빌드를 멈춥니다. EAS가 이 검사를 실제로 실행하는지는 첫 빌드 로그에서 «릴리스 설정 점검»을 찾아 확인해야 합니다.

| 값 | 내용 | 상태 |
|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | 백엔드 HTTPS 주소 | 운영 도메인이 정해지면 입력 |
| `EXPO_PUBLIC_AI_BASE_URL` | AI 서버 HTTPS 주소(`/api/v1` 포함) | 운영 도메인이 정해지면 입력 |
| `EXPO_PUBLIC_TERMS_URL` · `EXPO_PUBLIC_PRIVACY_URL` | 약관과 개인정보 처리방침 주소 | 문서를 게시한 뒤 입력 |
| `ANDROID_PACKAGE` · `IOS_BUNDLE_IDENTIFIER` | 스토어에서 쓰는 앱 ID | `com.shadowpose.app` (2026-12-31). 한 번 출시하면 바꿀 수 없음 |
| `EAS_PROJECT_ID` | EAS 프로젝트 ID | `eas.json`에 입력함 |

개발 서버를 쓰는 값이나 시험용 앱 ID가 남아 있어도 빌드를 멈춥니다. 직접 확인하려면 `frontend`에서 다음 명령을 실행합니다.

```bash
EAS_BUILD_PROFILE=production node scripts/check-release-env.cjs
```

### 권한

앱이 요청하는 Android 권한은 카메라, 인터넷, 오디오 설정, 진동입니다. 마이크, 저장소, 사진·동영상 전체 접근 권한은 `app.json`에서 제외했습니다.

### 스토어에 올리기 전에 할 일

- Google Play와 Apple Developer 계정 만들기
- Google Play에 올릴 때 쓸 서비스 계정 키 등록
- 다크 모드로 고정할지 결정. 앱 화면은 어두운 색이지만 설정은 기기를 따르도록 되어 있어, 밝은 모드에서 상태 표시줄이 어울리지 않을 수 있습니다.
- iOS 수출 규정 관련 설정(`ITSAppUsesNonExemptEncryption`)

준비가 끝나면 다음 명령으로 내부 테스트 트랙에 초안을 올립니다.

```powershell
eas submit -p android --profile production
```

## 7. 자주 나는 오류

| 증상 | 해결 방법 |
|---|---|
| `eas login` 실패 | Google로 가입했다면 expo.dev에서 비밀번호를 만듭니다 |
| `Gradle build failed` | 빌드 로그를 확인하고 `npx expo-doctor`, `npx expo install --check`로 버전을 점검합니다 |
| 개발용 앱이 컴퓨터에 연결되지 않음 | 같은 Wi-Fi인지 확인하고 방화벽에서 8081 포트를 엽니다. 안 되면 `npm start -- --dev-client --tunnel`을 실행합니다 |
| APK가 설치되지 않음 | 서명이 다른 이전 앱을 삭제한 뒤 다시 설치합니다 |
| 빌드가 오래 대기함 | 무료 요금제는 사용자가 많은 시간에 오래 기다릴 수 있습니다 |

## 관련 문서

- [실행 가이드](./14-how-to-run.md)
- [배포 가이드](./19-deployment.md)
- [Expo 개발용 앱 문서](https://docs.expo.dev/develop/development-builds/introduction/)
