"""smoke_user_flow.py 시험 — 가짜 Spring·AI 서버(표준 라이브러리 http.server)로 돈다. 실제 스택·AWS 없이.

  python infra/host/smoke/test_smoke_user_flow.py -v

1. 좌표 파일을 15fps 로 늘린다(약 13초, 33관절).
2. 정상 흐름이면 통과하고 계정을 지운다. AI 가 처음 두 번 «배정 전» 이면 기다렸다 이어 간다.
3. 반복을 하나도 못 세면 실패하고, 열린 세션을 닫고 계정을 지운다.
4. 리포트가 끝까지 안 나오면 실패하고 계정을 지운다.
"""

from __future__ import annotations

import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import smoke_user_flow as smoke  # noqa: E402


class Fake:
    """가짜 서버의 동작과 받은 요청 기록."""

    def __init__(self, reps=True, report=True, not_assigned=2):
        self.reps, self.report, self.not_assigned = reps, report, not_assigned
        self.calls: list[tuple[str, str]] = []


def sent(body: dict) -> list[tuple[str, str]]:
    return [(c["type"], c["version"]) for c in body["consents"]]


def expected(*types: str) -> list[tuple[str, str]]:
    return [(t, smoke.CONSENT_VERSIONS[t]) for t in types]


def handler_for(fake: Fake):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):  # 조용히
            pass

        def _send(self, code, body=None):
            raw = b"" if body is None else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _route(self, method):
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n)) if n else None
            path = self.path
            fake.calls.append((method, path))
            if path == "/member/signup":
                assert sent(body) == expected("TERMS", "PRIVACY")
                return self._send(200, {"username": body["username"]})
            if path == "/member/login":
                return self._send(200, {"accessToken": "t", "refreshToken": "r", "role": "USER"})
            if path == "/member/consents":
                assert sent(body) == expected("HEALTH_INFO")
                return self._send(200, {})
            if path.startswith("/member/onboarding/"):
                return self._send(200, {})
            if path == "/exercises":
                return self._send(200, [{"id": 7, "code": "LUNGE", "analysisSupported": True},
                                        {"id": 1, "code": "SQUAT", "analysisSupported": True}])
            if path == "/exercises/sessions":
                assert body["inputSource"] == "DEVICE" and body["exerciseId"] == 1
                return self._send(202, {"sessionId": 42, "sessionNonce": "n", "aiWorkerIndex": 1})
            if path == "/api/v1/pose/frames":
                if fake.not_assigned > 0:
                    fake.not_assigned -= 1
                    return self._send(200, {"success": False, "skip_reason": "NO_LEASE"})
                events = [{"type": "REP_COMPLETED"}] if fake.reps and body["frames"][0]["t_ms"] > 6000 \
                    and body["frames"][0]["t_ms"] < 6400 else []
                return self._send(200, {"accepted": len(body["frames"]), "skipped": [], "events": events})
            if path == "/sessions/42/end":
                return self._send(200)
            if path == "/reports/session/42":
                return self._send(200, {}) if fake.report else self._send(404, {"code": "R001"})
            if path.startswith("/member/smoke-"):
                return self._send(204)
            return self._send(404, {"path": path})

        def do_GET(self):
            self._route("GET")

        def do_POST(self):
            self._route("POST")

        def do_PATCH(self):
            self._route("PATCH")

        def do_DELETE(self):
            self._route("DELETE")

    return H


class SmokeFlowTest(unittest.TestCase):
    def serve(self, fake: Fake) -> str:
        srv = ThreadingHTTPServer(("127.0.0.1", 0), handler_for(fake))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.shutdown)
        return f"http://127.0.0.1:{srv.server_address[1]}"

    def run_flow(self, fake: Fake, report_wait=30.0) -> None:
        url = self.serve(fake)
        frames, aspect = smoke.load_frames(Path(smoke.__file__).parent / "squat_fixture.json")
        # 실시간 대기·재시도 대기를 없애 시험을 빠르게 한다.
        with mock.patch.object(smoke.time, "sleep", lambda s: None):
            smoke.run(url, url, frames, aspect, assign_wait=30.0, report_wait=report_wait)

    def test_consent_versions_match_server_settings(self):
        # 서버 쪽 문서 버전을 올리고 여기를 안 올리면 배포 직후 점검의 가입이 U006 으로 막힌다.
        yml = (Path(__file__).resolve().parents[3] / "backend/src/main/resources/application.yml").read_text(encoding="utf-8")
        block = yml.split("\nconsent:")[1].split("\n  version:")[1].split("\n\n")[0]
        for kind, version in smoke.CONSENT_VERSIONS.items():
            key = kind.lower().replace("_", "-")
            self.assertRegex(block, rf"\n    {key}: {version}(\s|$)")

    def test_fixture_is_15fps_33_joints(self):
        frames, aspect = smoke.load_frames(Path(smoke.__file__).parent / "squat_fixture.json")
        self.assertAlmostEqual(aspect, 0.5625)
        self.assertGreater(len(frames), 190)  # 13.15초 × 15fps
        self.assertTrue(all(len(f) == 33 and len(f[0]) == 4 for f in frames))

    def test_happy_path_deletes_account(self):
        fake = Fake()
        self.run_flow(fake)
        self.assertIn(("GET", "/reports/session/42"), fake.calls)
        self.assertEqual(fake.calls[-1][0], "DELETE")
        self.assertTrue(fake.calls[-1][1].startswith("/member/smoke-"))

    def test_no_reps_fails_and_cleans_up(self):
        fake = Fake(reps=False)
        with self.assertRaisesRegex(smoke.SmokeError, "반복"):
            self.run_flow(fake)
        self.assertIn(("PATCH", "/sessions/42/end"), fake.calls)
        self.assertEqual(fake.calls[-1][0], "DELETE")

    def test_missing_report_fails_and_cleans_up(self):
        fake = Fake(report=False)
        with self.assertRaisesRegex(smoke.SmokeError, "리포트"):
            self.run_flow(fake, report_wait=0.0)
        self.assertEqual(fake.calls[-1][0], "DELETE")


if __name__ == "__main__":
    unittest.main()
