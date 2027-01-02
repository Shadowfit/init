# 1년 운영을 압축해 돌린 결과 (#1548)

2027-03-01 부터 2028-03-31 까지 13개월을 실제 시간 71분에 돌렸다. 달마다 화면 값과 저장된 기록을 원본에서 다시 센 값과 맞춰 봤고 **13번 모두 맞았다.**
대신 날짜와 상관없는 앱 문제를 하나 찾았다. **운동 시작 알림이 드물게 AI 서버에 가지 않고, 서버는 그것을 처리하지 않았다.** 같은 변경에서 고쳤다(§2).

## 1. 확인한 것

| 항목 | 결과 |
|---|---|
| 정기 작업 | 10개 × 398일 = 3,980회. 빠짐·중복·실패 0 |
| 좌표 파티션 | 매달 생겼고 이름·경계가 맞았다. `pfuture` 에 떨어진 행 0. 끝날 때 2028년 3~6월과 `pfuture` 가 남았다 |
| 지울 기록 | 지난달보다 오래된 좌표, 보낸 지 7일 넘은 outbox 행, 탈퇴 회원의 좌표가 모두 지워졌다 |
| 남길 기록 | 세션·리포트·일지·대표 자세 사본이 빠짐없이 남았다 |
| 연속 기록·목표·주간 요약·달력 | 달·해·2월 29일과 달마다 첫 월요일의 자정 전후, 월 마감 때 모두 맞았다 |
| 운동 | 탈퇴 회원을 뺀 6,643건의 상태·횟수·시작 시각이 시킨 그대로 |

`aws/mismatch.jsonl` 의 한 줄(`settle_timeout`)이 §2 의 문제다.

### 쌓이면서 느려진 것

| | 첫 달 | 13번째 달 | 까닭 |
|---|---|---|---|
| `reportPoseRecovery` 작업 | 8ms | 25ms | 해마다 쌓이는 리포트 전체를 날마다 훑는다(`FIND_MISSING`) |
| 연속 기록 화면 | 20ms | 34ms | 회원의 운동 기록이 길어질수록 더 읽는 것으로 보인다. 쿼리별로 나눠 재지는 않았다 |

둘 다 지금은 문제가 되지 않는 크기다. 목표·주간 요약·달력·옛 리포트 화면과 나머지 작업 9개는 눈에 띄게 늘지 않았다.
회원이 31명뿐이라 **큰 데이터에서 얼마나 느려질지는 이 숫자로 말할 수 없다.**

## 2. 찾은 문제: 시작 알림이 사라진다

**2027-06-02 07:00, 세션 1482.** 회원 6명이 함께 시작했는데 이 세션의 `StartAnalysis` 만 AI 쪽에 도착하지 않았다.

```
ERROR SimpleAsyncUncaughtExceptionHandler : Unexpected exception occurred invoking async method: ...AnalysisRequestSender.send
java.lang.IllegalStateException: Resolution is pending
    at io.grpc.internal.ManagedChannelImpl$1.selectConfig(ManagedChannelImpl.java:153)
    at com.shadowfit.service.exercise.AnalysisRequestSender.send(AnalysisRequestSender.java:99)
```

**원인.** gRPC 채널은 30분(기본값) 동안 호출이 없으면 대기 상태로 들어간다. 그 순간 새 호출이 겹치면 grpc-java 1.86.0 이 오류 콜백이 아니라 예외를 던진다.
`newCall` 이 채널 상태를 두 번 읽는데, 그 사이에 상태가 «아직 모름» 으로 바뀌기 때문이다.

**앱이 하는 일.** `AnalysisRequestSender.send` 는 `onError` 로 온 실패만 처리한다. 호출 자리에서 난 예외는 로그 한 줄로 끝난다.

- 세션을 실패로 바꾸지 않고, 다시 보내지도 않고, 지표에도 남기지 않는다.
- 서킷 허가를 돌려주지 않는다. 서킷이 반쯤 열린 상태였다면 그 자리가 계속 막힌다.

**사용자에게 보이는 것.** 앱은 `SESSION_NOT_FOUND` 가 5초 이어지면 스스로 재부착을 부른다(`frontend/lib/sessionLinkGrace.ts`).
그래서 운동이 멈추지는 않고 처음 몇 초의 횟수가 빠질 것으로 본다. 실제 앱으로 확인하지는 않았다.

**얼마나 자주.** 이 실행에서는 6,643건 중 1건이다. 시각을 몇 시간씩 밀어 «대기로 들어가는 순간» 과 «첫 운동» 이 자꾸 겹치는 조건이라 운영보다 훨씬 잘 난다.
운영에서 얼마나 나는지는 모른다. 로그에서 `Resolution is pending` 을 찾으면 된다.

**재현.** [`StartCallLostReproTest.java`](StartCallLostReproTest.java) 를 `backend/src/test/java/com/shadowfit/service/exercise/` 에 넣고 돌린다. `idleRaceWithFix` 는 고친 인터셉터를 거친 같은 시험이다.

```bash
./gradlew test --tests StartCallLostReproTest -i | grep REPRO
```

| 시험 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 진짜 채널(대기 시간만 1초로 줄임)에서 대기 진입 순간에 겹친 호출 | 911번 중 47번이 예외로 죽음 | 안쪽에서 예외 34번, 호출 891번 모두 정상 응답 |
| 반쯤 열린 서킷에서 시작이 끝내 실패 | 세션·지표를 건드리지 않고 서킷이 갇힘 | 세션 `FAILED`, 지표 기록, 서킷이 다시 열림 |

