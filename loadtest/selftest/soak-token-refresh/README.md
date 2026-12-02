# soak rig 토큰 재발급 자체 검사 (#689)

`measure_ai_worker_load_soak.sh` 가 access TTL 보다 긴 판에서 토큰을 갈아 끼우는지, 레이트리밋을 안 넘는지,
게이트가 막아야 할 때 막는지를 **가짜 백엔드**로 확인한다. 실제 백엔드·DB 없이 1~2분.

- `fake_server.py` — 가입·로그인(WINDOW 초에 LIMIT 건, 넘으면 429), 세션 시작·종료(만료 토큰이면 401), 열린 세션 수 표본
- `run_in_container.sh` — 컨테이너 안에서 서버를 띄우고 rig 사본을 짧은 값으로 돌린다. 사본에서 «창 비우기 60초» 만 2초로 줄인다

```bash
# 저장소 루트에서
docker run --rm -e LIMIT=30 -v "$PWD/loadtest/selftest/soak-token-refresh:/t:ro" -v "$PWD:/repo:ro" \
  python:3.12-alpine sh -c 'apk add -q --no-cache bash >/dev/null && bash /t/run_in_container.sh'
```

## 2026-12-02 결과

| 조건 | 결과 |
|---|---|
| 워커 7, TTL 25s, 세션 10s, 판 90s(TTL 의 3.6배), GAP 0.6s | 세션 63 시작·63 종료, **401 0건**, 재로그인 70건 **429 0건**, 열린 세션 7 유지, 워커당 재발급 9회 |
| `HOLD_SEC=30` (TTL 25s 보다 긴 세션) | 게이트 ①에서 중단 |
| `REFRESH_GAP=3` (줄이 워커를 못 따라감) | 게이트 ②에서 중단 |

준비 단계의 첫 계정 로그인 실패 한 건은 가짜 서버가 막 뜬 직후의 것이다 — rig 동작과 무관하다.
