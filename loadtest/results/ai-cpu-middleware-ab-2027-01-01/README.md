# AI 서버 CPU 전후 비교 — 인증 미들웨어와 좌표 객체 (2027-01-01)

## 조건

- EC2 c7i.xlarge 대상 1대 + c7i.xlarge 부하기 1대, 운영 compose + `docker-compose.measure.yml`, AI 워커 3.
  AI 한도 2843MiB·CPU 4, 측정용으로 백엔드 IP 요청 제한만 풀었다. 운영 크기(t3.medium)가 아닌 것은 CPU 성능이 변하지 않는 타입에서 차이를 보려고다.
- 팔 셋. AI 이미지만 다르고 나머지 컨테이너는 같다.
  - A: main `1bd352f9` 에서 `auth.py` 만 [#1728](https://github.com/Shadowfit/init/pull/1728) 전으로 되돌림
  - B: main `1bd352f9`
  - C: B + [#1717](https://github.com/Shadowfit/init/pull/1717) (`0cc22f8d`). 이 PR 은 닫혔고, 같은 변경이 [#1723](https://github.com/Shadowfit/init/pull/1723) 으로 머지됐다
- 부하 `measure_pose_frames_capacity.py` 프로세스 4개 × 25세션, 120초. 그중 15~105초의 90초를 컨테이너 `cpu.stat` 으로 쟀다.
- 버림 1판 뒤 ABC · BCA · CAB 순서로 9판. 판마다 AI 컨테이너를 새로 띄웠고, 컨테이너 안의 코드로 팔을 확인했다(`raw/*.arm`).

## 결과 (100세션, 팔당 3판)

| 팔 | AI CPU(코어) 평균 | 판별 범위 | p50 평균 | p95(부하기 프로세스 중 최대) 평균 |
|---|--:|--:|--:|--:|
| A 변경 전 | 1.140 | 1.132~1.150 | 5.0ms | 70ms |
| B 미들웨어 | 0.881 | 0.861~0.898 | 4.6ms | 29ms |
| C 미들웨어 + 좌표 객체 | 0.699 | 0.671~0.730 | 4.0ms | 10ms |

- A → B: AI CPU **−23%**. B → C: **−21%**. A → C: **−39%**. 팔끼리 판 범위가 겹치지 않는다.
- 10판 모두 요청 36,000건 성공, 오류 0, 건너뜀 0, rep 4,500.

## 한계

- C 는 #1717 의 코드다. main 에 들어간 #1723 은 `Landmark` 를 같은 slots dataclass 로 바꾸지만 주석·타입 표기와 기준 좌표 파싱 쪽이 조금 다르고, 그 코드 그대로는 재지 않았다.
- 한 대에서 한 날 잰 값이다. 스쿼트 픽스처 하나, 100세션 한 점이다.
- 더 받을 수 있는 세션 수(상한)는 재지 않았다. CPU 감소율만큼 늘어난다고 볼 근거는 없다.
- p95 는 판마다 흔들린다(A 는 25~136ms). CPU 수치보다 약한 근거다.
- REST 구조(main)에서 쟀다. gRPC 로 되돌리는 [#1716](https://github.com/Shadowfit/init/pull/1716) 이후에는 AI → Spring 전송 몫이 다를 수 있다.

## 다시 돌리기

`drive.sh` 가 로컬에서 두 대를 ssh 로 몬다(`ips` 파일과 코드 묶음 `code.tgz`·`c.tgz`·`auth_before.py` 가 필요하다). 표는 이 폴더에서 `python an.py`.

EC2 2대는 terminated 확인.
