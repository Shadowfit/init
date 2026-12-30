# MySQL 백업·복구

매일 DB 전체를 덤프하고, 그 사이의 변경과 업로드된 사진·영상은 5분마다 S3로 보냅니다. 서버를 잃어도 최대 약 5분의 기록만 잃도록 구성했습니다.

| 항목 | 현재 |
|---|---|
| 잃을 수 있는 데이터(RPO) | 최대 약 5분. binlog 전송이 30분 동안 멈추면 알람 |
| 복구에 걸리는 시간(RTO) | 서버를 통째로 잃었을 때 6분 16초(2026-12-05 훈련, DB 덤프 33KB) |
| 특정 시점으로 복구 | 가능. 2026-12-17 이후 덤프부터 |
| 보관 | 서버에 최근 14개, S3에도 저장 |
| 디스크 스냅숏 | 매일 03:40~04:40(KST), 최근 7개. `terraform apply` 뒤부터 |

훈련 당시 DB는 거의 비어 있었습니다. 데이터가 늘면 덤프를 넣는 시간이 길어집니다. 큰 DB로 측정했을 때 이 방식은 물리 백업보다 약 7배 느렸습니다([측정 결과](./decisions/backup-restore-rto-rpo.md)).

## 구성

| 스크립트 | 하는 일 |
|---|---|
| `scripts/backup/mysql-backup.sh` | 덤프를 만들고 압축 상태와 크기를 확인한 뒤 S3로 전송. 오래된 파일 삭제 |
| `infra/host/db/ship-binlogs.sh` | 5분마다 binlog를 S3로 전송 |
| `infra/host/erasure/export-erasures.sh` | 5분마다 탈퇴한 회원 목록과 건강정보 동의를 거둔 회원 목록을 S3로 전송 |
| `scripts/backup/mysql-restore.sh` | 덤프를 복구하거나, 임시 DB에 넣어 확인 |
| `scripts/backup/files-backup.sh` | 5분마다 새로 생기거나 바뀐 피드 사진과 기준 영상을 S3로 전송. S3에서 30일 뒤 지워지므로 15일마다 다시 전송 |
| `scripts/backup/files-restore.sh` | 내려받은 파일 중 DB가 가리키는 것만 복구 |
| `scripts/backup/pre-migration-backup.sh` | 새 마이그레이션이 있는 배포 직전에 덤프. 실패하면 배포를 중단 |
| `scripts/backup/verify-latest-dump.sh` | 매주 일요일 04:30(KST)에 최신 덤프를 임시 MySQL에 넣어 운영 DB와 비교 |
| `scripts/backup/test-backup-restore.sh` | 임시 MySQL에서 백업과 복구를 시험 |
| `scripts/backup/test-binlog-pitr.sh` | 특정 시점 복구를 시험 |
| `scripts/backup/test-backup-bundle.sh` | 파일 백업·복구, 배포 직전 백업, 주간 확인을 시험 |

배포할 때 `deploy.sh`가 systemd 타이머를 설치합니다. 덤프는 매일 03:10(KST)에 만듭니다. 서버는 S3에 쓰기만 할 수 있습니다. 서버가 해킹되어도 백업을 읽거나 지우지 못하게 하기 위해서입니다. 복구할 때는 담당자가 자신의 AWS 권한으로 파일을 내려받습니다.

### 설정

| 환경 변수 | 기본값 | 내용 |
|---|---|---|
| `MYSQL_CONTAINER` | `shadowfit-mysql` | 백업할 컨테이너 |
| `MYSQL_DATABASE` | `shadowfit` | 백업할 DB |
| `BACKUP_DIR` | `/var/backups/shadowfit` | 서버에서 저장할 위치 |
| `BACKUP_KEEP` | `14` | 보관할 개수 |
| `BACKUP_S3_URI` | 없음 | S3 주소. 비어 있으면 전송하지 않음 |
| `BACKUP_MIN_BYTES` | `1024` | 이보다 작으면 실패로 처리 |

`mysql-backup.sh`의 종료 코드는 `0` 성공, `1` 실패, `2` 이미 실행 중, `3` S3 전송 실패입니다. `3`이면 서버에는 백업이 남아 있습니다.

### 상태 확인

```bash
systemctl list-timers 'shadowfit-*'
journalctl -u shadowfit-backup
sudo systemctl start shadowfit-backup.service   # 지금 백업
```

백업이 26시간 동안 성공하지 못하면 Discord로 알람이 옵니다. 파일 전송은 30분, 주간 확인은 8일 동안 성공하지 못하면 알람이 옵니다.

