#!/usr/bin/env python3
"""배포 직후 «사용자가 실제로 운동을 할 수 있나» 를 한 번 돌려 본다 — 자동화 후보 6-1 (2026-12-17).

deploy.sh 의 smoke() 가 /health 다음에 부른다. 실패하면 배포가 실패로 판정되고 직전 태그로 롤백된다.
/health 는 각 서비스가 떠 있는지만 본다. 로그인·세션 시작·Spring→AI gRPC(StartAnalysis)·좌표 판정·AI→Spring
콜백·리포트 계산이 깨져도 /health 는 200 이다. 이 스크립트가 그 경로를 지난다.

흐름 (일회용 계정 — 끝나면 지운다)
  1. 가입 → 로그인 → 온보딩            Spring /member/*
  2. 운동 목록에서 스쿼트               GET /exercises (analysisSupported)
  3. 세션 시작(좌표 입력)               POST /exercises/sessions  inputSource=DEVICE
  4. 실촬영 스쿼트 좌표를 실시간으로    AI POST /api/v1/pose/frames — 앱처럼 15fps·5장 묶음, 약 13초.
                                        판정에 들어간 프레임(accepted)과 완성된 반복(REP_COMPLETED)이 있어야 한다
  5. 세션 종료 → 세션 리포트            PATCH /sessions/{id}/end · GET /reports/session/{id}
                                        리포트는 기록(반복)이 있는 세션만 만들어진다 — 4 의 반복이 여기까지 이어져야 통과
  6. 탈퇴                               DELETE /member/{email} — 실패해도 계정이 남을 뿐 검사 결과는 바꾸지 않는다

일회용 계정을 쓰는 이유: 저장해 둘 비밀번호가 없고, 탈퇴가 회원·세션·pose_data 를 지우므로 통계에 남지 않는다.
계정 이름은 smoke-<시각>-<난수>@smoke.shadowfit.invalid — 지우기에 실패해 남으면 이 이름으로 찾아 지운다.

좌표는 옆 파일 squat_fixture.json(frontend/lib/motion/fixtures/squat_normal_01.json, 약 2.7fps 실촬영)을
loadtest/measure_pose_frames_capacity.py 와 같은 방식(시간축 선형 보간)으로 15fps 로 늘린 것이다.

표준 라이브러리만 쓴다 — 호스트(Amazon Linux 2023, python3.9)에 그대로 돈다.
  python3 smoke_user_flow.py --spring http://127.0.0.1:8080 --ai http://127.0.0.1:8000
종료 코드: 0 통과, 1 실패.
"""

from __future__ import annotations

import argparse
import json
import secrets
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

FPS = 15.0
BATCH = 5
# AI 가 아직 이 세션을 모를 때(StartAnalysis 는 Spring 이 비동기로 보낸다) 돌려주는 사유 — 잠깐 기다렸다 다시 보낸다.
NOT_YET_ASSIGNED = {"SESSION_NOT_FOUND", "NO_LEASE"}
# 운영은 필수 동의 없는 가입·몸 정보 저장을 거절한다. application.yml 의 consent.version 과 같아야 한다(시험이 대조한다).
CONSENT_VERSIONS = {"TERMS": "v1", "PRIVACY": "v1", "HEALTH_INFO": "v1"}


def consents(*types: str) -> list[dict]:
    return [{"type": t, "version": CONSENT_VERSIONS[t]} for t in types]


class SmokeError(Exception):
    pass


def call(method: str, url: str, body: dict | None = None, headers: dict | None = None, timeout: float = 15.0):
    """(상태 코드, JSON 또는 None). 4xx·5xx 도 예외 없이 돌려준다 — 단계마다 무엇이 틀렸는지 남기려고."""
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw) if raw else None
        except ValueError:
            return e.code, raw[:200].decode(errors="replace")


def expect(step: str, status: int, body, ok=(200,)):
    if status not in ok:
        raise SmokeError(f"{step}: HTTP {status} {str(body)[:200]}")
    return body


