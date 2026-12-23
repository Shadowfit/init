# 실행 가이드

ShadowFit을 처음 실행하는 사람을 위한 안내입니다. 서버는 Docker로 한 번에 띄우고, 앱은 브라우저나 스마트폰에서 확인합니다.

- [1. 준비](#1-준비)
- [2. 서버 실행](#2-서버-실행)
- [3. 앱 실행](#3-앱-실행)
- [4. 정상 실행 확인](#4-정상-실행-확인)
- [5. 서비스를 따로 실행하기](#5-서비스를-따로-실행하기)
- [6. 자주 나는 오류](#6-자주-나는-오류)
- [7. 종료](#7-종료)

## 구성

| 서비스 | 하는 일 | 주소 |
|---|---|---|
| 앱 (React Native) | 화면, 카메라, 관절 좌표 추출, 음성 안내 | http://localhost:8081 |
| 백엔드 (Spring Boot) | 로그인, 운동 기록, 리포트 | http://localhost:8080 |
| AI 서버 (FastAPI) | 횟수와 싱크로율 계산 | http://localhost:8000 |
| DB (MySQL) | 데이터 저장 | `localhost:3306` |

## 1. 준비

### 프로그램 설치

| 프로그램 | 용도 | 확인 |
|---|---|---|
| Docker Desktop | 서버와 DB 실행 | `docker compose version` |
| Node.js 22 | 앱 실행 | `node --version` |
| Git | 코드 받기 | `git --version` |

Windows에서는 Docker Desktop을 설치할 때 WSL 2를 켭니다. WSL 오류가 나면 관리자 권한 PowerShell에서 `wsl --install`을 실행하고 컴퓨터를 다시 시작합니다.

서버 코드를 고칠 계획이라면 JDK 21과 Python 3.12도 설치합니다([5장](#5-서비스를-따로-실행하기)).

### 코드와 환경 변수

```bash
git clone https://github.com/Shadowfit/init.git
cd init
cp .env.example .env
```

`.env`를 열어 다음 값을 채웁니다.

| 변수 | 값 |
|---|---|
| `MYSQL_ROOT_PASSWORD` | 직접 정한 비밀번호 |
| `MYSQL_PASSWORD` · `DB_PASSWORD` | 두 곳에 같은 비밀번호 |
| `JWT_SECRET` | `openssl rand -base64 48`로 만든 값 |
| `INTERNAL_API_TOKEN` | 추측하기 어려운 임의의 문자열 |
| `GEMINI_API_KEY` | 선택. 없으면 주간 총평에 미리 준비한 문장을 사용 |

## 2. 서버 실행

Docker Desktop을 켠 뒤 저장소 루트에서 실행합니다.

```bash
docker compose up -d --build
docker compose ps
```

처음에는 이미지를 만드느라 몇 분이 걸립니다. MySQL과 AI 서버가 `healthy`로 표시될 때까지 기다립니다.

테이블은 백엔드가 시작되면서 자동으로 만듭니다. 직접 SQL을 실행할 필요는 없습니다. 테이블을 만들다가 오류가 나면 백엔드가 시작되지 않으므로 로그를 확인합니다.

```bash
docker compose logs -f shadowfit-backend
```

## 3. 앱 실행

### 브라우저에서 보기

가장 간단한 방법입니다.

```bash
cd frontend
npm ci
npm run web
```

`git pull`로 받은 코드에서 `package-lock.json`이 바뀌었다면 `npm ci`를 다시 실행합니다.

### 스마트폰에서 보기

자세 분석에 필요한 네이티브 모듈이 있어 Expo Go로는 실행할 수 없습니다. [개발용 앱](./20-eas-build-guide.md)을 빌드해 설치한 뒤 다음 순서로 연결합니다.

1. 컴퓨터와 스마트폰을 같은 Wi-Fi에 연결합니다.
2. `frontend` 폴더에서 `npm start`를 실행합니다.
3. 스마트폰에 설치한 개발용 앱에서 QR 코드를 스캔합니다.

Windows 방화벽이 연결을 막으면 관리자 권한 PowerShell에서 포트를 엽니다.

```powershell
New-NetFirewallRule -DisplayName "ShadowFit dev" -Direction Inbound -LocalPort 8080,8081,8000 -Protocol TCP -Action Allow
```

| 포트 | 용도 |
|---|---|
| 8080 | 로그인, 운동 기록 등 백엔드 API |
| 8081 | 앱 화면 |
| 8000 | 자세 분석 |

스마트폰 브라우저에서 `http://<컴퓨터 IP>:8080/swagger-ui.html`이 열리면 연결된 것입니다. 컴퓨터 IP는 `ipconfig`로 확인합니다.

### 앱 환경 변수

보통은 설정하지 않아도 됩니다. AI 서버가 다른 컴퓨터에 있을 때만 `frontend/.env.example`을 `frontend/.env`로 복사하고 `EXPO_PUBLIC_AI_BASE_URL`을 채웁니다. 저장소 루트의 `.env`는 앱에 적용되지 않습니다.

`INTERNAL_API_TOKEN`은 앱 설정에 넣지 않습니다. 앱에 넣은 값은 누구나 꺼낼 수 있습니다.

## 4. 정상 실행 확인

| 서비스 | 확인 방법 | 정상일 때 |
|---|---|---|
| MySQL | `docker compose ps` | `healthy` |
| 백엔드 | http://localhost:8080/swagger-ui.html | API 문서가 열림 |
| 백엔드 상태 | http://localhost:9090/actuator/health | `"status":"UP"` |
| 테이블 | http://localhost:9090/actuator/flyway | 모두 `SUCCESS` |
| AI 서버 | http://localhost:8000/health | 정상 응답 |
| 앱 | http://localhost:8081 | 로그인 화면이 열림 |

`/actuator` 주소는 8080이 아니라 9090입니다. 보안을 위해 내 컴퓨터에서만 열리므로 스마트폰에서는 접속할 수 없습니다.

### 필요할 때만 쓰는 것

부하 테스트용 계정과 세션을 넣습니다.

```bash
docker exec -i shadowfit-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" shadowfit' < mysql/dev-seed.sql
```

모니터링을 켭니다. Grafana는 http://localhost:3000 입니다.

```bash
docker compose --profile obs up -d
```

끄는 방법은 [`13-docker-setup.md`](./13-docker-setup.md#주의할-명령)를 참고합니다.

## 5. 서비스를 따로 실행하기

코드를 고치면서 바로 확인하고 싶을 때 해당 서비스만 직접 실행합니다. Docker로 띄운 같은 서비스는 먼저 멈춰야 포트가 겹치지 않습니다.

### 백엔드

JDK 21이 필요합니다. `.env`에 `DB_HOST=localhost`가 있는지 확인합니다.

```bash
docker compose stop shadowfit-backend
docker compose up -d mysql
cd backend
./gradlew bootRun --args='--spring.profiles.active=dev'   # Windows: gradlew.bat
```

`Started ShadowfitApplication`이 나오면 실행된 것입니다. `dev` 프로파일을 빼면 Swagger가 열리지 않습니다.

백엔드만 직접 실행하고 AI 서버는 Docker로 띄운 상태에서 기준 영상을 등록하려면 `REFERENCE_VIDEO_AI_DIR=/data/reference-videos`를 환경 변수로 넣습니다. 같은 폴더를 두 서비스가 다른 경로로 보기 때문입니다.

### AI 서버

Python 3.12가 필요합니다.

```bash
docker compose stop ai-nginx shadowfit-ai
cd ai-server
python -m venv venv
source venv/Scripts/activate        # Git Bash
# .\venv\Scripts\Activate.ps1       # PowerShell
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

API 문서는 http://localhost:8000/docs 에 있습니다.

## 6. 자주 나는 오류

### Docker와 MySQL

| 오류 | 해결 방법 |
|---|---|
| `Cannot connect to the Docker daemon` | Docker Desktop이 완전히 켜질 때까지 기다립니다 |
| `port 3306 is already in use` | 컴퓨터에 설치된 MySQL을 멈추거나(`net stop MySQL80`), `.env`의 `MYSQL_PORT`와 `DB_PORT`를 다른 값으로 바꿉니다 |
| `INTERNAL_API_TOKEN 미설정` | `.env`에 값을 채웁니다 |

### 백엔드

| 오류 | 해결 방법 |
|---|---|
| `JAVA_HOME is not set` 또는 `invalid directory` | `JAVA_HOME`을 JDK 21 폴더로 지정하고 터미널을 다시 엽니다. 상위 폴더가 아니라 `jdk-21.x.x` 폴더여야 합니다 |
| `Communications link failure` | MySQL이 `healthy`인지 확인합니다 |
| `./gradlew: Permission denied` | `chmod +x gradlew`를 실행합니다. Windows에서는 `gradlew.bat`을 씁니다 |

### AI 서버

| 오류 | 해결 방법 |
|---|---|
| PowerShell에서 `source`를 찾을 수 없음 | `.\venv\Scripts\Activate.ps1`을 씁니다 |
| PowerShell이 스크립트 실행을 막음 | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`를 실행합니다 |

### 앱

| 증상 | 해결 방법 |
|---|---|
| 스마트폰에서 로그인이 안 되고 백엔드 로그에도 요청이 없음 | 같은 Wi-Fi인지 확인하고 방화벽에서 8080 포트를 엽니다. 앱 화면이 보여도 8080은 막혀 있을 수 있습니다 |
| QR 코드를 스캔한 뒤 계속 로딩 중 | 방화벽에서 8081 포트를 엽니다. 그래도 안 되면 `npx expo login` 후 `npx expo start --tunnel`을 실행합니다 |
| `npx expo login`에서 `ERR_ASSERTION` | Google로 가입했다면 [expo.dev](https://expo.dev) 설정에서 비밀번호를 먼저 만듭니다 |
| 모듈을 찾을 수 없음 | `frontend`에서 `npm ci`를 다시 실행합니다 |

## 7. 종료

앱은 터미널에서 `Ctrl + C`로 끕니다. 서버는 저장소 루트에서 멈춥니다.

```bash
docker compose stop
```

데이터는 그대로 남아 있어 `docker compose up -d`로 다시 시작할 수 있습니다. `docker compose down -v`는 DB를 포함한 모든 데이터를 지웁니다.
