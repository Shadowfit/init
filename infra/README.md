# infra — ShadowFit 운영 호스트

단일 EC2 노드 1대를 Terraform 으로 만들고, main 병합 후 이미지가 GHCR 에 올라가면 GitHub Actions 가 그 호스트에 자동 반영한다.

> ✅ **2026-12-05 처음 실제 AWS 에 적용했다** (t3.large · `concurrent_sessions=5` · 데이터 20GB, 기본값보다 작게).
> `apply` → 첫 배포(세 번째 시도에 성공) → 롤백 훈련(없는 backend 태그 → 직전 태그로 자동 복귀, 약 51초)까지 했다.
> 첫 배포에서 드러난 두 가지: 호스트 정책이 SSM 경로 자체를 허용하지 않아 `GetParametersByPath` 가 거부됨(`iam.tf` 수정),
> `CORS_ALLOWED_ORIGINS` 가 필수인데 아래 목록에 없었음(추가). **알람 시험은 아직 안 했다**(웹훅 미등록). 실사용자는 없다.

## 구성

```
GitHub Actions ──OIDC──► IAM 역할 ──► S3(번들) + SSM Run Command
                                              │
EC2 (AL2023, c7i.xlarge) ◄────────────────────┘
 ├─ docker compose  (docker-compose.prod.yml + 서비스별 태그 덮어쓰기)
 ├─ /mnt/shadowfit  ← 별도 EBS(gp3, xfs): MySQL 데이터, 기준 영상, 피드 사진(`feed-photos/`, 2026-12-09~)
 └─ 설정·시크릿     ← SSM Parameter Store (/shadowfit/prod/*)
```

| 파일 | 역할 |
|---|---|
| `terraform/network.tf` | VPC·서브넷·보안그룹 (8080, 8000 만 개방. SSH·3306·gRPC 닫힘) |
| `terraform/ec2.tf`, `user_data.sh.tftpl` | 호스트, IMDSv2, Docker·compose, 데이터 디스크 마운트 |
| `terraform/storage.tf` | 번들 버킷, 데이터 EBS(인스턴스와 분리) |
| `terraform/iam.tf` | 호스트 역할, GitHub OIDC 역할(main 브랜치만) |
| `host/deploy.sh` | 호스트에서 도는 배포·헬스체크·롤백 |
| `host/firewall/imds-guard.sh` | 백엔드 말고는 컨테이너가 호스트의 AWS 역할을 못 쓰게 막는 방화벽 규칙. 같은 폴더의 시험이 컨테이너끼리 닿는 범위도 본다 |
| `../.github/workflows/deploy.yml` | 번들 업로드 → SSM 실행 |
| `../admin-web/Dockerfile`, `Caddyfile` | 관리자 웹 이미지(정적 파일 + 같은 출처 `/api` → 백엔드). `../.github/workflows/cd-admin-web.yml` 이 빌드·푸시 |

**관리자 웹(문서 38 G1).** compose 프로파일 `admin` 으로 묶여 있고, `deploy.sh` 에 admin-web 태그가 한 번이라도 주어진 뒤부터 뜬다
(그 전 호스트·배포는 그대로). 게시 포트는 **`127.0.0.1:8090` 뿐**이라 인터넷에서는 안 보인다 — TLS·`admin.<도메인>` 은
앞단 리버스 프록시(문서 38 C2, 도메인이 정해진 뒤)가 맡는다. 그 전까지는 SSM 포트 포워딩으로 들어간다:

```powershell
aws ssm start-session --target <인스턴스 ID> --document-name AWS-StartPortForwardingSession `
  --parameters "portNumber=8090,localPortNumber=8090"