def load_frames(path: Path) -> tuple[list[list], float]:
    """녹화 좌표를 FPS 로 보간한다. (프레임 좌표 목록, 화면비)."""
    rec = json.loads(path.read_text(encoding="utf-8"))
    src = [(f["t"], f["lm"]) for f in rec["frames"] if f["lm"]]
    out, j, t = [], 0, 0.0
    while t <= src[-1][0]:
        while j + 1 < len(src) - 1 and src[j + 1][0] < t:
            j += 1
        (t0, a), (t1, b) = src[j], src[j + 1]
        w = 0.0 if t1 == t0 else min(max((t - t0) / (t1 - t0), 0.0), 1.0)
        out.append([[round(p + (q - p) * w, 5) for p, q in zip(pa, pb)] for pa, pb in zip(a, b)])
        t += 1.0 / FPS
    return out, float(rec["aspect"])


def run(spring: str, ai: str, frames: list[list], aspect: float, assign_wait: float, report_wait: float) -> None:
    tag = f"{int(time.time())}-{secrets.token_hex(3)}"
    email = f"smoke-{tag}@smoke.shadowfit.invalid"
    password = secrets.token_urlsafe(18)
    username = f"smk{secrets.token_hex(4)}"  # DB 컬럼이 20자 — 측정 때 잘려 충돌한 적이 있다
    auth: dict = {}
    open_session = None
    t_start = time.monotonic()

    def step(name: str) -> None:
        print(f"[smoke] {time.monotonic() - t_start:5.1f}s {name}", flush=True)

    try:
        step("가입")
        expect("가입", *call("POST", f"{spring}/member/signup",
                             {"username": username, "email": email, "password": password, "sex": "MALE", "birthDate": "2000-01-01",
                              "consents": consents("TERMS", "PRIVACY")}))
        step("로그인")
        body = expect("로그인", *call("POST", f"{spring}/member/login", {"email": email, "password": password}))
        auth = {"Authorization": f"Bearer {body['accessToken']}"}
        step("건강정보 동의")
        expect("건강정보 동의", *call("POST", f"{spring}/member/consents", {"consents": consents("HEALTH_INFO")}, auth))
        step("온보딩")
        expect("온보딩", *call("PATCH", f"{spring}/member/onboarding/{email}",
                               {"selectedPersona": "BEGINNER", "workoutLevel": "BEGINNER", "height": 175.0,
                                "weight": 70.0, "preferredUrl": "https://example.com/squat"}, auth))

        step("운동 목록")
        items = expect("운동 목록", *call("GET", f"{spring}/exercises", headers=auth))
        squats = [e for e in items if e.get("analysisSupported") is True and "squat" in (e.get("code") or "").lower()]
        if not squats:
            raise SmokeError(f"운동 목록: 분석 가능한 스쿼트가 없다 — {[(e.get('code'), e.get('analysisSupported')) for e in items]}")
        exercise_id = squats[0]["id"]

        step(f"세션 시작(종목 {exercise_id} {squats[0].get('code')}, 좌표 입력)")
        s = expect("세션 시작", *call("POST", f"{spring}/exercises/sessions",
                                      {"exerciseId": exercise_id, "depthMode": "FULL", "inputSource": "DEVICE"}, auth),
                   ok=(200, 202))  # 202: 세션은 만들었고 AI 분석 시작(StartAnalysis)은 비동기
        open_session = s["sessionId"]
        base = {"session_id": open_session, "session_nonce": s.get("sessionNonce"),
                "pose_model": "blazepose_full", "image_aspect_ratio": aspect}
        frames_headers = {"X-AI-Worker": str(s.get("aiWorkerIndex", 0))}

        # 배정 확인 — 첫 장을 t_ms=0 으로 받아들일 때까지(SESSION_NOT_FOUND·NO_LEASE 면 기다린다).
        step("AI 배정 대기")
        deadline = time.monotonic() + assign_wait
        while True:
            status, last = call("POST", f"{ai}/api/v1/pose/frames", {**base, "frames": [{"t_ms": 0, "lm": frames[0]}]},
                                frames_headers)
            if status != 200:
                raise SmokeError(f"AI 배정: HTTP {status} {str(last)[:200]}")
            if last.get("skip_reason") not in NOT_YET_ASSIGNED:
                break
            if time.monotonic() > deadline:
                raise SmokeError(f"AI 배정: {assign_wait:.0f}초 안에 AI 가 세션을 받지 못했다 — {str(last)[:200]}")
            time.sleep(1.0)

        step(f"좌표 전송({len(frames)}장, 약 {len(frames) / FPS:.0f}초)")
        accepted, reps, skipped = 0, 0, {}
        start = time.monotonic()
        for i in range(1, len(frames), BATCH):
            batch = [{"t_ms": round(k * 1000 / FPS), "lm": frames[k]} for k in range(i, min(i + BATCH, len(frames)))]
            wait = start + batch[-1]["t_ms"] / 1000 - time.monotonic()
            if wait > 0:
                time.sleep(wait)  # 촬영 시각대로 — 몰아 보내면 유입 속도 상한(RATE_LIMITED)에 걸린다
            status, body = call("POST", f"{ai}/api/v1/pose/frames", {**base, "frames": batch}, frames_headers)
            if status != 200 or body.get("success") is False:
                raise SmokeError(f"좌표 전송: HTTP {status} {str(body)[:200]}")
            accepted += int(body.get("accepted") or 0)
            reps += sum(1 for e in body.get("events") or [] if e.get("type") == "REP_COMPLETED")
            for sk in body.get("skipped") or []:
                skipped[sk["reason"]] = skipped.get(sk["reason"], 0) + 1
        step(f"좌표 판정: accepted {accepted}, 반복 {reps}, 건너뜀 {skipped or '없음'}")
        if accepted == 0:
            raise SmokeError("좌표 판정: 판정에 들어간 프레임이 없다")
        if reps == 0:
            raise SmokeError("좌표 판정: 실촬영 스쿼트에서 반복을 하나도 못 셌다")

        step("세션 종료")
        expect("세션 종료", *call("PATCH", f"{spring}/sessions/{open_session}/end", {}, auth), ok=(200, 204))
        ended, open_session = open_session, None

        step("세션 리포트")
        deadline = time.monotonic() + report_wait
        while True:  # 종료 → AI 집계 콜백 → 리포트 계산이 비동기일 수 있다
            status, body = call("GET", f"{spring}/reports/session/{ended}", headers=auth)
            if status == 200:
                break
            if time.monotonic() > deadline:
                raise SmokeError(f"세션 리포트: {report_wait:.0f}초 안에 안 나왔다 — HTTP {status} {str(body)[:200]}")
            time.sleep(1.0)
        step("통과")
    finally:
        # 정리는 결과를 바꾸지 않는다 — 실패하면 크게 남긴다(계정 이름으로 찾아 지울 수 있다).
        if auth:
            if open_session is not None:
                call("PATCH", f"{spring}/sessions/{open_session}/end", {}, auth)
            status, _ = call("DELETE", f"{spring}/member/{email}", headers=auth)
            if status in (200, 204):
                print("[smoke] 일회용 계정 삭제", flush=True)
            else:
                print(f"[smoke] ⚠️ 일회용 계정 삭제 실패(HTTP {status}) — 남은 계정: {email}", flush=True)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--spring", default="http://127.0.0.1:8080")
    p.add_argument("--ai", default="http://127.0.0.1:8000")
    p.add_argument("--fixture", type=Path, default=Path(__file__).resolve().parent / "squat_fixture.json")
    p.add_argument("--assign-wait", type=float, default=30.0, help="AI 가 세션을 받을 때까지 기다리는 초")
    p.add_argument("--report-wait", type=float, default=30.0, help="종료 뒤 리포트가 나올 때까지 기다리는 초")
    a = p.parse_args()
    try:
        frames, aspect = load_frames(a.fixture)
        run(a.spring.rstrip("/"), a.ai.rstrip("/"), frames, aspect, a.assign_wait, a.report_wait)
    except (SmokeError, KeyError, TypeError, ValueError, OSError) as e:
        print(f"[smoke] ❌ {type(e).__name__}: {e}", flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
