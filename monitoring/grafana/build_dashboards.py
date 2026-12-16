"""대시보드 두 개(한눈 개요·AI 워커)를 만들고, 백엔드 대시보드에 스레드 풀·캐시·DB TPS 줄을 붙인다.

손으로 JSON 을 고치면 패널 위치(gridPos)·데이터소스·id 가 쉽게 어긋나서 스크립트로 만든다. 고칠 때는 이 파일을 고치고
다시 돌린다: `python monitoring/grafana/build_dashboards.py` (결과 JSON 도 같이 커밋한다 — Grafana 는 JSON 만 읽는다).

이슈: #680(한 화면·한 시간축), #677(AI 워커별 CPU·메모리), #678(Tomcat·검출기 풀), #674(세션 지속시간),
#675(캐시 히트율), #673(DB 읽기·쓰기 TPS), #676 후속(rep 전송 큐).
"""

from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
DASH = HERE / "dashboards"
DS = {"type": "prometheus", "uid": "shadowfit-prom"}
APP = 'application="shadowfit"'
AI = 'job="shadowfit-ai"'


def ts(title: str, targets: list[tuple[str, str]], *, unit: str = "short", desc: str = "", w: int = 8, h: int = 8,
       stack: bool = False, max_: float | None = None) -> dict:
    defaults: dict = {"unit": unit, "custom": {"fillOpacity": 10}}
    if stack:
        defaults["custom"]["stacking"] = {"mode": "normal"}
    if max_ is not None:
        defaults["max"] = max_
    return {
        "type": "timeseries",
        "title": title,
        "description": desc,
        "datasource": DS,
        "gridPos": {"h": h, "w": w},
        "fieldConfig": {"defaults": defaults, "overrides": []},
        "targets": [{"refId": chr(65 + i), "expr": e, "legendFormat": l} for i, (e, l) in enumerate(targets)],
    }


def row(title: str) -> dict:
    return {"type": "row", "title": title, "collapsed": False, "panels": [], "gridPos": {"h": 1, "w": 24}}


def layout(panels: list[dict], start_y: int = 0, start_id: int = 1) -> list[dict]:
    """왼쪽에서 오른쪽으로 채우고, 줄(row)이나 폭이 넘치면 다음 줄로."""
    x, y, line_h, pid = 0, start_y, 0, start_id
    for p in panels:
        w, h = p["gridPos"]["w"], p["gridPos"]["h"]
        if p["type"] == "row" or x + w > 24:
            y += line_h
            x, line_h = 0, 0
        p["gridPos"].update({"x": x, "y": y})
        p["id"] = pid
        pid += 1
        if p["type"] == "row":
            y += 1
            continue
        x += w
        line_h = max(line_h, h)
    return panels


def dashboard(uid: str, title: str, panels: list[dict], desc: str) -> dict:
    return {
        "uid": uid,
        "title": title,
        "description": desc,
        "tags": ["shadowfit"],
        "timezone": "browser",
        "schemaVersion": 39,
        "refresh": "10s",
        "time": {"from": "now-30m", "to": "now"},
        # 커서를 모든 패널에 같이 그린다 — 한 화면에서 «무엇이 먼저 올랐나» 를 시각으로 맞추는 것이 이 대시보드의 일이다(#680).
        "graphTooltip": 1,
        "templating": {"list": []},
        "panels": layout(panels),
    }


HTTP_RATE = f'rate(http_server_requests_seconds_count{{{APP}}}[1m])'


