# 메이저 버전업 2건: springdoc 3.x와 Gradle 9는 모두 Spring Boot 4에 맞춘 버전

작성일: 2026-08-22
상태: **대체됨 (2026-12-24)**. Spring Boot 4.2.1로 옮기기로 해 «Boot 3.5에 남는다»는 전제가 없어졌습니다. 지금 기준은 [`spring-boot-4-migration-feasibility.md`](./spring-boot-4-migration-feasibility.md)입니다. 아래는 당시 기록입니다.
계기: dependabot PR [#189](https://github.com/Shadowfit/init/pull/189)·[#190](https://github.com/Shadowfit/init/pull/190)이 2026-08-11부터 11일째 열려 있습니다
관련 문서: [`architecture-review-2026-08-11.md`](./architecture-review-2026-08-11.md)

---

## 0. 한 줄 요약

**springdoc 3.x도 Gradle 9도 Spring Boot 4와 함께 쓰는 버전입니다.** 당시에는 Boot **3.5.16**에 남기로 한 상태였습니다.

두 버전을 올렸을 때의 결과는 다릅니다.

| | 올리면 | 판단 |
|---|---|---|
| #189 springdoc 3.1.0 | **실행되지 않습니다.** 테스트 390건 중 219건 실패 | 확인이 끝나 더 판단할 것이 없습니다 |
| #190 Gradle 9.7.0 | **동작합니다.** 컴파일 통과 | 공식 지원은 아니지만 동작하는 버전을 쓸지 정해야 합니다 |

---

## 1. 현재 스택

`backend/build.gradle`, `backend/gradle/wrapper/gradle-wrapper.properties` 기준입니다.

| 항목 | 현재 |
|---|---|
| Spring Boot | **3.5.16** |
| Gradle (wrapper) | **8.14.4** |
| Java toolchain | 21 |
| `com.google.protobuf` plugin | 0.10.0 |
| `springdoc-openapi-starter-webmvc-ui` | **2.8.6** |

Boot는 메이저 4.x로 올리지 않는 방침입니다. 이 문서에서는 방침을 다시 따지지 않고 **그 방침이면 두 PR을 어떻게 할지**만 봅니다.

---

## 2. #189: springdoc 2.8.6 → 3.1.0

### 2-1. POM에서 요구하는 Boot 버전

Maven Central에서 부모 POM을 받아 확인했습니다.

| 버전 | 부모 POM |
|---|---|
| springdoc 2.8.6 (현재) | `spring-boot-starter-parent` **3.4.4** |
| springdoc 2.8.17 | `spring-boot-starter-parent` **3.5.13** |
| **springdoc 2.9.0** | `spring-boot-starter-parent` **3.5.16** |
| springdoc 3.1.0 (PR #189) | `spring-boot-starter-parent` **4.1.0** |

의존성 목록도 다릅니다.

| | 2.8.6 | 3.1.0 |
|---|---|---|
| 톰캣 | `org.apache.tomcat.embed:tomcat-embed-core` | `org.springframework.boot:spring-boot-tomcat` |
| 액추에이터 | `spring-boot-starter-actuator` | `spring-boot-actuator-autoconfigure` |
| 테스트 | — | `spring-boot-starter-webmvc-test` |

`spring-boot-tomcat`과 `spring-boot-starter-webmvc-test`는 **Boot 4에서 새로 생긴 아티팩트**입니다. Boot 3.5의 의존성 관리(BOM)에는 없습니다.

### 2-2. CI 결과도 같음

[job 93833724741](https://github.com/Shadowfit/init/actions/runs/31507799617/job/93833724741) (2026-08-11):

```
390 tests completed, 219 failed, 5 skipped

ShadowfitApplicationTests > contextLoads() FAILED
  Caused by: java.lang.IllegalStateException at SpringApplication.java:823
    Caused by: java.lang.NoClassDefFoundError
               at ServletWebServerApplicationContextFactory.java:46
```

`ServletWebServerApplicationContextFactory`는 **어떤 웹서버 컨텍스트를 만들지 고르는 클래스**입니다. 여기서 `NoClassDefFoundError`가 나면 서블릿 웹서버가 뜨지 않아 `@SpringBootTest` 테스트가 모두 실패합니다. 결함이 219개 있는 것이 아니라 **컨텍스트 하나가 뜨지 않아** 219건이 실패했습니다.

> 🔴 테스트를 고쳐서 해결할 수 있는 문제가 아닙니다. **Boot 4가 필요한 변경**이라 Boot 4로 올리지 않으면 고칠 방법이 없습니다.

### 2-3. 대신 올릴 수 있는 버전: springdoc 2.9.0

2.9.0의 부모 POM은 **Boot 3.5.16**으로 우리 버전과 같습니다. 지금 쓰는 2.8.6은 11개 버전 뒤처져 있습니다.

`build.gradle:47`에 적힌 commons-lang3 취약점 우회(GHSA-j288-q9x7-2f5v)가 상위 springdoc에서 해결됐는지는 **확인하지 않았습니다.** 2.9.0으로 올릴 때 따로 확인해야 합니다(§8).

---

## 3. #190: gradle-wrapper 8.14.4 → 9.7.0

### 3-1. 공식 지원 목록에는 없음

Spring 문서를 그대로 인용합니다.

| 플러그인 | 요구 Gradle |
|---|---|
| **Boot 3.5** Gradle plugin | "requires Gradle 7.x (7.6.4 or later) **or 8.x (8.4 or later)**" |
| **Boot 4.0** Gradle plugin | "requires Gradle 8.x (8.14 or later) **or 9.x**" |

**Gradle 9 지원은 Boot 4.0 플러그인부터 적혀 있습니다.** 우리가 쓰는 3.5 플러그인의 지원 목록에는 9.x가 없습니다.

`protobuf-gradle-plugin 0.10.0`의 README에는 "requires at least **Gradle 7.6** and Java 11"이라고만 적혀 있고, 상한이나 Gradle 9 지원 여부는 없습니다.

### 3-2. 실제로는 동작함 (2026-08-22 측정)

PR의 CI는 2026-08-11에 통과했고 그 뒤 main에 커밋 35개가 더 쌓였습니다. 그래서 **다시 측정했습니다.**

- 베이스: `origin/main` = `adfa24b`
- 변경: `backend/gradle/wrapper/` + `gradlew` + `gradlew.bat` **만** PR #190 것으로 교체 (`build.gradle` 무수정)
- 명령: `./gradlew compileJava compileTestJava --no-daemon --console=plain`

```
> Task :generateProto
> Task :compileJava
> Task :compileTestJava

BUILD SUCCESSFUL in 2m 35s
9 actionable tasks: 9 executed
```

protobuf 코드 생성과 Boot 플러그인 모두 Gradle 9.7.0에서 정상 동작했습니다.

> ⚠️ **`:backend:test`는 실행하지 않았습니다.** 컴파일까지만 확인했고, 테스트가 통과하는지는 모릅니다(§8).

### 3-3. Gradle 10에서 오류가 될 경고는 우리 코드의 한 줄

`--warning-mode all`로 다시 실행해 경고를 확인했습니다.

```
Build file 'backend/build.gradle': line 45
Declaring dependencies using multi-string notation has been deprecated.
This will fail with an error in Gradle 10.
```

해당 줄:

```groovy
implementation group: 'org.modelmapper', name: 'modelmapper', version: '3.2.6'
```

→ `implementation 'org.modelmapper:modelmapper:3.2.6'`로 바꾸면 해결됩니다.

**플러그인(Boot 3.5.16, protobuf 0.10.0)에서 나온 폐기 경고는 0건입니다.** Gradle 9에서 오래된 API를 쓰는 것은 플러그인이 아니라 우리 빌드 스크립트입니다. 이 한 줄은 Gradle 8에서 고쳐도 문제가 없습니다.

---

## 4. 두 PR의 차이

둘 다 Boot 4와 관련이 있지만 **올렸을 때의 결과가 다릅니다.**

```
Boot 3.5.16 (현재)
   │
   ├─ springdoc 3.1.0 ──→ 부모 POM 이 Boot 4.1.0
   │                      Boot 4 전용 아티팩트를 끌어옴
   │                      → 컨텍스트가 안 뜬다 (실측)
   │
   └─ Gradle 9.7.0   ──→ Boot 3.5 플러그인의 지원 목록 밖
                          그러나 컴파일은 통과 (실측)
                          → 깨지는 게 아니라 "보증이 없다"
```

#189는 **동작하지 않는 것이 확인돼** 판단할 것이 없습니다. #190은 **동작하지만 공식 지원이 보장되지 않아** 쓸지 정해야 합니다.

---

## 5. 선택지 (당시 결정 대기)

### 5-1. #189 springdoc

| 안 | 내용 | 대가 |
|---|---|---|
| **A** | 닫고 **2.9.0** 상향 PR을 따로 엽니다 | 거의 없습니다. 부모 POM이 우리 Boot 버전과 같습니다 |
| B | 닫고 2.8.6에 머뭅니다 | 11개 버전 뒤처진 상태로 남습니다. 보안 패치를 놓칠 수 있습니다 |
| C | 열어둡니다 | 달라지는 것 없이 dependabot PR만 쌓입니다 |

### 5-2. #190 Gradle 9

| 안 | 내용 | 대가 |
|---|---|---|
| **A** | 닫고 Gradle 8 최신(8.14.x)에 머뭅니다 | Gradle 9의 장점을 쓰지 못합니다. 다만 지금 필요한 장점은 찾지 못했습니다 |
| B | 받습니다 | 컴파일은 확인됐지만 **Spring 공식 지원 밖**입니다. 문제가 생겨도 지원받을 수 없습니다. 되돌리기는 쉽습니다(래퍼 3파일) |
| C | Boot 4로 옮길 때 함께 올립니다 | 지금은 닫고 "Boot 4로 옮길 때 함께 처리"라고 적습니다. 현재 Boot 4 계획은 없습니다 |

### 5-3. 어느 안을 고르든 할 수 있는 것

- `build.gradle:45` multi-string notation 정리(§3-3). Gradle 8에서도 문제없습니다
- `dependabot.yml`에 `ignore` 규칙 추가(§6). 같은 PR이 다시 올라오지 않게 합니다

---

## 6. PR을 닫아도 다시 올라오는 이유

`.github/dependabot.yml` 현재 내용:

```yaml
groups:
  backend-dependencies:
    patterns: ["*"]
    update-types: ["minor", "patch"]
```

**minor/patch만 묶어서 올립니다.** 메이저는 따로 PR이 올라오고 `ignore` 규칙도 없습니다. 그래서 #189를 닫아도 springdoc 3.2.0이 나오면 새 PR이 올라옵니다.

막으려면 `ignore`에 `version-update:semver-major`를 넣어야 합니다. **메이저 버전은 사람이 정한다는 방침을 설정에 넣는 것**이므로 이것도 사용자가 결정할 일입니다.

---

## 7. 확인 방법 (재현)

```bash
# springdoc 부모 POM
curl -s https://repo1.maven.org/maven2/org/springdoc/springdoc-openapi/3.1.0/springdoc-openapi-3.1.0.pom \
  | grep -A3 spring-boot-starter-parent

# Gradle 9 실측
git worktree add --detach /tmp/g9 origin/main
cd /tmp/g9 && git checkout <pr190> -- backend/gradle/wrapper/ backend/gradlew backend/gradlew.bat
cd backend && ./gradlew compileJava compileTestJava --no-daemon --warning-mode all
```

---

## 8. 확인하지 않은 것

- **Gradle 9에서 `:backend:test`를 실행하지 않았습니다.** §3-2에서는 컴파일까지만 확인했습니다. PR #190의 08-11 CI는 테스트까지 통과했지만 그때 코드는 커밋 35개만큼 뒤처져 있습니다.
- **springdoc 2.9.0으로 실제 빌드해 보지 않았습니다.** 부모 POM이 같아 동작할 가능성이 높지만 확인한 것은 아닙니다.
- **commons-lang3 명시 상향(`build.gradle:47`)이 2.9.0에서도 필요한지 확인하지 않았습니다.**
- **Gradle 9로 올렸을 때의 장점을 측정하지 않았습니다.** 빌드 시간·구성 캐시 등이 나아지는지 모릅니다. §5-2 A의 "찾지 못했다"는 장점이 없다는 뜻이 아니라 **측정하지 않았다**는 뜻입니다.
- **Boot 4로 옮기는 비용은 다루지 않습니다.** 이 문서는 옮기지 않는다는 전제로 썼습니다.
