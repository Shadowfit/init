# 디스크 계산 (#1386)

회원 수를 넣어 데이터 디스크가 얼마나 필요한지 내는 [계산기](../../host/db/disk_forecast.py)의 근거다.

## 잰 값 (2026-12-30, 개발 PC, MySQL 8.4, 합성 좌표)

`python infra/ops-lab/disk-forecast/calibrate.py --sessions 400` — 100행씩 400세션, 4만 행.

| 항목 | 행당 |
|---|---|
| pose_data, `information_schema` 의 데이터+인덱스 | 4,205 B |
| pose_data, 파일 크기(`.ibd`) | 4,452 B |
| binlog | 3,151 B |
| 좌표 JSON 문자열 | 2,367 B |

계산기는 파일 크기를 쓴다. 디스크를 실제로 차지하는 값이기 때문이다. `information_schema` 와의 차이는 약 6%다.
1만 행으로 재면 파일 크기가 5,225 B였다(차이 약 22%). 표본이 작을수록 빈 파티션 파일과 미리 늘려 둔 공간의 몫이 크게 잡힌다.
더 큰 표본에서 값이 더 줄어드는지는 재지 않았다.

## 가장 큰 몫과 지워지지 않는 몫

- pose_data 는 월 파티션이라 가장 많을 때 62일치에서 멈춘다. binlog 는 30일치에서 멈춘다.
- 리포트 대표 좌표(`session_report_poses`)와 거절된 시도 좌표(`exercise_rejected_attempts`)는 지우는 작업이 없어 계속 쌓인다.

## 예시

회원 1,000명이 주 3회, 한 번에 10분 동안 좌표를 쌓으면(가정, 실제 값 아님) 필요한 디스크는 약 468GB다.
지금 데이터 디스크 기본값(`data_volume_gb`)은 50GB다. 대부분 pose_data 와 그것을 다시 만드는 ALTER 의 임시 공간이다.

## 한계

- 좌표는 표본 하나를 흔든 합성 값이다. 운영 데이터로 맞춰 보지 않았다.
- 초당 3행은 [좌표 저장 설계](../../../docs/decisions/on-device-landmarks-input-design.md)의 값이고 실제 앱으로 재지 않았다.
- 느린 쿼리 로그, 업로드 파일, 거절된 시도 좌표, 다른 표는 넣지 않았다.
- 대표 좌표 1행의 크기는 재지 않고 pose_data 1행으로 잡았다.