## 복구할 수 있는지 확인하기

백업 파일이 있어도 복구할 수 없다면 소용이 없습니다. 매주 `shadowfit-restore-verify.timer`가 최신 덤프를 임시 MySQL에 넣어 Flyway 버전, 테이블, 회원 수를 운영 DB와 비교합니다. 2026-12-23에 만들었고 운영에서 실행한 기록은 아직 없습니다. 서버는 S3를 읽을 수 없어, S3에서 내려받는 과정은 확인하지 못합니다.

```bash
journalctl -u shadowfit-restore-verify                  # 결과 보기
sudo systemctl start shadowfit-restore-verify.service   # 지금 확인
```

직접 확인할 때는 다음 명령을 씁니다. 운영 DB는 바뀌지 않습니다.

```bash
LATEST=$(ls -1 /var/backups/shadowfit/shadowfit-*.sql.gz | sort | tail -1)
/opt/shadowfit/backup/mysql-restore.sh "$LATEST"
```

다음 내용을 봅니다.

- 덤프를 넣는 데 걸린 시간
- 테이블과 행 수가 운영 DB와 비슷한지
- 마지막 Flyway 버전이 현재 배포한 버전과 맞는지
- 마지막 줄에 `확인 완료`가 나오는지

| 날짜 | 덤프 크기 | 넣는 시간 | 행 수 | 비고 |
|---|---:|---:|---:|---|
| 2026-12-05 | 32,999B | 2초 | 112 | S3에서 내려받은 덤프. 전체 5.8초, Flyway V42 일치 |

## 실제 복구 (호스트를 잃었을 때)

새 서버를 만든 뒤 아래 순서로 진행합니다. 복구 중에 새 데이터가 들어오면 섞이므로 백엔드는 마지막에 켭니다.

1. **MySQL만 실행합니다.** 배포 버킷의 최신 번들로 `deploy.sh --mysql-only <번들 키>`를 실행합니다.
2. **최신 덤프를 내려받습니다.**
3. **탈퇴한 회원 목록을 내려받습니다.** S3의 `erasures/member_erasures.tsv`입니다. 이 파일이 없으면 덤프 이후에 탈퇴한 회원이 되살아납니다([설계](./decisions/erasure-survives-restore.md)). 같은 폴더의 `health_withdrawals.tsv`도 받습니다. 없으면 덤프 이후에 건강정보 동의를 거둔 회원의 키·몸무게가 되살아납니다.
4. **binlog를 내려받고 복구합니다.** 덤프에 적힌 `SOURCE_LOG_FILE`이 들어 있는 폴더를 고릅니다.

   ```bash
   aws s3 sync <BACKUP_S3_URI>/binlog/<이전 서버 uuid>/ ./binlogs/
   mysql-restore.sh <덤프> --into shadowfit --binlogs ./binlogs --erasures member_erasures.tsv --health-withdrawals health_withdrawals.tsv
   ```

5. **결과를 확인합니다.** 행 수, Flyway 버전, 되살아난 탈퇴 회원 수를 봅니다. 그다음 이용 기록을 비웁니다. 덤프 이후에 동의를 거둔 회원의 기록이 되살아나기 때문입니다. 이용 기록 수집은 선택 동의라 모두 끄고 다시 받아도 운동에는 영향이 없습니다. V64보다 오래된 덤프에는 이 표가 없어 건너뜁니다.

   ```sql
   DELETE FROM app_events;
   UPDATE member_consents SET withdrawn_at = NOW(), active = NULL WHERE consent_type = 'USAGE_ANALYTICS' AND active = TRUE;
   ```

6. **사진과 영상을 복구합니다.** 백엔드를 켜기 전에 합니다. 자신의 AWS 권한으로 내려받아 서버로 옮긴 뒤 실행합니다. 새 서버에 스크립트가 아직 없으면 `releases/<번들>/scripts/backup/`에 있는 것을 씁니다.

   ```bash
   aws s3 sync <BACKUP_S3_URI>/files/ ./files/
   /opt/shadowfit/backup/files-restore.sh ./files
   ```

   S3에는 탈퇴한 회원과 삭제한 글의 사진이 최대 37일 남아 있습니다. 폴더를 통째로 복사하지 말고, DB가 가리키는 파일만 복구하는 이 스크립트를 씁니다. 덤프 이후에 탈퇴한 회원의 사진은 7번에서 회원과 함께 다시 삭제됩니다.