def overview() -> dict:
    """#680 — 트래픽 → 포화 → 지연 → 에러를 위에서 아래로, 같은 시간축에."""
    return dashboard(
        "shadowfit-overview",
        "Shadowfit 한눈 개요 (트래픽 → 포화 → 지연 → 에러)",
        [
            row("① 트래픽 — 무엇이 들어오나"),
            ts("HTTP 요청률 (전체)", [(f"sum({HTTP_RATE})", "요청/초")], unit="reqps"),
            ts("AI 살아 있는 세션 (워커별)", [(f"sum by (worker) (shadowfit_ai_active_sessions{{{AI}}})", "워커 {{worker}}")],
               stack=True, desc="워커별로 쌓았다 — 맨 위가 전체다."),
            ts("AI 사진 프레임 처리율 (워커별)",
               [(f'sum by (worker) (rate(shadowfit_ai_frame_stage_seconds_count{{{AI}, stage="infer"}}[1m]))', "워커 {{worker}}")],
               unit="ops", stack=True,
               desc="사진 경로(/pose)의 추론 횟수. 좌표 경로(/pose/frames, 온디바이스)는 추론이 없어 여기 안 잡힌다."),
            row("② 포화 — 어디가 차나"),
            ts("컨테이너 CPU (코어)", [('sum by (name) (rate(container_cpu_usage_seconds_total{name=~"shadowfit-.+"}[1m]))', "{{name}}")],
               desc="cadvisor. 1 = 코어 하나를 다 쓴 것."),
            ts("Spring 풀 — DB 커넥션 · Tomcat 스레드", [
                (f"hikaricp_connections_active{{{APP}}}", "DB 활성"),
                (f"hikaricp_connections_max{{{APP}}}", "DB 상한"),
                (f'tomcat_threads_busy_threads{{{APP}}}', "Tomcat 바쁨"),
                (f'tomcat_threads_config_max_threads{{{APP}}}', "Tomcat 상한"),
            ], desc="활성이 상한에 붙으면 그 다음은 대기다. Tomcat 은 server.tomcat.mbeanregistry 가 켜져 있어야 나온다(application.yml)."),
            ts("AI 검출기 풀 · 대기열", [
                (f"sum(shadowfit_ai_detector_pool_in_use{{{AI}}})", "검출기 사용"),
                (f"sum(shadowfit_ai_detector_pool_capacity{{{AI}}})", "검출기 상한"),
                (f"sum(shadowfit_ai_rep_send_pending{{{AI}}})", "rep 전송 대기"),
                (f"sum(shadowfit_ai_complete_callback_pending{{{AI}}})", "완료 콜백 대기"),
                (f"shadowfit_outbox_pending{{{APP}}}", "아웃박스 PENDING"),
            ], desc="검출기 사용이 상한에 붙으면 새 세션은 «세션 없음» 으로 거절된다(#678). 대기열 셋은 Spring 이 느릴 때 오른다."),
            row("③ 지연 — 얼마나 늦나"),
            ts("HTTP 응답시간 (평균 · 최대)", [
                (f"sum(rate(http_server_requests_seconds_sum{{{APP}}}[1m])) / sum({HTTP_RATE})", "평균"),
                (f"max(http_server_requests_seconds_max{{{APP}}})", "최대"),
            ], unit="s", desc="백분위는 없다 — Spring 이 http.server.requests 히스토그램을 안 낸다(켜면 uri×status×버킷만큼 시계열이 는다)."),
            ts("AI 프레임 구간 p95 (wait / lease / infer)",
               [(f"histogram_quantile(0.95, sum by (le, stage) (rate(shadowfit_ai_frame_stage_seconds_bucket{{{AI}}}[1m])))", "{{stage}}")],
               unit="s"),
            ts("Spring → AI 호출 왕복 p95 (rpc 별)",
               [(f'histogram_quantile(0.95, sum by (le, rpc) (rate(shadowfit_ai_call_latency_seconds_bucket{{{APP}, outcome="ok"}}[1m])))', "{{rpc}}")],
               unit="s"),
            row("④ 에러 — 무엇이 실패하나"),
            ts("HTTP 에러율 (%)", [
                (f'100 * sum(rate(http_server_requests_seconds_count{{{APP}, status=~"5.."}}[1m])) / sum({HTTP_RATE})', "5xx"),
                (f'100 * sum(rate(http_server_requests_seconds_count{{{APP}, status=~"4.."}}[1m])) / sum({HTTP_RATE})', "4xx"),
            ], unit="percent", desc="요청이 0 이면 비어 보인다(0 으로 나눔). 4xx 는 대개 클라이언트 쪽이라 따로 그린다."),
            ts("AI → Spring 콜백 실패 (rpc × 결과)",
               [(f'sum by (rpc, outcome) (rate(shadowfit_ai_spring_callback_total{{{AI}, outcome!="ok"}}[1m]))', "{{rpc}} {{outcome}}")],
               unit="ops", desc="exhausted 는 «두 겹이 다 소진돼 유실» 이다 — 1건이라도 조사(slo-baseline.md)."),
            ts("거절·실패 (검출기 풀 · 아웃박스)", [
                (f"sum(rate(shadowfit_ai_detector_pool_rejected_total{{{AI}}}[1m]))", "검출기 자리 없음"),
                (f'sum by (outcome) (rate(shadowfit_outbox_dispatch_total{{{APP}, outcome!="sent"}}[1m]))', "아웃박스 {{outcome}}"),
            ], unit="ops"),
        ],
        "장애 시각을 잡았을 때 «트래픽이 먼저 올랐나, 포화가 먼저 왔나, 지연이 언제부터 튀었나» 를 한 화면에서 본다(#680). 자세한 건 백엔드·AI 워커·cadvisor 대시보드.",
    )


