# AI 서버 CPU — Spring↔AI 전송 REST 와 gRPC 비교 (2027-01-02)

[#1716](https://github.com/Shadowfit/init/pull/1716) 머지 직전과 직후를 같은 서버에서 번갈아 쟀다.

## 조건

- EC2 c7i.xlarge 대상 1대 + c7i.xlarge 부하기 1대, 운영 compose + `docker-compose.measure.yml`, AI 워커 3.
  AI 한도 2843MiB·CPU 4. 운영 크기(t3.medium)가 아니다.
- 팔 둘. 백엔드·AI 이미지를 팔마다 그 커밋에서 빌드했고 MySQL 은 같은 컨테이너를 썼다.
  - A(REST): `a8e19db8` — #1716 머지 직전 main
  - B(gRPC): `910f0e2e` — #1716 머지 커밋
- 부하 `measure_pose_frames_capacity.py` 프로세스 4개 × 25세션, 120초. 그중 15~105초의 90초를 컨테이너 `cpu.stat` 으로 쟀다.
- 버림 1판 뒤 A B B A A B 순서로 팔당 3판. 판마다 백엔드·AI·ai-nginx 를 새로 띄우고 30초(40세션) 예열했다.
  컨테이너 안의 코드로 팔을 확인했다(`raw/*.arm`).
- 그 뒤 팔마다 1판씩 py-spy 프로파일(p7·p8). 프로파일 판은 CPU 평균에 넣지 않았다.

## 결과 (100세션, 팔당 3판 평균)

| CPU(코어) | A REST | B gRPC | 차이 |
|---|--:|--:|--:|
| AI | 0.689 (0.655~0.720) | 0.616 (0.594~0.643) | −11% |
| 백엔드 | 0.231 | 0.171 | −26% |
| 호스트 전체 | 1.15 | 1.00 | −13% |

- AI·백엔드는 팔끼리 판 범위가 겹치지 않는다.
- p50 은 평균 4.4ms 와 4.0ms, p95(부하기 프로세스 중 최대)는 11ms 와 10ms.
- 본 판과 프로파일 판 모두 요청 36,000건 성공, 오류 0, 건너뜀 0, rep 4,500.

## 프로파일 (gRPC, `--gil` — 파이썬이 GIL 을 잡은 시간만)

| 항목 | 비중 |
|---|--:|
| `app/services`·`app/core` 를 지나는 표본 | 33% |
| `_landmarks_to_json` | 10% |
| JSON 인코딩·디코딩 | 6% |
| `spring_client` | 4% (REST 는 8%) |
| uvicorn 접속 로그 | 1.4% |

- `_landmarks_to_json` 은 받아들인 프레임마다 돈다. 그 결과를 쓰는 곳은 rep 이 완성돼 Spring 에 보낼 때(그 rep 의 전 프레임)와
  미인정 시도를 남길 때(가장 깊은 1장)다. **쓸 때 변환하도록 미뤄도, 이번 부하처럼 거의 모든 프레임이 rep 에 들어가면 일은 줄지 않고 늦춰질 뿐이다.**
  버려지는 프레임이 실제 운동에서 얼마나 되는지는 재지 않았다.

## 한계

- 부하 도구는 좌표를 gzip 으로 압축해 보내지 않는다. 지금 앱은 압축한다([#1744](https://github.com/Shadowfit/init/pull/1744)) — 압축을 푸는 CPU 는 빠져 있다.
- 한 대에서 한 날 잰 값이다. 스쿼트 픽스처 하나, 100세션 한 점이다. 받을 수 있는 세션 상한은 재지 않았다.
- 첫 시도는 `ai-nginx` 이미지를 미리 받지 않고 `--pull never` 로 띄워 요청이 하나도 들어가지 않았다. 버리고 다시 쟀다(`setup.sh` 에 받기를 넣었다).

## 다시 돌리기

`drive.sh` 가 로컬에서 두 대를 ssh 로 몬다. 필요한 것: `SSH_KEY`(키 경로), `ips`(`TP` 대상 공인·`LP` 부하기 공인·`TI` 대상 사설 주소),
`a.tgz`·`b.tgz`(위 두 커밋의 `git archive`), `load.tgz`(부하 도구와 좌표 픽스처), `docker-compose.measure.yml`.
`setup.sh` 의 이미지 받기 줄은 측정 뒤에 넣은 것이라 그대로 돌려 보지는 않았다. 표는 이 폴더에서 `python an.py`, 비중은 `python shares.py`.

EC2 2대는 terminated 확인.
