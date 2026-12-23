# MySQL 백업·복구 (소규모 베타용)

`scripts/backup/` 의 스크립트 둘로 **하루 한 번 논리 백업**을 뜨고, **되살려지는지 확인**한다. 소규모 베타(데이터가 작고 호스트 한 대)를 가정한 최소선이다.

> **이 문서가 약속하는 것과 못 하는 것**
>
> | | |
> |---|---|
> | ✅ 잃는 선 | **최대 약 5분** — 덤프(하루 1번) 뒤의 변경은 binlog 반출(5분마다)로 잇는다. 2026-12-17 부터. 반출이 멈추면 알람(`binlog-ship-missing`) |
> | ✅ 백업이 쓸 수 있는지 | 확인 모드로 임시 DB 에 부어 본다 — 파일이 있다는 것과 쓸 수 있다는 것은 다르다 |
> | ✅ 사고 직전 시각 복구(PITR) | `mysql-restore.sh --binlogs <dir> --until '<시각>'` — 잘못 지운 시각 직전까지. 2026-12-17 이후 덤프부터(덤프에 binlog 위치가 있어야 한다) — [`decisions/binlog-shipping.md`](./decisions/binlog-shipping.md) |
> | ❌ 호스트를 잃었을 때 | 백업이 같은 호스트에만 있으면 같이 사라진다. 밖으로 복사해야 한다(아래 «호스트 밖으로») |
> | ✅ 복구 **시간**(RTO) | **호스트를 통째로 잃은 뒤 6분 16초**(2026-12-05 실측, 아래 «복구 훈련 기록»). 단 DB 가 사실상 비어 있을 때다(33KB) — 데이터가 커지면 «부음» 단계가 늘어난다. 논리 덤프는 물리 백업보다 약 7배 느리다 |

## 파일

| 파일 | 하는 일 |
|---|---|
| `scripts/backup/mysql-backup.sh` | `shadowfit-mysql` 컨테이너를 `mysqldump --single-transaction` 으로 떠서 `.sql.gz` 로 저장. 끝까지 갔는지·압축이 멀쩡한지·너무 작지 않은지 검사하고, 보관 개수를 넘는 옛 파일을 지운다 |
| `scripts/backup/mysql-restore.sh` | 덤프를 되살린다. **기본은 확인 모드**(임시 DB 에 부어 테이블·행 수를 보여 주고 지움). `--into <db>` 는 실제 복구 |
| `scripts/backup/test-backup-restore.sh` | 일회용 MySQL 컨테이너로 위 둘을 왕복 시험(40건). CI(`backup-scripts-test.yml`)가 이 파일이 바뀔 때 돌린다 |
| `scripts/backup/files-backup.sh` | DB 밖 파일(피드 사진·기준 영상)을 5분마다 S3 `<BACKUP_S3_URI>/files/` 로. 새로 생기거나 바뀐 것만, 살아 있는 파일은 15일마다 다시(버킷이 30일 뒤 지우므로) |
| `scripts/backup/files-restore.sh` | 받아 온 파일을 호스트 폴더로 되돌린다 — **DB 가 가리키는 것만** |
| `scripts/backup/pre-migration-backup.sh` | `deploy.sh` 가 부른다. 배포할 이미지에 새 마이그레이션이 있으면 먼저 덤프. 실패하면 배포를 멈춘다 |
| `scripts/backup/verify-latest-dump.sh` | 매주(일 04:30 KST) 최신 덤프를 일회용 MySQL 에 부어 운영과 대조. 8일째 성공이 없으면 알람 |
| `scripts/backup/test-backup-bundle.sh` | 위 넷의 시험(실제 MySQL, 가짜 aws). 같은 CI 에서 돈다 |

비밀번호는 호스트 명령행·환경에 올리지 않는다 — 컨테이너 안의 `MYSQL_ROOT_PASSWORD` 를 컨테이너 안에서만 쓴다.

## 설정

호스트(EC2)에서 하루 한 번. 예: root 의 crontab(`sudo crontab -e`)

```cron
# 매일 03:10 — 오래된 것은 14개까지 보관(기본값)
10 3 * * * BACKUP_DIR=/var/backups/shadowfit /opt/shadowfit/scripts/backup/mysql-backup.sh >> /var/log/shadowfit-backup.log 2>&1
```