def ai_workers() -> dict:
    """#677·#678·#674·#676 — AI 워커별로 갈라 본다. 워커 셋 중 하나만 튀는지가 여기서 보인다."""
    by_w = "워커 {{worker}}"
    return dashboard(
        "shadowfit-ai",
        "Shadowfit AI 워커",
        [
            row("프로세스 — 워커별 CPU·메모리 (#677)"),
            ts("CPU (코어)", [(f"rate(process_cpu_seconds_total{{{AI}}}[1m])", by_w)],
               desc="GIL 때문에 워커 하나는 1 코어 근처가 천장이다(per-process-ceiling-cause.md)."),
            ts("상주 메모리 (RSS)", [(f"process_resident_memory_bytes{{{AI}}}", by_w)], unit="bytes",
               desc="검출기 하나가 첫 추론 뒤 약 98.7MB 를 붙인다 — 세션 수와 같이 본다."),
            ts("살아 있는 세션", [(f"shadowfit_ai_active_sessions{{{AI}}}", by_w)]),
            row("검출기 풀 (#678) — 크기가 곧 동시 세션 상한"),
            ts("사용 / 상한", [
                (f"shadowfit_ai_detector_pool_in_use{{{AI}}}", "사용 " + by_w),
                (f"shadowfit_ai_detector_pool_capacity{{{AI}}}", "상한 " + by_w),
            ], desc="풀은 첫 세션 때 만들어진다 — 그 전에는 값이 비어 있다(NaN)."),
            ts("자리 없어 거절", [(f"rate(shadowfit_ai_detector_pool_rejected_total{{{AI}}}[1m])", by_w)], unit="ops",
               desc="응답은 SESSION_NOT_FOUND 로 통일돼 있어(#605 열거 방지) 이 지표로만 원인이 보인다."),
            ts("같은 세션 생성 대기 p95",
               [(f"histogram_quantile(0.95, sum by (le, worker) (rate(shadowfit_ai_detector_pool_build_wait_seconds_bucket{{{AI}}}[5m])))", by_w)],
               unit="s", desc="재시도·중복 StartAnalysis 가 같은 세션의 검출기 생성을 기다린 시간(#599)."),
            row("세션 (#674)"),
            ts("세션 지속시간 p50 · p95 (결과별)", [
                (f"histogram_quantile(0.5, sum by (le, outcome) (rate(shadowfit_ai_session_duration_seconds_bucket{{{AI}}}[30m])))", "p50 {{outcome}}"),
                (f"histogram_quantile(0.95, sum by (le, outcome) (rate(shadowfit_ai_session_duration_seconds_bucket{{{AI}}}[30m])))", "p95 {{outcome}}"),
            ], unit="s", w=12,
               desc="AI 가 세션 상태를 붙들고 있던 시간이다 — 재부착하면 거기서 다시 센다. 사용자 운동 시간의 정본은 Spring 세션 행."),
            ts("끝난 세션 수 (결과별)",
               [(f"sum by (outcome) (increase(shadowfit_ai_session_duration_seconds_count{{{AI}}}[5m]))", "{{outcome}}")],
               w=12, desc="reaped 는 StopAnalysis 가 안 와서 AI 가 직접 정리한 것 — 0 이어야 정상."),
            row("AI → Spring 전송"),
            ts("rep 전송 큐 깊이 (#676)", [(f"shadowfit_ai_rep_send_pending{{{AI}}}", by_w)],
               desc="응답 뒤로 미룬 SavePoseDataBatch·피드백 재전송·미인정 기록. 계속 오르면 Spring 이 느리다 — 종료 때 최대 30초 기다린다."),
            ts("완료 콜백 (실행 / 대기 / 느린 재시도)", [
                (f"shadowfit_ai_complete_callback_in_flight{{{AI}}}", "실행 " + by_w),
                (f"shadowfit_ai_complete_callback_pending{{{AI}}}", "대기 " + by_w),
                (f"shadowfit_ai_complete_callback_late_pending{{{AI}}}", "느린 재시도 " + by_w),
            ]),
            ts("콜백 결과 (rpc × 결과)",
               [(f"sum by (rpc, outcome) (rate(shadowfit_ai_spring_callback_total{{{AI}}}[1m]))", "{{rpc}} {{outcome}}")],
               unit="ops"),
        ],
        "AI 워커(프로세스)별 CPU·메모리·검출기 풀·세션·Spring 전송. 워커는 prometheus.yml 의 worker 라벨(0/1/2)로 갈린다.",
    )


