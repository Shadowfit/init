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

배포·백업·알람이 12-05 부터 실제 AWS 에서 돌기 시작했다. 그 뒤로 남은 질문은 «무엇을 새로 만들까» 가 아니라 **«지금 사람이 손으로 하고 있거나, 사람이 안 보면 조용히 깨지는 곳이 어디인가»** 다. 운영(§1), Spring(§2), FastAPI(§3), 데이터 흐름(§4), 프론트(§5) 순서로 보고, AI(LLM)에 맡길 만한 일은 §6 에 따로 둔다. 자세 분석 모델 자체는 다루지 않는다.

표기: 🔴 지금 깨져 있거나 곧 깨짐 · 🟢 추천 · 🔶 조건부 · ⚪ 지금은 안 함

---

## 1. 운영 — 아직 사람 손으로 하는 것

| 상태 | 항목 | 지금 | 자동화 안 | 근거 |
|---|---|---|---|---|
| 🔴🟢 | Terraform 과 실제 AWS 의 어긋남 | `infra-validate.yml` 은 자격 없이 `fmt`·`validate` 만 한다. `plan`·`apply` 는 사람이 로컬에서 돌린다. 12-07 #990 뒤 배포가 S3 `PutObject` AccessDenied 로 실패하는데, `iam.tf` 에는 권한이 있어 실제 IAM 과 어긋난 것으로 보인다 | **매일 `terraform plan -detailed-exitcode` 를 돌려 차이가 있으면 Discord 로 알린다.** 읽기 전용 OIDC 역할을 하나 더 둔다. `apply` 자동화는 그 다음 일이다 | `.github/workflows/infra-validate.yml:5` |
| 🟢 | 백업이 실제로 복구되는지 | 백업은 매일 돈다(`shadowfit-backup.timer`, 매일 18:10). 그런데 **S3 전송 경로를 실제로 돌려 본 기록이 문서에 없고**, 복구 훈련(RTO 6분 16초)은 12-05 에 한 번 손으로 했다 | 매주 S3 최신 덤프를 받아 임시 MySQL 컨테이너에 복원하고, 주요 테이블 행 수·Flyway 최신 버전을 확인한다. Actions 에서 돌릴 수 있다. 실패하면 기존 알람 경로로 | `infra/README.md:150`, [`../21-backup-and-restore.md`](../21-backup-and-restore.md) |
| 🟢 | 자동 롤백이 실제로 되는지 | `deploy.sh` 가 헬스·스모크 실패 시 직전 태그로 되돌리게 되어 있지만, 실제로 발동한 기록이 없다 | 일부러 깨진 태그로 배포해 롤백을 확인하는 `workflow_dispatch` 워크플로. 정기 실행까지는 필요 없다 | tasks/38 C1 |
| 🔶 | 한 번 하면 끝나는 사람 작업 | 옛 `AI_PUBLIC_TOKEN` 을 SSM·EAS 에서 지우기, secret scanning 켜기, 예산 알람 $100 → 실제 비용(c7i.xlarge 약 $163)에 맞추기 | 자동화보다 한 번 처리할 일. 예산은 `ops.tf` 의 `monthly_budget_usd` 한 줄 | tasks/38 B4·12-07 점검 |
| 🔶 | 문서와 실제 상태 | [`../19-deployment.md`](../19-deployment.md) 는 아직 «이미지 빌드·푸시까지만 자동, 배포는 수동» 이라고 적혀 있다(9행·135행). 실제로는 `deploy.yml` 이 자동 배포한다 | 문서 고침. 상태표 갱신 자동화는 §6-4 | `docs/19-deployment.md:9` |
| ⚪ | staging | 없음(C5) | 서버비가 두 배라 자동화가 아니라 비용 결정이다. 이 문서에서는 다루지 않는다 | |

---

## 2. Spring

