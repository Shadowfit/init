# AI 서버 CPU 사용처 프로파일 — 2026-12-30

REST 구조(`4a21fbae`), c7i.xlarge, 126세션 부하 중 AI 워커 3개를 py-spy 로 75초씩 표본(100Hz, `--gil`).

| 몫 | 비율 |
|---|---|
| 웹 프레임워크(FastAPI·Starlette·uvicorn·anyio) | 37% |
| 좌표 파싱·객체 변환 (그중 `DeviceFrame.landmarks` 의 `Landmark` 생성 14%) | 28% |
| 자세 판정 (각도 7%, DTW 4%, 그 밖 10%) | 22% |
| 백엔드 콜백 (HTTP 클라이언트 5%) | 7% |
| 로깅 | 3% |
| 앱 엔드포인트 코드 | 4% |

## 읽을 때 조심할 것

- GIL 을 쥔 순간만 센다. 워커당 0.54코어 분량이고 프로세스 CPU(0.61코어)의 약 90% 다. 나머지는 안 보인다.
- 원자료는 `raw/*.txt.gz`(py-spy raw, gzip).
- 1판, 75초. 분류는 `categorize.py` 의 파일 경로 규칙이라 경계는 대략이다(이 폴더에서 `python categorize.py`).
- 픽스처의 rep 이 약 2.6초라 판정·콜백 몫이 실사용보다 클 수 있다.
- `--gil` 없이 뜬 표본은 대기 시간이 섞여 버렸다. `--native` 는 `UNW_EBADREG` 로 실패했다.

EC2 는 매번 2대를 띄우고 terminate 했다(4회).

고쳐 본 결과: `DeviceFrame.landmarks` 일괄 생성은 효과가 거의 없었다 — `../ai-landmark-ab-2026-12-30/README.md`.