BACKEND_ROW_PREFIX = "스레드 풀 · 캐시 · DB TPS"
BACKEND_ROW_TITLE = BACKEND_ROW_PREFIX + " (#678 · #679 · #675 · #673)"


def backend_extra_panels() -> list[dict]:
    return [
        row(BACKEND_ROW_TITLE),
        ts("Tomcat 스레드 (바쁨 / 현재 / 상한)", [
            (f"tomcat_threads_busy_threads{{{APP}}}", "바쁨"),
            (f"tomcat_threads_current_threads{{{APP}}}", "현재"),
            (f"tomcat_threads_config_max_threads{{{APP}}}", "상한"),
        ], desc="상한은 기본값(200) 그대로다 — 튜닝 근거가 아직 없다(production-signal-checklist.md). 바쁨이 상한에 붙으면 요청이 큐에 선다."),
        ts("@Async 풀 (실행 / 스레드 / 큐)", [
            (f'executor_active_threads{{{APP}, name="applicationTaskExecutor"}}', "실행 중"),
            (f'executor_pool_size_threads{{{APP}, name="applicationTaskExecutor"}}', "스레드"),
            (f'executor_pool_max_threads{{{APP}, name="applicationTaskExecutor"}}', "스레드 상한"),
            (f'executor_queued_tasks{{{APP}, name="applicationTaskExecutor"}}', "큐 대기"),
        ], desc="운동 시작 → AI 에 분석 시작 알리기(sendAnalysisRequestToFastApi)가 도는 풀(#679). core 8 · max 16 · 큐 100(application.yml, 실측 아님). 큐가 차면 아래 caller-runs 가 오른다."),
        ts("@Async 큐 넘침 (caller-runs)", [
            (f'rate(shadowfit_async_caller_runs_total{{{APP}, name="applicationTaskExecutor"}}[5m])', "caller-runs"),
        ], unit="ops", desc="큐가 차서 제출한 요청 스레드가 직접 실행한 횟수(문서 38 D6). 유실은 없지만 운동 시작 응답이 그만큼 느려진다 — 0 이 아니면 풀이나 AI 쪽이 모자란 것."),
        ts("캐시 히트율 (캐시별, %)", [(
            f'100 * sum by (cache) (rate(cache_gets_total{{{APP}, result="hit"}}[5m])) / sum by (cache) (rate(cache_gets_total{{{APP}}}[5m]))',
            "{{cache}}",
        )], unit="percent", max_=100,
            desc="Caffeine(recordStats). 조회가 없으면 비어 보인다. Redis 는 없다 — 의도된 선택(reference-style-and-caching.md)."),
        ts("캐시 조회·적재율", [
            (f"sum by (cache, result) (rate(cache_gets_total{{{APP}}}[5m]))", "조회 {{cache}} {{result}}"),
            (f"sum by (cache) (rate(cache_puts_total{{{APP}}}[5m]))", "적재 {{cache}}"),
        ], unit="ops"),
        ts("MySQL 읽기 / 쓰기 TPS", [
            ('sum(rate(mysql_global_status_commands_total{command="select"}[1m]))', "읽기 (select)"),
            ('sum(rate(mysql_global_status_commands_total{command=~"insert|update|delete|replace"}[1m]))', "쓰기 (insert·update·delete)"),
        ], unit="ops", w=12,
            desc="mysqld_exporter(obs 프로파일) — 2026-12-11 v0.21.0 으로 이름·라벨을 직접 긁어 확인(#673). 문장 수이지 트랜잭션 수가 아니다 — 커밋은 오른쪽 패널."),
        ts("MySQL 커밋 · 롤백", [
            ('sum(rate(mysql_global_status_commands_total{command="commit"}[1m]))', "commit"),
            ('sum(rate(mysql_global_status_commands_total{command="rollback"}[1m]))', "rollback"),
        ], unit="ops", w=12,
            desc="명시적 COMMIT·ROLLBACK 만 센다 — autocommit 으로 혼자 도는 문장은 안 오른다(확인: insert·update·delete 각 1건에 commit 0). Spring 트랜잭션은 JDBC commit() 으로 끝나 여기 잡힌다."),
    ]