7. **백엔드를 켭니다.** GitHub Actions에서 «Deploy — prod 호스트»를 태그 없이 실행합니다. 이전에 쓰던 이미지 버전과 인증서는 S3에서 가져옵니다. 백엔드가 시작되면서 되살아난 탈퇴 회원을 다시 삭제합니다. 로그의 «되살아난 탈퇴 회원 재삭제» 숫자가 5번과 같은지 확인합니다.
8. **사용자에게 알립니다.** 마지막 전송 이후 최대 5분의 기록이 사라졌다고 안내합니다. binlog를 받지 못했다면 마지막 덤프 이후의 기록이 사라집니다.

덤프가 V44보다 오래됐다면 `member_erasures` 테이블이 없습니다. 이때는 7번에서 백엔드를 켠 뒤 `mysql-restore.sh --erasures member_erasures.tsv --into shadowfit`을 실행하고 백엔드를 다시 시작합니다. V59보다 오래된 덤프의 `health_consent_withdrawals`도 같은 방법으로 `--health-withdrawals`를 씁니다.

### 디스크 스냅숏으로 복구

덤프와 binlog를 쓸 수 없을 때의 대안입니다. AWS가 매일 데이터 디스크를 통째로 복사해 두므로, 서버의 백업 스크립트가 모두 고장 나도 남아 있습니다. 대신 최대 하루치 기록을 잃습니다. 덤프와 binlog가 멀쩡하면 위 순서를 씁니다.

1. **스냅숏을 고릅니다.**

   ```bash
   aws ec2 describe-snapshots --owner-ids self --filters Name=tag:Name,Values=shadowfit-prod-data-daily Name=status,Values=completed --query 'sort_by(Snapshots,&StartTime)[].[SnapshotId,StartTime]' --output text
   ```

2. **그 스냅숏으로 디스크와 서버를 만듭니다.** `terraform plan -var data_snapshot_id=<스냅숏>`에서 새 디스크의 `snapshot_id`를 확인하고 적용합니다. 옛 디스크가 남아 있으면 이 값은 무시됩니다. 옛 디스크를 지우는 `-replace`는 그 디스크가 필요 없다는 것을 확인한 뒤에만 씁니다.
3. **MySQL이 떠 있으면 멈춥니다.** 새 서버라면 할 일이 없습니다. 서버는 그대로 두고 디스크만 바꿨다면 `docker stop shadowfit-mysql`을 실행합니다.
4. **MySQL만 실행하고 탈퇴한 회원 목록을 넣습니다.** `deploy.sh --mysql-only <번들 키>`를 실행합니다. 로그에 «옛 서버 번호를 치웠다»가 나오는지 확인합니다. 나오지 않으면 5번으로 가지 말고 아래 «서버 번호»를 봅니다. 그다음 S3에서 받은 `member_erasures.tsv`와 `health_withdrawals.tsv`를 넣습니다. 빠뜨리면 스냅숏 이후에 탈퇴한 회원과 동의를 거둔 건강정보가 되살아납니다.

   ```bash
   mysql-restore.sh --erasures member_erasures.tsv --health-withdrawals health_withdrawals.tsv --into shadowfit
   ```

5. **위의 7번과 8번을 그대로 합니다.** 스냅숏 이후의 기록이 사라졌다고 안내합니다.

**서버 번호:** 스냅숏에는 옛 서버의 번호(`auto.cnf`)도 들어 있습니다. 번호가 같으면 S3에 있는 더 최신 binlog를 같은 이름의 새 파일로 덮어씁니다. 그래서 `deploy.sh`가 디스크가 바뀐 것을 알아보고 MySQL을 켜기 전에 번호를 치웁니다(`infra/host/db/fresh-server-id.sh`). 배포를 거치지 않고 MySQL이 떠 버리면 binlog 전송이 스스로 멈추고, 30분 뒤 알람이 옵니다. 이 기능이 없던 번들로 복구한다면 MySQL을 켜기 전에 `sudo rm /mnt/shadowfit/mysql/auto.cnf`를 직접 실행합니다.

시험용 서버에서 스냅숏으로 디스크를 만들어 MySQL을 켜는 데까지 해 봤고, DB가 열리기까지 20~31초 걸렸습니다(2026-12-25, 운동 100만 건). 그때는 `auto.cnf`를 직접 지웠습니다. 번호를 자동으로 치우는 기능과 4번 이후는 실제 서버에서 해 보지 않았습니다.

### 실수로 데이터를 지웠을 때

운영 DB를 덮어쓰지 않습니다. 다른 DB에 지우기 직전 상태를 만들고 필요한 행만 옮깁니다.