| 환경변수 | 기본 | 뜻 |
|---|---|---|
| `MYSQL_CONTAINER` | `shadowfit-mysql` | 덤프할 컨테이너 |
| `MYSQL_DATABASE` | `shadowfit` | 덤프할 DB |
| `BACKUP_DIR` | `/var/backups/shadowfit` | 보관 위치 |
| `BACKUP_KEEP` | `14` | 최신 N 개만 남김 |
| `BACKUP_S3_URI` | (없음) | 예: `s3://버킷/shadowfit` — 설정하면 백업 직후 복사한다 |
| `BACKUP_MIN_BYTES` | `1024` | 이보다 작으면 실패로 본다(빈 DB 를 뜬 경우) |

종료 코드: `0` 성공 · `1` 실패 · `2` 이미 실행 중 · `3` 로컬은 성공했으나 S3 전송 실패.

**실패를 알아채는 방법은 이 스크립트에 없다.** 위 cron 은 로그만 남긴다. 최소한 `/var/log/shadowfit-backup.log` 의 마지막 줄과 `ls -l /var/backups/shadowfit` 의 날짜를 주 1회 눈으로 볼 것. 외부 알림(백업이 안 돌면 알려 주는 서비스)을 붙이는 것은 별도 일이다.

**디스크:** 보관 개수 × 덤프 크기만큼 쓴다. `pose_data` 가 가장 빨리 커지는 표다. 처음 몇 주는 덤프 크기를 보면서 `BACKUP_KEEP` 와 디스크를 정할 것.

## 호스트 밖으로 (S3)

`BACKUP_S3_URI` 를 설정하면 백업 직후 `aws s3 cp` 로 복사한다.

**실제 AWS 로 확인한 것 (2026-11-21)**

| | 결과 |
|---|---|
| 실패 경로 | ✅ 진짜 aws CLI·진짜 S3 에 요청이 가서 `PutObject` 가 `AccessDenied` 로 거절됐고, 스크립트는 **종료 코드 3**으로 끝났으며 **로컬 백업은 남았다** |
| 성공 경로 | ⬜ **못 했다.** 그때 쓴 자격 증명(`shadowfit-loadtest-temp`)이 읽기만 되고 쓰기는 안 돼서(`s3:PutObject` 불허) 올라가는 것까지 보지 못했다 |
| Windows 주의 | `aws.exe` 는 Git Bash 식 경로(`/c/Users/…`)를 못 읽는다(`path does not exist`). 운영 호스트는 리눅스라 해당 없고, 윈도에서 시험할 때만 `BACKUP_DIR=C:/Users/…` 로 줄 것 |

**성공 경로는 아직 미확인이다.** 쓰기가 되는 자격 증명(인스턴스 역할 권장)으로 첫 운영 실행 때 확인할 것:
1. 호스트에 aws CLI 가 있고 자격 증명이 있는가(인스턴스 역할 권장 — 키를 파일로 두지 않는다)
2. 해당 버킷에 `s3:PutObject` 가 허용되는가(복구용으로 `s3:GetObject`·`ListBucket` 도 필요하다)
3. 종료 코드가 `0` 이고 버킷에 파일이 실제로 올라왔는가

## 복구를 «확인»한다 (매주 자동 + 손으로)

매주 `shadowfit-restore-verify.timer` 가 최신 덤프를 일회용 MySQL 에 부어 본다(2026-12-23 구현, 운영에서 돈 기록은 아직 없다). 결과: `journalctl -u shadowfit-restore-verify`,
지금 돌리기: `systemctl start shadowfit-restore-verify.service`. **S3 사본을 내려받는 경로는 안 본다** — 호스트는 버킷을 읽지 못한다. 그건 아래 훈련의 몫이다.

손으로 하려면:

```bash
# 가장 최근 덤프를 임시 DB 에 부어 보고 지운다 — 운영 DB 는 건드리지 않는다
LATEST=$(ls -1 /var/backups/shadowfit/shadowfit-*.sql.gz | sort | tail -1)
/opt/shadowfit/scripts/backup/mysql-restore.sh "$LATEST"
```

출력에서 볼 것: ① `부음 완료: N초` — **이 값이 논리 복구 시간의 하한이다.** 적어 둘 것 ② 테이블 수와 행 수가 운영과 비슷한가 ③ `마지막 Flyway 마이그레이션` 이 현재 배포 버전과 맞는가 ④ 마지막 줄 `확인 완료`.

