# ADR-0011: `exercise_sessions`의 회원 인덱스 두 개를 하나로 합친다

작성일: 2026-08-07
상태: Accepted
근거 문서: [`../decisions/session-index-composition.md`](../decisions/session-index-composition.md)

## Context

`exercise_sessions`에는 `member_id`로 시작하는 인덱스가 3개 있었다([#110](https://github.com/Shadowfit/init/issues/110)). 관리자 화면에 인덱스를 하나 더 추가하기 전에 겹치는 인덱스가 있는지 확인해야 했다.

기존 시험 데이터는 회원마다 세션이 5건뿐이라 기록이 많은 회원의 조회 속도를 알 수 없었다. 전체 100만 건을 유지하면서 회원당 세션을 5·50·500·2,000건으로 바꿔 다시 측정했다. 약 100건부터 차이가 커졌다. 하루 사용자 1,000명을 가정하면 꾸준히 운동하는 회원은 1년에 156~365건이 쌓인다.

## Decision

`(member_id, start_time)`과 `(member_id, status)`를 **`(member_id, status, start_time)`으로 합친다.** 인덱스가 4개에서 3개로 줄어든 자리에 관리자 대시보드용 `(start_time, member_id)`를 추가한다. 전체 개수는 4개로 같다. `exercise_sessions`의 보존 기간은 정하지 않는다.

## Consequences

- 앱을 열 때마다 호출하는 `GET /sessions/active`가 세션 수와 관계없이 1행만 읽는다. 1년 정도 쓴 회원은 10배, 2~3년 쓴 회원은 20배 빨라졌다.
- 인덱스를 3개로 줄였을 때 공간이 18% 줄었다.
- 주간 리포트는 읽는 행이 14행에서 20행으로 늘었다. 늘어난 시간은 0.03ms다.
- 회원당 세션 수에 따라 주간 리포트의 실행 계획이 달라질 수 있다. 가장 나쁜 경우에도 51행, 0.04ms였다.
- 세션은 `pose_data`에 비해 약 450분의 1만 늘고 사용자가 다시 보는 기록이라, 보존 기간은 두지 않는 쪽을 추천하고 확정하지 않았다.

## Alternatives considered

- **`(member_id, status)`만 삭제** — `GET /sessions/active`가 여전히 많은 행을 읽는다.
- **`(member_id, start_time, status)`로 통합** — 같은 값으로 찾는 `status`가 앞에 있을 때 더 빨랐다. 두 순서를 모두 만들어 비교했다.
- **인덱스 4개 유지** — 관리자용을 추가하면 5개가 되고, 기록이 많은 회원의 조회 문제도 그대로 남는다.