**1. 지운 명령의 위치를 찾습니다.** 큰 삭제는 몇 분 걸리고 끝에 한꺼번에 확정됩니다. 시각으로 자르면 그사이 저장된 기록을 잃습니다. 운동 100만 건을 지운 실험에서 시각으로는 1,000여 건을 잃었고, 위치로는 한 건도 잃지 않았습니다.

지운 무렵의 파일 이름은 `SHOW BINARY LOGS`로 확인합니다. 아래 명령은 그 파일에서 `exercise_sessions`의 행을 지운 첫 트랜잭션의 위치를 `파일:위치`로 보여 줍니다. 탈퇴 같은 평소의 삭제가 먼저 나올 수도 있습니다. 명령에서 `; exit`를 빼면 모두 나오니, 사고를 낸 삭제가 맞는지 확인합니다.

```bash
docker exec shadowfit-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -B -e "SHOW BINLOG EVENTS IN '"'binlog.000012'"'"' | awk -F'\t' -v t='(shadowfit.exercise_sessions)' '
  $3 ~ /[Gg]tid/ { start = $2 }
  $3 == "Table_map" && index($6, t) { hit = 1 }
  $3 == "Delete_rows" && hit { print $1 ":" start; exit }
  $3 == "Xid" { hit = 0 }'
```

**2. 그 앞까지 되살립니다.** binlog 전송은 5분마다 돌므로, 위에서 찾은 파일이 S3에 올라간 뒤에 받습니다.

```bash
mysql-restore.sh <덤프> --into shadowfit_pitr --binlogs ./binlogs --until-pos binlog.000012:4567
```

위치를 찾지 못했으면 시각으로 합니다. 시각은 KST로 적습니다.

```bash
mysql-restore.sh <덤프> --into shadowfit_pitr --binlogs ./binlogs --until '2026-12-20 14:30:00'
```

자세한 내용은 [binlog 전송 설계](./decisions/binlog-shipping.md)에 있습니다.

## 복구 훈련 기록 — 호스트 통째 유실 (2026-12-05)

EC2와 데이터 디스크를 모두 삭제하고 S3 백업, Terraform, SSM에 저장한 값만으로 서비스를 복구했습니다. 백업한 데이터가 실제로 돌아왔는지 확인하려고 삭제하기 전에 표시용 테이블을 넣어 두었습니다.

| 단계 | 누적 시간 | 걸린 시간 |
|---|---:|---:|
| 서버와 디스크를 새로 만들고 고정 IP 연결 | 101초 | 101초 |
| Docker 설치와 디스크 준비 | 159초 | 58초 |
| 이미지를 받아 서비스 실행, 인증서 발급 | 309초 | 150초 |
| 백엔드를 멈추고 덤프 복구 후 다시 실행 | 약 360초 | 약 50초(덤프 넣기 3초) |
| 외부에서 접속 확인 | **376초** | |

- 서버를 교체하기로 결정한 시점부터 6분 16초가 걸렸습니다. 장애 알람은 서비스가 끊긴 뒤 약 3분 30초~4분에 왔으므로, 감지 시간까지 더하면 약 10분입니다.
- 표시용 테이블을 포함한 113행이 모두 복구됐습니다.
- 당시에는 binlog 전송을 도입하기 전이라, 평소였다면 최대 하루의 기록을 잃을 수 있었습니다.

훈련에서 직접 입력하거나 수정해야 했던 부분은 자동화했습니다.

| 문제 | 개선 |
|---|---|
| 배포할 이미지 버전을 직접 입력 | 배포할 때마다 버전을 S3에 저장하고 새 서버에서 불러옴 |
| 바뀐 서버 ID를 직접 수정 | 태그로 서버를 찾음 |
| MySQL만 먼저 켤 수 없음 | `deploy.sh --mysql-only` 추가 |
| 인증서를 다시 발급 | 인증서를 S3에 저장하고 새 서버에서 불러옴 |

개선한 절차로 다시 훈련해 보지는 않았습니다.

## 시험

```bash
bash scripts/backup/test-backup-restore.sh   # Docker 필요, 약 2분
bash scripts/backup/test-backup-bundle.sh    # Docker 필요
```

한글, 이모지, 파일 데이터, 파티션, 트리거가 그대로 복구되는지와 덮어쓰기 방지, 보관 개수, 잘못된 입력을 확인합니다. 백업 스크립트를 바꾸면 CI에서도 실행합니다. 실제 S3 전송은 이 시험에 포함되지 않습니다.