| 날짜 | 덤프 크기 | 부음 시간(초) | 행 합계 | 비고 |
|---|---|---|---|---|
| 2026-12-05 | 32,999B | 2 | 112 | 운영 호스트, S3 사본(일회용 presigned URL)으로. 전체 5.8초. Flyway V42 일치 |

## 실제 복구 (호스트를 잃었을 때)

새 호스트에서 운영 compose 를 올리고 MySQL 만 뜬 상태에서 한다. **백엔드는 아직 올리지 않는다** — 복구 중에 쓰기가 들어오면 덤프 시점과 섞인다.

1. MySQL 만 올린다: 호스트에서 `deploy.sh --mysql-only <번들 키>` (번들은 배포 버킷 `bundles/` 의 최신). 태그·인증서·타이머를 건드리지 않고,
   백업 타이머도 켜지 않는다(빈 DB 를 «최신 백업» 으로 올리지 않게). 손으로 하려면 `docker compose up -d mysql`.
2. S3(또는 보관해 둔 곳)에서 가장 최근 덤프를 내려받는다.
3. S3 의 파기 기록 `<BACKUP_S3_URI>/erasures/member_erasures.tsv` 도 내려받는다 — 덤프 뒤에 탈퇴한 회원을 다시 지우는 데 쓴다
   ([`decisions/erasure-survives-restore.md`](./decisions/erasure-survives-restore.md)). **빠뜨리면 탈퇴한 회원이 되살아난다.**
3-1. S3 의 binlog 도 받는다: `aws s3 sync <BACKUP_S3_URI>/binlog/<옛 서버 uuid>/ ./binlogs/` — uuid 폴더가 여럿이면
   덤프 시각 뒤에 파일이 있는 폴더(옛 호스트의 것)다. 덤프 머리말의 `SOURCE_LOG_FILE` 이 그 폴더에 있어야 한다.
4. `mysql-restore.sh <덤프> --into shadowfit --binlogs ./binlogs --erasures member_erasures.tsv` — 빈 DB 면 `--force` 없이 된다.
   덤프 뒤 마지막 반출(최대 5분 전)까지 재생한다. 사람 실수(잘못된 DELETE 등)를 되돌릴 때는 `--until 'YYYY-MM-DD HH:MM:SS'`(KST) 로 그 직전에서 멈춘다 —
   이때는 운영 DB 를 덮지 말고 다른 DB(`--into shadowfit_pitr`)에 되살려 필요한 행만 옮긴다.
   덤프가 V44 전이라 `member_erasures` 표가 없다고 나오면, 6번(백엔드 기동) 뒤에 `mysql-restore.sh --erasures member_erasures.tsv --into shadowfit` 를 한 번 더. 그다음 백엔드를 한 번 재시작한다
   (기동 때 재삭제가 돈다 — 재시작하지 않으면 매일 04:40 실행까지 기다린다).
4-1. **파일을 되돌린다 — 백엔드를 올리기 전에.** 자기 자격으로 `aws s3 sync <BACKUP_S3_URI>/files/ ./files/` 를 받아 호스트로 옮기고
   `/opt/shadowfit/backup/files-restore.sh ./files`(새 호스트에 아직 없으면 `releases/<번들>/scripts/backup/` 의 것). DB 가 가리키는 사진·영상만 되돌린다.
   S3 에는 탈퇴 회원·지운 글의 사진이 최대 37일 남아 있으므로 **폴더를 통째로 복사하지 않는다.** 덤프 뒤에 탈퇴한 회원의 사진은 여기서 돌아왔다가
   6번 기동 때 회원과 함께 다시 지워진다.
5. 출력의 행 수·Flyway 버전·«되살아난 탈퇴 회원 N명» 을 확인한다.
6. 백엔드를 올린다 — Actions «Deploy — prod 호스트» 를 **태그 없이** Run workflow. 태그는 배포 버킷의 `state/state.env` 사본에서,
   인증서는 `caddy/` 사본에서 이어받는다. 덤프 시점보다 새 마이그레이션이 있으면 기동 로그에서 Flyway 가 올리는 것을 확인한다.
   기동 로그에 «되살아난 탈퇴 회원 재삭제 — N/N명» 이 4번의 수와 같은지 본다(ErasureReplayService).
7. 사용자에게 «마지막 반출 이후(최대 약 5분)의 기록은 사라졌다» 를 알린다. binlog 를 못 받았으면 «마지막 백업 이후» 다.

