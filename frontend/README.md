# ShadowFit 앱

스마트폰 카메라로 운동 자세를 분석하고, 운동하는 동안 횟수와 교정 안내를 들려주는 React Native 앱입니다.

[ShadowFit](https://github.com/Shadowfit/init)은 3인 팀 졸업작품입니다. 이 폴더는 `Shadowfit/frontend` 저장소로 자동 복사됩니다. 전체 구조와 실행 방법은 [통합 저장소](https://github.com/Shadowfit/init)에 있습니다.

| 영역 | 기술 |
| :--- | :--- |
| 앱 | React Native 0.86 · React 19 · Expo SDK 57 · Expo Router · TypeScript |
| 자세 인식 | MediaPipe. Android·iOS용 네이티브 모듈([`modules/pose-camera`](./modules/pose-camera)) |
| 상태·통신 | Zustand · TanStack Query · Axios |
| 테스트 | Jest(jest-expo) · Maestro |

---

## 사용 흐름

```mermaid
flowchart LR
    A["가입 · 로그인"] --> B["온보딩<br/>페르소나 선택"]
    B --> C["홈<br/>주간 요약 · 달력"]
    C --> D["운동 선택<br/>스쿼트 · 런지"]
    D --> E["운동<br/>횟수 · 음성 안내"]
    E --> F["리포트"]
    F --> G["메모 · 기분 기록"]
    G --> C
```

---

## 운동 화면이 동작하는 방식

```mermaid
flowchart LR
    Cam["카메라"] --> MP["MediaPipe<br/>관절 찾기"]
    MP -->|"좌표만 묶어서 전송"| AI["AI 서버"]
    AI -->|"횟수 · 싱크로율 · 안내"| UI["화면 · 음성 · 효과음"]
    UI -->|"운동 시작 / 종료 / 재연결"| API["Spring Boot"]
```

- **영상은 서버로 보내지 않습니다.** 폰에서 관절을 찾고 좌표만 보냅니다. 웹에서는 브라우저가 같은 일을 합니다([ADR-0014](https://github.com/Shadowfit/init/blob/main/docs/adr/0014-detect-pose-on-device-keep-analysis-on-server.md)).
- **좌표는 묶어서 보냅니다.** 5프레임이 모이거나 첫 프레임이 330ms를 기다리면 보냅니다. 네트워크가 느려 45프레임 넘게 쌓이면 오래된 것부터 버려, 안내가 몇 초씩 늦어지지 않게 합니다.
- **기기 성능에 맞춰 모델을 고릅니다.** 운동 전 미리보기에서 속도를 재고, 초당 10프레임이 안 되면 가벼운 모델로 바꿉니다. 그래도 2프레임이 안 되면 지원하지 않는 기기라고 안내합니다.
- **AI 서버가 세션을 잊으면 다시 연결합니다.** «세션 없음»이 5초 동안 이어지면 백엔드에 재연결을 요청합니다. 세 번 시도해도 안 되면 분석을 멈추고 알려 줍니다. 이 흐름의 회복 시간은 실기기에서 아직 재지 않았습니다.

---

## 주요 기능

- **소리 안내**: 인정된 횟수, 세지 않은 이유, 자세 교정 문장을 음성으로 알려 줍니다. 마이페이지에서 끄거나 속도를 바꿀 수 있습니다.
- **리포트**: 자세가 가장 많이 무너진 구간과 이전 운동과의 차이를 보여 줍니다.
- **기록**: 달력에서 날짜별 운동과 메모, 기분을 확인합니다.
- **모임**: 초대 코드로 모임을 만들고 기록을 나눕니다. 첫 출시 버전에서는 숨겨 둡니다.

---

## 실행과 테스트

```bash
npm ci
npm run web      # 브라우저에서 실행
npm test
```

스마트폰에서는 네이티브 모듈을 쓰므로 Expo Go로 자세를 분석할 수 없습니다. [개발용 앱 빌드 가이드](https://github.com/Shadowfit/init/blob/main/docs/20-eas-build-guide.md)를 참고해 주세요. 화면 흐름 테스트는 [`.maestro`](./.maestro/README.md)에 있습니다.