# 브라우저: http://localhost:8090
```

## 설계 결정

- **SSH 를 열지 않는다.** 접속·배포 모두 SSM. 키 관리와 22번 포트가 없다.
- **시크릿은 Terraform 이 만들지 않는다.** 값이 state 에 남지 않게 사람이 SSM 에 넣고, 호스트가 배포 때 읽어 `.env` 로 만든다.
- **AWS 장기 키가 없다.** GitHub OIDC, 신뢰 조건은 `repo:Shadowfit/init:ref:refs/heads/main`.
- **서비스별 이미지 태그.** backend·ai 이미지는 경로 필터로 따로 빌드돼 같은 커밋에 둘 다 있다는 보장이 없다.
  그래서 `IMAGE_TAG` 하나를 쓰지 않고 `deploy.sh` 가 서비스별로 덮어쓰며, 안 바뀐 쪽은 `state.env` 의 현재 태그를 유지한다.
  자동 배포의 태그에는 이미지 다이제스트가 붙는다(`sha-<커밋>@sha256:…`, #1390) — 태그가 옮겨져도 같은 이미지가 뜬다.
- **데이터 볼륨 분리.** 인스턴스를 교체해도 MySQL 데이터가 남는다. 이미 포맷된 볼륨은 다시 포맷하지 않는다.
- **메모리 한도는 `variables.tf` 한 곳에서 정한다.** AI 는 `ai_mem_mib` 1024MiB 다 — t3.medium 에서 60세션까지 최댓값이
  366MiB 였다([측정](../loadtest/results/memory-t3medium-2027-01-01/README.md)). 백엔드 2048MiB·버퍼풀 1G 는 기존 기본값을 옮긴 것이고 **재서 고른 값이 아니다.**

## 처음 켜는 순서

사전 준비: AWS 계정, `aws configure`(또는 SSO), Terraform ≥ 1.10, GHCR 패키지 공개 여부 확인. 새 계정이면 state 버킷부터 만든다(아래 «상태 백엔드»).

1. **인프라 생성**
   ```powershell
   cd infra/terraform
   copy terraform.tfvars.example terraform.tfvars   # 필요하면 수정
   terraform init
   terraform plan -out tfplan                        # 만들어질 리소스를 먼저 읽는다
   terraform apply tfplan
   ```
2. **시크릿 넣기** — 필수 키는 `.env.example` 과 `docs/19-deployment.md §2.1` 참조. 아래 값은 예시 자리표시자다.
   ```powershell
   aws ssm put-parameter --type SecureString --name /shadowfit/prod/JWT_SECRET --value "<값>"
   ```
   필수: `MYSQL_ROOT_PASSWORD` `MYSQL_USER` `MYSQL_PASSWORD` `DB_USERNAME` `DB_PASSWORD` `JWT_SECRET` `HEALTH_DATA_KEY`
   (`MYSQL_USER` 는 스키마 변경용, `DB_USERNAME` 은 앱용 계정 — docs/19-deployment.md §6.3)
   `INTERNAL_API_TOKEN` `CORS_ALLOWED_ORIGINS`(관리자 웹 주소, `*` 불가 — 관리자 웹이 없으면 호스트 주소).
   GHCR 패키지가 비공개면 `GHCR_USER`·`GHCR_TOKEN`(read:packages)도 넣는다.
   ⚠️ 값에 `$` 가 있어도 `deploy.sh` 가 이스케이프하지만, 되도록 피한다.
3. **GitHub 저장소 변수** (Settings → Variables). `terraform output` 에서 가져온다.
   `AWS_DEPLOY_ROLE_ARN` · `DEPLOY_INSTANCE_ID` · `DEPLOY_BUCKET` · `AWS_REGION` · 마지막에 `DEPLOY_ENABLED=true`
   배포는 인스턴스를 태그(`Name=shadowfit-prod`, `Project=shadowfit`)로 찾는다 — `DEPLOY_INSTANCE_ID` 는 못 찾을 때만 쓰는 예비값이다.
   이름을 바꿨다면 `DEPLOY_INSTANCE_NAME` 변수도 넣는다.
4. **첫 배포** — Actions → "Deploy — prod 호스트" → Run workflow. 첫 배포는 `backend_tag`·`ai_tag` 를 둘 다 준다(`sha-<40자>`).
   그 전에 공개 도메인을 넣는다(아래 «공개 주소·TLS»). 없으면 compose 가 `SITE_DOMAIN` 필수 오류로 멈춘다.
5. **확인** — `https://api.<SITE_DOMAIN>`, `https://ai.<SITE_DOMAIN>/health`. 호스트 로그는 SSM 세션으로 `docker logs`.

이후에는 main 병합 → 이미지 푸시 → 자동 배포.

## 상태 백엔드

state 는 S3 `shadowfit-tfstate-055447613012` 의 `shadowfit/prod/terraform.tfstate` 에 있다(2026-12-05 로컬에서 이전).
잠금은 같은 버킷의 `.tflock` 객체(`use_lockfile`, Terraform ≥ 1.10)라 DynamoDB 가 없다.

- **누구든 같은 state 를 본다.** `terraform init` 만 하면 된다. 로컬 `terraform.tfstate` 를 만들거나 커밋하지 않는다.
- **버킷은 Terraform 밖에서 만들었다**(닭과 달걀 — 자기 state 를 담을 버킷을 자기가 만들 수 없다). 설정은 아래와 같다:
  공개 접근 전부 차단 · 버전 관리(잘못 덮어쓴 state 를 되살린다) · SSE-S3 암호화 · HTTP 거부 정책.
  ```powershell
  $B="shadowfit-tfstate-<계정ID>"
  aws s3api create-bucket --bucket $B --create-bucket-configuration LocationConstraint=ap-northeast-2
  aws s3api put-public-access-block --bucket $B --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  aws s3api put-bucket-versioning --bucket $B --versioning-configuration Status=Enabled
  # 암호화(SSE-S3)·aws:SecureTransport=false 거부 정책도 같이 건다
  ```
- **state 에는 시크릿이 없지만 민감하다** — 리소스 ID·IP·ARN 이 다 들어 있다. 버킷 읽기 권한은 apply 하는 사람에게만 준다.
- **잠금이 남았을 때**(apply 도중 끊김): `terraform force-unlock <ID>` — 다른 사람이 정말 안 돌리고 있는지 먼저 확인한다.

## Docker Compose 사본

새 서버는 Docker Compose를 배포 버킷의 `tools/`에서 먼저 받고, 못 쓰면 GitHub에서 받는다([이유](../docs/decisions/server-image.md)). 버전을 올릴 때:

1. `terraform/user_data.sh.tftpl`의 `COMPOSE_VERSION`과 `COMPOSE_SHA256`을 바꾼다. 체크섬은 릴리스의 `.sha256` 파일에 있다.
2. 새 파일을 올린다. 안 올려도 GitHub에서 받으므로 서버는 켜지지만, GitHub가 막히면 멈춘다.

