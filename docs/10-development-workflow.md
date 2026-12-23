# 개발 방법

작업을 시작해서 `main`에 병합할 때까지의 순서입니다. 개발 환경을 처음 준비한다면 [`14-how-to-run.md`](./14-how-to-run.md)부터 읽습니다.

## 작업 순서

1. 최신 `main`에서 작업 브랜치를 만듭니다.
2. 코드를 고치고 변경한 영역의 테스트를 실행합니다.
3. PR을 올립니다. 변경한 영역의 테스트와 보안 검사가 자동으로 실행됩니다.
4. 검사를 모두 통과하면 `main`에 병합합니다.
5. 병합한 브랜치를 지웁니다.

`main`에는 직접 푸시하지 않습니다. `develop` 같은 중간 브랜치도 쓰지 않습니다.

```
main
├── feat/observability-stack
├── fix/admin-query-param-400
└── docs/readme-refresh
```

## 브랜치 이름

| 접두어 | 용도 | 예 |
|---|---|---|
| `feat/` | 새 기능 | `feat/session-reattach` |
| `fix/` | 버그 수정 | `fix/timeout-notifies-ai` |
| `docs/` | 문서 | `docs/readme-refresh` |
| `test/` | 테스트 | `test/reattach-timeout-race` |
| `measure/` | 성능 측정 | `measure/ghost-arm-c` |
| `chore/` · `ci/` | 의존성·설정, CI | `ci/backend-test-workflow` |

## 역할

| 담당 | 영역 |
|---|---|
| 팀장 | 백엔드, DB, 배포 |
| 팀원 2명 | AI 서버, 앱 화면 |

자세한 역할은 [`PRD.md`](./PRD.md)에 있습니다.

## 개발할 때 실행하는 것

고치는 부분만 직접 실행하고 나머지는 Docker로 띄우면 편합니다. 아래는 백엔드와 앱을 함께 고칠 때의 예입니다.

```bash
# 터미널 1: MySQL
docker compose up -d mysql

# 터미널 2: 백엔드
cd backend
./gradlew bootRun --args='--spring.profiles.active=dev'

# 터미널 3: 앱
cd frontend
npm run web
```

API는 http://localhost:8080/swagger-ui.html 에서 확인합니다.

## 커밋하지 않는 것

- `.env`: 비밀번호와 API 키
- `node_modules/`, `build/`, `venv/`: 명령으로 다시 만들 수 있는 파일
- 촬영한 영상과 사진

PR을 올리면 gitleaks가 커밋에 비밀값이 들어 있는지 검사합니다. 이미 푸시했다면 커밋을 지우는 것으로는 부족하므로 해당 키를 새로 발급합니다.

테스트 실행 방법은 [`18-testing-guide.md`](./18-testing-guide.md), 배포는 [`19-deployment.md`](./19-deployment.md)에 있습니다.