스케줄 작업은 이미 많다 — outbox 발행(1초)·주간 리포트 발행(5초)·세션 타임아웃(1분)·outbox 보존 정리(1시간)·pose_data 파티션(매일 04:00)·고아 행 관측(매일 04:30)·트레이너 스트림 하트비트. 상태를 바꾸는 것에는 ShedLock 도 붙어 있다(#967). 그래서 «스케줄러가 없다» 는 문제는 아니고, 아래는 **빠진 것과 결과를 아무도 안 보는 것**이다.

### 2-1. 🔴 운영에서 피드 사진이 재배포 때 사라진다

`FeedPhotoStorage` 는 사진을 로컬 디렉터리에 쓴다(`feed-photo.dir: ${FEED_PHOTO_DIR:./data/feed-photos}`, `application.yml:205-207`). 개발 compose 는 `FEED_PHOTO_DIR: /data/feed-photos` 와 bind mount 를 준다(`docker-compose.yml:182·185`). **운영 compose 의 `shadowfit-backend` 에는 둘 다 없다** — 볼륨은 기준 영상(`/data/reference-videos`) 하나뿐이다(`docker-compose.prod.yml` 156~157행 근처). 그러면 사진은 컨테이너 안 `/app/data/feed-photos` 에 쌓이고, 새 이미지로 컨테이너를 다시 만들 때 함께 지워진다. 자동 배포가 켜진 뒤로는 main 에 머지할 때마다 일어난다. DB 의 피드 글은 남아 있으니 사진만 깨진 글이 된다.

**할 일**: 운영 compose 에 `FEED_PHOTO_DIR` 과 호스트 폴더 마운트를 넣는다(기준 영상과 같은 방식). 호스트 폴더는 데이터 EBS 쪽에 둔다. `prod-compose-check.yml` 에 «백엔드가 파일을 쓰는 경로는 모두 볼륨이어야 한다» 검사를 더하면 같은 실수가 다시 나지 않는다. ⚠️ 운영 호스트에서 실제로 사진이 사라졌는지는 확인하지 않았다 — 코드와 설정으로 본 결론이다.

### 2-2. 🟢 파일 저장소의 고아 파일 청소

사진 삭제는 전부 `deleteQuietly` 다(`GroupShareService.java:79·82`, `AdminInsightService.java:158·239`). 실패해도 로그만 남고 넘어가니, DB 에는 없는데 디스크에는 남은 파일이 생긴다. 반대로 DB 트랜잭션이 롤백돼도 파일은 이미 지워졌을 수 있다. `PoseDataOrphanMonitor` 와 같은 모양으로 **매일 디스크의 파일 이름과 DB 의 참조를 비교해 세는 작업**을 먼저 두고, 수가 쌓이면 지우는 쪽으로 올린다. 탈퇴 회원 사진이 남으면 «지체 없이 파기» 와 어긋나므로 기준 영상 폴더도 같이 본다.

### 2-3. 🟢 숫자를 세는 작업의 결과를 알람으로

`PoseDataOrphanMonitor` 는 고아 행을 **세기만** 하고 게이지로 낸다. 그런데 운영에서 Prometheus 는 기본으로 꺼져 있고(`obs` 프로파일), 알람은 호스트 스크립트 → CloudWatch 경로(`infra/host/alarm/publish-*.sh`)로만 온다. 즉 **지금 이 게이지는 아무도 안 본다.** 같은 처지인 것이 `@Async` 큐 넘침 횟수(#965), 주간 리포트의 `TEMPLATE_FALLBACK` 비율, outbox `PENDING` 의 가장 오래된 나이다. `publish-outbox-failed.sh` 처럼 SQL 몇 줄로 셀 수 있는 것은 같은 스크립트에 지표를 더하면 된다 — 새 도구가 필요 없다. tasks/38 C4 의 «앱 지표 알람» 과 같은 갈래다.

### 2-4. 🔶 기간 정지 해제

문서 40 R4 는 7일·30일 정지를 정했지만 정지·해제는 아직 구현 전이다(`ModerationActionType` 주석). 구현할 때 **만료된 정지를 푸는 일을 스케줄러로 할지, 로그인·요청 때 만료 시각을 비교할지**를 같이 정해야 한다. 비교 방식이면 스케줄러가 필요 없고 잠금도 필요 없어서 그쪽을 추천한다.

### 2-5. ⚪ 주간 리포트 미리 만들기

월요일 새벽에 지난주 리포트를 미리 만드는 안(a-2)은 2026-09-14 에 «조회할 때 만든다»(a-1)로 이미 정했다([`report-generation-llm.md`](./report-generation-llm.md) §14-2). 다시 볼 조건은 하나 — **푸시가 실제로 가게 되어 «주간 리포트 나왔어요» 알림을 보낼 때.** 그때는 알림을 누르자마자 LLM 문장이 보여야 하니 a-2 가 맞다. 그 전에는 그대로 둔다.

---

## 3. FastAPI(ai-server)

세션 정리(`session_reaper`)·죽은 워커 다시 띄우기(`entrypoint.sh`)는 이미 자동이다. CI(`ai-server-test.yml`)는 pytest, proto 재생성 diff 검사, 워커 감시 셸 테스트를 돌리고, CD 는 이미지에 Trivy 를 돌린다. 그런데 CI 는 **«기능이 맞는가» 만 보고, «느려졌는가»·«판정이 바뀌었는가»·«실제 컨테이너에서 도는가» 는 안 본다.** 지금까지 그 셋은 사람이 손으로 쟀다.

### 3-1. 🟢 정확도 결과 CSV 를 만드는 단계 자동화

`scripts/accuracy_report.py` 는 «사람 라벨 CSV» 와 «AI 결과 CSV» 를 비교한다. 그런데 **AI 결과 CSV 를 만드는 스크립트가 저장소에 없다** — 문서 머리말대로 «같은 영상을 실제 경로로 돌려 AI 출력을 기록» 하는 일이 사람 몫이다. 영상 폴더를 받아 분석기를 직접 돌려 결과 CSV 를 쓰는 스크립트를 하나 두면, 라벨이 있는 영상이 늘어날 때마다 숫자가 바로 나온다.

여기까지 되면 다음은 **분석 규칙을 바꾼 PR 에서 정확도가 떨어졌는지 CI 가 알려 주는 것**이다. 영상은 라이선스 때문에 커밋할 수 없으니([`e2e-regression-detector-seam.md`](./e2e-regression-detector-seam.md) §1), 영상 대신 **영상에서 뽑은 관절 좌표**를 고정 입력으로 쓴다 — 그 문서가 정한 방향(B, 검출기 뒤에서 갈아끼우기)과 같다. ADR-0014 대로 관절 인식이 폰으로 가면 서버 입력이 원래 관절 좌표라, 이 방식이 실제 경로와 더 가까워진다.

### 3-2. 🔶 기준 영상 처리 실패 알림

관리자가 올린 mp4 에서 기준 동작을 뽑는 일은 ai-server 가 하고, 결과는 Spring 이 `exercises.reference_extraction_status`(`EXTRACTING`·`READY`·`FAILED`)에 남긴다(`ReferenceExtractionStatusService`, `PoseDataService.saveReferencePoses`). 실패하면 관리자가 화면을 열어야만 알고, AI 가 콜백을 끝내 안 보내면 `EXTRACTING` 에 그대로 멈춘다. §2-3 과 같은 스크립트에 «`FAILED` 수» 와 «한 시간 넘게 `EXTRACTING` 인 수» 를 더하면 된다. 관리자 업로드가 드물어서 우선순위는 낮다.

### 3-3. 🟢 프레임 처리 시간 회귀 검사

프레임당 처리 시간(서버급 15~17.6ms, EC2 m6i.large 20~24ms)은 `loadtest/` 로 **사람이 AWS 에서 재서 얻은 값**이다([`ai-load-budget.md`](./ai-load-budget.md)). `app/core/` 를 바꾼 PR 에서 느려져도 지금은 알 수 없다. 고정 프레임 수십 장으로 탐지·분석을 N 번 돌려 ms 를 재는 작업을 CI 에 둔다. GitHub 러너는 값이 흔들리므로 절대값으로 판정하지 않고, **같은 작업 안에서 main 과 PR 을 번갈아 재서 비율로 비교**한다. 처음에는 30% 넘게 느려지면 경고만 내고, 흔들림 폭을 본 뒤 기준을 정한다. `app/core/**`·`requirements.txt` 가 바뀐 PR 에서만 돈다.

### 3-4. 🟢 실제 컨테이너 시험 — 워커 재기동과 요청 제한

워커 재기동(D5)은 가짜 uvicorn 시험 9건(`tests/entrypoint_supervise_test.sh`)으로만 확인했다. `loadtest/measure_ai_worker_kill_recovery.sh` 가 있지만 **실제 컨테이너로는 아직 안 돌렸다**(tasks/38 D5). CI 에서 compose 로 ai-server·ai-nginx 를 띄워 워커 하나를 죽이고, 정해진 시간 안에 healthcheck 가 다시 healthy 가 되는지 본다.

같은 작업에 **앞단 Caddy(`infra/edge`)까지 띄워 한 출발지에서 초당 20회를 넘겼을 때 429 가 나오는지**를 넣는다. 공격 지점 점검(PR #1013 §1)에서 찾은 «앞단 뒤에서 `limit_req` 가 사설 대역 면제로 꺼짐» 은 설정을 고친 뒤에도 앞단 구성을 바꾸면 다시 생길 수 있는 종류라, 시험으로 묶어 두는 것이 맞다.

### 3-5. 🔶 관절 좌표 고정 기대값 테스트

`mediapipe==0.10.21` 은 지금 코드가 쓰는 solutions API(`mp.solutions.pose`)가 남아 있는 **마지막 버전**이다. 올리려면 Tasks API(PoseLandmarker)로 옮겨야 한다(`requirements.txt` 주석, #606 계열). 온디바이스 A안(ADR-0014)도 폰에서 관절을 뽑으니 같은 질문이 생긴다 — **탐지기를 바꾸면 같은 사진에서 나오는 관절 좌표가 얼마나 달라지고, 판정이 얼마나 흔들리는가.** 고정 이미지 몇 장의 관절 좌표를 기대값으로 저장하고 허용 오차 안인지 보는 테스트를 두면, 그때 숫자로 비교할 수 있다. 이미지는 라이선스 문제가 없는 직접 촬영본이어야 한다. A안을 시작할 때 같이 한다.

### 3-6. 🔶 Trivy 를 막는 검사로 전환

이미지 취약점 검사는 지금 **결과만 남기고 배포를 막지 않는다**(`cd-ai-server.yml`, `--exit-code 0`). 워크플로 주석도 «분류가 끝나면 1 로 바꾼다» 고 적는다. 무시 목록(`.trivyignore`)의 항목마다 근거와 재검토 날짜를 달고, 날짜가 지나면 CI 가 다시 알리게 하면 막는 검사로 바꿔도 운영 부담이 작다. backend·admin-web 이미지도 같은 방식이다.

### 3-7. 🔶 정적 검사

개발 의존성이 pytest 하나뿐이다(`requirements-dev.txt`). 린트(ruff)·타입 검사(mypy)가 없다. 비동기 코드(gRPC·콜백 풀)가 많아서 `await` 빠뜨림, 안 쓰는 import, 잘못된 타입 같은 것을 ruff 만 넣어도 꽤 잡는다. 처음에는 경고만 내고 기존 위반을 정리한 뒤 실패로 올린다.

### 3-8. ⚪ 기준 데이터의 출처 기록

`reference_data/`·`analysis_data/`(`_filtered_v2`~`_v4` 등)는 손으로 생성해 커밋한다(`scripts/generate_reference_squat.py` 등). 원본 영상은 라이선스 때문에 커밋할 수 없어 재생성까지는 못 한다. 대신 생성 스크립트가 JSON 안에 **스크립트 커밋, 설정값, 생성 날짜**를 같이 쓰게 하면 «이 기준 데이터가 어떤 설정으로 만들어졌나» 를 나중에 추적할 수 있다.

---

## 4. 데이터 파이프라인

흐름은 이렇다. 앱 → ai-server 가 rep 마다 판정 → gRPC 콜백으로 Spring 이 `pose_data`(월 파티션)·세션 결과 저장 → outbox 로 후속 처리(피드·푸시·삭제·주간 리포트) → 매일 mysqldump 를 S3 로. `pose_data` 는 개인정보라 이번 달 + 지난 1개월만 두고 파티션째 지운다.

### 4-1. 🔴🟢 파티션 스케줄러가 멈추면 지워야 할 데이터가 조용히 남는다

`PoseDataPartitionScheduler` 는 매일 2개월 앞 파티션을 `pfuture` 에서 떼어 만들고(`REORGANIZE PARTITION pfuture`, 100~107행), 보존 기간이 지난 월을 `DROP` 한다(83~91행). `pfuture` 는 `VALUES LESS THAN MAXVALUE` 라(`V1__baseline.sql:225`) 스케줄러가 두 달 넘게 멈춰도 **INSERT 는 실패하지 않고 `pfuture` 로 들어간다.** 그 행은 월 파티션이 아니라 DROP 대상이 되지 않으니, 보존 기간이 지나도 지워지지 않는다. 나중에 스케줄러가 살아나면 큰 `pfuture` 를 `REORGANIZE` 하느라 오래 잠근다.

**할 일**: §2-3 스크립트에 두 값을 더한다 — `pfuture` 의 행 수(정상이면 0), 가장 오래된 월 파티션이 보존 기준보다 오래됐는지. 둘 중 하나라도 어긋나면 알람. SQL 은 `information_schema.PARTITIONS` 조회 한 번이다.

### 4-2. 🟢 DB 밖 파일은 백업이 없다

`mysql-backup.sh` 는 mysqldump 만 한다. 피드 사진(§2-1 을 고친 뒤의 호스트 폴더)과 기준 영상 폴더는 **백업 대상이 아니다.** 12-05 복구 훈련은 인스턴스와 데이터 EBS 를 지우고 DB 만 되살렸으니, 그때 파일이 있었다면 사라졌을 것이다. 같은 타이머에서 두 폴더를 `aws s3 sync` 하면 된다(삭제 반영 여부는 탈퇴·삭제와 맞춰 `--delete` 로). 복구 훈련 문서에 «파일도 되살아나는지» 한 줄을 더한다.

### 4-3. 🔶 binlog 반출(RPO 하루 → 분 단위)

이미 [`binlog-shipper-ops.md`](./binlog-shipper-ops.md) 에서 방향(서버 옆 업로더 직접 구현)까지 정하고 D1~D8 채택을 기다린다. 이 문서에서 새로 더할 것은 없다. 다만 §1 의 «주간 복구 확인» 을 먼저 만들어 두면, binlog 를 넣을 때 «덤프 + binlog 재생» 까지 같은 작업으로 확인할 수 있다.

### 4-4. 🔶 사용자 행동 지표를 DB 에서 바로 뽑기

tasks/38 12-07 점검에 «가입 → 첫 운동 → 7일 재방문을 못 본다» 가 있다. 외부 분석 도구를 넣기 전에, **이미 DB 에 있는 가입일·세션 기록만으로** 매일 한 번 묶음 숫자(그날 가입자 중 첫 운동까지 간 수, 7일 안에 다시 온 수)를 작은 집계 표에 쌓을 수 있다. 관리자 웹의 일별 통계(`AdminInsightService.daily`)는 조회할 때마다 다시 계산하는데, 지난날 숫자는 바뀌지 않으니 집계 표로 빼면 조회도 가벼워진다. `pose_data` 는 쓰지 않으므로 보존 기간과 부딪히지 않는다. 베타 사용자를 받기 전에 있으면 좋고, 없어도 출시는 막지 않는다.

---

## 5. 프론트

CI(`frontend-test.yml`)는 타입 검사(`tsc --noEmit`), 노드 테스트 15개(`lib/motion/run-tests.cjs` + `*.test.cjs` 14개), jest 화면 테스트까지 돈다. 비어 있는 곳은 **백엔드와의 계약, 빌드·배포, 린트**다.

### 5-1. 🟢 REST API 타입을 백엔드에서 생성한다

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

---

## 6. AI(LLM)에 맡길 만한 일

주간 리포트(Gemini)에 이미 쓰는 틀 — **집계 숫자만 넣고, 출력 형식을 강제하고, 검증에 실패하면 템플릿으로** — 을 그대로 가져다 쓸 수 있는 곳이다. 모두 «사람이 결정하고 AI 는 정리만» 하는 모양이라 틀려도 피해가 작다.

| 상태 | 항목 | 내용 |
|---|---|---|
| 🟢 | 6-1. 배포 실패 진단 | `deploy.yml` 이 실패하면 실패 단계 로그와 관련 `iam.tf`·`deploy.sh` 일부를 넘겨 «원인 후보·확인할 명령» 을 PR 댓글이나 Discord 로. 고치지는 않는다 |
| 🟢 | 6-2. 알람 설명 | `alert_forwarder.py` 가 Discord 로 보내기 전에 최근 지표·로그 몇 줄을 붙여 «무슨 일인지, 먼저 볼 곳» 한두 줄 |
| 🔶 | 6-3. 신고 콘텐츠 1차 분류 | 신고된 캡션·응원에 «욕설/혐오/스팸/문제없음» 표시를 미리 달아 관리자 검수 화면에. 숨김 결정은 사람이 한다. 사용자 글이 외부로 나가므로 무료 티어(입력 학습 가능)는 안 되고 처리방침 위탁 항목도 고쳐야 한다. R5 금칙어 필터는 아직 코드에 없다 |
| 🔶 | 6-4. 의존성 알림·문서 상태표 정리 | 매주 Dependabot 알림을 «앱 번들에 들어감/빌드만/영향 없음» 으로 나눈 요약 이슈, tasks/38 상태표 갱신 PR 초안. 상태표는 «main 코드에서 확인한 것만 올린다» 원칙이 있어 근거 줄을 반드시 달게 해야 한다 |

---

## 7. 추천 순서

1. **§2-1 피드 사진 볼륨** — 결함이고, 자동 배포가 돌 때마다 사진이 사라진다. compose 몇 줄.
2. **§1 Terraform plan 매일 확인** — 지금 막힌 배포의 원인을 찾는 일과 같이 간다.
3. **§4-1 파티션 감시 + §2-3 앱 지표를 기존 호스트 스크립트에** — 새 도구 없이 «조용히 깨지는 곳» 을 한꺼번에 닫는다.
4. **§4-2 파일 백업 + §1 주간 복구 확인** — 백업을 «돈다» 에서 «되살아난다» 로.
5. **§3-3 처리 시간 회귀 + §3-4 실제 컨테이너 시험** — 손으로 재던 값을 CI 로 옮기고, 요청 제한 결함의 재발을 막는다.
6. **§3-1 정확도 결과 자동 생성** — 라벨 영상이 늘어나는 시점(E1)에 맞춘다. §3-5 는 온디바이스 A안을 시작할 때.
7. **§5-1 API 타입 생성 + §5-3 린트** — 프론트에서 가장 먼저. §5-2 EAS 자동화는 스토어 출시 준비와 같이.
8. 나머지(§2-2·2-4·3-2·3-6~3-8·4-4·§5-4~5-6·§6)는 출시 준비 상황을 보고.

## 8. 확인하지 못한 것

- 운영 호스트에서 피드 사진이 실제로 사라졌는지, 호스트에 남은 사진 폴더가 있는지.
- 백업 S3 버킷에 실제 덤프가 쌓이고 있는지(Actions·문서 기록만 봤다).
- `pfuture` 에 지금 행이 있는지.