```powershell
$V="v2.29.7"; $F="docker-compose-$V-linux-x86_64"
curl.exe -fsSL "https://github.com/docker/compose/releases/download/$V/docker-compose-linux-x86_64" -o $F
(Get-FileHash $F).Hash   # COMPOSE_SHA256 과 같아야 한다
aws s3 cp $F "s3://shadowfit-prod-deploy-<계정ID>/tools/$F"
```

## 공개 주소·TLS

인터넷에서 닿는 문은 `edge`(nginx, `edge/nginx`) 컨테이너의 80·443 하나다. 8080·8000 은 `127.0.0.1` 에만 게시되고 보안 그룹도 열지 않는다.

| 주소 | 넘기는 곳 | 쓰는 쪽 |
|---|---|---|
| `https://api.<SITE_DOMAIN>` | `shadowfit-backend:8080` | 앱 `EXPO_PUBLIC_API_BASE_URL` |
| `https://ai.<SITE_DOMAIN>/api/v1` | AI 워커 (`../nginx-ai/default.conf`, 세션 고정 라우팅 유지, `/metrics` 는 404) | 앱 `EXPO_PUBLIC_AI_BASE_URL` |
| `https://admin.<SITE_DOMAIN>` | `admin-web:8090` | 관리자 웹 (`CORS_ALLOWED_ORIGINS` 에 이 주소) |
| `https://<SITE_DOMAIN>/account/delete` | 정적 페이지 `infra/edge/site` + `/api/` 로 로그인·탈퇴 두 요청만 백엔드로 | **구글 플레이 «계정 삭제 요청 URL»**(Data safety 양식에 이 주소) |

- **도메인을 사기 전**: `SITE_DOMAIN` 에 `terraform output sslip_domain` 값(예: `3-36-184-180.sslip.io`)을 넣는다.
  sslip.io 는 이름 안의 IP 를 돌려주는 공개 DNS 라, 도메인 없이도 Let's Encrypt 인증서가 나온다. 베타·시연용이다.
- **도메인을 산 뒤**: DNS 에 루트(`@`)·`api`·`ai`·`admin` A 레코드(→ 고정 IP)를 걸고 `SITE_DOMAIN`·`CORS_ALLOWED_ORIGINS` 를 바꿔 재배포한다.
- 인증서는 nginx 가 스스로 받고 갱신한다(이미지에 든 `ngx_http_acme_module`, 따로 도는 certbot 은 없다). 저장 위치는 데이터 EBS(`/mnt/shadowfit/acme`)라 인스턴스를 바꿔도 재발급하지 않는다.
  배포 버킷 사본은 `caddy/nginx/` 다 — 호스트 권한이 `caddy/` 아래만 허용해서 그대로 쓴다. 새로 발급받는 동안(몇 초)은 https 가 실패한다.
- 앞단 설정이 틀리면 API·AI·관리자 웹이 함께 멈춘다. 그래서 `deploy.sh` 가 컨테이너를 바꾸기 전에 `edge/nginx/start.sh check` 로 문법을 본다.
- 시험: `sh infra/edge/admin-check/run.sh`(경로·차단, PR 마다), `sh infra/edge/cert-check/run.sh <결과 폴더>`(발급·갱신·재시작·배포 교체, 손으로 약 15분).
- 백엔드는 `FORWARD_HEADERS_STRATEGY=framework` 로 뜬다. 앞단이 `X-Forwarded-For` 를 덮어쓰고 8080 을 밖에서 직접 칠 수 없다는
  두 전제 위에서만 안전하다 — 8080 을 다시 공개하면 이 값도 꺼야 한다(`AuthRateLimitFilter` 주석).

```powershell
aws ssm put-parameter --type String --name /shadowfit/prod/SITE_DOMAIN --value "<terraform output sslip_domain>"
aws ssm put-parameter --type String --overwrite --name /shadowfit/prod/CORS_ALLOWED_ORIGINS --value "https://admin.<SITE_DOMAIN>"
# 선택 — 계정 삭제 페이지의 «메일로 요청» 주소. 없으면 그 절이 빠진다(비밀번호를 잊은 사용자가 요청할 길이 없어진다).
aws ssm put-parameter --type String --name /shadowfit/prod/SUPPORT_EMAIL --value "<문의 메일>"
# (선택) 관리자 웹에 들어올 수 있는 IP. CIDR 을 공백으로 구분한다. 없으면 전체 허용
aws ssm put-parameter --type String --name /shadowfit/prod/ADMIN_ALLOWED_IPS --value "<내 IP>/32"
```

## 롤백

배포가 성공하면 이미지마다 최근 5개와 지금·직전 버전만 남기고 옛 이미지를 지운다(`infra/host/rollout/prune-images.sh`, 시험 `test-prune-images.sh`).

`deploy.sh` 가 헬스체크·스모크 실패 시 직전 태그로 자동 롤백한다. 수동으로 하려면 Run workflow 에 이전 태그를 넣는다.