def patch_backend() -> str:
    """백엔드 대시보드 끝에 줄 하나를 붙인다. 파일은 손으로 다듬은 서식이라 통째로 다시 쓰지 않고 **텍스트로 이어 붙인다**
    (다시 쓰면 diff 가 파일 전체가 된다). 다시 돌려도 같은 결과 — 예전에 붙인 줄이 있으면 떼고 붙인다."""
    path = DASH / "shadowfit-backend.json"
    raw = path.read_text(encoding="utf-8").replace("\r\n", "\n")
    # 제목 앞부분으로 찾는다 — 제목 끝의 이슈 번호가 바뀌어도(#679 추가처럼) 예전 줄을 알아보고 갈아 끼운다.
    marker = ',\n    {\n      "type": "row",\n      "title": "' + BACKEND_ROW_PREFIX
    end = raw.rindex("\n  ]\n}")
    head = raw[: raw.index(marker)] if marker in raw else raw[:end]
    d = json.loads(head + raw[end:])
    panels = d["panels"]
    bottom = max(p["gridPos"]["y"] + p["gridPos"]["h"] for p in panels)
    start_id = max([p.get("id") or 0 for p in panels] + [99]) + 1
    extra = layout(backend_extra_panels(), start_y=bottom, start_id=start_id)
    body = ",\n".join("\n".join("    " + line for line in json.dumps(p, ensure_ascii=False, indent=2).split("\n")) for p in extra)
    out = head + ",\n" + body + raw[end:]
    json.loads(out)  # 깨진 JSON 은 쓰지 않는다
    return out


def write(name: str, d: dict) -> None:
    (DASH / name).write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    write("shadowfit-overview.json", overview())
    write("shadowfit-ai.json", ai_workers())
    (DASH / "shadowfit-backend.json").write_text(patch_backend(), encoding="utf-8", newline="\n")
    print("dashboards written:", sorted(p.name for p in DASH.glob("shadowfit-*.json")))
