# 앱 개발 환경 설정

앱을 처음 실행하는 팀원을 위한 안내입니다. 서버까지 함께 띄우는 방법은 [`14-how-to-run.md`](./14-how-to-run.md)에 있습니다.

## 준비물

| 도구 | 용도 |
|---|---|
| Node.js 22 | CI와 같은 버전 |
| Android Studio | Android 에뮬레이터를 쓸 때 |
| Xcode | iOS를 빌드할 때(macOS만 가능) |
| 스마트폰 | 카메라와 자세 분석 확인 |

현재 버전은 Expo SDK 57, React Native 0.86.3입니다. 정확한 버전은 [`frontend/package.json`](../frontend/package.json)에서 확인합니다.

## 설치와 실행

```bash
cd frontend
npm ci
npm run web        # 브라우저에서 확인
```

스마트폰에서 자세 분석까지 확인하려면 개발용 앱을 빌드해야 합니다. 카메라와 MediaPipe를 연결한 네이티브 모듈(`modules/pose-camera`)이 들어 있어 Expo Go에서는 동작하지 않습니다.

```bash
npm install -g eas-cli
eas build --profile development --platform android
npm start          # 설치한 개발용 앱에서 접속
```

빌드 설정과 자주 나는 오류는 [`20-eas-build-guide.md`](./20-eas-build-guide.md)를 참고합니다.

## 검사

```bash
npm test           # Jest
npx tsc --noEmit   # 타입 검사
npm run lint       # oxlint
```

## 패키지를 추가할 때

Expo 패키지는 `npx expo install <패키지>`로 설치합니다. 현재 SDK에 맞는 버전이 설치됩니다. 네이티브 코드가 들어 있는 패키지를 추가하면 개발용 앱도 다시 빌드해야 합니다.

사용 중인 패키지와 용도는 [`08-libraries-reference.md`](./08-libraries-reference.md)에 있습니다.