**스모크(2026-12-17~)**: `/health` 다음에 `infra/host/smoke/smoke_user_flow.py` 가 **실제 사용 흐름**을 한 번 돈다 — 일회용 계정 가입·로그인·온보딩 →
스쿼트 세션 시작(좌표 입력) → 실촬영 스쿼트 좌표를 실시간으로 약 13초(`squat_fixture.json`) → 반복 판정 → 종료 → 세션 리포트 → 탈퇴.
배포마다 약 15초 늘어난다. 계정은 `smoke-<시각>-<난수>@smoke.shadowfit.invalid` 이고 탈퇴로 회원·세션·좌표가 함께 지워진다(정리 실패는 로그에
«남은 계정» 으로 남는다). 손으로 돌리려면 호스트에서 `python3 /opt/shadowfit/releases/<번들>/infra/host/smoke/smoke_user_flow.py`,
밖에서는 `--spring https://api.<도메인> --ai https://ai.<도메인>`. 시험: `python infra/host/smoke/test_smoke_user_flow.py`.

**설정 파일은 바뀔 때만 컨테이너를 다시 만든다(2026-12-17~)**: `mysql/my.cnf`·`nginx-ai/default.conf`·`infra/edge/nginx`·`infra/edge/site` 는
릴리스 폴더가 아니라 `/opt/shadowfit/conf/<이름>/<내용 해시>/` 사본을 마운트한다(`infra/host/conf/pin-conf.sh`). 내용이 같으면 경로가 같아
MySQL·edge 가 배포를 지나도 그대로 떠 있고, 바뀐 것만 다시 만들어진다. 이전에는 경로가 릴리스마다 바뀌어 셋 다 매번 재생성됐다
(MySQL 버퍼풀·상태 카운터 초기화, edge 순간 끊김 — `docs/decisions/slow-query-log.md` §4). 사본은 이름마다 최근 5개를 남긴다.
시험: `bash infra/host/conf/test-pin-conf.sh`. 고정 경로를 거치지 않은 마운트를 새로 넣으면 `scripts/ci/check_prod_compose.py` 16번이 PR 을 막는다.

