# 백엔드 개발 환경 설정

백엔드를 처음 실행하는 팀원을 위한 안내입니다. 전체 서비스를 띄우는 방법은 [`14-how-to-run.md`](./14-how-to-run.md)에 있습니다.

## 준비물

| 도구 | 비고 |
|---|---|
| JDK 21 | Windows: `winget install Microsoft.OpenJDK.21` |
| Docker Desktop | MySQL 실행과 통합 테스트에 필요 |
| IntelliJ IDEA | 권장 |

Gradle은 저장소에 있는 래퍼(`gradlew`)를 쓰므로 따로 설치하지 않습니다.

**Spring Boot는 4.2.1을 씁니다**([3.5에서 옮긴 이유](./decisions/spring-boot-4-migration-feasibility.md)). 새 모듈을 만들 때도 버전을 맞춥니다. JSON은 Jackson 3(`tools.jackson`)으로 다룹니다. 매퍼는 주입받거나 `JacksonConfig.createMapper()`로 만들고, 기본값이 다른 `new ObjectMapper()`는 쓰지 않습니다.

## 실행

```bash
# 1. 저장소 루트에서 환경 변수 파일 준비
cp .env.example .env

# 2. MySQL 실행
docker compose up -d mysql

# 3. 백엔드 실행 (Windows는 gradlew.bat)
cd backend
./gradlew bootRun --args='--spring.profiles.active=dev'
```

서버가 켜지면 http://localhost:8080/swagger-ui.html 에서 API를 확인합니다.

테이블은 직접 만들 필요가 없습니다. 백엔드가 시작될 때 Flyway가 `db/migration/`의 SQL을 순서대로 적용합니다.

## 설정 파일

| 파일 | 내용 |
|---|---|
| `application.yml` | 모든 환경의 기본값. Swagger와 SQL 로그는 꺼져 있음 |
| `application-dev.yml` | 개발용. Swagger와 SQL 로그를 켬 |
| `application-prod.yml` | 운영용 |

- `dev` 프로파일 없이 실행하면 Swagger가 열리지 않습니다.
- 비밀번호와 API 키는 설정 파일에 적지 않고 `.env`에 넣습니다.
- `application.properties`는 만들지 않습니다. `application.yml`보다 먼저 적용돼 설정이 바뀌지 않는 것처럼 보일 수 있습니다.
- 스키마를 바꿀 때는 `ddl-auto`를 쓰지 않고 새 Flyway 파일을 추가합니다([DB 설계](./05-database-design.md)).

## 빌드와 테스트

```bash
./gradlew test
./gradlew build
java -jar build/libs/backend-0.0.1-SNAPSHOT.jar --spring.profiles.active=dev
```

테스트 구성은 [`18-testing-guide.md`](./18-testing-guide.md)에 있습니다.

## IntelliJ IDEA 설정

1. `backend` 폴더를 엽니다.
2. **Settings → Build → Compiler → Annotation Processors**에서 **Enable annotation processing**을 켭니다. Lombok과 QueryDSL에 필요합니다.
3. 실행 설정의 메인 클래스는 `com.shadowfit.ShadowfitApplication`, 프로파일은 `dev`로 지정합니다.
