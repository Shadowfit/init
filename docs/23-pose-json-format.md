# 23. 관절 좌표 JSON 형식

DB는 JSON 안의 모양을 검사하지 않습니다. AI 서버·백엔드·앱·관리자 웹이 함께 읽고 쓰므로 여기에 형식을 적고, 표본(`samples/pose-json/`)을 시험이 읽습니다(#1445).

## 1. 관절 좌표를 담는 컬럼

| 컬럼 | 만드는 곳 | 읽는 곳 |
| :--- | :--- | :--- |
| `pose_data.joint_coordinates` | AI 서버 `_landmarks_to_json`(`frame_common.py`) → gRPC → `PoseDataService` | 리포트 응답 → 앱 `PoseSnapshot`, 리포트 대표 자세로 복사 |
| `session_report_poses.joint_coordinates` | 완료 시점에 `pose_data`에서 복사 | 리포트 응답 → 앱 `PoseSnapshot` |
| `exercise_rejected_attempts.joint_coordinates` (NULL 가능) | AI 서버 → `RejectedAttemptService` | 백엔드가 저장 전에 JSON인지 확인 |
| `exercise_references.joint_coordinates` | 기준 영상 추출(`reference_extraction.py`), 관리자 웹 마네킹(`mannequinReference.ts`), 직접 등록(`PUT …/reference-poses`), 시드(`V4`) | AI 서버 `_parse_reference_poses`, 백엔드 `ReferenceDepth` |

## 2. 모양

객체의 배열이고, 관절은 `index` 0부터 순서대로 씁니다. 읽는 쪽은 순서가 아니라 `index`로 관절을 찾습니다. 앱의 `PoseSnapshot`도 2027-01-02부터 그렇게 합니다. 그 전 앱은 순서로 찾으므로 쓰는 순서도 바꾸지 않습니다.

| 이름 | 뜻 |
| :--- | :--- |
| `index` | MediaPipe Pose 랜드마크 번호(0~32). `-1`은 관절이 아닌 표식 항목 |
| `x` | 영상 너비를 1로 한 가로 위치. 오른쪽이 큼. 화면 밖이면 0~1을 벗어날 수 있음 |
| `y` | 영상 높이를 1로 한 세로 위치. **아래가 큼** |
| `z` | MediaPipe의 깊이 값. 각도 계산에는 쓰지 않음. 없으면 AI 서버는 0으로 읽음 |
| `visibility` | 0~1의 감지 신뢰도. 없으면 AI 서버는 1로 읽음 |

`x`·`y`·`z`는 AI 서버가 저장할 때 NaN·무한대를 `null`로 바꿉니다. `null`이 든 프레임은 읽는 쪽마다 처리가 다르므로(AI 서버는 그 프레임을 버림) 정상 값으로 보지 않습니다.

### 표식 항목 (기준 좌표만)

`{"index": -1, "x": 0, "y": 0, "z": 0, "visibility": 0, "image_aspect_ratio": 0.5625}`

- `image_aspect_ratio`: 영상의 너비/높이. 없으면 1.0으로 계산합니다. 2026-10-20 전에 만든 기준에는 표식이 없습니다.
- `source`: 마네킹으로 만든 기준은 `"mannequin-3d-joints"`. 이때 `x`는 영상의 가로가 아니라 앞뒤 방향(z축)을 투영한 값입니다.
- 사용자 프레임(`pose_data`)에는 넣지 않습니다. 그 JSON이 그대로 리포트 그림에 쓰입니다.

## 3. 표본

| 파일 | 내용 |
| :--- | :--- |
| `user-frame.json` | `pose_data`의 지금 형식 (33관절) |
| `reference-video.json` | 영상에서 뽑은 기준 (33관절 + 표식) |
| `reference-video-no-marker.json` | 표식이 없던 때의 기준. `V4` 시드의 첫 프레임 |
| `reference-mannequin.json` | 마네킹 기준 (8관절 + 표식). 모양만 따른 합성 표본 |

## 4. 형식을 바꿀 때

**버전 번호를 넣지 않고 읽는 쪽에서 구분**합니다(예: 표식이 있는지). 2027-01-02에 사용자가 확정했습니다. `pose_data`는 가장 큰 표라서 행마다 값을 더하면 용량이 늘기 때문입니다. 버전 번호나 새 컬럼이 필요해지면 용량을 먼저 계산합니다.

1. 옛 표본은 지우지 않습니다. DB에 옛 행이 남아 있습니다.
2. 새 형식의 표본을 더합니다.
3. AI 서버·백엔드·앱의 읽는 코드가 옛 표본과 새 표본을 모두 읽게 한 뒤 쓰는 코드를 바꿉니다.

## 5. 잘못된 모양이 오면

잘못된 모양을 저장할 때 거부하는 곳은 관리자 직접 등록(배열인지)과 미인정 시도(JSON인지)뿐입니다. `pose_data`는 거부하지 않습니다. JSON이 아니면 MySQL이 거절하고, JSON이기만 하면 모양이 틀려도 저장됩니다.

검사를 더해도 저장 속도 차이는 구분되지 않았습니다([측정](../loadtest/results/pose-json-check-2027-01-02/README.md)). 거절하면 AI 서버가 다시 보내지 않아 그 회차의 점수까지 잃습니다. 그래서 저장할 프레임의 모양을 보고, 다르면 **저장은 하면서 지표 `shadowfit.pose.joints.malformed`와 경고 로그를 남깁니다**(2027-01-02 사용자 확정). 이 지표에 거는 알람은 아직 없습니다.

## 6. 관절 좌표가 아닌 JSON 컬럼

| 컬럼 | 만드는 곳 | 읽는 곳 | 모양 검사 |
| :--- | :--- | :--- | :--- |
| `exercises.target_joints` | 관리자 종목 등록·수정(`AdminExerciseService`) | 관리자 종목 상세 → 관리자 웹 «주요 관절». AI 판정에는 쓰지 않음 | 저장 전에 JSON인지만 확인 |
| `reports.detailed_analysis` (NULL 가능) | 완료 시점 `SessionReportWriter` (`SessionDetailedAnalysis`를 직렬화) | `ReportService`(읽지 못하면 `pose_data`로 다시 계산), 주간 집계 `WeeklySummaryQueryRepositoryImpl`(`JSON_TABLE`), 대표 자세 복구 `ReportPoseRecovery` | 없음 |
| `weekly_reports.cited_metrics` (NULL 가능) | `WeeklyReportOutputValidator`를 통과한 LLM 인용 숫자 | 화면·API에서 읽는 곳 없음(기록용) | 저장 전에 인용 숫자를 검증 |

`detailed_analysis`의 필드 이름을 바꾸면 주간 집계의 `JSON_TABLE` 경로도 같이 바꿔야 합니다. SQL 문자열이라 컴파일에서 걸리지 않습니다.

아웃박스 이벤트(`outbox_events.payload`)의 형식은 #1409에서 다룹니다.