## 복구 훈련 기록 — 호스트 통째 유실 (2026-12-05)

**시나리오**: 인스턴스와 데이터 EBS 를 둘 다 잃었다. 남은 것은 S3 백업·Terraform(state 는 S3)·SSM 시크릿뿐.
**방법**: `terraform apply -replace=aws_instance.app -replace=aws_ebs_volume.data` 로 실제로 지우고 새로 만들었다.
복구된 데이터와 «새 호스트에서 Flyway 가 다시 만든 데이터» 를 구분하려고, 직전에 운영 DB 에 표식 테이블(`drill_marker`)을 넣고 백업을 떴다.

| 단계 | 끝난 시각(경과) | 걸린 시간 |
|---|---|---|
| 0. 교체 시작 (`terraform apply`) | 0초 | |
| 1. 인스턴스·데이터 볼륨·연결 교체, 고정 IP 재연결 | 101초 | 101초 |
| 2. 새 호스트 SSM 연결·부트스트랩(Docker·볼륨 포맷·마운트) | 159초 | 58초 |
| 3. 배포(`deploy.sh`, 이미지 태그 수동 지정) — 이미지 pull·기동·인증서 재발급 | 309초 | 150초 |
| 4. 백엔드 정지 → S3 덤프로 `--into shadowfit --force` → 표식 행 확인 → 백엔드 기동·healthy | 약 360초 | 약 50초(부음 3초) |
| 5. 밖에서 `https://api.`·`ai.…/health` 200 | **376초** | |

- **RTO 6분 16초**(사람의 «교체하자» 결정부터. 장애 감지 시간은 빠져 있다).
- **감지**: `*-api-down`·`*-ai-down` 알람이 서비스가 끊긴 뒤 약 3.5~4분에 Discord 로 왔다 → 감지까지 넣으면 약 10분.
- **RPO**: 이번엔 직전 수동 백업이라 약 1분. 평소에는 **최대 하루**(백업 주기).
- 확인: 표식 행 존재, 행 합계 113(표식 1 포함), Flyway V42 «up to date», 컨테이너 5개 healthy. 끝난 뒤 표식 테이블은 지웠다.

**훈련에서 드러난 것 → 고친 것** (2026-12-05, 코드만. ⚠️ 다음 훈련에서 실제로 확인할 것)
1. ~~새 호스트의 첫 배포에 이미지 태그를 사람이 넣어야 한다~~ → `deploy.sh` 가 성공할 때마다 `state.env` 를 배포 버킷 `state/` 에 올리고, 로컬에 없으면 거기서 읽는다.
2. ~~인스턴스 ID 가 바뀌어 `DEPLOY_INSTANCE_ID` 를 손으로 고쳤다~~ → 워크플로가 태그(`Name`·`Project`)로 인스턴스를 찾는다. 못 찾으면 변수로 물러선다.
3. ~~«MySQL 만 먼저» 가 `deploy.sh` 로 안 된다~~ → `deploy.sh --mysql-only` (위 1단계).
4. ~~인증서가 데이터 볼륨과 같이 사라져 다시 받았다~~ → 배포 성공 때마다 `/mnt/shadowfit/caddy` 를 배포 버킷 `caddy/` 에 올리고, 새 호스트에 없으면 내려받는다.
   사본이 오래돼 만료됐으면 Caddy 가 그때 새로 받는다(해 없음). 갱신분은 다음 배포 때 올라간다.

권한(`infra/terraform/iam.tf`): 호스트 역할에 배포 버킷 `state/*`·`caddy/*` 읽기·쓰기와 `caddy/` 목록, 배포 역할에 `ec2:DescribeInstances`.
**`terraform apply` 전에는** 사본 저장이 «⚠️ 실패» 로그만 남기고(배포는 성공), 인스턴스 조회는 `DEPLOY_INSTANCE_ID` 로 물러선다.

## 시험

```bash
bash scripts/backup/test-backup-restore.sh   # docker 필요. 약 2분
```

한글·이모지·BLOB·파티션 테이블·트리거·함수가 왕복 뒤에 그대로인지, 덮어쓰기 보호·보관 개수·잠금·잘못된 입력을 본다. **S3 경로와, 같은 초에 두 번 도는 경우(같은 파일 이름을 덮어쓴다 — 하루 한 번이면 일어나지 않는다)는 시험하지 않는다.**
