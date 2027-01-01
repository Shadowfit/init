# 45. 출시까지 남은 결정과 순서

출시·법률·스토어 문서에 흩어진 «미정»을 모아 순서를 세웠습니다([#1534](https://github.com/Shadowfit/init/issues/1534)). 2026-12-30 기준입니다.

> **출시일은 정해지지 않았습니다.** 날짜와 결정은 사용자가 합니다. 아래의 주 단위 숫자는 «결정한 날부터 얼마나 걸리나»이고, «추정»이라고 적은 것은 Claude의 짐작입니다.
>
> 어떤 이슈를 먼저 할지는 [#1414](https://github.com/Shadowfit/init/issues/1414), 내보내도 되는지의 기준은 [#1464](https://github.com/Shadowfit/init/issues/1464)에서 정합니다.

## 이번 주에 정할 것

| | 정할 것 | 왜 먼저인가 |
|:--:|---|---|
| 1 | **비밀번호 재설정 메일을 보낼 업체** | 정하지 않으면 재설정이 503. 같은 업체로 `support@shadowpose.com`에서 답장도 할 수 있음 |
| 2 | **법률 검토를 누구에게 맡길지** | 2~4주(추정) 걸리고 처리방침 게시가 이것을 기다림 |

## 한 장으로 보는 순서

```mermaid
flowchart LR
  ID["식별자 (정함)"] --> ACC["개발자 계정<br/>1~2주 (추정)"]
  ACC --> UP["비공개 테스트 올리기<br/>1주 (추정)"]
  UP --> T14["12명이 14일 연속<br/>2주"]
  T14 --> PROD["정식 출시 신청<br/>1주쯤"]
  PROD --> REV["앱 심사<br/>1주 (추정)"]
  REV --> GO(["Google 출시"])

  DOM["도메인 연결·문의 메일 시험"] --> LAW["법률 검토<br/>2~4주 (추정)"]
  LAW --> POL["처리방침 게시"]
  POL --> PROD
  PHONE["실제 휴대폰 확인 #1303"] --> UP
  ART["아이콘·스크린샷 #1552"] --> PROD

  classDef long fill:#fde2d5,stroke:#c0561f,color:#000
  class ID,ACC,UP,T14,PROD,REV,GO long
```

앱 식별자는 2026-12-31에 `com.shadowpose.app`로 정해 `eas.json`에 넣었습니다.

**가장 오래 걸리는 길은 붉은 칸이고 약 6~7주입니다.** 이 길의 첫 칸이 하루 늦으면 출시도 하루 늦습니다. 법률 검토가 4주를 넘으면 그쪽이 더 길어집니다.

- 12명·14일은 [Google의 규칙](https://support.google.com/googleplay/android-developer/answer/14151465)(2023-11-13 뒤에 만든 개인 계정)입니다. 도중에 12명 아래로 내려가면 다시 세므로 **15명 이상** 모읍니다.
- 정식 출시 신청의 검토는 보통 7일 안이라는 [제3자 안내](https://www.goodbarber.com/help/goodbarber-takes-care-gbtc-publication-service-r80/publish-your-android-app-with-a-google-play-personal-account-gbtc-service-a429/)를 따랐습니다. Google의 공식 기간은 찾지 못했습니다.
- App Store에는 14일 규칙이 없습니다. 심사 기간의 공식 숫자를 찾지 못해 1~2주로 잡습니다(추정).

## 정할 것 전부

정하는 사람은 모두 사용자입니다. «마지막 날»은 출시일(D)에서 거꾸로 센 추정입니다.

| 정할 것 | 정하려면 필요한 것 | 마지막 날 | 이것을 기다리는 일 | 되돌리기 |
|---|---|---|---|---|
| 법률 검토를 누구에게 맡길지 | 비용 | D−7주 | 약관·처리방침 게시 | 쉬움 |
| 앱 이름·아이콘 모양 | [기준](./launch/store-listing.md) §3.1 | D−5주 | 그림, 스크린샷 | 어려움(사람들이 기억함) |
| iPad 지원 | iPad에서 본 적이 없음. **끄기 권장** | D−5주 | iPad 스크린샷 | 어려움(지원을 켜고 내면 다시 빼기 어려움) |
| 비공개 테스터 15명 | 연락할 사람 | D−5주 | 14일 테스트 | 쉬움 |
| 비밀번호 재설정 메일을 보낼 업체 | 발송량, 가격 | D−4주 | 비밀번호 재설정(지금은 503) | 쉬움 |
| 대상 연령 | 14·15세를 넣을지 | D−3주 | 스토어 설문 | 쉬움 |
| 필수 동의를 서버가 언제부터 막을지 | 약관 확정 | D−2주 | `consent.enforce` 켜기 | 쉬움 |
| 심사자에게 시연 영상을 보낼지 | [#1535](https://github.com/Shadowfit/init/issues/1535) | D−2주 | 심사 메모 | 쉬움 |

## 해야 할 일

| 일 | 기다리는 것 |
|---|---|
| 실제 휴대폰에서 횟수·발열·세트 확인([#1303](https://github.com/Shadowfit/init/issues/1303)) | — (**지금 할 수 있음**) |
| 내보내는 기준 정하기([#1464](https://github.com/Shadowfit/init/issues/1464)) | — (**지금 할 수 있음**) |
| 앱 빌드·배포 자동화([#1420](https://github.com/Shadowfit/init/issues/1420)) | 개발자 계정 |
| `support@shadowpose.com`을 `SUPPORT_EMAIL`(서버)·`EXPO_PUBLIC_SUPPORT_EMAIL`(앱)에 넣기 | — (메일은 받음) |
| 배포용 앱에서 낸 오류가 Sentry에 오는지 보기 | Preview 빌드(서버·약관 주소) |
| 처리방침에 책임자 실명 넣기 | 게시 직전(저장소가 공개라 미리 넣지 않음) |
| 서버를 다시 켜고 새 주소로 HTTPS 확인 | 서버를 켠 뒤 DNS에 주소 넣기 |
| 서버끼리 쓰는 토큰 교체 | 서버를 켠 뒤 |
| 처리방침 게시와 스토어 신고 내용 다시 비교 | 법률 검토 |
| 아이콘·시작 화면·스크린샷([#1552](https://github.com/Shadowfit/init/issues/1552)) | 앱 이름, 휴대폰 확인 |
| 심사용 계정 만들기 | 서버 주소 |
| 수출 규정 값(`ITSAppUsesNonExemptEncryption`) 넣기 | iOS 제출 직전 |
| 만료되는 것들의 담당 정하기([#1473](https://github.com/Shadowfit/init/issues/1473)) | 도메인 |

이미 끝나서 뺀 것: 서버·HTTPS·자동 배포, 백업과 복구 연습, 웹 계정 삭제 페이지, 만 14세 확인, 문의·공지, 신고·차단, 비밀번호 재설정 코드, 모임 가리기. 스토어 계정은 본인의 개인 계정으로 하기로 정했습니다. 2026-12-31에 정한 것은 맨 아래 표에 있습니다.

## 늦어지면 뺄 것

위에서부터 뺍니다. 순서는 Claude의 제안입니다.

1. iPad 지원
2. iOS 동시 출시(Android 먼저)
3. Sentry(대신 서버 로그만 봄)
4. 시연 영상

**빼지 않을 것**: 처리방침과 법률 검토, 계정 삭제, 문의 메일, 실제 휴대폰 확인. 늦더라도 출시일을 미룹니다.

## 매주 고치는 법

한 주에 한 번, 끝난 줄을 지우고 아래에 한 줄을 더합니다. «이번 주에 정할 것»은 3개를 넘기지 않습니다.

| 주 | 바뀐 것 |
|---|---|
| 2026-12-30 | 처음 만듦. 출시일 없음 |
| 2026-12-31 | 정함: 도메인 `shadowpose.com`, 문의 메일 `support@shadowpose.com`, 개인정보 보호책임자는 운영자 본인, Gemini 끔, Sentry 켬(독일, 요청 번호 포함). 끝냄: 도메인 DNS(Cloudflare), 문의 메일 받기, Sentry 프로젝트 만들기 |
