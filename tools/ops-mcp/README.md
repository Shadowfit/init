# 운영 데이터를 AI 에게 물어보기 (읽기 전용 MCP 서버)

Claude Code 같은 도구에서 «전달에 실패한 이벤트가 왜 쌓였어?» 처럼 물으면, 정해진 조회 도구 10개 가운데 하나로 숫자를 읽어 옵니다([#1683](https://github.com/Shadowfit/init/issues/1683)).

**이 컴퓨터의 시험 데이터에만 씁니다.** 주소가 이 컴퓨터가 아니면 켜지지 않습니다. 조회 결과가 AI 회사로 나가므로, 운영 데이터에 쓰려면 처리방침부터 다시 봐야 합니다.

## 답하는 질문 10개

| 질문 | 도구 | 읽는 곳 |
|---|---|---|
| 오늘 몇 번 운동했고 상태별로 몇 건이야? | `today_overview` | `/admin/stats/overview` |
| 최근 2주 운동 수가 줄었어? | `session_trend` | `/admin/stats/daily` |
| 전달에 실패한 이벤트가 왜 쌓였어? | `failed_outbox` | `/admin/outbox/failed` |
| 밤 작업이 다 돌았어? | `nightly_jobs` | `/admin/daily-jobs` |
| 운동 데이터가 어디서 빠졌어? | `data_delivery` | `/admin/sessions/delivery` |
| 주간 리포트가 규칙 문장으로 나간 게 왜 늘었어? | `weekly_report_fallback` | Prometheus |
| 가입한 사람이 첫 운동까지 가? | `new_member_activation` | `/admin/stats/activation` |
| 운동 화면에서 어디까지 가고 멈춰? | `workout_funnel` | `/admin/stats/exercise-funnel` |
| 판정 설정을 최근에 바꿨어? | `judgement_changes` | `/admin/changes` |
| 확인 안 한 판정 신고가 뭐야? | `open_verdict_reports` | `/admin/verdict-reports` |

회원 한 사람에 대한 질문과 무언가를 바꾸는 요청에는 도구가 없습니다. 관리자 웹을 씁니다.

## 켜기

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\pip install -r tools/ops-mcp/requirements.txt
```

관리자 토큰을 `tools/ops-mcp/.token` 에 넣습니다. git 에는 올라가지 않습니다. 토큰은 30분이면 끝나므로 그때마다 다시 받습니다. 파일을 부를 때마다 다시 읽어서 서버를 껐다 켤 필요는 없습니다.

```powershell
$c = Get-Credential -Message "관리자 이메일과 비밀번호"; $b = @{ email = $c.UserName; password = $c.GetNetworkCredential().Password } | ConvertTo-Json; (Invoke-RestMethod http://127.0.0.1:8080/member/login -Method Post -ContentType application/json -Body $b).accessToken | Set-Content -NoNewline tools/ops-mcp/.token
```

Claude Code 에 붙입니다. 이 저장소의 설정에는 넣지 않았습니다. 넣으면 원하지 않는 사람에게도 켜집니다.

```powershell
claude mcp add shadowfit-ops -- "$PWD\.venv\Scripts\python.exe" "$PWD\tools\ops-mcp\server.py"
```

| 환경변수 | 기본값 |
|---|---|
| `OPS_BASE_URL` | `http://127.0.0.1:8080` |
| `OPS_PROMETHEUS_URL` | `http://127.0.0.1:9091` (`docker compose --profile obs up -d`) |
| `OPS_TOKEN_FILE` | `tools/ops-mcp/.token` |
| `OPS_AUDIT_FILE` | `tools/ops-mcp/logs/audit.jsonl` |

## 막는 것

| 막는 것 | 어떻게 |
|---|---|
| 쓰기 | GET 말고 다른 요청을 보내는 코드가 없습니다. |
| 정해지지 않은 조회 | 모델은 도구 이름과 «며칠» 같은 정수만 고릅니다. 주소·SQL·PromQL 을 쓸 수 없습니다. |
| 권한 없는 사람 | 백엔드가 관리자 토큰인지 매번 검사합니다. 일반 회원 토큰이면 거절됩니다. |
| 회원을 알아볼 수 있는 값 | 돌려줄 칸을 하나씩 골랐습니다. 이메일·이름·회원 번호·세션 번호·관리자 이메일은 없습니다. 오류 글은 예외 이름만 남깁니다. |
| 기록 없는 조회 | 부를 때마다 시작과 결과를 `audit.jsonl` 에 적고, 못 적으면 조회하지 않습니다. 답과 토큰은 적지 않습니다. |

남은 위험: 관리자 토큰 자체는 쓰기도 할 수 있습니다. 이 서버가 쓰지 않을 뿐이라, `.token` 파일을 읽은 다른 프로그램은 쓸 수 있습니다. 읽기만 되는 관리자 역할은 백엔드에 없습니다.

## 확인한 결과 (2026-12-31)

따로 띄운 컨테이너에 시험 데이터를 넣고, 도구 10개를 MCP 로 부른 답을 DB 를 직접 센 값과 비교했습니다.

- **마지막 결과: 10개 모두 DB 와 같았습니다.**
- **처음에 틀린 답 1개**: `weekly_report_fallback` 이 1건을 0건이라고 했습니다. Prometheus 의 `increase()` 가 새로 생긴 카운터의 첫 값을 세지 않기 때문입니다. 첫 값을 더하게 고쳤습니다.
- **같이 고친 것 2개**: 지표는 7일만 보관하는데 «최근 7일과 그 앞 7일» 을 비교하고 있어 최대 3일로 줄였습니다. 날짜가 `[2026,12,31]` 로 나와 `2026-12-31` 로 바꿨습니다.
- 없는 도구, 범위를 벗어난 날짜, 정수 자리에 넣은 SQL, 일반 회원 토큰은 모두 거절됐습니다.

**재지 않은 것**: 실제 모델에게 질문 10개를 던져 맞는 도구를 고르고 옳게 설명하는지는 재지 않았습니다. 위 결과는 «도구가 준 숫자가 맞다» 까지입니다.

## 시험

```bash
python -m pytest tools/ops-mcp -q
```
