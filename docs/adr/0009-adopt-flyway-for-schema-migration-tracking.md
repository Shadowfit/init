# ADR-0009: 스키마 변경 이력을 Flyway로 관리한다

작성일: 2026-08-07
상태: Accepted
근거 문서: [`../decisions/schema-migration-tracking.md`](../decisions/schema-migration-tracking.md)

## Context

개발 DB와 `schema.sql`이 두 군데 달라 `last_active_at`을 수정하는 쿼리가 `Unknown column`으로 실패했다([#115](https://github.com/Shadowfit/init/issues/115)). 변경 SQL은 파일로 있었지만 어떤 DB에 어떤 파일을 적용했는지 기록이 없었다. 2학기에 도입하려던 작업을 앞당길지 정해야 했다.

## Decision

자동 배포를 만들기 전에 **Flyway를 도입한다.** 배포는 자동인데 스키마 변경은 손으로 하면 배포할 때마다 같은 문제가 생기기 때문이다.

- 현재 스키마를 `V1__baseline.sql`로 만든다.
- 도입하기 전에 기존 변경 SQL 3개가 개발 DB에 모두 적용됐는지 확인했다.
- `schema.sql`은 초기화와 테스트에서 쓰고 있어 당분간 남긴다.
- 누가 DB를 직접 바꿨는지 찾는 기능은 넣지 않는다.

## Consequences

- 각 DB에 적용한 변경을 `flyway_schema_history`에서 확인할 수 있다.
- 애플리케이션과 스키마를 함께 배포할 수 있다.
- 당분간 `schema.sql`과 마이그레이션 파일을 함께 관리해야 한다.
- DB에서 직접 실행한 `ALTER TABLE`은 여전히 알 수 없다.

## Alternatives considered

- **스키마 차이를 찾는 도구 도입** — Flyway와 다른 문제를 해결한다. 실제로 문제가 생기면 다시 검토한다.
- **적용 방법을 문서로만 안내** — 이미 같은 방식을 썼지만 빠뜨린 적이 있다. 안내가 없어서 생긴 문제가 아니었다.
- **2학기까지 연기** — 개발 DB에서 이미 오류가 났고, 자동 배포보다 먼저 넣는 편이 작업이 적었다.

## 이후 변경

`schema.sql`은 도입 작업에서 삭제했다. 새 DB와 부하 테스트 DB 모두 마이그레이션 파일로 만든다. 2026년 12월 현재 `V44`까지 있다.
