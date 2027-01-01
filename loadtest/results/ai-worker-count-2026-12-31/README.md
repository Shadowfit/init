# AI 서버 워커 수·추출 메모리·DB 버퍼풀 측정 (#1476)

해석과 후보는 [`docs/decisions/ai-load-budget.md` §9](../../../docs/decisions/ai-load-budget.md)에 있습니다. 이 문서는 조건과 파일만 적습니다.

## 조건

- 코드: `main` `8bbc96fe` (Spring↔AI 는 HTTP + protobuf)
- 대상 c7i.xlarge 1대, 부하기 c7i.2xlarge 1대, 루트 볼륨 gp3 40GiB(기본 3,000 IOPS). 측정 뒤 종료
- 운영 compose(`docker-compose.prod.yml`)에 `docker-compose.measure.yml` 을 덧씌움. 운영 서버·운영 DB 는 건드리지 않음
- 부하: 세션마다 `frontend/lib/motion/fixtures/squat_normal_01.json` 좌표를 보냄(`load.py`)

## 라운드

| 라운드 | 스크립트 | 결과 |
|---|---|---|
| 워커 1·2·3 × 24·42·60·126세션, 버림판 1 + 3판씩 | `run.sh` → `round.sh`, 집계 `analyze.py` | `raw/` |
| 126세션 부하 중 추출(데모 영상 10초·1분·3분·1440p), 2판씩 | `run2.sh` → `round_extract.sh`, `videos.sh`, `extract.sh`, `peak.sh` | `raw2/extract.log`, `raw2/ex/` |
| 버퍼풀 1GiB 대 2GiB, 순서 A B B A A B | `db.sh`, `dbbench.py` | `raw2/db.log` |
| 전신이 나오는 영상(1080×1920, 313프레임)과 6번 이어 붙인 것, 2판씩 | `finish.sh` → `round_video.sh` | `raw2/video.log`, `raw2/video/` |

- `run2.sh` 는 DB 단계 도중에 멈추고 `finish.sh` 가 이어받았습니다(영상 단계를 나중에 붙였습니다).
- 전신 영상은 사람이 나오는 영상이라 저장소에 넣지 않았습니다.

## 읽을 때 주의

- AI 메모리 최고는 cgroup `memory.peak` 라서 파일 캐시가 포함됩니다.
- 추출 시간은 2초 간격으로 확인한 값입니다.
- 데모 영상(`ai-server/scripts/demo_videos/demo_squat.mp4`)은 얼굴만 나와 추출이 «사람 없음» 으로 끝납니다. 전신 영상도 정면이라 «반복 없음» 으로 끝났습니다. **추출 성공 경로(정답 좌표 저장)는 재지 않았습니다.**
- DB 조회는 합성 데이터 60만 행에서 세션을 고르게 골랐습니다. 버퍼풀을 키우는 효과가 가장 크게 나오는 조건입니다.
