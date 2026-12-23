# gh-ost 로 `PARTITION BY` 가 되는가 — 적용 가능 여부 확인 (2026-12-22)

연관: [`../../../docs/decisions/online-ddl-vs-blocking-alter.md`](../../../docs/decisions/online-ddl-vs-blocking-alter.md) §2 팔 C · §9-1

## 0. 이 판이 답하는 것 / 답하지 않는 것

| | |
|---|---|
| **답한다** | `gh-ost` 가 일반 테이블 → `PARTITION BY RANGE (UNIX_TIMESTAMP(created_at))` 변환을 **받는가**, 그리고 실행 중 쓰기를 **잃지 않는가** |
| **답하지 않는다** | 쓰기 정지 시간 · binlog 증가량 · 소요 시간 · pt-osc 와의 비용 비교 · 복제 구성에서의 동작. **하나도 재지 않았다** |

이 판은 측정이 아니라 **확인(probe)** 이다. 2026-08-12 본 측정이 팔 C 를 「안 돼서」가 아니라
「확인하지 않아서」 뺐던 것(결정 문서 §9)을 닫는 용도다.

## 1. 무대

| 항목 | 값 |
|---|---|
| 기계 | 로컬 Windows PC 의 Docker Desktop (29.1.2) |
| MySQL | `mysql:8.0` → **8.0.46**, 일회용 컨테이너(`ghost-test`, 시험 뒤 삭제). 기존 `shadowfit-mysql` 은 건드리지 않음 |
| binlog | `--log-bin --binlog-format=ROW --binlog-row-image=FULL --log-replica-updates=ON --server-id=1` |
| 토폴로지 | **단일 노드** — 복제 서버 없이 `--allow-on-master` 로 원본에 직접 붙음 |
| gh-ost | 공식 릴리스 **v1.1.11** (`gh-ost-linux-amd64.tar.gz`, git commit `2ed192cd`) |
| 테이블 | `pose_data` 와 **같은 키 모양**: PK `(id, created_at)`, 보조 인덱스 `(session_id, timestamp_sec)`, **FK 없음**. ⚠️ 컬럼은 일부만(`smoothed_knee_angle`·`feedback_message` 없음) — 키 구조 확인용이라 행 크기는 실 테이블과 다르다 |
| 행 수 | **200,000** (`created_at` 2026-01-01 ~ 2026-05-19, 1분 간격) |

## 2. 실행

```sql
-- 시드 (요지)
CREATE TABLE pose_data (
  id BIGINT AUTO_INCREMENT, session_id BIGINT NOT NULL, rep_number INT NOT NULL DEFAULT 0,
  timestamp_sec DECIMAL(10,3) NOT NULL, joint_coordinates JSON NOT NULL, sync_rate DECIMAL(5,2) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id, created_at), INDEX idx_session_timestamp (session_id, timestamp_sec));
-- WITH RECURSIVE 로 200,000 행, created_at = '2026-01-01' + i분
```

```bash
gh-ost --host=127.0.0.1 --port=3306 --user=root --password=*** \
  --database=shadowfit --table=pose_data \
  --alter="PARTITION BY RANGE (UNIX_TIMESTAMP(created_at)) (
           PARTITION p2026_01 VALUES LESS THAN (UNIX_TIMESTAMP('2026-02-01 00:00:00')),
           ... p2026_05 ...,
           PARTITION pfuture VALUES LESS THAN MAXVALUE)" \
  --allow-on-master --assume-rbr --chunk-size=1000 \
  --initially-drop-ghost-table --initially-drop-old-table --ok-to-drop-table \
  --execute
```

1. **dry run**(`--execute` 없이): 사본 `_pose_data_gho` 가 위 파티션 정의를 단 채로 생성됨을 확인.
2. **본 실행**: 동시에 컨테이너 안에서 writer 가 `session_id=999` 행 **300건**을 약 0.05초 간격으로 INSERT.

## 3. 결과

| 확인 항목 | 결과 |
|---|---|
| `PARTITION BY` 수락 | ✅ **받았다.** 에러 없이 `# Done` 까지 완주, cut-over 후 `pose_data` 가 파티션 테이블 |
| 파티션 분배 | p2026_01 44,678 · p2026_02 39,670 · p2026_03 44,732 · p2026_04 42,168 · p2026_05 27,641 · pfuture 0 (`information_schema.partitions.table_rows` — **추정치**) |
| 실행 중 쓰기 | ✅ **유실 0.** `COUNT(*) = 200,300`, writer 행 `300/300`. gh-ost 로그 `Applied: 260` = 복사 도중 binlog 로 따라잡은 이벤트 수 |
| 트리거 | **0개** (`information_schema.triggers`) — pt-osc 와 달리 원본에 트리거를 걸지 않는다 |
| 사본 행수 | gh-ost 로그 `Copy: 200040/200040` — 복사 시점까지 들어온 writer 행 포함 |

## 4. 인용 규칙

- ✅ 인용 가능: 「`gh-ost` 도 이 `PARTITION BY` 변환을 받고, 실행 중 쓰기를 잃지 않는다(로컬·20만 행·단일 노드 확인)」
- 🔴 인용 금지: 소요 시간(로그상 copy 1m2s 는 로컬 Docker·기본 throttle 값이라 무의미), 「gh-ost 가 pt-osc 보다 가볍다/빠르다」 — **비교 측정이 없다**
- 🔴 「gh-ost 가 안 돼서 pt-osc 를 골랐다」 — **이 판으로 거짓이 됐다**