**이유 없이 다시 만들어지면 알린다(#1594)**: 배포 앞뒤로 MySQL·edge 의 컨테이너 ID 를 비교한다(`infra/host/rollout/recreated.py`).
ID 가 바뀌었는데 이미지·설정·마운트한 파일의 내용이 그대로면 배포 결과 알림에 «바꾸지 않았는데 다시 만들어진 컨테이너» 가 붙는다.
배포는 실패로 보지 않는다(Claude 선택, 사용자 미확정). 시험: `python infra/host/rollout/test_recreated.py`.

**롤백이 못 하는 것**: Flyway 마이그레이션. 이미지를 되돌려도 이미 적용된 스키마는 그대로라, 새 이미지가 만든 스키마를 옛 이미지가
못 읽을 수 있다. 스키마 변경은 *확장(컬럼 추가) → 코드 전환 → 수축(컬럼 제거)* 으로 릴리스를 나눠 낸다.

## 비용 줄이기

상시 운영이 아니면 계산 자원만 내린다. 데이터 EBS·번들 버킷·IAM 은 남는다.

```powershell
terraform destroy -target=aws_instance.app -target=aws_eip.app -target=aws_volume_attachment.data
terraform apply        # 다시 올릴 때
```

인자 없는 `terraform destroy` 는 데이터 볼륨에서 «Instance cannot be destroyed» 오류로 멈추고 아무것도 지우지 않는다(`storage.tf` 의 `prevent_destroy`).
볼륨까지 일부러 지울 때는 스냅숏을 먼저 뜨고, `prevent_destroy` 줄을 로컬에서만 뺀 뒤 지운다. 다시 올릴 때 `data_snapshot_id` 에 그 스냅숏을 준다. AWS 콘솔에서 직접 지우는 것은 막지 못한다.
⚠️ 지금 데이터 볼륨은 20GB 인데 `data_volume_gb` 기본값은 50 이다. 그대로 `apply` 하면 볼륨을 50GB 로 **늘린다**(EBS 는 줄일 수 없다). 늘릴 뜻이 없으면 `-var data_volume_gb=20` 을 준다(2026-12-11 재기동 때 그렇게 했다 — plan 11 추가·3 변경·0 삭제).
⚠️ 다시 올리면 고정 IP 가 바뀐다 → SSM `SITE_DOMAIN`·`CORS_ALLOWED_ORIGINS` 를 `terraform output sslip_domain` 으로 갱신한 뒤 배포한다(위 «공개 주소·TLS»). GitHub 변수 `DEPLOY_INSTANCE_ID` 는 예비값이라 옛 ID 로 남아도 배포는 태그로 찾는다.
다시 올리면 호스트가 새로 만들어져 로컬 `state.env` 가 없지만, `deploy.sh` 가 배포 버킷의 사본(`state/state.env`)을 읽으므로
태그를 비워 두고 Run workflow 해도 된다. 인증서도 사본(`caddy/`)에서 가져와 다시 받지 않는다. 둘 다 배포가 성공할 때마다 올린다.

## 백업

배포할 때마다 `deploy.sh` 가 `scripts/backup/` 의 스크립트와 systemd timer 를 설치한다. 매일 03:10 KST(18:10 UTC)에
`mysqldump --single-transaction` 덤프를 떠서 호스트 `/var/backups/shadowfit` 에 14개 보관하고, **백업 버킷**(`terraform output backup_bucket`)에도 올린다.
호스트 역할은 버킷에 **쓰기만** 되고 읽기·삭제는 안 된다. 복구는 사람이 자기 AWS 자격으로 내려받아 한다.

함께 도는 것(2026-12-23 구현, `docs/21-backup-and-restore.md`):
피드 사진·기준 영상 반출(5분, `shadowfit-files-backup`) · 최신 덤프 복원 확인(매주, `shadowfit-restore-verify`) · 새 마이그레이션이 있는 배포 직전의 덤프(`deploy.sh`).
알람 `files-backup-missing`·`restore-verify-stale` 은 `terraform apply` 를 해야 생긴다. **배포를 먼저, apply 를 나중에** — 반대로 하면 지표가 없어 `files-backup-missing` 이 바로 울린다.

데이터 볼륨은 AWS 가 매일 스냅숏을 뜬다(DLM, 최근 7개, 2026-12-24 구현·아직 apply 안 함). 호스트와 무관해 배포는 필요 없다. apply 직후에는 스냅숏이 아직 없어 `snapshot-missing` 알람이 한 번 울리고, 첫 스냅숏(다음 날 새벽) 뒤에 풀린다.
`terraform destroy` 로 정책을 지워도 이미 만든 스냅숏은 남는다. 필요 없으면 손으로 지운다.

새 피드 사진은 `terraform apply` 로 사진 버킷이 생긴 뒤의 배포부터 S3 에 저장된다(2026-12-24 구현, 아직 apply 안 함). 이 사진은 위 5분 반출에 들어가지 않고, 버킷 버전 관리가 지운 뒤 7일까지 지킨다.

- 확인: SSM 세션에서 `systemctl list-timers shadowfit-backup.timer`, `journalctl -u shadowfit-backup`
- 수동 실행: `sudo systemctl start shadowfit-backup.service`
- ⚠️ **S3 전송 경로는 아직 실제로 돌려 보지 못했다.** 스크립트 머리말도 같은 말을 한다. 첫 배포 직후 수동 실행해서 버킷에 파일이 생기는지 본다.
- ⚠️ 이것은 **논리 백업**이다: RPO = 하루, PITR 아님, 큰 DB 에서는 복구가 느리다(물리 백업의 약 7배, `docs/decisions/backup-restore-rto-rpo.md`).

### 복구 훈련 (한 번은 해 볼 것)

덤프가 있다는 것과 되살려진다는 것은 다르다. 첫 배포 후 아래를 실제로 하고 **걸린 시간과 확인한 행 수**를 `docs/decisions/` 에 적는다.

1. 수동 백업 실행 → S3 에 파일이 생겼는지 확인
2. 호스트에서 확인 모드: `/opt/shadowfit/backup/mysql-restore.sh <덤프>` (임시 DB 에 부어 테이블·행 수를 보여 주고 지운다)
3. 선택: 새 호스트를 `terraform apply` 로 띄우고 S3 덤프로 복구해 걸린 시간 측정(RTO)

## 알람 (outbox FAILED)

재시도를 소진해 `FAILED` 가 된 outbox 행(탈퇴 후 개인정보 삭제·AI 통보 등)을 사람이 알아야 한다. 흐름:

```
호스트 timer(1분) → CloudWatch ShadowFit/OutboxFailedNew → 알람 → SNS → Lambda → Slack/Discord 웹훅
```

- 호스트의 `shadowfit-outbox-metric.timer` 가 백엔드의 `shadowfit_outbox_failed` 게이지를 읽어 두 지표를 올린다
  (`infra/host/alarm/publish-outbox-failed.sh`). `OutboxFailed` 는 누적, `OutboxFailedNew` 는 **새로 늘어난 수**다.
- 알람은 **증가분**에 건다. FAILED 행은 90일 보관이라 누적값은 오래 0 이 안 되고, 그러면 두 번째 실패는 알림이 없다.
- 알람이 둘이다: `*-outbox-failed-new`(새 실패 발생) · `*-outbox-metric-missing`(지표가 15분째 안 옴 = 위 알람이 눈먼 상태).
- 비용: 사용자 지정 지표 2개 + 알람 2개 + Lambda 로 월 1달러 안팎(Lambda·SNS 는 이 호출량에서 무료 구간).

**웹훅 URL 은 사람이 넣는다**(Terraform 은 시크릿을 만들지 않는다). 경로가 `/shadowfit/prod/` 가 아닌 점에 주의 — 그 아래는
`deploy.sh` 가 전부 앱 환경변수로 읽어 들이므로 URL 이 백엔드 컨테이너로 샌다.

```powershell
aws ssm put-parameter --type SecureString --name /shadowfit/alerts/webhook-url --value "<Slack 또는 Discord 웹훅 URL>"
```

**첫 적용 후 반드시 한 번 시험한다** — 알람이 «울리는 것»을 본 적이 없으면 울린다고 말할 수 없다:

```powershell
aws cloudwatch set-alarm-state --alarm-name shadowfit-prod-outbox-failed-new --state-value ALARM --state-reason "알람 시험"
```

웹훅 채널에 🔴 메시지가 오면 끝이다. 웹훅 URL 이 새면(그 안의 토큰으로 누구나 채널에 쓸 수 있다) Discord 에서 웹후크를 지우고 새로 만든 뒤
같은 명령에 `--overwrite` 를 붙여 바꾼다. 안 오면 `aws logs tail /aws/lambda/shadowfit-prod-alert-forwarder` 로 본다
(웹훅 URL 미등록이면 `ParameterNotFound`).

- ✅ **2026-12-05 실제 AWS 에서 울렸다.** `set-alarm-state` → SNS → Lambda(오류 없음, 3.1초) → Discord 채널에 🔴 메시지 도착을 확인했다.
- 🔧 그 전에 지표 발행이 1분 실행의 약 17% 에서 조용히 실패하던 결함을 찾아 고쳤다 — 지표 응답(약 68KB)이 파이프 버퍼(64KiB)를
  넘으면 `awk` 의 조기 `exit` 가 SIGPIPE 를 일으켰다. 교체 후 연속 성공. 회귀 시험: `bash infra/host/alarm/test-publish-outbox-failed.sh`.
  이 결함이 15분 넘게 이어졌다면 `*-outbox-metric-missing` 이 거짓으로 울렸을 것이다.
- ⚠️ 한 분 안에 «정리로 N건 삭제 + 새 실패 N건» 이 겹치면 증가분이 0 으로 보인다. 정리는 1시간마다 돌고 겹치려면 삭제와 새 실패가 같은 분에 일어나야 해서 드물며, `OutboxFailed` 에는 남는다.
- 위 시험의 `set-alarm-state` 는 상태만 잠시 바꾼다. 다음 평가 때 실제 값으로 되돌아간다.

## 알람 (서비스·호스트)

`infra/terraform/alarm_host.tf`. 알림은 outbox 알람과 같은 Lambda → 같은 웹훅으로 간다. 다운·디스크·백업·인스턴스 알람은 **복구(🟢)도 알린다.**
🔴 메시지에는 [대응 문서](../docs/alarm-runbook.md)의 해당 절로 가는 링크가 붙는다. 알람을 더하면 그 문서에도 절을 더한다(Lambda 시험이 확인한다).

| 알람 | 무엇을 보나 | 울리는 조건 |
|---|---|---|
| `*-api-down` · `*-ai-down` (us-east-1) | Route 53 헬스 체커가 밖에서 `https://api.`·`ai.<도메인>/health` | 30초 × 3 실패 → 비정상, 그게 2분 |
| `*-instance-status-check` | EC2 `StatusCheckFailed` | 3분 연속 |
| `*-disk-root` · `*-disk-data` | 호스트 타이머(5분)가 올리는 `ShadowFit/DiskUsedPercent` | 85% 초과 10분 |
| `*-os-patch-stale` | 호스트 타이머(5분)가 올리는 `ShadowFit/OsPatchedAgeDays` — 매주 일 05:30 KST `shadowfit-os-patch` 가 끝나면 0 | 15일 이상 |
| `*-backup-missing` | `shadowfit-backup.service` 성공 시 `ExecStartPost` 가 올리는 `BackupSucceeded` | 26시간째 성공 없음 |
| `*-container-restarts` · `*-container-oom` | 같은 호스트 타이머가 올리는 `ShadowFit/ContainerRestarts`(컨테이너별 RestartCount 증가분)·`OomKills`(커널 기록의 «out of memory: Killed process» 줄) | 5분 안에 1번이라도 |
| `*-cpu-credit-borrowing` (t 계열만) | EC2 `CPUSurplusCreditBalance` — 기본 허용치를 넘어 크레딧을 빌려 쓰는 중 | 1시간 연속 |
| `*-cpu-credit-charged` (t 계열만) | EC2 `CPUSurplusCreditsCharged` — 추가 요금이 실제로 붙음 | 1시간 합계 > 0 |
| `*-cpu-high` | EC2 `CPUUtilization` | 90% 초과 15분 |
| `*-db-long-transaction` | MySQL 에서 가장 오래 열린 트랜잭션의 나이(호스트 타이머, 5분) | 10분 이상 |
| `*-db-connections-high` | MySQL 접속 수 ÷ `max_connections` | 50% 이상 |
| `*-db-lock-timeout` | 행 잠금을 50초 기다리다 실패한 횟수(ERROR 1205) | 5분에 1번 이상 |
| `*-moderation-pending` · `*-moderation-overdue` | 검토 대기 신고(outbox 지표와 같은 스크립트, 1분) | 새 건이 생김 · 12시간 넘게 대기 |
| `*-inquiry-pending` · `*-inquiry-overdue` | 답변을 기다리는 1:1 문의(같은 스크립트, 1분) | 새 문의가 옴 · 24시간 넘게 대기 |
| `*-reference-unfinished` · `*-orphan-files` | 기준 영상 처리 실패·멈춤 · 행 없는 사진·영상 파일 | 새로 늘어남 |
| `*-judgement-drift` | 최근 7일의 스쿼트 판정이 그 앞 28일과 크게 달라진 신호 수(하루 1회 계산, 같은 스크립트가 1분마다 올림) | 새로 늘어남 |
| `*-http-5xx` | 백엔드가 돌려준 5xx 수 | 5분에 5건 이상 |
| `*-ai-slow-requests` | AI 가 답하는 데 1초 넘게 걸린 좌표 요청 수. 앱이 AI 로 바로 보내는 요청이라 앞단(edge) 로그에서 센다(같은 스크립트, 1분) | 1분에 5건 이상 2분 연속 |
| `*-ai-rate-limited` | 앞단(edge)이 주소별 요청 제한으로 돌려보낸(429) 수(같은 스크립트, 1분) | 1분에 10건 이상 2분 연속 |
| `*-slow-response` | 1분에 5번 이상 불린 주소 중 평균 응답이 가장 긴 것(같은 스크립트, 1분) | 1초 초과 2분 연속 |
| `*-ai-circuit-open` | 열렸거나 시험 중인 AI 서킷 수(같은 스크립트, 1분) | 1개 이상 2분 연속 |

- **CloudWatch 알람이 없는 정기 작업**은 실패하면 유닛의 `OnFailure=` 가 같은 토픽으로 바로 알린다(`infra/host/alarm/notify-job-failed.sh`, 표는 [배포 가이드](../docs/19-deployment.md) §5-2).
- **헬스 체크 알람이 us-east-1 에 있는 이유**: Route 53 헬스 체크 지표는 거기에만 생긴다. 그래서 같은 이름의 SNS 토픽을 us-east-1 에도 두고 서울의 Lambda 가 구독한다.
- **도메인**: `site_domain` 변수(비우면 고정 IP 의 sslip.io). 도메인을 사면 SSM `SITE_DOMAIN` 과 함께 바꾼다.
- **백업은 실패가 아니라 «성공 없음» 을 본다** — 실패·타이머 꺼짐·호스트 사망이 한 신호로 잡힌다.
- **디스크 알람은 무데이터를 판단하지 않는다**(`missing`). 처음엔 «위반» 으로 셌다가 알람 생성 직후 17% 에서 거짓으로 울렸다(2026-12-05). 지표 끊김은 다른 알람이 맡는다.
- 알람을 처음 만들면 상태가 «데이터 부족 → OK» 로 바뀌며 🟢 가 한 번씩 온다. 정상이다.
- **재시작·OOM 알람(2026-12-17)**: `mem_limit` 을 넘은 컨테이너는 몇 초 만에 다시 떠서 헬스 체크로는 안 보이고, 진행 중이던 세션만 끊긴다. ai-server 는 워커 하나만 죽고 컨테이너는 살아 있을 수 있어 커널 기록도 센다. 배포는 컨테이너를 새로 만들 뿐 RestartCount 를 늘리지 않아 배포로는 안 울린다. 어느 컨테이너인지는 `journalctl -u shadowfit-host-metric` 에 남는다.
- **메모리 지표(2026-12-24, 알람 없음)**: 같은 타이머가 `ShadowFit/MemAvailableMiB`·`SwapUsedMiB` 를 올린다. OOM 알람은 죽은 뒤에 울리므로 그 전의 추세를 본다. 운영에서 평소 값을 본 뒤 알람 기준과 MySQL `mem_limit`(지금 없음)을 정한다.
- **CPU 크레딧 알람(2026-12-17)**: 운영을 t3.medium(unlimited)으로 내리면서 더했다(`loadtest/results/pose-frames-capacity-burstable-2026-12-17` 결론). 부팅·배포로 빌리는 건 15분 안팎이라(재기동 실측) «빌려 씀» 은 1시간 연속일 때만 울린다. c7i 같은 고정 성능 타입이면 만들지 않는다.
- 비용: 헬스 체크 2개(HTTPS)·알람 10개·지표 5개로 월 몇 달러(2026-12-24 에 알람 8개·지표 12개가 더해졌다 — 무료 한도(각 10개)를 넘은 만큼 알람 개당 약 $0.1, 지표 개당 약 $0.3).

**2026-12-05 실제 시험**
- `*-ai-down`: `docker stop shadowfit-ai-nginx`(지금은 `shadowfit-edge` 에 합쳐졌다) → 약 4분 뒤 ALARM(🔴), 다시 시작 → 약 5분 뒤 OK(🟢). 두 번 다 Lambda 오류 없이 전달.
- 백업: `systemctl start shadowfit-backup.service` → 덤프·S3 전송 성공 → `BackupSucceeded=1` 도착.
- 디스크: `/=17%`, `/mnt/shadowfit=2%` 도착, 두 알람 OK.

## 한눈에 보기·알람 경로 감시

`infra/terraform/visibility.tf`(2026-12-23, **아직 apply 하지 않았다**).

- **대시보드** `shadowfit-prod-overview`: CPU·디스크·재시작/OOM·ERROR 로그·outbox·느린 쿼리·백업·알람 Lambda 오류. 호스트가 이미 올리는 지표만 모았다.
- **`*-log-errors`**: 컨테이너 로그의 ERROR 줄이 5분에 `log_error_threshold`(기본 10)를 넘으면. 기본값은 잰 것이 아니다 — 1~2주 보고 다시 정한다.
- **`*-alert-forwarder-errors`**: 알람을 Discord 로 보내는 Lambda 가 실패하면 **이메일**로. `alert_fallback_email` 을 `terraform.tfvars` 에 적어야 생기고, AWS 가 보내는 구독 확인 메일을 눌러야 온다.
- **로그 형식**: 백엔드·ai-server 는 한 줄 JSON 이다. Logs Insights 에서 `filter level = "ERROR"`, `filter cid = "…"` 처럼 필드로 찾는다.
- **저장 쿼리** 3개: 최근 ERROR · cid 로 요청 따라가기 · 컨테이너별 로그 양 (CloudWatch → Logs Insights → 저장된 쿼리).

## 자동 복구·예산·로그

`infra/terraform/ops.tf`.

| 무엇 | 동작 |
|---|---|
| `*-auto-recover` | EC2 **시스템** 점검(`StatusCheckFailed_System`) 2분 실패 → 인스턴스를 다른 하드웨어로 **자동 복구**. ID·EIP·EBS 그대로, 부팅 후 컨테이너는 restart 정책으로 다시 뜬다 |
| `*-auto-reboot` | EC2 **인스턴스** 점검(`StatusCheckFailed_Instance`) 5분 실패 → **자동 재부팅**(OS 멈춤·메모리 고갈) |
| `*-monthly` 예산 | 월 `monthly_budget_usd`(기본 $220, 2026-12-11 에 $100 에서 올림 — c7i.xlarge 월 약 $160 기준, 실제 80% = $176) 의 실제 80% · 예측 100% 초과 → 같은 알림 채널. 알림 토픽 정책에 `budgets.amazonaws.com` 발행 허용을 넣었다 |
| 컨테이너 로그 | 운영 컨테이너 6개 전부 awslogs(non-blocking) → `/shadowfit-prod/containers`, 스트림 = 컨테이너 이름, 14일 보관. `docker logs` 도 그대로 된다 |

- 둘 다 알림(🔴/🟢)이 같이 온다. 자동 조치가 일어났다는 걸 사람이 알아야 한다.
- 로그 보기: 콘솔 CloudWatch → 로그 그룹, 또는 `aws logs tail /shadowfit-prod/containers --log-stream-names shadowfit-backend --follow`.
- 예산 알림은 CloudWatch 알람 형식이 아니라 `ℹ️` 로 시작하는 원문 그대로 온다(Lambda 의 일반 메시지 경로).

**2026-12-06 확인**: 적용 후 수동 배포 → 컨테이너 6개 로그 드라이버 `awslogs`, 스트림 6개에 기동 로그 도착, `docker logs` 정상, 외부 api·ai·admin 200.
토픽 정책 교체 뒤 `*-disk-root` 를 `set-alarm-state` 로 시험 발행 → Lambda 오류 없이 전달. **자동 복구·재부팅과 예산 알림 자체는 실제로 일으켜 보지 않았다**(복구·재부팅 액션은 시험 발행만으로도 실행된다).

## 규칙 시험

깨지면 크게 잘못되는 규칙 10개를 PR 에서 확인한다(`infra-validate.yml`). AWS 계정은 필요 없다.

```bash
cd infra/terraform
terraform init -backend=false
terraform test            # tests/rules.tftest.hcl — 가짜 공급자로 plan
python test_rules.py -v   # terraform test 가 못 보는 것 — .tf 파일을 읽는다
```

| # | 규칙 | 보는 곳 |
|---|---|---|
| 1 | 데이터 디스크에 삭제 방지(`prevent_destroy`) | test_rules.py |
| 2 | 루트·데이터 디스크 암호화 | terraform test |
| 3 | 들어오는 포트는 80·443 뿐 | test_rules.py |
| 4 | 서버 메타데이터는 IMDSv2 만 | terraform test |
| 5 | 모든 S3 버킷 공개 차단 | test_rules.py |
| 6 | 백업 사본은 37일 안에 지워진다(계정 삭제 안내문) | terraform test |
| 7 | 데이터 디스크 매일 스냅숏, 7개 | terraform test |
| 8 | 서버는 백업 버킷에 쓰기만 | 둘 다 |
| 9 | GitHub 역할은 main 브랜치만 | 둘 다 |
| 10 | AI 메모리 한도 식 | terraform test |

기성 보안 검사 도구(checkov)의 규칙 18개도 같은 잡에서 돈다. 목록과 고른 기준은 `terraform/.checkov.yaml`.

```bash
pip install checkov==3.4.20
cd infra/terraform && checkov -d . --config-file .checkov.yaml   # «Parsing errors» 가 나오면 그 파일은 검사되지 않은 것이다
```

규칙을 일부러 바꾸는 PR 은 시험도 같이 고친다. 이 시험은 **코드**를 본다 — 콘솔에서 손으로 바꾼 것은
어긋남 확인(`terraform-drift.yml`)이 본다.

## 아직 없는 것 (숨기지 않는다)

- **진짜 도메인.** TLS 는 앞단 + sslip.io 로 붙었지만 도메인 구매(문서 39 D-1)는 사람이 할 일이다. 앱 스토어 빌드는 그 뒤에 주소를 굳힌다.
- **앞단 rate limit.** 로그인 경로 IP 한도는 백엔드(`AuthRateLimitFilter`)에 있다. 앞단에는 AI 주소에만 걸려 있다(`nginx-ai/default.conf`).
- **PITR·물리 백업(XtraBackup).** 위 논리 백업만 붙어 있다(복구 훈련은 2026-12-05 에 했다 — docs/21). binlog 보존과 물리 백업은 데이터가 커질 때.
- **지표 수집·대시보드.** `obs` 프로파일(Prometheus·Grafana)을 이 호스트에 올리는 일. 알람은 위 표들이 전부다 — pending 적체 같은 앱 지표 알람은 아직 없다.
- **HA.** 단일 노드다. DB 리플리카·수동 승격 훈련은 이 위에 얹는다.
