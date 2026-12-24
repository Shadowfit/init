# 자동화·데이터 파이프라인 보강 후보 — 아직 사람이 하는 일과, 조용히 깨질 수 있는 곳

작성일: 2026-12-09
상태: 🟡 **후보와 추천 순서까지. 항목별 채택은 사용자 confirm 뒤.** 단, §2-1(운영에서 피드 사진이 재배포 때 사라짐)은 후보가 아니라 결함이라 바로 고칠 대상으로 적는다.
기준: `origin/main` `cae8df0`(#1010, 2026-12-07). 코드·설정·문서를 읽어 확인했고, **운영 호스트나 AWS 콘솔을 직접 보지는 않았다.**
연관: [`../tasks/38-product-readiness-improvements.md`](../tasks/38-product-readiness-improvements.md) ·
[`./architecture-improvement-candidates.md`](./architecture-improvement-candidates.md) ·
[`./binlog-shipper-ops.md`](./binlog-shipper-ops.md) ·
[`./e2e-regression-detector-seam.md`](./e2e-regression-detector-seam.md) ·
[`./report-generation-llm.md`](./report-generation-llm.md)

---

## 0. 이 문서가 묻는 것

배포·백업·알람이 12-05 부터 실제 AWS 에서 돌기 시작했다. 그 뒤로 남은 질문은 «무엇을 새로 만들까» 가 아니라 **«지금 사람이 손으로 하고 있거나, 사람이 안 보면 조용히 깨지는 곳이 어디인가»** 다. 운영·인프라·모니터링·배포·로그·의존성(§1), Spring(§2), FastAPI(§3), 데이터 흐름·DB(§4), 프론트·관리자 웹(§5), QA(§6) 순서로 보고, AI(LLM)에 맡길 만한 일은 §7 에 따로 둔다. 자세 분석 모델 자체는 다루지 않는다.

표기: 🔴 지금 깨져 있거나 곧 깨짐 · 🟢 추천 · 🔶 조건부 · ⚪ 지금은 안 함

---

## 1. 운영 — 아직 사람 손으로 하는 것

| 상태 | 항목 | 지금 | 자동화 안 | 근거 |
|---|---|---|---|---|
| 🔴🟢 | Terraform 과 실제 AWS 의 어긋남 | `infra-validate.yml` 은 자격 없이 `fmt`·`validate` 만 한다. `plan`·`apply` 는 사람이 로컬에서 돌린다. 12-07 #990 뒤 배포가 S3 `PutObject` AccessDenied 로 실패하는데, `iam.tf` 에는 권한이 있어 실제 IAM 과 어긋난 것으로 보인다 | **매일 `terraform plan -detailed-exitcode` 를 돌려 차이가 있으면 Discord 로 알린다.** 읽기 전용 OIDC 역할을 하나 더 둔다. `apply` 자동화는 그 다음 일이다 | `.github/workflows/infra-validate.yml:5` |
| 🟢 | 백업이 실제로 복구되는지 | 백업은 매일 돈다(`shadowfit-backup.timer`, 매일 18:10). 그런데 **S3 전송 경로를 실제로 돌려 본 기록이 문서에 없고**, 복구 훈련(RTO 6분 16초)은 12-05 에 한 번 손으로 했다 | 매주 S3 최신 덤프를 받아 임시 MySQL 컨테이너에 복원하고, 주요 테이블 행 수·Flyway 최신 버전을 확인한다. Actions 에서 돌릴 수 있다. 실패하면 기존 알람 경로로 | `infra/README.md:150`, [`../21-backup-and-restore.md`](../21-backup-and-restore.md) |
| 🟢 | 자동 롤백이 실제로 되는지 | `deploy.sh` 가 헬스·스모크 실패 시 직전 태그로 되돌리게 되어 있지만, 실제로 발동한 기록이 없다 | 일부러 깨진 태그로 배포해 롤백을 확인하는 `workflow_dispatch` 워크플로. 정기 실행까지는 필요 없다 | tasks/38 C1 |
| 🔶 | 한 번 하면 끝나는 사람 작업 | 옛 `AI_PUBLIC_TOKEN` 을 SSM·EAS 에서 지우기, secret scanning 켜기, 예산 알람 $100 → 실제 비용(c7i.xlarge 약 $163)에 맞추기 | 자동화보다 한 번 처리할 일. 예산은 `ops.tf` 의 `monthly_budget_usd` 한 줄 | tasks/38 B4·12-07 점검 |
| 🔶 | 문서와 실제 상태 | [`../19-deployment.md`](../19-deployment.md) 는 아직 «이미지 빌드·푸시까지만 자동, 배포는 수동» 이라고 적혀 있다(9행·135행). 실제로는 `deploy.yml` 이 자동 배포한다 | 문서 고침. 상태표 갱신 자동화는 §7-4 | `docs/19-deployment.md:9` |
| ⚪ | staging | 없음(C5) | 서버비가 두 배라 자동화가 아니라 비용 결정이다. 이 문서에서는 다루지 않는다 | |

> **Terraform 어긋남 — 2026-12-11 적용(보기만, apply 는 사람).** `.github/workflows/terraform-drift.yml` 이 매일 09:00 KST 에 `terraform plan -lock=false -detailed-exitcode` 를 돌리고, 다르면 알람과 같은 SNS 토픽 → Discord 로 알린다(고칠 때까지 매일). «Terraform 밖에서 바뀐 것»(`resource_drift`)과 «apply 하면 바뀔 것»(`resource_changes`)을 나눠 보이고, 뒤만 있으면 «머지된 코드가 apply 안 됐을 가능성» 이라고 적는다 — 이번 배포 중단의 모양이다. **저장소가 공개라** plan 원문은 어디에도 남기지 않고 `.github/scripts/drift_summary.py` 가 리소스 주소와 동작만 뽑는다(시험이 값이 새지 않는지 본다, 7건). 역할은 `infra/terraform/drift.tf` 의 `<name>-github-drift`: main 브랜치만, AWS 관리형 `ReadOnlyAccess` 에서 **내용을 읽는 API 는 Deny** — 상태 파일 외 S3 객체(DB 백업 덤프·배포 번들), 로그 내용, 계정 SSM 파라미터(비밀번호·토큰·웹훅 주소. Terraform 이 만든 피드 사진 버킷 이름만 예외, 2026-12-24), SSM 명령 출력 등. 쓰기 권한은 알람 토픽 `sns:Publish` 하나. `terraform validate`·actionlint 통과(로컬 Docker). **사람이 할 것:** `terraform apply` → 저장소 변수 `AWS_DRIFT_ROLE_ARN` = `terraform output github_drift_role_arn`(없으면 워크플로가 건너뛴다). 로컬 `terraform.tfvars` 가 기본값과 다르면 그 내용을 시크릿 `TERRAFORM_TFVARS` 에 — 안 넣으면 그 차이가 매일 «apply 하면 바뀔 것» 으로 나온다.

> **주간 복구 확인 — 2026-12-23 구현(운영 배포 전).** 위 표의 안과 달리 Actions 가 아니라 **호스트**에서 돈다: 저장소가 공개라 개인정보가 든 덤프를 러너로 가져가지 않는다(drift 역할이 덤프 읽기를 막은 것과 같은 이유).
> `scripts/backup/verify-latest-dump.sh` 가 매주 일요일 04:30 KST 최신 덤프를 네트워크 없는 일회용 MySQL 에 붓고 Flyway 버전·테이블 목록·회원 수를 운영과 대조한다. 8일째 성공이 없으면 알람 `restore-verify-stale`.
> **한계:** 붓는 것은 S3 에 올린 파일의 호스트 사본이다 — S3 에서 내려받는 경로는 사람이 하는 복구 훈련만 본다.

### 1-A. 인프라(Terraform·호스트) — 위 표에 없는 것

위 표는 «사람이 하던 일» 이고, 아래는 **설정 자체가 없어서 아무도 안 하고 있는 일**이다. `infra/terraform/*.tf`·`infra/host/`·`docker-compose.prod.yml` 을 읽어 확인했다.

| 상태 | 항목 | 지금 | 자동화 안 |
|---|---|---|---|
| 🟢 | 1-1. OS 보안 패치 | `user_data.sh.tftpl` 은 처음에 `dnf install -y docker jq` 만 한다. `ec2.tf` 가 `ignore_changes = [ami, user_data]` 라 **처음 만든 날의 AMI 그대로 계속 돈다.** Amazon Linux 2023 은 저장소 버전이 고정이라 가만히 두면 보안 업데이트를 안 받는다 | SSM Patch Manager 유지보수 시간 또는 주 1회 systemd 타이머(`dnf upgrade --releasever=latest`) + 결과를 기존 알람 경로로. 서버가 한 대라 재부팅 중 몇 분 멈추니 사용자가 적은 새벽에 |
| 🟢 | 1-2. 데이터 EBS 스냅샷 | Terraform 에 DLM(스냅샷 수명 주기) 리소스가 없다. 백업은 하루 한 번 mysqldump 뿐(§4-2) | DLM 으로 데이터 볼륨 일일 스냅샷 + 보존 기간. 복구 때 덤프를 다시 넣지 않고 볼륨을 바로 붙일 수 있고, 피드 사진 폴더를 데이터 EBS 에 두면(§2-1) 파일도 함께 보관된다. RDS 를 안 쓰는 전제(비용)에서 가장 싼 보강이다 |
| 🟢 | 1-3. 인프라 변경을 PR 에서 plan, 머지 뒤 apply | 위 표의 «매일 plan» 은 어긋남을 **발견**하는 단계다. apply 는 여전히 사람이 로컬에서 한다 | `infra/terraform/**` 를 바꾼 PR 에 plan 결과를 댓글로, 머지 뒤 GitHub Environments 승인을 거쳐 apply. 이번 IAM 어긋남이 다시 생기지 않게 하는 근본 대책. 지금 배포 실패를 먼저 해결한 뒤에 |
| 🔶 | 1-4. 비밀 값 교체 절차 | `deploy.sh` 가 SSM `/shadowfit/prod/` 아래 값을 읽는다. JWT 서명 키·DB 비밀번호·`INTERNAL_API_TOKEN` 을 **바꾸는 절차가 없다.** 옛 `AI_PUBLIC_TOKEN` 삭제도 사람 할 일로 남아 있다(B4) | 교체용 `workflow_dispatch`: 새 값 생성 → SSM 저장 → 재배포 → 스모크. JWT 키는 바꾸는 순간 전원 로그아웃이라 옛 키·새 키를 잠깐 같이 받는 기간이 필요하다([`token-lifecycle.md`](./token-lifecycle.md)) |
| 🔶 | 1-5. 서버 전체 복구 훈련을 버튼 하나로 | 12-05 복구 훈련(RTO 6분 16초)은 손으로 했고, 그때 나온 수작업 4건은 #988 로 고쳤다 | 새 인스턴스 → 최신 덤프(또는 1-2 스냅샷) 복원 → 배포 → 스모크를 한 워크플로로 묶어 분기마다 실행해 RTO 를 같은 방법으로 잰다. 위 표의 «주간 복구 확인» 은 DB 만, 이것은 서버 전체 |
| 🔶 | 1-6. Caddy 인증서 저장 위치 | `caddy_data` 가 이름 붙은 도커 볼륨이라 **루트 디스크**에 있다. 서버를 새로 만들 때마다 인증서를 다시 발급한다 | 데이터 EBS 로 옮긴다. Let's Encrypt 는 같은 인증서 재발급을 주당 5번으로 제한해 복구 훈련을 반복하면 걸릴 수 있다. sslip.io 주소에서 이 제한이 실제로 어떻게 걸리는지는 확인하지 않았다 |
| ⚪ | GHCR 이미지 정리 | sha 태그 이미지가 계속 쌓인다. 호스트는 `docker image prune -f` 로 매달린 이미지만 지운다 | 공개 패키지라 비용이 없어 급하지 않다. 롤백용으로 최근 N개만 남기는 정리는 나중에 |

### 1-B. 모니터링 — «서버가 살아 있나» 말고 «서비스가 잘 도나»

지금 CloudWatch 알람은 8개다 — outbox 실패·지표 끊김(`alarm.tf`), 공개 `api`·`ai` 다운(Route53 헬스체크)·인스턴스 상태·디스크·백업 없음(`alarm_host.tf`), EC2 자동 복구·재부팅(`ops.tf`). 모두 SNS → Lambda(`alert_forwarder.py`) → Discord 로 온다. **서버가 살아 있는지는 잘 보지만, 서비스가 잘 도는지는 거의 안 본다.**

| 상태 | 항목 | 지금 | 자동화 안 |
|---|---|---|---|
| 🟢 | 1-7. 알람 경로 자체 감시 | 모든 알람이 Lambda 하나를 거친다. **Lambda 가 실패하거나 Discord 웹훅이 바뀌면 모든 알람이 조용히 사라진다.** Lambda 오류 알람이 없다 | Lambda `Errors` 알람을 **다른 경로**(SNS 이메일 구독)로 받는다. 한 달에 한 번 시험 알람(`aws cloudwatch set-alarm-state`)을 쏴서 Discord 까지 오는지 확인하는 예약 작업. 이것이 깨지면 나머지가 전부 의미 없어서 1순위 |
| 🟢 | 1-8. 컨테이너 재시작·OOM 감지 | backend·ai-server 에 `mem_limit` 이 있고 `restart: unless-stopped` 다. 메모리를 넘으면 OOM 으로 죽고 바로 다시 떠서, 헬스체크가 잠깐 실패했다 돌아오면 알람이 안 울릴 수 있다 | `publish-host-metrics.sh` 에서 `docker inspect` 로 컨테이너별 `RestartCount`·`OOMKilled` 를 올리고 늘어나면 알람. ai-server 내부 워커 재기동(`entrypoint.sh`)도 같이 센다 |
| 🟢 | 1-9. 핵심 앱 지표를 CloudWatch 로 | Prometheus 설정(`monitoring/prometheus.yml`: backend 9090·ai-server 8000/8001·mysqld-exporter)과 Grafana 대시보드 3개가 있지만 **운영 compose 에는 Prometheus 가 없다** — 운영 지표는 버려진다 | 서버 한 대라 Prometheus·Grafana 를 같이 띄우면 메모리가 아깝다. **호스트 스크립트가 로컬에서 `/actuator/prometheus`·`/metrics` 를 긁어 숫자 5~6개만** CloudWatch 로 올린다(AI 활성 세션, 프레임 처리 시간, Hikari 대기, `@Async` 넘침 등). §2-3(SQL 로 세는 것)과 같은 스크립트·같은 경로 |
| 🔶 | 1-10. 응답 시간·5xx | 앞단 Caddy 에 접속 기록이 꺼져 있어 요청 수·응답 시간·실패 수가 남지 않는다 | Caddy JSON 로그를 켜면 이미 연결된 awslogs 로 CloudWatch 에 가고, 로그 지표 필터로 5xx 수·응답 시간을 뽑아 알람을 건다. **WebSocket `?token=` 을 로그에서 가리는 설정을 반드시 같이**(공격 지점 문서 §5, PR #1013) |
| 🔶 | 1-11. CPU·메모리 | EC2 `CPUUtilization` 은 무료로 있는데 알람이 없다. 메모리는 안 올린다(호스트 스크립트는 디스크만) | CPU 가 오래 높으면 알람 — AI 서버의 한계(서버당 89~105 세션, [`ai-load-budget.md`](./ai-load-budget.md))는 결국 CPU 라 용량 신호다. 메모리는 `publish-host-metrics.sh` 에 몇 줄 |
| 🔶 | 1-12. 한 장 대시보드와 대응 문서 | 알람은 오는데 «지금 상태 전체» 를 볼 화면이 없다 | Terraform 으로 CloudWatch 대시보드 한 장(위 지표 모음). 알람마다 설명에 대응 문서 링크를 넣고 Lambda 가 Discord 메시지에 붙인다 |

앱 에러 추적(Sentry)은 코드가 있지만 DSN 이 없어 꺼져 있다(A8) — 계정을 만드는 사람의 결정이 필요해 이 표에서 뺐다.

> **1-7·1-12 — 2026-12-23 코드만(apply 전).** `infra/terraform/visibility.tf`: 알람 전달 Lambda 의 `Errors` 를 **Lambda 를 거치지 않는 이메일**로 알리고(`alert_fallback_email` 을 줘야 생긴다), 대시보드 한 장을 만든다. 같은 파일에 §1-20 ERROR 급증 알람(임계 10줄/5분은 잰 값이 아니다)과 §1-23 저장 쿼리 3개. **사람이 할 것:** `terraform apply`, 구독 확인 메일 누르기. 월 1회 시험 알람은 아직 없다.
>
> **1-12 대응 문서 — 2026-12-24 코드만(apply 전).** [`docs/alarm-runbook.md`](../alarm-runbook.md) 에 알람마다 절을 두고, 알람 전달 Lambda 가 🔴 메시지에 그 절의 링크를 붙인다. 링크를 알람 설명(.tf)이 아니라 Lambda 에서 만드는 이유: 알람마다 설명을 고치지 않아도 되고, 절이 빠진 알람은 Lambda 시험이 PR 에서 잡는다. 절차는 실제 장애에 써 보지 않았다.
>
> **1-2 — 2026-12-24 코드만(apply 전).** `storage.tf` 의 DLM 정책이 데이터 볼륨을 매일 03:40 KST(시작은 한 시간 안)에 뜨고 최근 7개를 남긴다. 30시간 동안 성공이 없으면 알린다(`snapshot-missing`). 새 피드 사진은 S3 버킷에 있어 여기 안 담긴다. 되살리는 순서는 [`../21-backup-and-restore.md`](../21-backup-and-restore.md) «디스크 스냅숏으로 복구» — 훈련은 안 해 봤다.

> **이미지 취약점 — 2026-12-23 적용.** CD 의 Trivy 는 새로 올릴 때만 돌아서, `image-scan-weekly.yml` 이 올라가 있는 세 이미지를 매주 다시 검사하고 CRITICAL 이 있으면 이슈로 남긴다.
>
> **1-15 — 2026-12-23 적용.** `rollback-compat.yml`: 새 마이그레이션이 든 PR 에서 main 의 코드·시험은 그대로 두고 마이그레이션 폴더만 PR 것으로 바꿔 실 MySQL 시험(`MySqlContainerSupport` 상속 18개 클래스)을 돌린다. 열을 지우거나 이름을 바꾸면 Hibernate `validate` 에서 걸린다. 일부러 하는 것이면 마이그레이션에 `-- rollback-check: ok <이유>`.

> **1-7·1-10·1-11 — 2026-12-24 코드만(apply 전).** 1-7: 월요일마다 오는 두 보고(§4-6 쿼리, §5-7-2 운영 요약)가 알람과 같은 길(SNS → Lambda → Discord)로 오므로 월 1회 시험 알람을 따로 두지 않는다 — **월요일에 글이 안 오면 길이 끊긴 것이다.** 1-10: Caddy 접속 기록 대신 백엔드가 이미 세는 요청 수·5xx 를 `Http5xx`·`HttpRequests` 로 올리고 5분에 5건이면 알린다. 접속 기록을 켜지 않으므로 `?token=` 이 남을 일도 없다(응답 시간은 아직 안 본다). 1-11: CPU 90%·15분 알람.

### 1-C. 배포 — 스키마·서비스 순서·알림

지금 흐름: 이미지 CD 성공 → `deploy.yml`(workflow_run, 동시 실행 그룹 `deploy-prod` 하나) → S3 번들 → SSM 으로 `deploy.sh` → 헬스·스모크 → 실패하면 직전 태그로 롤백. 기본은 갖춰져 있고, 빈 곳은 **스키마, 서비스 간 순서, 알림**이다.

| 상태 | 항목 | 지금 | 자동화 안 |
|---|---|---|---|
| 🟢 | 1-13. 배포 결과 알림 | 결과는 Actions 실행 요약(`GITHUB_STEP_SUMMARY`)에만 남는다. **12-07 부터 배포가 IAM 문제로 실패했는데 이를 알리는 알람이 없었다** | 성공·실패·롤백을 기존 Discord 웹훅으로. «이전 태그 → 새 태그, 포함된 PR 목록» 을 붙인다. 작고 바로 효과가 있다 |
| 🟢 | 1-14. 마이그레이션 전 자동 백업 | 배포 직전 백업이 없다. 일일 백업(18:10)뿐이라 낮에 마이그레이션이 잘못 돌면 **최대 하루치를 잃는다** | 이번 번들에 새 `db/migration/V*.sql` 이 있을 때만 `deploy.sh` 가 백업 스크립트를 먼저 돌린다. 스크립트는 이미 호스트에 설치돼 있다(`install_backup`) |
| 🟢 | 1-15. 스키마 변경 호환성 검사 | `deploy.sh` 는 롤백 때 **이미지만 되돌리고 Flyway 마이그레이션은 되돌리지 않는다**. 그래서 «확장 → 이전 → 수축» 으로 나눠 내라는 규칙이 주석(`deploy.sh` 19~21행)·`infra/README.md` 에 있지만 **사람이 지키는 약속**이다 | `db/migration/` 이 바뀐 PR 에서 **새 스키마 위에 main 의 이전 백엔드 이미지를 띄워** 기동(`ddl-auto: validate`)과 기본 요청이 되는지 Testcontainers 로 본다. 롤백해도 안 깨지는지를 배포 전에 안다 |
| 🔶 | 1-16. 같은 커밋은 함께 배포 | backend·ai-server 이미지는 각자 경로 필터로 빌드되고 **끝나는 대로 따로 배포된다**(`deploy.sh` 15~17행 주석). proto 를 바꾼 PR 처럼 둘이 함께 바뀌어야 할 때, 그 사이 몇 분 동안 새 backend 와 옛 ai-server 가 섞여 돈다 | 같은 SHA 의 CD 가 모두 끝날 때까지 기다렸다가 한 번에 배포한다. 최소한 `proto/` 가 바뀐 커밋은 묶어 배포한다 |
| 🔶 | 1-17. 배포 중 중단 시간 측정 | compose 가 컨테이너를 새로 만드는 동안 backend 는 멈춘다(healthcheck `start_period` 90초, Flyway 포함). 실제로 몇 초 멈추는지 잰 기록이 없다 | 배포마다 밖에서 1초 간격으로 확인해 중단 시간을 실행 요약에 남긴다. 길면 그때 Caddy 뒤 blue-green(새 컨테이너를 먼저 띄우고 앞단만 전환)을 검토한다 — 서버 한 대라 메모리가 두 벌 필요해 측정이 먼저다 |
| 🔶 | 1-18. 릴리스 기록 | sha 태그뿐이라 «운영에 지금 무엇이 언제부터 떠 있나» 를 보려면 Actions 기록을 뒤져야 한다 | 배포 성공 때 `prod-YYYYMMDD-N` 태그와 GitHub Release(포함 PR 목록)를 자동으로. 앱 버전(EAS)과 서버 버전을 맞춰 보는 데도 쓴다 |

배포 직후 실제 사용 흐름 확인은 §6-1, 앱 배포(EAS) 자동화는 §5-2 에 있다.

> **1-13 — 2026-12-11 적용(웹훅 새로 안 씀).** `deploy.yml` 에 `notify` job: 배포가 끝나면(성공·실패·취소) 또는 앞단 이미지 빌드가 실패해 배포가 안 됐으면, `.github/scripts/deploy_notify.py` 가 글을 만들고 **알람과 같은 SNS 토픽**으로 보낸다 → `alert_forwarder` Lambda → Discord. 배포 역할은 이미 OIDC 로 AWS 를 쓰므로 새 비밀값이 없고, `iam.tf` 에 그 토픽 하나에만 `sns:Publish` 를 더했다. 글: 결과(🟢 성공 · 🟠 롤백됨 · 🔴 롤백도 실패/실패 · 이미지 빌드 실패), 바뀐 이미지 태그, **직전 성공 배포 뒤 main 에 들어온 PR**(최대 10개), 실행 주소. 롤백 여부는 SSM 으로 받은 `deploy.sh` 출력의 «롤백 완료»·«롤백도 실패» 로 가른다. Lambda 는 `{"kind","text"}` 메시지를 그대로 보내도록 고쳤다(그 밖의 JSON 은 원문 그대로 — 전에는 «❔ [?] (이름 없음)» 으로 내용이 사라졌다). 시험: `test_deploy_notify.py` 11건 + Lambda 12건 — 둘 다 원래 CI 에서 안 돌았는데 `infra-validate.yml` 에 «알림 스크립트 시험» job 으로 넣었다. **한계:** AWS 역할 자체가 깨지면(OIDC·권한) SNS 로도 못 보낸다 — 그때는 notify job 실패가 마지막 신호다. **사람이 할 것:** `terraform apply`(권한 한 줄·출력 하나). 저장소 변수 `ALERT_TOPIC_ARN` 은 선택(없으면 `<DEPLOY_INSTANCE_NAME>-alerts` 이름 규칙).

> **1-14 — 2026-12-23 구현(운영 배포 전).** `deploy.sh` 가 컨테이너를 바꾸기 전에 `scripts/backup/pre-migration-backup.sh` 를 부른다. 번들의 파일 목록이 아니라 **배포할 이미지의 app.jar** 와 `flyway_schema_history` 를 비교해, 적용 안 된 마이그레이션이 있을 때만 덤프를 뜬다.
> 목록을 못 읽으면 뜬다. 덤프가 실패하면 아무것도 바꾸지 않고 배포를 멈춘다.

> **1-16·1-17·1-18 — 2026-12-24 구현(운영 배포 전).** 1-16: `deploy_pair.py` 가 같은 커밋의 backend·ai-server 이미지가 둘 다 끝날 때까지(최대 40분) 기다렸다 한 번에 배포한다. 1-17: `deploy.sh` 가 컨테이너를 바꾸는 동안 1초마다 쳐서 못 쓴 시간을 재고, 실행 요약·Discord·릴리스에 남긴다(호스트 안에서 재므로 앞단 재기동은 빠진다). 1-18: 이미지가 바뀐 배포가 성공하면 `prod-YYYYMMDD-N` 릴리스를 만든다.
> **같이 고친 결함:** `deploy.yml` 의 동시 실행 그룹은 대기를 하나만 둔다 — 한 커밋이 이미지 셋을 다 바꾸면 가운데 배포가 취소돼 옛 이미지가 남을 수 있었다. `queue: max` 로 전부 줄을 세운다.

### 1-D. 로그 — 형식·보관·개인정보·알람

기본은 갖춰져 있다. 모든 컨테이너 로그가 CloudWatch(`/shadowfit-prod/containers`, 스트림 = 컨테이너 이름)로 가고(`docker-compose.prod.yml` `x-logging`), Spring 과 ai-server 가 **같은 상관 ID(`cid`)** 를 찍어 한 요청을 서비스 너머까지 따라갈 수 있다(`global/observability/`, `ai-server/app/main.py`). 빈 곳은 **형식, 보관, 개인정보, 알람**이다.

| 상태 | 항목 | 지금 | 자동화 안 |
|---|---|---|---|
| 🟢 | 1-19. 로그를 JSON 으로 | Spring 은 패턴 텍스트(`logback-spring.xml`), ai-server 는 `logging.basicConfig` 텍스트다. 그래서 로그 지표 필터(공격 지점 문서 §8-2, §1-10)나 Logs Insights 검색이 **문구가 조금만 바뀌어도 깨진다** | Spring Boot 3.5 의 구조화 로그(`logging.structured.format.console`)를 운영 프로파일에서 켠다. ai-server 는 JSON 포매터 하나. `cid` 는 필드로. **다른 로그 자동화의 기반이라 먼저** |
| 🟢 | 1-20. ERROR 급증 알람 | ERROR 가 갑자기 늘어도 알람이 없다 | JSON 전환 뒤 `level=ERROR` 개수에 지표 필터·알람 하나. 따로 알람이 없는 새로운 종류의 장애도 일단 잡는 가장 넓은 그물이다 |
| 🟢 | 1-21. 로그 속 개인정보·토큰 자동 검사 | 예전에 로그에 토큰이 찍힌 일이 있다(`.gitleaks.toml` 의 «#411 과 같은 문제»). 다시 생겨도 잡는 장치가 없다 | CI 통합 테스트에서 출력 로그를 모아 **이메일·JWT·nonce 패턴이 있으면 실패**. 운영은 CloudWatch Logs 데이터 보호 정책으로 이메일·토큰 패턴을 가린다. 관리자 이메일(`AdminModerationService`·`AdminOutboxService` 의 `by: {}`)은 감사 목적이라 예외로 두거나 관리자 ID 로 바꾼다 |
| 🔶 | 1-22. 관리자 행동 기록 보관과 정기 점검 | 관리자 조치(검수 숨김·삭제, outbox 재전송)는 **일반 로그 줄로만** 남고 보관은 14일이다(`ops.tf`, «장애 조사 창으로 잡은 임의값»). 개인정보 안전성 확보조치 기준은 개인정보처리시스템 **접속기록을 1년 이상(민감정보를 다루면 2년) 보관하고 정기 점검**하게 한다. 건강 정보(`HEALTH_INFO`)를 다루니 해당될 가능성이 크다 | 지표 필터·구독으로 관리자 조치 줄만 골라 **장기 보관 그룹 또는 S3(수명 주기 규칙)** 로 보내고, 월 1회 요약을 자동으로 만든다. G3 «관리자 감사 로그» 와 같은 갈래. **정확한 의무 범위는 처리방침 법률 검토(A1)에서 확인** |
| 🔶 | 1-23. 자주 쓰는 조사 쿼리 저장 | 장애 때 Logs Insights 쿼리를 그때그때 짠다 | «`cid` 로 한 요청 따라가기», «최근 1시간 ERROR 상위», «특정 세션 흐름» 을 Terraform(`aws_cloudwatch_query_definition`)으로 저장하고 §1-12 대응 문서에서 링크 |
| ⚪ | 1-24. 로그 유실 | 로그 드라이버가 `non-blocking`·버퍼 4MB 라 CloudWatch 가 막히면 **로그를 조용히 버린다**(compose 주석). 앱을 멈추지 않으려는 맞는 선택이다 | 장애 순간의 로그가 빠질 수 있다는 것만 대응 문서에 적어 둔다. 지금 규모에서는 측정까지만 |

> **1-19·1-21 — 2026-12-23 구현(운영 배포 전).** 백엔드는 `prod` 프로파일에서만 Spring Boot 의 구조화 로그(logstash 형식, `logback-spring.xml`), ai-server 는 `LOG_FORMAT=json`(`docker-compose.prod.yml`)일 때 같은 필드 이름의 한 줄 JSON 을 낸다(`app/observability/json_logging.py`, uvicorn 로그 포함). 개발·시험은 글자 형식 그대로다. MySQL·nginx·`entrypoint.sh` 의 줄은 JSON 이 아니다.
> §1-20 알람은 글자 필터와 JSON 필터가 같은 지표에 더하므로 배포와 `terraform apply` 의 순서가 상관없다.
> 개인정보 검사는 `.github/scripts/log_pii_check.py` 가 백엔드 시험이 찍은 로그에서 이메일·JWT 를 찾으면 실패시킨다. 관리자 조치 로그 3곳에서 이메일을 뺐다 — 누가 했는지는 로그의 `actor`(member_id)로 남고, 검수·재전송은 DB 에도 남는다. **한계:** 시험이 지나간 백엔드 로그만 본다. nonce 와 ai-server 로그는 안 보고, CloudWatch 데이터 보호 정책도 걸지 않았다.

### 1-E. 의존성 — 보안 경고·업데이트 PR·잠금

Dependabot 설정(`.github/dependabot.yml`, 7개 생태계)은 꼼꼼한데 **결과를 아무도 처리하지 않는다.** 2026-12-09 기준 **열린 보안 경고 29개**(치명 4·높음 14·보통 10·낮음 1, 가장 오래된 것 2026-09-01)와 **열린 Dependabot PR 13개**(전부 12-07~08)가 있다.

**확인한 것 — Spring 치명 경고 2개는 우리 코드에 해당하지 않는다(2026-12-09).** 백엔드 Spring Framework 6.2.x(Boot 3.5.16)에 치명 경고 2개가 있고, 둘 다 6.2 라인에는 패치 버전이 없다(경고의 first patched version 이 비어 있음).
- CVE-2026-47890(GHSA-j9f9-w8pj-32f8) — advisory 원문의 조건은 **«SSE 를 view fragment 와 함께 쓸 때»** 다. 우리는 `SseEmitter` 를 쓰지만(`CoachingStreamController`·`TrainerConnectionRegistry`) 보내는 것은 문자열과 DTO(JSON)뿐이고, `ModelAndView`·`FragmentsRendering`·템플릿 엔진(Thymeleaf 등)·WebFlux 가 코드와 `build.gradle` 어디에도 없다. **해당 없음.**
- CVE-2026-47884 — `XsltView` 를 안 쓴다. 보통 등급 CVE-2026-59281(`EscapedErrors`, JSP 폼 태그 경로)도 안 쓴다. **해당 없음.**

그래도 6.2 라인은 앞으로 나올 취약점도 패치가 없을 가능성이 크다 — Boot 4(Spring 7) 이전 시기는 [`major-version-upgrade-policy.md`](./major-version-upgrade-policy.md) 에서 사용자가 정한다. 위 세 경고는 사유를 적어 닫을 수 있다(§1-25 의 «사유 적고 닫기» 첫 사례). 앱 쪽 치명 2개(`cross-spawn`·`shell-quote`, `frontend/package-lock.json`)는 빌드 도구 경로일 가능성이 커 보이지만 **확인 전**이다.

| 상태 | 항목 | 지금 | 자동화 안 |
|---|---|---|---|
| 🟢 | 1-25. 보안 경고 분류·알림 | 29개가 한 덩어리라 무엇이 진짜인지 안 보인다 | 매주 열린 경고 요약(등급·패키지·열린 일수)을 Discord 로. **운영 의존성에 새 치명·높음이 생기면 즉시 알림.** 안 쓰는 기능 때문인 경고(예: XsltView)는 **사유를 적고 닫는 절차** — 진짜 위험이 숫자에 묻히지 않게 |
| 🟢 | 1-26. 업데이트 PR 처리 | PR 13개가 쌓여 있다. 큰 버전 무시 규칙이 많은데도 큰 버전이 들어왔다 — ShedLock 6→7, TypeScript 5→7, Vite 6→8, Sentry RN 7→8, Node 22→**25**(LTS 아님). 설정 주석에도 «update-types 규칙만으로는 안 막혔다» 가 있다 | **patch·minor 묶음 PR 은 CI 통과 시 자동 머지**(레포 설정이라 사용자가 켠다). 큰 버전 PR 에는 자동 라벨과 정책 문서 링크 댓글. Node 는 **짝수 LTS 만** 받도록 `dependency-name` + `versions` 로 막는다 |
| 🟢 | 1-27. ai-server 잠금 파일 | `requirements.txt` 에 `grpcio>=1.85.4` 같은 범위가 있고 **잠금 파일이 없다.** 같은 커밋이어도 빌드 시점에 따라 버전이 달라질 수 있다. Gradle·npm 은 잠금이 있다 | `pip-compile`(또는 `uv`)로 **해시 포함 잠금 파일**을 만들고 Dockerfile 이 그것으로 설치, Dependabot 이 갱신 |
| 🔶 | 1-28. 지원 종료(EOL) 추적 | 오늘 본 것만 MySQL 8.0(2026-04 종료, §4-5), Spring 6.2 라인(패치 없음)이 이미 지났다. 끝난 뒤에야 안다 | 매달 endoflife.date 등으로 우리가 쓰는 런타임·프레임워크(Java·Spring Boot·Python·Node·MySQL·Expo SDK·nginx·Caddy)의 종료일을 확인해 **6개월 안에 끝나는 것이 있으면 이슈** |

---

> **1-25 — 2026-12-24 구현(병합 뒤 첫 실행 전).** `security-alerts.yml` 이 매일 09:10 KST 에 새로 생긴 치명·높음을, 월요일에는 열린 경고 전체 요약을 Discord 로 보낸다(배포 알림과 같은 길이라 운영 서버가 꺼져 있어도 간다). 저장소가 공개라 **이슈·실행 요약·로그에는 목록을 남기지 않고 개수만 찍는다.** 안 쓰는 기능의 경고를 이유를 적고 닫는 것은 사람이 한다.

> **1-27 — 2026-12-11 적용.** `ai-server/requirements.in`(사람이 고치는 원본, 기존 내용 그대로) → `requirements.txt`(pip-compile 7.7.0, **정확한 버전 + sha256 해시**, 59개). 테스트용도 `requirements-dev.in` → `.txt`(운영 고정본을 `-c` 제약으로). 푸는 곳은 `ai-server/scripts/lock_requirements.sh` — 운영 이미지와 같은 `python:3.12-slim`(linux/amd64) 컨테이너 안이다(Windows 에서 풀면 `uvloop` 같은 리눅스 전용 의존성이 빠진다). Dockerfile·CI 는 `--require-hashes` 로 설치한다. `ai-server-test.yml` 에 «잠금 파일이 .in 과 맞는가» 단계 — `--upgrade` 없이 다시 풀어 diff 가 있으면 실패(.in 만 고치고 안 푼 PR 을 잡는다, 로컬에서 .in 을 바꾸면 diff 가 생기는 것 확인). Dependabot `pip` 는 pip-compile 머리말을 알아보고 .in 범위 안에서 .txt 를 다시 푼다. 확인: 같은 컨테이너에서 해시 강제 설치 후 pytest 450 통과·1 건너뜀. 처음 고정한 버전은 «오늘 새로 구우면 들어갈 버전» 이다(예: grpcio 1.86.0) — mediapipe 0.10.21·numpy 1.26.4·protobuf 4.25.9 묶음은 그대로.

## 2. Spring

스케줄 작업은 이미 많다 — outbox 발행(1초)·주간 리포트 발행(5초)·세션 타임아웃(1분)·outbox 보존 정리(1시간)·pose_data 파티션(매일 04:00)·고아 행 관측(매일 04:30)·트레이너 스트림 하트비트. 상태를 바꾸는 것에는 ShedLock 도 붙어 있다(#967). 그래서 «스케줄러가 없다» 는 문제는 아니고, 아래는 **빠진 것과 결과를 아무도 안 보는 것**이다.

### 2-1. 🔴 운영에서 피드 사진이 재배포 때 사라진다

> **2026-12-09 고침 — 운영 배포 전.** 운영 compose 에 `FEED_PHOTO_DIR=/data/feed-photos` 와 호스트 폴더 볼륨(`FEED_PHOTO_HOST_DIR`, 필수)을 넣었다.
> 호스트 폴더는 데이터 EBS 의 `/mnt/shadowfit/feed-photos` — 새 호스트는 `user_data`, **이미 떠 있는 호스트는 `deploy.sh`** 가 `.env` 에 채우고 폴더를 만든다.
> 이 고침을 싣는 첫 배포가 옛 컨테이너를 지우기 전에, 호스트 폴더가 비어 있으면 옛 컨테이너 안의 사진(`/app/data/feed-photos`)을 `docker cp` 로 꺼내 둔다.
> `check_prod_compose.py` 에 8번 «백엔드가 파일을 쓰는 경로는 모두 볼륨 안» 을 더했다 — 고치기 전 compose 로 돌리면 실패하는 것을 확인했다.
> 남은 것: 이 폴더의 백업(§4-2)·EBS 스냅샷(§1-2)은 아직 없다. 운영 호스트에서 실제로 사진이 사라졌는지는 여전히 확인하지 않았다.

`FeedPhotoStorage` 는 사진을 로컬 디렉터리에 쓴다(`feed-photo.dir: ${FEED_PHOTO_DIR:./data/feed-photos}`, `application.yml:205-207`). 개발 compose 는 `FEED_PHOTO_DIR: /data/feed-photos` 와 bind mount 를 준다(`docker-compose.yml:182·185`). **운영 compose 의 `shadowfit-backend` 에는 둘 다 없다** — 볼륨은 기준 영상(`/data/reference-videos`) 하나뿐이다(`docker-compose.prod.yml` 156~157행 근처). 그러면 사진은 컨테이너 안 `/app/data/feed-photos` 에 쌓이고, 새 이미지로 컨테이너를 다시 만들 때 함께 지워진다. 자동 배포가 켜진 뒤로는 main 에 머지할 때마다 일어난다. DB 의 피드 글은 남아 있으니 사진만 깨진 글이 된다.

**할 일**: 운영 compose 에 `FEED_PHOTO_DIR` 과 호스트 폴더 마운트를 넣는다(기준 영상과 같은 방식). 호스트 폴더는 데이터 EBS 쪽에 둔다. `prod-compose-check.yml` 에 «백엔드가 파일을 쓰는 경로는 모두 볼륨이어야 한다» 검사를 더하면 같은 실수가 다시 나지 않는다. ⚠️ 운영 호스트에서 실제로 사진이 사라졌는지는 확인하지 않았다 — 코드와 설정으로 본 결론이다.

### 2-2. 🟢 파일 저장소의 고아 파일 청소

사진 삭제는 전부 `deleteQuietly` 다(`GroupShareService.java:79·82`, `AdminInsightService.java:158·239`). 실패해도 로그만 남고 넘어가니, DB 에는 없는데 디스크에는 남은 파일이 생긴다. 반대로 DB 트랜잭션이 롤백돼도 파일은 이미 지워졌을 수 있다. `PoseDataOrphanMonitor` 와 같은 모양으로 **매일 디스크의 파일 이름과 DB 의 참조를 비교해 세는 작업**을 먼저 두고, 수가 쌓이면 지우는 쪽으로 올린다. 탈퇴 회원 사진이 남으면 «지체 없이 파기» 와 어긋나므로 기준 영상 폴더도 같이 본다.

> **2026-12-24 적용(세기만).** `OrphanFileMonitor` 가 매일 04:50 에 피드 사진·기준 영상 폴더를 DB 와 비교해 «행 없는 파일»(24시간 지난 것만)과 «파일 없는 행» 을 센다. 행 없는 파일이 늘면 알린다(`OrphanFilesNew`). 지우지는 않는다.

### 2-3. 🟢 숫자를 세는 작업의 결과를 알람으로

`PoseDataOrphanMonitor` 는 고아 행을 **세기만** 하고 게이지로 낸다. 그런데 운영에서 Prometheus 는 기본으로 꺼져 있고(`obs` 프로파일), 알람은 호스트 스크립트 → CloudWatch 경로(`infra/host/alarm/publish-*.sh`)로만 온다. 즉 **지금 이 게이지는 아무도 안 본다.** 같은 처지인 것이 `@Async` 큐 넘침 횟수(#965), 주간 리포트의 `TEMPLATE_FALLBACK` 비율, outbox `PENDING` 의 가장 오래된 나이다. `publish-outbox-failed.sh` 처럼 SQL 몇 줄로 셀 수 있는 것은 같은 스크립트에 지표를 더하면 된다 — 새 도구가 필요 없다. tasks/38 C4 의 «앱 지표 알람» 과 같은 갈래다.

### 2-4. 🔶 기간 정지 해제

문서 40 R4 는 7일·30일 정지를 정했지만 정지·해제는 아직 구현 전이다(`ModerationActionType` 주석). 구현할 때 **만료된 정지를 푸는 일을 스케줄러로 할지, 로그인·요청 때 만료 시각을 비교할지**를 같이 정해야 한다. 비교 방식이면 스케줄러가 필요 없고 잠금도 필요 없어서 그쪽을 추천한다.

> **2026-12-24 적용.** 비교 방식으로 만들었다(`Member.isSuspendedAt`). 스케줄러는 없다.

### 2-5. ⚪ 주간 리포트 미리 만들기

월요일 새벽에 지난주 리포트를 미리 만드는 안(a-2)은 2026-09-14 에 «조회할 때 만든다»(a-1)로 이미 정했다([`report-generation-llm.md`](./report-generation-llm.md) §14-2). 다시 볼 조건은 하나 — **푸시가 실제로 가게 되어 «주간 리포트 나왔어요» 알림을 보낼 때.** 그때는 알림을 누르자마자 LLM 문장이 보여야 하니 a-2 가 맞다. 그 전에는 그대로 둔다.

### 2-6. 🟢 캐시 — `@CacheEvict` 누락을 테스트로 잡기

Redis 는 미뤘다(ADR-0008). 캐시는 Caffeine 3개(`exercises`·`exerciseReferences`·`feedbackTemplates`, `expireAfterWrite=1h,maximumSize=500,recordStats`)뿐이고, CI 캐시(gradle·npm·pip·docker)는 이미 걸려 있다. 그래서 캐시 쪽 자동화는 작다.

핵심은 하나다. 종목 정보를 바꾸는 관리자 메서드는 `@CacheEvict` 를 **사람이 기억해서 붙여야 한다** — `AdminExerciseService` 에만 6곳이고, 주석에 «여기서는 선택이 아니다», `application.yml` 주석에 «`@CacheEvict` 깜빡해도 자동 복구되는 안전판(1시간)» 이라고 적혀 있다. 빠뜨리면 **최대 1시간 동안 옛 값(분석 지원 여부·임계값)으로 세션이 시작된다.** 관리자 쓰기 API 마다 «쓰고 나서 캐시 경로(`findByIdCached`)로 읽으면 새 값이 보이는가» 를 확인하는 통합 테스트를 하나 두면, 새 쓰기 메서드를 더할 때 누락이 바로 잡힌다.

> **2-6 — 2026-12-11 적용.** `backend/src/test/java/com/shadowfit/global/cache/CacheEvictCoverageTest.java`. **구조(리플렉션, 컨텍스트 없음):** `com.shadowfit` 의 모든 `@Cacheable`·`@CacheEvict`(·`@Caching`)가 등록된 캐시 이름을 쓰는지, 키의 `#이름` 이 실제 파라미터인지(틀리면 키가 null 이라 쓰기 자체가 500 으로 깨진다), 캐시된 엔티티를 쓰는 서비스(`AdminExerciseService`·`PoseDataService`·`ReferenceExtractionStatusService`)의 public 쓰기 메서드마다 `exercises` 를 비우거나 `NO_EVICT_NEEDED` 에 이유가 적혀 있는지. **동작(@SpringBootTest, 테스트 트랜잭션 없음):** 8개 쓰기 메서드마다 두 캐시를 채운 뒤 부르고 그 항목이 비는지. 일부러 깨 봤다 — `updateAnalysisSupport` 의 `@CacheEvict` 를 지우면 구조·동작 둘 다, 키를 `#id` 로 바꾸면 둘 다 실패. **덤으로 찾은 것:** 캐시 프록시가 트랜잭션 프록시 바깥이라 비우기가 커밋 뒤에 일어나는데(안쪽이면 커밋 전 비우기 → 다른 요청이 옛 값을 다시 캐시), 이건 둘 다 기본 순서 값이라 **등록 순서로 우연히** 그랬다. `@EnableCaching(order = LOWEST_PRECEDENCE - 1)` 로 명시하고 테스트가 순서를 지킨다(뒤집으면 실패 확인). 남는 한계: 바깥 트랜잭션 안에서 이 메서드들을 부르면 그 커밋 전에 비워진다 — 지금 그런 호출부는 없다.

### 2-7. 🔶 피드 사진 캐시 기간과 삭제·신고

> **2026-12-23 일부 적용.** `Cache-Control` 에 `private` 을 붙여 공용 캐시에는 남지 않는다. **만료는 30일 그대로**라 이미 받은 기기에는 최대 30일 남는다. 사진의 메타데이터(촬영 위치 등)는 저장할 때 지운다(`ImageMetadataStripper`).

`FeedPhotoController` 가 사진에 `Cache-Control: max-age=30일` 을 붙인다(`private` 없음). 관리자가 신고된 사진을 지우거나 회원이 탈퇴해도 **이미 본 사람의 앱에는 최대 30일 남을 수 있고**, 나중에 CDN 을 붙이면 공용 캐시에도 남는다. `private` 과 더 짧은 만료로 바꾸고, 공격 지점 문서(PR #1013) §8-5 «외부 노출 회귀 검사» 에 이 헤더 확인을 넣는다. §5-7 신고 검수 화면을 만들 때 같이 고친다.

캐시 적중률은 `recordStats` 로 지표가 나오지만 운영에 Prometheus 가 없어 아무도 안 본다 — §1-9 핵심 지표에 하나 넣으면 된다. 서버가 두 대가 되면 Caffeine 의 `@CacheEvict` 는 요청을 받은 서버 것만 지우므로, 그때 무효화 신호를 모든 서버에 보내는 방법을 같이 정한다(ADR-0008 재검토 조건). 지금은 한 대라 할 일이 없다.

### 2-8. 🔴🟢 API 계약 — `openapi.json` 을 레포에 두고 어긋남을 CI 로 막기

`docs/07-api-design.md` 는 손으로 쓴 문서다. 마지막 수정 2026-11-24, 절 37개인데 실제 엔드포인트(컨트롤러 `@*Mapping`)는 **104개**다. 첫 절부터 다르다 — 문서는 `POST /auth/register`·`/auth/login`, 실제는 `/member/signup`·`/member/login`(`MemberController`). 운영에서는 springdoc 이 꺼져 있어 **정확한 계약 문서가 어디에도 없다.**

**할 일.** CI 에서 springdoc 으로 `openapi.json` 을 만들어 레포에 커밋하고, 재생성 뒤 `git diff --exit-code` 로 어긋남을 막는다 — gRPC `proto/` 검사(#726)와 같은 방식이다. 이 파일이 §5-1(앱 타입 생성)·5-7-4(관리자 웹 타입 생성)의 입력이 된다. `07-api-design.md` 는 설계 의도·예시만 남기고 경로·필드 목록은 이 파일로 넘긴다.

### 2-9. 🟢 깨지는 API 변경을 PR 에서 경고

> **2026-12-09 적용.** `.github/workflows/api-breaking-change.yml` — PR 의 `api/openapi.json` 을 base 브랜치 것과 oasdiff(공식 릴리스 바이너리, 버전 고정·체크섬 확인)로 비교해, 깨지는 변경이 있으면 PR 댓글·단계 요약·경고로 알린다. **막지는 않는다**(의도한 변경일 수 있다). 다음 커밋에서 해소되면 댓글을 «해소» 로 바꾼다. 응답 필드 삭제·경로 삭제를 일부러 넣어 ERR 로 잡히는 것을 확인했다.

2-8 의 파일이 생기면 `oasdiff` 같은 도구로 PR 마다 **필드 삭제·타입 변경·필수 파라미터 추가** 같은 하위 호환이 깨지는 변경을 찾아 댓글로 알린다. 앱은 스토어 심사·업데이트 지연 때문에 **옛 버전이 몇 주씩 남아**, 서버만 바꾸면 옛 앱이 깨진다. 지금은 버전 경로(`/v1`)도 `@Deprecated` 표시도 없어 이 검사가 사실상 유일한 장치다. §1-C 1-15(DB 롤백 호환성)의 API 판이다.

### 2-10. 🔶 에러 코드 enum 과 문서 대조

지금은 맞다 — `ErrorCode` 64개가 전부 [`../17-error-codes.md`](../17-error-codes.md) 에 있고, 문서에만 있는 10개는 결번(2026-09-23)으로 표시돼 있다. 다만 사람이 챙겨서 맞는 것이다. enum 과 문서 표를 비교하는 작은 테스트를 두면 새 코드를 더할 때 누락이 잡힌다. 앱이 응답의 `code` 로 분기하니 의미가 있다.

> **2026-12-23 적용.** `.github/scripts/error_code_docs_check.py` 를 `docs-check.yml` 이 모든 PR 에서 돌린다. 코드·이름·HTTP 상태를 비교하고 문구는 안 본다. 만들자마자 문서에 빠진 10개(U008·U009·BL001·RP001~004·M001·OB001·OB002)를 찾아 채웠다.

### 2-11. 🔶 계약 기반 시험

2-8 의 `openapi.json` 을 Schemathesis 같은 도구에 넣어 정의된 모든 엔드포인트에 이상한 입력을 자동으로 보내고 **500 이 나는 곳**을 찾는다. 2026-09-23 에 고친 «405·415·필수 파라미터 누락이 500» 과 같은 종류를 미리 잡는다. 2-8·2-9 다음.

> **2026-12-24 적용.** `.github/scripts/contract_fuzz.sh`(Schemathesis 4.36.5)를 `full-stack-daily.yml` 이 매일 돌린다. 데이터를 지우므로 로컬 주소에만 돈다. SSE 스트림, 로그아웃·재발급·탈퇴 경로는 뺐다.
> 처음 돌려 500 이 36건 나왔고 모두 고쳤다 — 공백 경로 변수, 파일이 없거나 깨진 multipart, 방화벽이 막은 파라미터 이름(→ 400), JSON 을 안 받는 `Accept`(→ 406, 오류 본문은 늘 JSON), int 를 넘는 쪽 번호(→ 빈 목록). 이어서 동의 목록 안의 `null` 도 찾아 고쳤다. 다시 돌려 21,219건 중 5xx 0건(4분, 99개 엔드포인트).
> **한계**: 없는 id 로 부르는 일이 많아 18개 엔드포인트는 대부분 404, 3개는 403 만 받았다 — 그 안쪽 로직은 거의 안 닿는다.

---

## 3. FastAPI(ai-server)

세션 정리(`session_reaper`)·죽은 워커 다시 띄우기(`entrypoint.sh`)는 이미 자동이다. CI(`ai-server-test.yml`)는 pytest, proto 재생성 diff 검사, 워커 감시 셸 테스트를 돌리고, CD 는 이미지에 Trivy 를 돌린다. 그런데 CI 는 **«기능이 맞는가» 만 보고, «느려졌는가»·«판정이 바뀌었는가»·«실제 컨테이너에서 도는가» 는 안 본다.** 지금까지 그 셋은 사람이 손으로 쟀다.

### 3-1. 🟢 정확도 결과 CSV 를 만드는 단계 자동화

`scripts/accuracy_report.py` 는 «사람 라벨 CSV» 와 «AI 결과 CSV» 를 비교한다. 그런데 **AI 결과 CSV 를 만드는 스크립트가 저장소에 없다** — 문서 머리말대로 «같은 영상을 실제 경로로 돌려 AI 출력을 기록» 하는 일이 사람 몫이다. 영상 폴더를 받아 분석기를 직접 돌려 결과 CSV 를 쓰는 스크립트를 하나 두면, 라벨이 있는 영상이 늘어날 때마다 숫자가 바로 나온다.

여기까지 되면 다음은 **분석 규칙을 바꾼 PR 에서 정확도가 떨어졌는지 CI 가 알려 주는 것**이다. 영상은 라이선스 때문에 커밋할 수 없으니([`e2e-regression-detector-seam.md`](./e2e-regression-detector-seam.md) §1), 영상 대신 **영상에서 뽑은 관절 좌표**를 고정 입력으로 쓴다 — 그 문서가 정한 방향(B, 검출기 뒤에서 갈아끼우기)과 같다. ADR-0014 대로 관절 인식이 폰으로 가면 서버 입력이 원래 관절 좌표라, 이 방식이 실제 경로와 더 가까워진다.

### 3-2. 🔶 기준 영상 처리 실패 알림

관리자가 올린 mp4 에서 기준 동작을 뽑는 일은 ai-server 가 하고, 결과는 Spring 이 `exercises.reference_extraction_status`(`EXTRACTING`·`READY`·`FAILED`)에 남긴다(`ReferenceExtractionStatusService`, `PoseDataService.saveReferencePoses`). 실패하면 관리자가 화면을 열어야만 알고, AI 가 콜백을 끝내 안 보내면 `EXTRACTING` 에 그대로 멈춘다. §2-3 과 같은 스크립트에 «`FAILED` 수» 와 «한 시간 넘게 `EXTRACTING` 인 수» 를 더하면 된다. 관리자 업로드가 드물어서 우선순위는 낮다.

> **2026-12-24 적용(apply 전).** `ReferenceExtractionMetrics` 가 `FAILED` 와 1시간 넘은 `EXTRACTING` 을 세고, 늘면 알린다(`ReferenceUnfinishedNew`).

### 3-3. 🟢 프레임 처리 시간 회귀 검사

프레임당 처리 시간(서버급 15~17.6ms, EC2 m6i.large 20~24ms)은 `loadtest/` 로 **사람이 AWS 에서 재서 얻은 값**이다([`ai-load-budget.md`](./ai-load-budget.md)). `app/core/` 를 바꾼 PR 에서 느려져도 지금은 알 수 없다. 고정 프레임 수십 장으로 탐지·분석을 N 번 돌려 ms 를 재는 작업을 CI 에 둔다. GitHub 러너는 값이 흔들리므로 절대값으로 판정하지 않고, **같은 작업 안에서 main 과 PR 을 번갈아 재서 비율로 비교**한다. 처음에는 30% 넘게 느려지면 경고만 내고, 흔들림 폭을 본 뒤 기준을 정한다. `app/core/**`·`requirements.txt` 가 바뀐 PR 에서만 돈다.

> **2026-12-24 적용(경고만).** `ai-frame-time.yml` 이 `ai-server/app` 을 바꾼 PR 에서 `ai-server/tests/frame_time.py` 로 main 과 PR 을 번갈아 재고, 1.3배를 넘으면 경고한다.
> 위 15~24ms 는 서버가 사진에서 관절을 찾던 때의 값이다. 그 경로는 #1127 로 없어져서, 지금은 `POST /pose/frames` 의 좌표 처리(각도·횟수·싱크로율, 한 장에 1ms 안팎)를 잰다.
> **안 재는 것**: 기준 영상 추출(MediaPipe), 라이브러리만 올린 PR(양쪽을 같은 라이브러리로 잰다), Spring 전송.

### 3-4. 🟢 실제 컨테이너 시험 — 워커 재기동과 요청 제한

워커 재기동(D5)은 가짜 uvicorn 시험 9건(`tests/entrypoint_supervise_test.sh`)으로만 확인했다. `loadtest/measure_ai_worker_kill_recovery.sh` 가 있지만 **실제 컨테이너로는 아직 안 돌렸다**(tasks/38 D5). CI 에서 compose 로 ai-server·ai-nginx 를 띄워 워커 하나를 죽이고, 정해진 시간 안에 healthcheck 가 다시 healthy 가 되는지 본다.

같은 작업에 **앞단 Caddy(`infra/edge`)까지 띄워 한 출발지에서 초당 20회를 넘겼을 때 429 가 나오는지**를 넣는다. 공격 지점 점검(PR #1013 §1)에서 찾은 «앞단 뒤에서 `limit_req` 가 사설 대역 면제로 꺼짐» 은 설정을 고친 뒤에도 앞단 구성을 바꾸면 다시 생길 수 있는 종류라, 시험으로 묶어 두는 것이 맞다.

> **2026-12-24 적용(앞단 Caddy 는 빼고).** `.github/scripts/full_stack_check.sh` 를 `full-stack-daily.yml` 이 매일 돌린다. 워커 하나를 SIGKILL 로 죽이고 60초 안에 새 워커가 뜨는지(컨테이너는 그대로), 공인 주소로 보이는 요청 300번에 429 가 나오고 사설 주소는 면제되는지, 그 뒤에도 사용 흐름이 도는지를 본다.
> 로컬 실제 컨테이너: 워커 복귀 6초(PC 가 바쁠 때는 27초), 공인 주소 300번 중 252번이 429. ai-nginx 에 `X-Forwarded-For` 를 직접 넣어 본 것이라 **`infra/edge` 를 바꿔 생기는 문제는 못 잡는다.**

### 3-5. 🔶 관절 좌표 고정 기대값 테스트

`mediapipe==0.10.21` 은 지금 코드가 쓰는 solutions API(`mp.solutions.pose`)가 남아 있는 **마지막 버전**이다. 올리려면 Tasks API(PoseLandmarker)로 옮겨야 한다(`requirements.txt` 주석, #606 계열). 온디바이스 A안(ADR-0014)도 폰에서 관절을 뽑으니 같은 질문이 생긴다 — **탐지기를 바꾸면 같은 사진에서 나오는 관절 좌표가 얼마나 달라지고, 판정이 얼마나 흔들리는가.** 고정 이미지 몇 장의 관절 좌표를 기대값으로 저장하고 허용 오차 안인지 보는 테스트를 두면, 그때 숫자로 비교할 수 있다. 이미지는 라이선스 문제가 없는 직접 촬영본이어야 한다. A안을 시작할 때 같이 한다.

### 3-6. 🔶 Trivy 를 막는 검사로 전환

이미지 취약점 검사는 지금 **결과만 남기고 배포를 막지 않는다**(`cd-ai-server.yml`, `--exit-code 0`). 워크플로 주석도 «분류가 끝나면 1 로 바꾼다» 고 적는다. 무시 목록(`.trivyignore`)의 항목마다 근거와 재검토 날짜를 달고, 날짜가 지나면 CI 가 다시 알리게 하면 막는 검사로 바꿔도 운영 부담이 작다. backend·admin-web 이미지도 같은 방식이다.

### 3-7. 🔶 정적 검사

개발 의존성이 pytest 하나뿐이다(`requirements-dev.txt`). 린트(ruff)·타입 검사(mypy)가 없다. 비동기 코드(gRPC·콜백 풀)가 많아서 `await` 빠뜨림, 안 쓰는 import, 잘못된 타입 같은 것을 ruff 만 넣어도 꽤 잡는다. 처음에는 경고만 내고 기존 위반을 정리한 뒤 실패로 올린다.

> **2026-12-23 적용(린트만, mypy 는 아직).** `ai-server-test.yml` 에 ruff — `E9,F,ASYNC,RUF006`. 위반 4건을 고쳐 0 에서 시작해 처음부터 막는 검사다.

> **2026-12-24 mypy 적용.** 설정은 `ai-server/mypy.ini`. `app` 전체에서 위반 56건을 정리해 0 에서 시작했고 처음부터 막는다. 실제 문제는 하나 — `app/core/reference_store.py` 는 없는 이름을 import 해서 부르면 바로 실패한다. 쓰는 곳이 없어 지웠다.

### 3-8. ⚪ 기준 데이터의 출처 기록

`reference_data/`·`analysis_data/`(`_filtered_v2`~`_v4` 등)는 손으로 생성해 커밋한다(`scripts/generate_reference_squat.py` 등). 원본 영상은 라이선스 때문에 커밋할 수 없어 재생성까지는 못 한다. 대신 생성 스크립트가 JSON 안에 **스크립트 커밋, 설정값, 생성 날짜**를 같이 쓰게 하면 «이 기준 데이터가 어떤 설정으로 만들어졌나» 를 나중에 추적할 수 있다.

---

## 4. 데이터 파이프라인·DB

흐름은 이렇다. 앱 → ai-server 가 rep 마다 판정 → gRPC 콜백으로 Spring 이 `pose_data`(월 파티션)·세션 결과 저장 → outbox 로 후속 처리(피드·푸시·삭제·주간 리포트) → 매일 mysqldump 를 S3 로. `pose_data` 는 개인정보라 이번 달 + 지난 1개월만 두고 파티션째 지운다.

### 4-1. 🔴🟢 파티션 스케줄러가 멈추면 지워야 할 데이터가 조용히 남는다

`PoseDataPartitionScheduler` 는 매일 2개월 앞 파티션을 `pfuture` 에서 떼어 만들고(`REORGANIZE PARTITION pfuture`, 100~107행), 보존 기간이 지난 월을 `DROP` 한다(83~91행). `pfuture` 는 `VALUES LESS THAN MAXVALUE` 라(`V1__baseline.sql:225`) 스케줄러가 두 달 넘게 멈춰도 **INSERT 는 실패하지 않고 `pfuture` 로 들어간다.** 그 행은 월 파티션이 아니라 DROP 대상이 되지 않으니, 보존 기간이 지나도 지워지지 않는다. 나중에 스케줄러가 살아나면 큰 `pfuture` 를 `REORGANIZE` 하느라 오래 잠근다.

**할 일**: §2-3 스크립트에 두 값을 더한다 — `pfuture` 의 행 수(정상이면 0), 가장 오래된 월 파티션이 보존 기준보다 오래됐는지. 둘 중 하나라도 어긋나면 알람. SQL 은 `information_schema.PARTITIONS` 조회 한 번이다.

> **2026-12-11 적용.** 셸 스크립트 대신 §4-8 의 `DataRuleMonitor`(매일 04:40 — 스케줄러 04:00 뒤)에 규칙 셋을 더했다: `pose_partition_future_rows`(`SELECT COUNT(*) FROM pose_data PARTITION (pfuture)` — `information_schema` 의 `table_rows` 는 추정치라 직접 센다), `pose_partition_expired`(이번 달 − `retention-buffer-months` 보다 오래된 `pYYYY_MM` 수 — 스케줄러와 같은 설정을 읽는다), `pose_partition_ahead_missing`(이번 달·다음 달 중 파티션이 없는 달 수 — 행이 pfuture 로 가기 **전에** 먼저 알린다). 정상이면 셋 다 0, 합계가 같은 `ShadowFit/DataRuleViolations` 알람으로 간다. 파티션 표가 아니면 0 이 아니라 실패로 남긴다(직전 값 유지·error 로그). 시험: `DataRuleMonitorPartitionRaceTest`(실 MySQL) — 스케줄러가 멈춘 모양을 만들면 2·2·2, 거기서 실제 `PoseDataPartitionScheduler` 를 한 번 돌리면 0·0·0(보존 기준이 둘에서 같다), pfuture 의 행은 제 달로 옮겨진다.

### 4-2. 🟢 DB 밖 파일은 백업이 없다

`mysql-backup.sh` 는 mysqldump 만 한다. 피드 사진(§2-1 을 고친 뒤의 호스트 폴더)과 기준 영상 폴더는 **백업 대상이 아니다.** 12-05 복구 훈련은 인스턴스와 데이터 EBS 를 지우고 DB 만 되살렸으니, 그때 파일이 있었다면 사라졌을 것이다. 같은 타이머에서 두 폴더를 `aws s3 sync` 하면 된다(삭제 반영 여부는 탈퇴·삭제와 맞춰 `--delete` 로). 복구 훈련 문서에 «파일도 되살아나는지» 한 줄을 더한다.

> **2026-12-23 구현(운영 배포 전).** `scripts/backup/files-backup.sh` 가 5분마다 새로 생기거나 바뀐 파일을 `<BACKUP_S3_URI>/files/` 로 올린다. `aws s3 sync` 를 안 쓴 이유:
> 호스트 역할은 버킷 목록을 못 본다(쓰기 전용). 버킷이 30일 뒤 지우므로 살아 있는 파일은 15일마다 다시 올리고, 지워진 파일은 다시 올리지 않아 최대 37일 뒤 사라진다(계정 삭제 안내문과 같다).
> 되돌리기는 `files-restore.sh` — **DB 가 가리키는 파일만** 되돌려 탈퇴 회원의 사진이 돌아오지 않게 한다. 알람 `files-backup-missing`(30분). 절차는 [`../21-backup-and-restore.md`](../21-backup-and-restore.md).

### 4-3. 🔶 binlog 반출(RPO 하루 → 분 단위)

> **2026-12-17 적용** — [`binlog-shipping.md`](./binlog-shipping.md). 아래는 그 전에 적은 것이다.

이미 [`binlog-shipper-ops.md`](./binlog-shipper-ops.md) 에서 방향(서버 옆 업로더 직접 구현)까지 정하고 D1~D8 채택을 기다린다. 이 문서에서 새로 더할 것은 없다. 다만 §1 의 «주간 복구 확인» 을 먼저 만들어 두면, binlog 를 넣을 때 «덤프 + binlog 재생» 까지 같은 작업으로 확인할 수 있다.

### 4-4. 🔶 사용자 행동 지표를 DB 에서 바로 뽑기

tasks/38 12-07 점검에 «가입 → 첫 운동 → 7일 재방문을 못 본다» 가 있다. 외부 분석 도구를 넣기 전에, **이미 DB 에 있는 가입일·세션 기록만으로** 매일 한 번 묶음 숫자(그날 가입자 중 첫 운동까지 간 수, 7일 안에 다시 온 수)를 작은 집계 표에 쌓을 수 있다. 관리자 웹의 일별 통계(`AdminInsightService.daily`)는 조회할 때마다 다시 계산하는데, 지난날 숫자는 바뀌지 않으니 집계 표로 빼면 조회도 가벼워진다. `pose_data` 는 쓰지 않으므로 보존 기간과 부딪히지 않는다. 베타 사용자를 받기 전에 있으면 좋고, 없어도 출시는 막지 않는다.

### 4-5. 🔴🟢 MySQL 버전이 고정되지 않았고, 업데이트 추적도 안 된다

운영 compose 의 MySQL 이미지는 `mysql:8.0` 이다 — 태그만 있고 정확한 버전이나 다이제스트 고정이 없다. 서버를 새로 만들거나 이미지를 다시 받으면 **8.0 안의 어떤 버전이 뜰지 정해지지 않는다.** Dependabot 의 docker 항목은 `/backend`·`/ai-server`·`/admin-web` Dockerfile 만 보고 **compose 파일은 안 봐서**, `mysql:8.0`·`nginx:1.27-alpine`(ai-nginx)·`caddy:2.10-alpine`(앞단) 은 업데이트 알림이 오지 않는다. 그리고 **MySQL 8.0 은 2026년 4월에 공식 지원이 끝났다.**

**할 일.** compose 이미지를 정확한 버전(가능하면 다이제스트)으로 고정하고 Dependabot docker 항목에 compose 경로를 더한다. 업그레이드 판단의 근거로 **Testcontainers 시험(`race` 프로파일, 지금 `mysql:8.0`)을 8.0·8.4 LTS 두 버전으로** 돌린다. 업그레이드 자체는 사용자 결정이다([`major-version-upgrade-policy.md`](./major-version-upgrade-policy.md)).

> **2026-12-10 적용 (§1-26 의 Node 규칙과 함께).** 운영·dev compose 의 `mysql`·`nginx`·`caddy` 를 `이름:X.Y.Z@sha256:…` 로 고정했다(`mysql:8.0.46`, `nginx:1.27.5-alpine`, `caddy:2.10.2-alpine` — 고정 당일 기존 태그가 가리키던 다이제스트와 같아서 실제로 뜨는 이미지는 바뀌지 않는다). Testcontainers(`MySqlContainerSupport.MYSQL_IMAGE`)·주간 opt-in 워크플로도 `8.0.46`. `.github/dependabot.yml` 에 `docker-compose` 항목을 더했다 — MySQL 은 8.0.x 패치만 받고 8.4 는 막아 둔다(지원 라인 변경은 사람이 정한다). Node 는 홀수(LTS 아님) 메이저를 막는다(#997 같은 22→25 차단). `scripts/ci/check_prod_compose.py` 에 9번(외부 이미지 고정)·10번(MySQL 버전이 운영·dev·Testcontainers 에서 같음)을 더했다 — Dependabot 은 자바 문자열을 못 고치므로 MySQL PR 에서 10번이 실패해 같이 올리라고 알려 준다. **남은 것:** 8.0 은 지원이 끝났다 — 8.4 이전 판단은 그대로 열려 있다. 작은 업데이트 자동 머지는 레포 설정이라 사람이 켠다.

### 4-6. 🟢 느린 쿼리 주간 보고

slow query log 설정이 없다(`docker-compose.prod.yml` `command`, `mysql/my.cnf`). 운영에서 무엇이 느린지 알 방법이 없다. performance_schema 는 기본으로 켜져 있으니 **매주 `events_statements_summary_by_digest` 상위 10개**(총 시간·평균·실행 횟수)와 **안 쓰는 인덱스**(`sys.schema_unused_indexes`)를 뽑아 이슈나 Discord 로 보낸다. 그동안의 인덱스 실험(관리자 목록, 커버링 인덱스 등)을 운영 데이터로 다시 확인하는 셈이다. 쿼리 원문에 개인정보가 섞이지 않게 digest(정규화된 문장)만 쓴다.

> **2026-12-23 구현(운영 배포 전).** `infra/host/db/slow_query_report.py` 가 매주 월 09:00 KST 에 총 시간 상위 10개 문장(값이 지워진 digest)과 안 쓰인 인덱스를 알람과 같은 길(SNS → Lambda → Discord)로 보낸다. 보낸 뒤 쿼리 통계를 비워 주마다 새로 센다. **사람이 할 것:** `terraform apply`(호스트 역할에 그 토픽 하나의 `sns:Publish`) — 안 하면 전송이 실패하고, 통계는 비우지 않는다.

### 4-7. 🟢 위험한 마이그레이션 자동 검사

마이그레이션이 42개이고 계속 는다. 큰 테이블에 `ALTER` 를 걸면 오래 잠길 수 있다는 것은 직접 쟀다([`online-ddl-vs-blocking-alter.md`](./online-ddl-vs-blocking-alter.md), 차단 ALTER 96분). CI 에서 새 `V*.sql` 을 읽어 **큰 테이블(`pose_data`·`exercise_sessions` 등)에 대한 `ALTER`, `DROP COLUMN`, `NOT NULL` 추가, `ALGORITHM` 없는 변경**이 있으면 PR 에 경고 댓글을 단다. 막지는 않는다. §1-C 1-15(롤백 호환성 검사)와 짝이다.

> **2026-12-11 적용.** `.github/scripts/migration_risk_check.py`(표준 라이브러리만) + `.github/workflows/migration-risk-check.yml`(마이그레이션이 바뀐 PR). PR 에 **새로 들어온** `V*.sql` 만 본다. 경고(막지 않음, PR 파일 화면의 그 줄에 표시): 큰 테이블(`pose_data`·`exercise_sessions`·`exercise_session_sets`·`session_feedback_logs`·`outbox_events`)에 `ALGORITHM` 없는 ALTER, `ALGORITHM=COPY`, `PARTITION BY`, `MODIFY/CHANGE COLUMN`, 열·표 삭제·`TRUNCATE`, 이름 변경, `DEFAULT` 없는 `NOT NULL` 추가, `WHERE` 없는 `DELETE/UPDATE`. 의도한 것이면 문장 위나 같은 줄에 `-- migration-check: ok <이유>`. 문서 원안과 달리 **하나는 막는다** — 이미 있는 마이그레이션을 고치거나 지우면 운영 Flyway 가 checksum mismatch 로 멈추기 때문이다. PR 댓글 대신 줄 표시(annotation)로 낸다 — 쓰기 권한이 필요 없다. 기존 43개에 돌리면(`--all`) 경고 30개이고, 표본으로 본 것(V28 `pose_data` MODIFY, V7 전체 DELETE, V16 RENAME 등)은 모두 실제로 위험한 문장이었다(파일 주석이 그 위험을 스스로 적고 있다). 시험: `test_migration_risk_check.py` 33건(규칙마다 걸릴 문장·안 걸릴 문장, 주석·억제 범위, 임시 git 저장소에서 새 파일/기존 파일 수정). **한계:** SQL 을 파싱하지 않고 정규식으로 본다. 큰 테이블은 고정 목록이다. 실제 잠금 시간은 재지 않는다(§1-15 롤백 호환성 검사와 짝).

### 4-8. 🟢 데이터 규칙 야간 점검

고아 `pose_data` 는 이미 센다(`PoseDataOrphanMonitor`). 그 밖에 **«있으면 안 되는 상태»** 를 매일 SQL 로 세서 0 이 아니면 알린다.
- **탈퇴한 회원의 데이터가 남아 있는지** — 개인정보보호법 «지체 없이 파기» 를 증명하는 근거가 된다(`MemberPurgeService` 의 결과 확인)
- 오래전에 끝났어야 할 `IN_PROGRESS` 세션
- outbox 페이로드에 이메일 같은 개인정보가 있는지 — tasks/38 A3 에 «미확인» 으로 남은 항목

§2-3·§4-1 과 같은 호스트 스크립트·같은 알람 경로다.

> **2026-12-10 적용 — 셋 다.** 백엔드 `DataRuleMonitor`(`global/observability`)가 매일 04:40 에 세 규칙을 세서 게이지 `shadowfit.data.rule.violations{rule=…}` 로 낸다 — `member_purge_overdue`(`PURGE_MEMBER_DATA` 가 1시간이 지나도 SENT 아님. 발행기는 늦어도 약 30분 안에 끝난다), `stale_in_progress_session`(6시간 넘은 IN_PROGRESS), `outbox_payload_email`(페이로드에 이메일 모양). 세기만 하고 고치지 않는다. 탈퇴는 회원 행을 실제로 지운다. 마이그레이션에서 회원 id 를 담는 열을 훑어보니 모두 FK `ON DELETE CASCADE`·`SET NULL` 이고(모임 `created_by` 는 `GroupWithdrawalService` 가 먼저 넘긴다), FK 가 없는 것은 `pose_data` 와 사진 파일뿐이다. 둘은 삭제 이벤트가 지운다 — 그래서 «탈퇴 회원 데이터» 는 삭제 이벤트가 끝났는지로 본다. 알람 경로: 기존 `infra/host/alarm/publish-outbox-failed.sh` 가 같은 응답에서 합계를 `ShadowFit/DataRuleViolations` 로 올리고(게이지가 없는 옛 백엔드면 그 지표만 건너뜀), `alarm.tf` 의 `data_rule_violations` 가 0 초과면 알린다. 시험: `DataRuleMonitorTest`(H2 에서 실제 쿼리, 규칙마다 걸릴 행·안 걸릴 행), `test-publish-outbox-failed.sh` 4번. **남은 것:** 알람은 `terraform apply` 를 사람이 해야 생긴다. 운영 배포가 막혀 있어 운영 DB 에서 처음 센 값은 아직 없다. 피드 사진 **파일**이 남았는지(디스크)는 세지 않는다 — §2-1·§2-2 와 같이.

### 4-9. 🔶 테이블 크기 추세

디스크 알람은 있지만 **언제 찰지**는 모른다. 매일 `information_schema.TABLES` 로 테이블별 크기를 CloudWatch 에 올리면 증가 속도가 보인다. `pose_data` 는 파티션 드롭으로 일정해야 정상이라, 계속 늘면 파티션 스케줄러 이상 신호다(§4-1).

> **2026-12-24 적용(운영 배포 전).** 매일 지표로 올리는 대신 주간 운영 요약(§5-7-2)에 테이블 크기 상위 5개와 지난주 대비 변화를 넣었다 — 표마다 지표를 두면 달마다 돈이 들고 증가 속도는 주 단위로 충분하다.

### 4-10. ⚪ 통계 갱신

대량 삭제(outbox 보존 정리, 파티션 드롭) 뒤에는 옵티마이저 통계가 틀어질 수 있다. 지금 규모에서는 급하지 않다. §4-6 주간 보고에서 실행 계획이 나빠진 쿼리가 보이면 그때 `ANALYZE TABLE` 을 주기 작업으로 넣는다.

---

## 5. 프론트(앱·관리자 웹)

CI(`frontend-test.yml`)는 타입 검사(`tsc --noEmit`), 노드 테스트 15개(`lib/motion/run-tests.cjs` + `*.test.cjs` 14개), jest 화면 테스트까지 돈다. 비어 있는 곳은 **백엔드와의 계약, 빌드·배포, 린트**다.

### 5-1. 🟢 REST API 타입을 백엔드에서 생성한다

> **2026-12-09 시작.** 기준 파일 `api/openapi.json`(§2-8)을 백엔드 시험 `OpenApiContractTest` 가 지키고, `tools/api-types`(openapi-typescript, 앱이 TS 7 이라 따로 둠)가 `frontend/types/api.gen.ts`·`admin-web/src/api.gen.ts` 를 만들며 프론트 CI 가 어긋남을 막는다. 손으로 쓴 타입은 **`frontend/types/auth.ts` 만** 생성 타입으로 옮겼다 — 옮기자마자 백엔드 `UserRole` 의 `TRAINER` 가 앱 타입에 빠져 있던 것이 드러났다. **같은 날 나머지도 옮겼다** — 앱 `types/` 10개와 `admin-web/src/types.ts` 의 서버 계약 타입이 모두 생성 타입 별칭이다(손으로 남은 것은 ai-server 계약 `pose.ts`, 피드 JSON 문자열 안쪽, 화면 상태뿐). 그러려고 백엔드 스펙을 사실에 맞췄다: 응답 전용 스키마는 모든 속성 필수(Jackson 이 null 도 키를 쓴다, `SwaggerConfig`), null 이 올 수 있는 필드는 `@Schema(nullable = true)`, 문자열 등급·사유는 `allowableValues`. 옮기며 **앱 활동 화면의 «오늘» 강조가 한 번도 켜지지 않던 결함**(서버는 `today`, 앱은 `isToday` 를 읽음)을 찾아 고쳤다. §2-9 깨지는 변경 경고도 같은 날 붙였다.

gRPC 계약은 `proto/` 한 벌에서 생성하고, CI 가 재생성 뒤 `git diff --exit-code` 로 어긋남을 막는다(#726). 그런데 REST 는 **`frontend/types/*.ts` 를 손으로 쓴다.** 백엔드 DTO 의 필드 이름·타입이 바뀌어도 프론트 타입 검사는 통과하고, 실행할 때 화면이 깨진다. springdoc 은 이미 백엔드 의존성에 있다(`build.gradle`, 운영에서는 UI·문서 경로가 꺼져 있음). CI 에서 테스트 프로파일로 `openapi.json` 을 뽑고 TS 타입을 생성한 뒤 `git diff --exit-code` 로 검사한다 — proto 와 같은 방식이다. 처음에는 손으로 쓴 타입과 생성된 타입을 비교해서 **지금 이미 어긋난 곳**부터 찾는다.

### 5-2. 🟢 EAS 빌드·OTA 배포 자동화

워크플로에 EAS 가 없다 — 빌드는 사람이 로컬에서 돌린다. 서버는 main 머지마다 자동 배포되는데 앱은 수동이라 **서버와 앱 버전이 어긋날 수 있다.**
- main 머지 → `eas update` 로 preview 채널에 OTA(`expo-updates` 는 #960 으로 이미 들어 있다).
- 태그 → production 빌드. 스토어 제출은 사람이 승인한다.
- [`../20-eas-build-guide.md`](../20-eas-build-guide.md) 는 «EAS 가 `eas-build-post-install` 훅(`check-release-env.cjs`)을 실제로 부르는지 아직 확인하지 못했다» 고 적는다. 빌드를 CI 로 옮기면 로그로 바로 확인된다.

bundle id·운영 도메인(A4·A6)이 정해져야 production 빌드가 의미가 있으니, 스토어 출시 준비와 같이 간다. EAS 토큰은 저장소 비밀로 둔다.

### 5-3. 🟢 린트

ESLint 가 의존성에도 설정에도 없다. 코드에 `eslint-disable` 주석은 있지만 실제로 검사하는 것은 없다. `eslint-config-expo` 를 넣고 CI 에서 돌리면 hooks 규칙 위반·안 쓰는 코드를 잡는다. 접근성 규칙(`eslint-plugin-react-native-a11y`)을 같이 넣으면 12-07 점검의 «공용 Button 이 접근성 트리에서 button 이 아니다» 같은 문제를 PR 단계에서 막는다(F6). 처음에는 경고만 내고, 기존 위반을 정리한 뒤 실패로 올린다.

### 5-4. 🔶 화면 캡처 스크립트를 화면 확인으로

`npm run capture`(`scripts/capture.mjs`, puppeteer)는 발표용으로 웹 빌드를 휴대폰 크기로 찍는다. 이미 **읽기 전용**(조회·로그인 외 요청은 가로채 성공한 척)이라 몇 번을 돌려도 데이터가 안 바뀐다. CI 에서 데모 시드(`scripts/demo-seed`)와 함께 돌리면 주요 화면이 에러 없이 뜨는지 확인되고, 스크린샷을 산출물로 올려 눈으로 볼 수 있다. 백엔드·MySQL 을 띄워야 해서 무거우니 매 PR 이 아니라 main 머지 때나 하루 한 번. 카메라 화면은 웹에서 안 나와 빠진다.

### 5-5. 🔶 노드 테스트를 하나씩 등록하는 방식

지금 `*.test.cjs` 14개는 모두 CI 에 연결돼 있다(2026-12-09 확인). 다만 워크플로에 **파일마다 한 줄씩** 적는 방식이라, 새 테스트를 만들고 등록을 잊으면 조용히 안 돈다 — ai-server 에서 unittest 가 pytest 형 테스트를 놓쳤던 #465 와 같은 모양이다. `find . -name '*.test.cjs' -not -path './node_modules/*'` 로 모아 도는 반복문 하나로 바꾼다.

### 5-6. ⚪ Sentry 소스맵 업로드

DSN 이 아직 없어 Sentry 가 꺼져 있다(A8). 켜는 날 빌드에 소스맵 업로드를 같이 넣어야 에러 위치를 읽을 수 있다. 지금 할 일은 아니다.

### 5-7. admin-web(관리자 웹)

PR 에서 도는 것은 이미지 빌드(`tsc -b && vite build`, `cd-admin-web.yml`)뿐이다. 테스트·린트는 없다. 자동화보다 먼저 **빠진 화면이 하나 있다.**

**🔴 신고 검수 화면이 없다.** 백엔드에는 검수 API 가 있다 — `AdminModerationController` 의 `/admin/reports` 목록, 대상별 숨김·복구, `/admin/moderation-actions` 조치 기록(#976). 그런데 admin-web 에서 `/reports`·`moderation` 을 부르는 곳이 **0건**이고 메뉴(`App.tsx`)에도 없다. 서로 다른 3명이 신고하면 글이 모두에게 숨겨지는데(문서 40 R2), 관리자는 그것을 보거나 복구·삭제할 화면이 없다. «신고에 대한 신속한 대응»(Apple 1.2)이 화면에서는 안 되는 상태라 스토어 심사 전에 필요하다. 자동화가 아니라 공백이지만, 아래 5-7-1 과 묶여야 흐름이 끝까지 이어진다.

| 상태 | 항목 | 내용 |
|---|---|---|
| 🟢 | 5-7-1. 자동 숨김 알림(문서 40 R7) | R7 은 «자동 숨김이 생기면 기존 알람 웹훅으로 관리자에게 알린다» 고 정했지만, `infra/host/alarm/` 에는 outbox 실패·호스트 지표 스크립트만 있고 **신고 알림은 없다.** `publish-outbox-failed.sh` 와 같은 방식으로 «검토 대기 중인 자동 숨김 수» 를 CloudWatch 에 올리면 기존 Discord 경로로 온다. 신고 검수 화면과 같이 하면 «신고 → 자동 숨김 → 알림 → 관리자 웹에서 처리» 가 이어진다 |
| 🔶 | 5-7-2. 주간 운영 요약 | 대시보드 숫자(가입·운동 세션·신고·전송 실패)는 관리자가 들어가야만 본다. 일주일에 한 번 Discord 로 보낸다. 숫자는 `AdminStatsService`·`AdminInsightService` 에 이미 있다 |
| 🔶 | 5-7-3. PR 검사 — 린트·화면 확인 | §5-3 의 ESLint 를 같이 넣고, admin-web 에도 있는 `npm run capture`(puppeteer)를 데모 시드와 함께 돌려 **메뉴 9개 화면이 에러 없이 뜨는지** 본다. 화면 수가 적어 전수 확인이 가볍다 |
| 🔶 | 5-7-4. API 타입 생성 | `src/types.ts` 를 손으로 쓴다. §5-1 의 OpenAPI 생성 결과를 admin-web 에도 쓰면 한 번에 풀린다. 관리자 API 는 앱이 안 쓰는 경로라 어긋나도 알아챌 사람이 더 적다 |
| 🔶 | 5-7-5. 기반 이미지 취약점 | `caddy:2.10-alpine` CRITICAL(Trivy, #995). §3-6 의 «재검토 날짜를 단 무시 목록 + 막는 검사로 전환» 을 같이 적용한다 |

> **5-7-1·5-7-2·5-7-3 — 2026-12-24 적용(apply·운영 배포 전).** 5-7-1: 게이지(`ModerationMetrics`)는 있었는데 **CloudWatch 로 올리는 곳이 없었다.** 호스트 스크립트가 올리고, 새 건이 생길 때와 12시간 넘게 기다린 건이 있을 때 알린다. 5-7-2: `weekly_ops_report.py` — 월 09:05 KST, 개수만(이름·이메일은 읽지 않는다). 5-7-3: 린트가 아니라 화면 확인만 — `full-stack-daily.yml` 이 데모 시드를 넣고 `npm run capture` 를 돌린다.
>
> **5-7-3 린트 — 2026-12-24 적용.** `admin-web/.oxlintrc.json`, `admin-web-test.yml`. ESLint 가 아니라 앱과 같은 oxlint. 오류 0 에서 시작해 막는 검사다(React Compiler 준비 규칙 3건은 경고로만).

---

## 6. QA — 사용 흐름 검증

단위·통합 테스트는 많다 — 백엔드 테스트 클래스 192개(H2 + 실 MySQL `race` 프로파일), ai-server pytest 43개 파일, 프론트 jest·노드 테스트. 비어 있는 것은 **«서비스 전체가 사용자 입장에서 끝까지 도는가» 를 확인하는 층**이다. 지금은 사람이 시나리오 문서(문서 34·37)를 보며 손으로 확인한다.

### 6-1. 🟢 배포 후 실제 사용 흐름 확인

`deploy.sh` 의 `smoke()` 는 각 서비스의 `/health` 와 앞단 연결만 본다. 헬스체크가 통과해도 로그인이나 세션 시작은 깨져 있을 수 있다. **시험 계정으로 로그인 → 운동 목록 → 세션 시작 → 고정 프레임 1장 `/pose` → 종료 → 리포트 조회**를 배포 직후에 돌리고, 실패하면 기존 롤백 경로를 탄다. 같은 흐름을 30분마다 호스트 밖(Actions 예약 실행 등)에서 돌리면 «사용자가 실제로 못 쓰는 상태» 가 알람으로 온다. 시험 계정은 관리자 통계·주간 리포트·피드에서 빠지게 표시해야 한다.

> **6-1 — 2026-12-17 적용(배포 직후만).** `infra/host/smoke/smoke_user_flow.py` 를 `deploy.sh` 의 `smoke()` 가 `/health` 다음에 부른다 — 실패하면 롤백.
> 시험 계정을 두지 않고 **일회용 계정**(가입 → … → 탈퇴)을 쓴다: 저장할 비밀번호가 없고, 탈퇴가 회원·세션·pose_data 를 지워 통계·리포트에서 빼는 표시가
> 필요 없다. 사진 `/pose` 대신 **좌표 경로**(실촬영 스쿼트 좌표를 15fps 실시간, 약 13초)를 탄다 — 리포트는 반복이 있는 세션만 생기므로 반복 판정까지
> 이어져야 통과한다. 운영에서 실행: 반복 5, 15초, 끝난 뒤 users·sessions·pose_data 0. 시험 `test_smoke_user_flow.py`(가짜 서버, CI).
> **안 한 것**: 30분마다 밖에서 돌리기(예약 실행), 사진 경로·관리자 웹 로그인.

> **30분마다 — 2026-12-24 적용(꺼져 있음).** `user-flow-probe.yml` 이 실제 도메인으로 같은 흐름을 돌리고, 두 번 연달아 실패하면 이슈로 남긴다. 저장소 변수 `DEPLOY_ENABLED=true` 와 `SITE_DOMAIN` 이 있어야 돈다.

### 6-2. 🟢 풀스택 E2E 를 매일 한 번

백엔드 테스트는 H2 에 gRPC 를 끄고 돈다. 앱 → 백엔드 → ai-server → 콜백 → `pose_data`·리포트로 이어지는 흐름은 CI 에서 한 번도 안 돈다. `ai-server/scripts/e1_walkthrough.py` 가 2026-08-16 에 한 번 통과했지만 영상을 커밋할 수 없어 **재현할 수 없다**([`e2e-regression-detector-seam.md`](./e2e-regression-detector-seam.md) §1). 해결 방향(B, 검출기 뒤에서 관절 좌표를 고정 입력으로)은 정해졌고 구현만 남았다. 그것을 만들어 compose 로 전체를 띄우고 데모 시드(`scripts/demo-seed`)를 넣은 뒤 매일 한 번 돌린다. §3-1 정확도 회귀 시험과 고정 입력을 공유한다.

> **2026-12-24 적용.** `full-stack-daily.yml` 이 매일 04:30 KST 에 compose 로 전부 띄워 사용 흐름(§6-1 과 같은 좌표 입력), 관리자 웹 화면 14장 캡처(데모 시드), 계약 시험(§2-11)을 돌린다. 실패하면 이슈 하나에 남기고, 다 통과하면 닫는다. 앱 화면은 포함하지 않는다.

### 6-3. 🔶 시나리오 문서를 자동 시험으로

문서 37 의 일주일 시나리오(D0 진입, D1 첫 운동, D2 재촉, D3 장애 변형, D7 주말 결산)와 문서 34 의 사용자 테스트 시나리오는 **사람이 읽고 따라 하는 대본**이다. 대부분 API 단계라 시험 코드로 옮길 수 있다. `postman/shadowfit.postman_collection.json`(요청 28개)이 있지만 CI 에서 안 돈다 — newman 으로 돌리면 컬렉션이 최신인지도 같이 확인된다. 다만 가입 요청 본문에 `role` 이 남아 있는 등(서버는 `USER` 로 고정, B9) 오래된 부분이 보여 먼저 정리가 필요하다.

### 6-4. 🔶 앱 화면 흐름 자동 시험

> **2026-12-09 시작 — CI 실행 전.** `frontend/.maestro/` 에 흐름 3개(가입→온보딩→홈→운동 화면 진입 · 기존 계정 로그인 · 카메라 권한 거부 안내)와
> `.github/workflows/app-e2e.yml`(한 러너에서 docker compose 백엔드 + 디버그 APK + Metro + Android 34 에뮬레이터)을 붙였다. 요소는 글자 대신
> `testID` 로 찾는다. 릴리스 빌드는 https 주소만 받아 러너 안의 http 백엔드에 못 붙으므로 **디버그 빌드 + Metro** 로 돈다.
> 실제 bundle id 가 미정이라(문서 39 D-2) 시험 빌드만 `com.shadowfit.e2e` 를 쓴다. 매 PR 이 아니라 main 머지(frontend 변경)·시나리오 변경 PR·수동 실행.
> 로컬 실행 기록과 CI 소요 시간은 아직 없다 — 첫 실행 뒤 적는다. 상세: [`../../frontend/.maestro/README.md`](../../frontend/.maestro/README.md).

지금 화면 테스트는 운동 화면 위주의 jest 단위 테스트다(`frontend/__tests__/`). **가입 → 약관 → 온보딩 → 홈 → 운동 화면 진입** 같은 흐름은 사람이 폰으로 확인한다. Maestro 는 Expo 앱을 에뮬레이터에서 YAML 시나리오로 돌릴 수 있어, 이 핵심 흐름을 PR 마다(또는 main 머지 때) 확인할 수 있다. 카메라 분석은 에뮬레이터에서 제대로 안 되니 진입까지만 본다.

### 6-5. 🔶 커버리지 측정

JaCoCo 도 pytest-cov 도 없어 **어디가 시험되지 않았는지 숫자로 안 보인다.** 실패 기준으로 쓰지 않고 보고서만 PR 에 붙인다. 신고·정지처럼 새로 들어오는 코드가 빈 채로 머지되는 것을 보는 용도다.

> **2026-12-24 ai-server 적용.** `ai-server-test.yml` 이 coverage.py 로 줄·분기를 재서 실행 요약에 표로 남긴다. 기준 미달로 막지 않는다.

> **앱 — 2026-12-24 적용(보고만).** `frontend-test.yml` 의 jest 가 커버리지를 재고 `.github/scripts/jest_coverage_summary.py` 가 단계 요약에 폴더별로 적는다. node 시험이 맡는 파일은 jest 가 재지 못해 표에서 뺀다. 백엔드는 JaCoCo 로 이미 보고한다.

### 6-6. 🔶 실기기 확인을 릴리스 절차로

카메라·프레임 속도·화면 꺼짐처럼 **실기기에서만 확인되는 것**은 자동화가 어렵다. 대신 preview 빌드가 나오면 시험자에게 자동 배포하고, «실기기 확인 목록» 이슈를 자동으로 만들어 체크하게 한다. 빠뜨리는 항목이 줄고 확인 기록이 남는다. §5-2 EAS 자동화와 같이 간다.

### 6-7. 🔴🟢 테스트가 조용히 건너뛰어지는 것을 CI 가 잡기

> **2026-12-09 적용.** `.github/scripts/test_count_guard.py` + 기준 `.github/test-count-baseline.json`. 백엔드(Gradle JUnit XML)·ai-server(`pytest --junitxml`)·프론트 jest(`--json`)에서
> 실행 수와 건너뜀 수를 뽑아, 실행이 `min_executed` 보다 적거나 건너뜀이 `max_skipped` 보다 많으면 실패한다. 처음 기준은 main 의 최근 CI 값 — 백엔드 1,321/6, ai-server 462/1(pytest junit 은 subtest 58건도 센다), jest 55/0.
> 늘어나는 건 실패가 아니고, 바닥보다 20 이상 많으면 «올려 두라» 고 notice 를 남긴다. node 시험은 파일 수(`MIN_NODE_TESTS`, §5-5)로 이미 본다.
> 확인: main 의 백엔드 리포트로 통과, 리포트 하나를 빼면 실패, pytest 실제 출력(통과 1·건너뜀 2)으로 두 조건 모두 실패.

위 6-1~6-6 은 «무엇을 더 시험할까» 이고, 6-7~6-10 은 **이미 있는 테스트를 지키는** 쪽이다. 기반은 좋다 — 백엔드 `@Test` 1,333개, 실제 MySQL 이 필요한 17개 클래스도 이제 Testcontainers 로 CI 에서 돈다(`MySqlContainerSupport`).

이 레포는 **같은 종류의 사고를 두 번** 겪었다.
- `race.mysql` 프로퍼티가 테스트 JVM 에 안 넘어가 테스트가 스킵됐는데 결과는 `BUILD SUCCESSFUL` 이었다 — `backend/build.gradle` 주석 «이 주석이 이미 있는데도 … 그대로 한 번 밟았다(2026-08-17)»
- ai-server 가 unittest 로 돌 때 **138판 중 88판만** 실행됐고, 빠진 것 중 8판이 #134 보안 회귀를 막는 테스트였다(`.github/workflows/ai-server-test.yml` 주석, #465)

둘 다 실패가 아니라 **침묵**이었다. CI 가 테스트 리포트(JUnit XML·pytest·Jest)에서 **실행 수와 스킵 수**를 뽑아, 레포에 둔 기준값보다 실행 수가 크게 줄거나 스킵이 늘면 실패하게 한다. 기준값은 의도적으로 바꿀 때만 같은 PR 에서 고친다.

### 6-8. 🟢 평소에 안 도는 테스트를 주 1회

> **2026-12-09 적용 — 6개 중 2개.** `.github/workflows/backend-opt-in-weekly.yml`(월 03:00 KST, 수동 실행 가능). `PoseDataOrphanWindowTest`(Testcontainers)·`SessionTimeoutSweepLoadTest`(MySQL 3308 을 워크플로가 띄움)를 켜고,
> 두 클래스가 **건너뜀 없이** 돌았는지 따로 확인한 뒤, 예약 실행이 실패하면 이슈를 연다. 측정 출력은 아티팩트로 90일.
> 안 돌리는 4개: EXPLAIN 3개는 `loadtest/measure_admin_filter_explain.sh` 의 한 단계(시딩·general log 를 스크립트가 준비)라 혼자서는 의미가 없고, `BatchUpdateReturnValueProbe` 는 단언 없는 일회성 프로브다.
> 만들다 찾은 것: `measure.orphan.window` 는 `build.gradle` 이 테스트 JVM 에 넘기지 않아 **켜도 안 도는** 상태였다(§6-7 과 같은 사고의 세 번째 사례) — 같이 고쳤다.

시스템 프로퍼티로 열어야만 도는 테스트가 6개 있다(`race.mysql` 1, `explain.capture` 3, `sweep.load` 1, `measure.orphan.window` 1 — `@EnabledIfSystemProperty`). CI 의 예약 실행은 CodeQL 하나뿐이라, 이 테스트들은 사람이 손으로 열지 않으면 **영영 안 돌고, 그 사이 코드가 바뀌면 모르게 깨진다.** 주 1회 예약 워크플로로 켜서 돌리고 실패하면 이슈를 연다. 측정용(`explain.capture` 등)은 숫자를 아티팩트로 남겨 추세를 본다.

### 6-9. 🔶 admin-web 테스트가 없다

`admin-web/package.json` 에 `test` 스크립트가 없다. 관리자 웹은 정지·검수·outbox 재전송처럼 **되돌리기 어려운 조치**를 하는 곳이다. 최소한 «401·403 이면 로그인으로», «위험한 조치 전 확인 창» 을 Vitest 로 시험하고 CI 에 붙인다. §5-7 신고 검수 화면을 만들 때 같이 시작한다.

> **2026-12-23 적용.** Vitest + jsdom, `admin-web-test.yml`. 만료·권한 없음·일반 회원 로그인 6개와 카테고리 삭제·outbox 재전송·신고 글 삭제·회원 삭제의 확인 창 7개. 카테고리 확인 창과 만료 처리를 일부러 없앤 코드에서 실패하는 것을 확인했다. 종목·모임·피드 삭제는 같은 `Confirm` 부품이라 따로 시험하지 않았다.

### 6-10. 🔶 불안정한 테스트 기록

최근 백엔드 CI 30회 중 실패 2회(main 2026-12-02 포함)·취소 5회였다. 원인이 코드인지 불안정한 테스트인지는 **확인하지 않았다.** 실패한 테스트를 한 번 자동 재실행해 **«다시 돌리니 통과»한 테스트 이름을 기록**한다. 재실행으로 통과시켜 묻는 것이 아니라 기록만 한다 — 결과는 실패로 둔다.

> **2026-12-23 적용.** `backend-test.yml` 이 실패하면 실패한 시험 클래스만 한 번 더 돌려 요약에 적는다(`flaky_rerun.py`). 잡은 실패로 남는다. 실패가 10개를 넘으면 돌리지 않는다. 백엔드만이다.

### 6-11. 🟢 성능 — 측정 기록에 커밋을 남기고, 목록을 자동으로 만들기

성능은 **측정은 아주 많이 했고 전부 손으로 했다.** `loadtest/` 에 측정 스크립트 86개, `loadtest/results/` 에 결과 148개(그중 134개가 2026-08~09)가 있고, **CI 에서 도는 성능 검사는 없다.** AI 프레임 처리 시간 회귀(§3-3), 응답 시간·5xx(§1-10), 느린 쿼리(§4-6)는 앞에 있고, 6-11~6-14 는 그 밖이다.

결과를 docs 92곳에서 인용하는데, 결과에 **어느 커밋에서 쟀는지** 남기는 스크립트는 1개뿐이다. «8월에 잰 p99 가 지금 코드에서도 맞는가» 를 알 수 없다.
- 측정 스크립트가 결과 폴더에 **커밋 SHA·날짜·인스턴스 종류**를 자동으로 남기게 하는 공통 헬퍼 하나
- `loadtest/results` 를 훑어 **«측정 → 날짜 → 핵심 숫자 → 인용한 문서»** 목록을 자동 생성하고, 오래된 측정(예: 90일 초과)을 인용하는 문서를 표시

인용하는 숫자의 근거를 지키는 일이다.

### 6-12. 🟢 API 응답 시간 회귀를 주 1회

`loadtest/k6/read_p99_ec2.js`·`write_p99.js` 가 이미 있다. 주 1회 예약 워크플로로 compose 스택에 돌리고 **이전 결과 대비 크게 나빠지면 이슈**를 연다. GitHub 러너는 편차가 커서 절대값 판정은 못 한다 — **같은 러너 종류의 이전 결과 대비 비율, 넓은 기준(예: 1.5배)** 으로만 본다. k6 스크립트도 thresholds 를 «판정» 이 아니라 «깨지면 가정이 깨진 것» 으로만 쓴다(`read_p99_ec2.js` 주석) — 같은 원칙이다.

### 6-13. 🔶 큰 의존성 업그레이드 뒤 재측정 안내

Spring Boot·MediaPipe·MySQL(§4-5 의 8.4 검토) 같은 큰 업그레이드는 성능 특성을 바꿀 수 있다. Dependabot 큰 버전 PR 이나 라벨이 붙은 PR 에 **다시 재야 할 측정 스크립트 목록을 댓글로 자동 안내**한다. 측정을 자동으로 돌리기보다 빠뜨리지 않게 하는 수준이다.

### 6-14. 🔶 앱 번들 크기 추적

앱 쪽은 성능 측정이 없다. 가장 싼 지표가 번들 크기다. CI 에서 `expo export` 결과 크기를 기록하고 PR 에서 크게 늘면 댓글로 알린다. 앱 시작 시간·데이터 사용량과 바로 이어진다.

> **2026-12-23 적용.** `app-bundle-size.yml` — main 의 크기를 캐시에 두고 PR 요약에 표로 비교한다. 5% 넘게 늘면 경고(댓글은 달지 않고 막지도 않는다).

### 6-15. 🔴🟢 문서 — 깨진 링크와 색인 누락을 CI 로

> **2026-12-10 적용.** `.github/scripts/docs_link_check.py`(표준 라이브러리만) + `.github/workflows/docs-check.yml`(모든 PR·main push, 경로 필터 없음 — 코드 파일을 지우거나 옮겨도 문서 링크가 깨진다).
> docs/ 아래 .md 의 상대 링크(`[..](..)`·`<img src>`)가 실제로 있는지, `docs/decisions/*.md` 가 색인에 있는지 본다. 코드 블록·인라인 코드 안과 외부 URL 은 보지 않는다.
> 처음 정리: 깨진 링크 **28개**(아래 29개에서 그 사이 고쳐진 것 제외 — 대소문자만 다른 `service/Exercise/` 2개는 Windows 에서 안 보이고 CI(리눅스)에서 드러났다. 그래서 검사는 대소문자까지 본다) — 옮겨진 파일은 새 위치로(proto 루트 이동 #726, handoff 문서, verification 폴더, 루트 `.dockerignore`),
> 지워진 파일은 링크를 풀고 지운 커밋을 적었고(`TestController` 2342710d, `JwtBlacklist` #184, `mysql/*.sql` Flyway #118), 레포에 올라온 적 없는 파일(08-28 측정 결과 폴더 2개, 스윕 스크립트, `performance-tactics-availability-tradeoff.md`)은 «레포에 없음» 으로 적었다.
> 색인 누락 **29개**는 `decisions/README.md` 의 «색인에 늦게 오른 문서» 절에 제목과 상태 **미상**(색인의 기준대로, 본문 재판정 전)으로 넣었다. 색인에만 있고 파일이 없던 줄 1개는 뺐다.
> 안 한 것: 외부 URL 주 1회 경고, 색인 자동 생성, `[[ ]]` 링크(§6-16).

`docs/` 에 문서가 245개(decisions 145·ADR 16·tasks 21·루트 27)인데 **문서를 검사하는 CI 가 없다.** 2026-12-09 `main` 에서 실제로 돌려 본 결과가 아래 숫자다(일회성 스크립트, 레포에 없음).

- **깨진 상대 링크 29개 / 2,593개.** 예: `13-docker-setup.md` → `backend/.dockerignore`, `api-improvement-opportunities.md` → 지워진 `TestController.java`, 여러 문서 → 없는 `loadtest/results/async-pool-2026-08-28/README.md`
- **decisions 색인 누락 28개 / 145개.** `decisions/README.md` 에 없는 파일이 있다(예: `ai-frame-path-backpressure.md`, `architecture-improvement-candidates.md`). 색인을 손으로 관리해서다

PR 에서 깨진 상대 링크와 «색인에 없는 decisions 파일» 을 실패로 한다(`lychee` 또는 짧은 스크립트). 외부 URL 은 불안정하니 주 1회 경고만. 색인은 각 문서 첫 줄(제목·상태·작성일)로 **자동 생성**하는 방법도 있다. 처음 한 번 29+28개를 정리해야 한다.

### 6-16. 🟢 레포 밖을 가리키는 `[[ ]]` 링크

`[[project_loadtest_env_constraint]]`(54회), `[[feedback_no_arbitrary_threshold_values]]`(50회) 같은 `[[ ]]` 링크가 docs 에 **454개** 있다. AI 작업 메모리의 이름이라 **레포에 없다** — GitHub 에서 읽는 사람에게는 근거가 끊긴 링크다. 자주 나오는 것부터 레포 문서(예: `docs/conventions/`)로 옮기고, CI 가 **새 `[[ ]]` 링크를 경고**해 더 늘지 않게 한다.

> **2026-12-23 적용.** `docs_refs_check.py` 가 **새로 넣은 줄**의 `[[ ]]` 를 경고한다. 이미 있는 것은 그대로다.

### 6-17. 🟢 코드 줄 번호 참조

docs 에 `SessionService.java:107` 같은 **파일:줄 참조가 515개** 있고, 그중 **20개는 파일 길이를 넘는다**(예: `squat_analyzer.py:382`, 지금 269줄). 확실히 틀린 것만 센 하한이고, 줄이 밀려 엉뚱한 곳을 가리키는 것까지 치면 더 많다. CI 에서 파일 끝을 넘는 줄 번호는 실패로 하고, 새 문서는 줄 번호 대신 메서드·클래스 이름을 쓰는 규칙으로 줄여 간다.

> **2026-12-23 적용.** `docs_refs_check.py` 가 **새로 넣은 줄**에서 파일 끝을 넘는 줄 번호를 실패로 한다. 이미 있는 20개와, 줄이 밀려 엉뚱한 곳을 가리키는 것은 못 잡는다.

### 6-18. 🔶 오래 열린 결정 문서

decisions 중 첫 줄 상태가 «진행·검토·제안» 인 문서가 9개다. 매달 **상태가 열린 채 90일 넘은 문서** 목록을 이슈로 만들면, 결정이 끝났는데 상태만 안 바뀐 문서와 정말 잊힌 결정이 갈린다. 이 문서 자체도 대상이다.

> **2026-12-23 적용 — §1-28 과 함께.** `monthly-upkeep.yml`(매달 1일) + `.github/scripts/upkeep_report.py`. 이슈 하나의 본문을 매달 새로 쓴다. 처음 돌린 결과: 지원 종료 3개(Spring Boot 3.5 · Node 25 · React Native 0.86, 모두 이미 지남), 오래 열린 결정 문서 17개.

---

## 7. AI(LLM)에 맡길 만한 일

주간 리포트(Gemini)에 이미 쓰는 틀 — **집계 숫자만 넣고, 출력 형식을 강제하고, 검증에 실패하면 템플릿으로** — 을 그대로 가져다 쓸 수 있는 곳이다. 모두 «사람이 결정하고 AI 는 정리만» 하는 모양이라 틀려도 피해가 작다.

| 상태 | 항목 | 내용 |
|---|---|---|
| 🟢 | 7-1. 배포 실패 진단 | `deploy.yml` 이 실패하면 실패 단계 로그와 관련 `iam.tf`·`deploy.sh` 일부를 넘겨 «원인 후보·확인할 명령» 을 PR 댓글이나 Discord 로. 고치지는 않는다 |
| 🟢 | 7-2. 알람 설명 | `alert_forwarder.py` 가 Discord 로 보내기 전에 최근 지표·로그 몇 줄을 붙여 «무슨 일인지, 먼저 볼 곳» 한두 줄 |
| 🔶 | 7-3. 신고 콘텐츠 1차 분류 | 신고된 캡션·응원에 «욕설/혐오/스팸/문제없음» 표시를 미리 달아 관리자 검수 화면에. 숨김 결정은 사람이 한다. 사용자 글이 외부로 나가므로 무료 티어(입력 학습 가능)는 안 되고 처리방침 위탁 항목도 고쳐야 한다. R5 금칙어 필터는 아직 코드에 없다 |
| 🔶 | 7-4. 의존성 알림·문서 상태표 정리 | 매주 Dependabot 알림을 «앱 번들에 들어감/빌드만/영향 없음» 으로 나눈 요약 이슈, tasks/38 상태표 갱신 PR 초안. 상태표는 «main 코드에서 확인한 것만 올린다» 원칙이 있어 근거 줄을 반드시 달게 해야 한다 |

---

## 8. 추천 순서

1. **§2-1 피드 사진 볼륨** — 결함이고, 자동 배포가 돌 때마다 사진이 사라진다. compose 몇 줄.
2. **§1-25 보안 경고 분류** — 29개가 한 덩어리라 진짜 위험이 안 보인다. Spring 치명 2개는 확인 결과 해당 없음(§1-E)이라 사유를 적고 닫는 첫 사례가 된다. §1-26 patch·minor 자동 머지는 그다음.
3. **§1 Terraform plan 매일 확인** — 지금 막힌 배포의 원인을 찾는 일과 같이 간다.
4. **§1-13 배포 결과 알림 + §1-14 마이그레이션 전 백업** — 둘 다 몇 줄. 1-13 이 있었으면 이번 배포 실패를 바로 알았다. §1-15 스키마 호환성 검사는 그다음.
5. **§1-1 OS 패치 + §1-2 EBS 스냅샷** — 둘 다 Terraform 몇 줄이고 지금 아무도 안 하는 일이다. §1-3 은 배포 실패(IAM 어긋남)를 해결한 다음.
6. **§1-7 알람 경로 감시 + §1-8 재시작 감지 + §1-9 핵심 앱 지표** — 1-7 이 깨지면 다른 알람이 전부 무의미하다. 1-8·1-9 는 §2-3 과 같은 호스트 스크립트로.
7. **§1-19 JSON 로그 → §1-20 ERROR 알람 + §1-21 개인정보 검사** — 보안 알람·응답 시간·ERROR 알람이 모두 JSON 로그 위에 선다. §1-22 관리자 기록 보관은 법률 검토와 함께.
8. **§6-7 실행·스킵 수 검사 + §6-8 주간 실행** — 같은 «조용한 스킵» 사고가 두 번 있었고, 리포트 파싱 몇 줄이다.
9. **§6-11 측정 기록·목록 자동화** — 손이 적게 들고, 이미 쌓은 측정 148개와 docs 인용의 근거를 지킨다. §6-12 주간 응답 시간 회귀는 그다음.
10. **§6-15 깨진 링크·색인 누락 검사** — 스크립트 몇 줄이고, 처음 한 번 정리하면 더 늘지 않는다. §6-16 `[[ ]]` 링크는 자주 쓰는 것부터.
11. **§4-1 파티션 감시 + §2-3 앱 지표를 기존 호스트 스크립트에** — 새 도구 없이 «조용히 깨지는 곳» 을 한꺼번에 닫는다.
12. **§4-5 MySQL 버전 고정·추적 + §4-8 탈퇴 회원 데이터 점검** — 4-5 는 지원 종료 버전이라, 4-8 은 법적 근거라 먼저. §4-6 느린 쿼리 주간 보고는 그다음.
13. **§4-2 파일 백업 + §1 주간 복구 확인** — 백업을 «돈다» 에서 «되살아난다» 로.
14. **§3-3 처리 시간 회귀 + §3-4 실제 컨테이너 시험** — 손으로 재던 값을 CI 로 옮기고, 요청 제한 결함의 재발을 막는다.
15. **§3-1 정확도 결과 자동 생성** — 라벨 영상이 늘어나는 시점(E1)에 맞춘다. §3-5 는 온디바이스 A안을 시작할 때.
16. **§2-8 `openapi.json` 커밋·차이 검사 → §5-1 API 타입 생성 + §5-3 린트** — 2-8 이 2-9·2-11·5-1·5-7-4 의 공통 입력이라 먼저. 프론트에서 가장 먼저. §5-2 EAS 자동화는 스토어 출시 준비와 같이.
17. **§5-7 신고 검수 화면 + 5-7-1 자동 숨김 알림** — 스토어 심사 전에. 화면은 공백 메우기, 알림은 기존 Discord 경로 재사용. 사진 캐시 기간(§2-7)도 이때.
18. **§6-1 배포 후 사용 흐름 확인 + §6-2 풀스택 E2E** — 1번은 작고 운영을 바로 지킨다. 2번은 §3-1 정확도 회귀와 고정 입력을 같이 쓰니 한 번에 만든다.
19. 나머지(§1-4~1-6·1-10~1-12·1-15~1-18·1-22~1-24·1-27·1-28·§2-2·2-4·2-6·2-7·2-9~2-11·3-2·3-6~3-8·4-4·4-6·4-7·4-9·4-10·§5-4~5-6·5-7-2~5-7-5·§6-3~6-6·6-9·6-10·6-12~6-14·6-16~6-18·§7)는 출시 준비 상황을 보고.

## 9. 확인하지 못한 것

- 운영 호스트에서 피드 사진이 실제로 사라졌는지, 호스트에 남은 사진 폴더가 있는지.
- 백업 S3 버킷에 실제 덤프가 쌓이고 있는지(Actions·문서 기록만 봤다).
- `pfuture` 에 지금 행이 있는지.
