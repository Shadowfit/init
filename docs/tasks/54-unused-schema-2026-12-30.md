# 54. 쓰지 않는 테이블·컬럼 (#1446)

2026-12-30. `V56` 까지의 테이블 37개·컬럼 310개를 대상으로, 백엔드·AI 서버·앱·관리 화면·스크립트·인프라 코드를 검색했습니다. 컬럼의 뜻은 [데이터 사전](../data-dictionary.md)에 있습니다.

## 어떻게 찾았고 무엇을 못 봤나

- 엔티티의 getter·JPQL 메서드 이름·네이티브 SQL·스크립트에서 이름을 찾았습니다. 이름이 겹치는 컬럼(`weight` 등)은 자동 검색에 가려지므로 기록·감사 성격의 컬럼은 쓰는 곳과 읽는 곳을 따로 열어 봤습니다. **모든 컬럼을 하나씩 열어 본 것은 아니어서** 아래 목록이 전부라고 말할 수 없습니다.
- «늘 비어 있다» 는 **코드에 값을 넣는 곳이 없다**는 뜻입니다. 운영 DB 의 실제 값은 보지 않았습니다. 아래 SQL 로 확인합니다.
- 운영자가 손으로 조회하는 SQL 은 저장소에 없으면 알 수 없습니다.

## 결정 (2026-12-30 사용자)

| 대상 | 상태 | 결정 |
|---|---|---|
| `body_records` 표 | 읽고 쓰는 코드 없음. 건강정보를 담는 표 | 지운다 (`V57`) |
| `session_reports.summary` | 늘 비어 있음 | 코드에서 먼저 빼고(#1605), 다음 배포에서 열을 지운다(`V66`) |
| `session_reports.comparison_with_previous` | 늘 비어 있음. 응답의 비교 값은 조회할 때 계산 | 위와 같음 |
| `session_reports.improvement_tips` | 늘 비어 있지만 앱에 «AI 안전 리포트» 자리가 있음 | 둔다 |

## 쓰기만 하는 컬럼 (둔다, 2026-12-31 사용자 결정)

앱 코드는 읽지 않습니다. 모두 지우지 않고 둡니다. 남길 이유가 «없음» 인 두 컬럼도 이번에는 그대로 둡니다.

| 컬럼 | 남길 만한 이유 |
|---|---|
| `pose_data.feedback_message` | 없음. 가장 큰 표의 `VARCHAR(500)` 이라 지운다면 효과가 가장 크지만, 파티션 표 변경이라 [따로 실행](../decisions/large-table-ddl-in-deploy.md)해야 함 |
| `exercise_sessions.reference_source` | 없음. AI 서버에 보내지만 AI 가 읽지 않음 |
| `exercise_sessions.analysis_source`, `pose_model` | 결과를 입력 방식·모델별로 나눠 볼 때 |
| `weekly_reports.cited_metrics`, `generation_model`, `prompt_version`, `fallback_reason` | 생성 문장의 근거와 폴백 원인 조사 |
| `group_invitations.responded_at` | 분쟁 때 응답 시각 |

## 두 번에 나눠 지우는 순서

1. **이번 배포**: 엔티티에서 `summary`, `comparisonWithPrevious` 를 뺍니다. 열은 남습니다. 이전 버전으로 되돌려도 열이 있어 동작합니다.
2. **다음 배포**(이번 버전으로 되돌릴 일이 없을 때): `ALTER TABLE session_reports DROP COLUMN summary, DROP COLUMN comparison_with_previous;` 를 새 마이그레이션(`V66`)으로 냅니다. 그 뒤에는 1번 이전 버전으로 되돌릴 수 없습니다.

`body_records` 는 어느 버전의 앱도 매핑한 적이 없어 한 번에 지웁니다. PR 의 `rollback-compat` 검사가 `main` 의 코드를 새 스키마 위에서 돌려 확인합니다.

## 머지 전 (운영 DB, 사람이 함)

`V57`·`V66` 은 머지해 배포되는 순간 운영에서도 실행되고, 지운 것은 되돌릴 수 없습니다. `V57` 은 2026-12-31 배포에서 적용됐습니다(배포 직전 백업 있음, 그 전의 행 수 기록은 찾지 못함). `V66` 을 머지하기 전에는 아래 둘째 줄의 `COUNT(summary)` 와 `COUNT(comparison_with_previous)` 가 0 이어야 합니다.

```sql
SELECT COUNT(*) FROM body_records;  -- 0 이어야 한다. 아니면 머지하지 않는다
SELECT COUNT(*), COUNT(summary), COUNT(comparison_with_previous), COUNT(improvement_tips) FROM session_reports;
```

그리고 [백업과 복원](../21-backup-and-restore.md)의 방법으로 최근 백업이 있는지 확인합니다.