**고친 것.** AI 를 부르는 모든 호출이 지나는 `AiChannelPool` 에 `StartFailureClientInterceptor` 를 넣었다.
시작하다 예외가 나면 한 번 다시 걸고, 또 실패하면 `UNAVAILABLE` 로 바꿔 기존 실패 처리로 보낸다.
시작뿐 아니라 중단·재부착·기준 영상 추출에도 걸린다. 재부착은 앱이 스스로 복구할 때 부르는데, 여기도 이 예외를 처리하지 않고 있었다.
시험은 `AiCallStartFailureTest` 이고, 고치기 전 코드에서는 3개 모두 실패한다.

**남긴 것.** 시작 알림을 보내기 전에 DB 조회(기준 동작, 워커 배정)가 실패하면 지금도 로그만 남는다. 이때 세션은 진행 중으로 남아
앱의 재부착이 살릴 수 있다. 여기서 바로 실패로 바꾸면 살릴 수 있는 운동까지 끝나므로 그대로 뒀다.

## 3. 같이 드러난 동작: 늦은 작업은 두 번 돈다

노트북에서 돌린 앞선 판(`laptop-partial/`)은 노트북이 대기 모드에 두 번 들어가 7월까지만 쓸 수 있다. 첫 번째에서 깨어난 직후인 2027-06-29 에 작업 4개가 두 번씩 성공했다
(`orphanFileMonitor`, `poseDataOrphanMonitor`, `appFunnel`, `derivedValueMonitor`). 끊김 없이 돌린 AWS 판에는 없다.

예약이 10분 넘게 늦으면 «빠진 작업 다시 돌리기» 가 먼저 돌고, 뒤늦게 깬 원래 예약이 한 번 더 돈다. 원래 예약은 그날 이미 성공했는지 보지 않는다.
이 판에서 두 번 돈 뒤에도 6·7월 마감 값은 맞았다.

## 4. 빨리 돌려서는 볼 수 없는 것

- **진짜 시간이 흘러야 나는 것**: 메모리가 조금씩 새는 것, 오래 켜 둔 연결, 디스크가 차는 것, 로그 회전, 인증서 만료
- **큰 데이터의 느려짐**: 회원 31명, 세션 6,643건이다
- **진짜 AI 서버와 앱**: AI 는 흉내다. 횟수·자세 판정, 좌표 직접 전송, 푸시, 화면 그리기는 거치지 않았다
- **배포와 재시작**: 1년 내내 서버를 한 번도 끄지 않았다. 작업이 도는 중의 재시작은 보지 않았다
- **시계가 틀리거나 서로 다른 경우**: #1436 의 몫이다
- **통신 제한 시간**: 통신이나 작업이 끝난 뒤에만 시각을 밀었다. 오가는 중에 밀면 모두 시간 초과가 된다
- **맞춰 보지 않은 것**: 주간 리포트의 내용(만들어졌는지만 봤다), 탈퇴 회원의 좌표·세션 밖의 기록, 90일 지난 실패 outbox(실패한 행이 없었다), 그룹·친구·트레이너 기능

## 5. 방법

- 코드: `main` `d1f69d36`. 도구는 [`../../year-in-a-day/`](../../year-in-a-day/)
- 서버: AWS `c7i.2xlarge` 1대(서울). 끝난 뒤 서버와 디스크가 삭제된 것을 확인했다
- 시각: libfaketime 으로 컨테이너 안에서만 바꿨다. 백엔드·MySQL 이 같은 파일의 차이값을 읽는다
- 회원: 24명으로 시작해 매달 10일 1명 가입, 짝수 달 15일 1명 탈퇴. 매일·평일·주말·드물게·무작위로 운동한다. 종료를 안 누른 운동과 사람이 안 잡힌 운동도 섞었다
- 천천히 돈 날: 달이 바뀌는 밤(연말·2월 29일 포함)과 달마다 첫 월요일 앞의 밤. 저녁 회원 절반이 자정을 걸쳐 운동하고 1분씩 넘겼다. 다른 날은 몇 시간씩 건너뛴다
- **운영과 다른 설정**: outbox 확인 주기 200ms(운영 1초), 로그인 횟수 제한 끔, AI 연결 1개

앱의 `Clock` 만 바꿔서는 안 된다. 아래는 `Clock` 을 거치지 않고 시각을 읽어서 프로세스의 시각을 통째로 바꿨다.

- DB 시각: ShedLock 잠금, 마이그레이션의 `CURRENT_TIMESTAMP` 기본값
- 자바: `DataRuleMonitor`·`JudgementDriftMonitor`(`Clock.system`), `SessionMetrics`(`Clock.systemUTC`), `FeedbackLogService`, `PoseDataPartitionScheduler`, `PoseDataOrphanMonitor`, `Exercise`, `GroupInvitation`, `ErrorResponseDto`, Hibernate 의 `@CreationTimestamp`·`@UpdateTimestamp`

### 읽을 때 주의

- `aws/jobs.jsonl` 에서 59초 걸린 작업 2건(2027-03-08, 2027-05-02)은 도구 탓으로 본다. 막 시작한 작업을 못 보고 시각을 1분 민 것과 길이가 같다.
- 백엔드 로그와 DB 사본은 커서 저장소에 넣지 않았다: `s3://shadowfit-measure-055447613012/shadowfit/year-in-a-day-20270102-054527/`

### 다시 돌리기

```bash
cd loadtest/year-in-a-day
DRY=1 bash launch_aws.sh                      # 서버를 만들지 않고 권한만 확인
bash launch_aws.sh 2027-03-01 2028-03-31 240  # 끝나면 S3 에 올리고 스스로 삭제. 늦어도 240분 뒤 꺼진다
```
