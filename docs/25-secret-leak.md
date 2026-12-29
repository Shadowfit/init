# 25. 비밀값이 유출됐을 때

어떤 값이 새면 무엇부터 바꾸는지 적습니다(#1367). **이 절차는 코드와 설정을 읽어 썼고, 아직 한 번도 연습하지 않았습니다.** 걸린 시간도 모릅니다.

## 1. 순서

1. **막기** — 샌 값이 지금 쓰이고 있다고 보고, 발급처에서 끄거나 접근을 닫습니다. 지우고 커밋해도 git 기록에는 남으므로 «지웠으니 괜찮다»고 보지 않습니다.
2. **바꾸기** — 아래 표대로 새 값을 넣습니다. 새 값을 채팅·이슈·PR에 붙이지 않습니다.
3. **쓰인 흔적 찾기** — AWS는 CloudTrail, 서버 요청은 백엔드·AI 로그(CloudWatch 14일), GitHub는 저장소의 Actions 실행 기록과 감사 기록, 외부 서비스는 각 콘솔의 사용량. **로그가 지워지기 전에 먼저 내려받습니다.**
4. **알리기** — 언제, 무엇이, 어떻게 샜고 무엇을 바꿨는지 남깁니다. 저장소가 공개라 **조치가 끝나기 전에는 공개 이슈에 적지 않습니다.** 회원 정보가 새었을 수 있으면 신고·통지 의무를 확인합니다. 그 절차는 #1405에서 다루며 여기서는 법령을 확인하지 않았습니다.

## 2. 서버 설정(SSM `/shadowfit/prod/*`)

값을 바꾼 뒤 Actions의 «Deploy — prod 호스트»를 **태그를 비워** 실행합니다. 지금 떠 있는 이미지 그대로 새 설정을 읽습니다.

```bash
aws ssm put-parameter --overwrite --type SecureString --name /shadowfit/prod/<이름> --value "<새 값>"
```

| 이름 | 바꾸는 방법 | 끊기는 것 |
| :--- | :--- | :--- |
| `JWT_SECRET` | [배포 문서 §2.2](./19-deployment.md)의 «키가 유출됨». 새 값만 넣고 `JWT_SECONDARY_SECRET`은 지움 | 모두 다시 로그인. 피드 사진 주소 서명도 바뀜 |
| `DB_PASSWORD` (앱 계정) | SSM만 바꾸고 배포. `apply-app-user.sh`가 DB 계정의 비밀번호를 맞춤. `DB_USERNAME`이 `MYSQL_USER`와 같으면 아래 줄을 따름 | 백엔드 재시작 |
| `MYSQL_PASSWORD` (스키마 계정) | **DB에서 먼저** `ALTER USER`, 그다음 SSM, 배포. 순서가 바뀌면 배포가 «접속하지 못한다»로 멈춤 | 백엔드 재시작 |
| `MYSQL_ROOT_PASSWORD` | **DB에서 먼저** `ALTER USER`(`SELECT user, host FROM mysql.user WHERE user='root'`에 나오는 계정 모두), 그다음 SSM, 배포 | MySQL·백엔드 재시작 |
| `INTERNAL_API_TOKEN` | 새 무작위 값을 넣고 배포. 백엔드와 AI가 같은 값을 읽음 | 두 서버가 함께 바뀌기 전의 내부 호출은 실패할 것으로 예상(확인 안 함). 운동하는 사람이 적을 때 |
| `OPENAI_API_KEY`·`GEMINI_API_KEY` | 발급처에서 옛 키 삭제 → 새 키 → SSM → 배포 | 바꾸기 전까지 해당 기능 실패 |
| `EXPO_ACCESS_TOKEN` | Expo 대시보드에서 폐기 후 새로 발급 → SSM → 배포 | 바꾸기 전까지 푸시 발송이 거절될 수 있음 |
| `MAIL_PASSWORD` | 메일 업체에서 새로 발급 → SSM → 배포 | 바꾸기 전까지 비밀번호 재설정 메일 |
| `GHCR_TOKEN` (있다면) | GitHub에서 토큰 폐기 → `read:packages`만 가진 새 토큰 → SSM → 배포 | 바꾸기 전까지 이미지 받기 |

## 3. 그 밖의 값

| 값 | 있는 곳 | 바꾸는 방법 | 끊기는 것 |
| :--- | :--- | :--- | :--- |
| 알림 웹훅 URL | SSM `/shadowfit/alerts/webhook-url` | Discord·Slack에서 웹훅 삭제 후 새로 만들고 SSM에 넣음. 시험 알람으로 확인 | 알림 |
| `SPLIT_PUSH_TOKEN`, `CODERABBIT_TRIGGER_TOKEN`, `DEPENDABOT_MERGE_TOKEN` | GitHub Actions 시크릿 | GitHub에서 토큰 폐기 → 새 토큰 → `gh secret set <이름>` | 모듈 분리 푸시, 리뷰 요청, 자동 병합 |
| `TERRAFORM_TFVARS` | GitHub Actions 시크릿 | 안에 든 값 중 샌 것을 바꾸고 다시 저장 | 주간 drift 점검 |
| 사람의 AWS 액세스 키 | 각자 PC | IAM에서 **비활성화부터** 하고 새 키. CI는 장기 키 없이 OIDC를 씀 | 그 사람의 CLI |
| 서버(EC2) 권한 | 인스턴스 역할(임시 자격) | 서버 침해로 보고 인스턴스를 격리한 뒤 새로 만듦([백업·복구](./21-backup-and-restore.md)). 그 서버의 `.env`에 있던 §2의 값을 모두 바꿈 | 서비스 전체 |
| TLS 개인키 | 데이터 볼륨, 배포 버킷 `state/`·`caddy/` | 인증서 폐기와 재발급. 발급 한도를 먼저 확인 | HTTPS |

앱 서명 키와 스토어 계정은 이 문서에서 다루지 않습니다.

## 4. 남은 일

- 시험 환경에서 하나를 골라 이 문서대로 바꾸고 걸린 시간 적기. 틀린 곳을 고칩니다.
- DB 비밀번호 교체(#1205), JWT 키 교체(#1217)의 결과 반영
