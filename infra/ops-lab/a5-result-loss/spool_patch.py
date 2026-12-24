

# ── 실험용 덧붙임 (ops-lab A5) — 완료 결과를 보내기 전에 파일로 남긴다. 제품 코드가 아니다 ────────────────────────
import os as _os
import pathlib as _pathlib

if _os.environ.get("LAB_SPOOL_DIR"):
    # 워커마다 폴더를 따로 쓴다 — 살아 있는 옆 워커가 보내는 중인 것을 다시 보내지 않게
    _SPOOL = _pathlib.Path(_os.environ["LAB_SPOOL_DIR"]) / _os.environ.get("AI_GRPC_PORT", "0")
    _SPOOL.mkdir(parents=True, exist_ok=True)
    _plain_try_complete = _try_complete

    def _try_complete(request, metadata, session_id, max_attempts, ok_outcome):  # noqa: F811
        p = _SPOOL / f"{session_id}.pb"
        if not p.exists():
            t = time.perf_counter()
            tmp = p.with_suffix(".tmp")
            with open(tmp, "wb") as f:
                f.write(request.SerializeToString())
                f.flush()
                _os.fsync(f.fileno())
            tmp.rename(p)
            logger.warning("[lab] spool write session=%s ms=%.2f", session_id, (time.perf_counter() - t) * 1000)
        out = _plain_try_complete(request, metadata, session_id, max_attempts, ok_outcome)
        if out != "exhausted":
            p.unlink(missing_ok=True)
        return out

    def _replay(files):
        time.sleep(2)
        for p in files:
            req = exercise_pb2.SessionCompleteRequest.FromString(p.read_bytes())
            logger.warning("[lab] spool replay session=%s", req.session_id)
            report_complete_analysis_request(req)

    def report_complete_analysis_request(req):
        md = call_metadata()
        if _try_complete(req, md, req.session_id, 1, "recovered_late") == "exhausted":
            metrics.late_retry_pending(+1)  # 예약이 끝날 때 -1 되므로 먼저 올린다
            if not _schedule_late_retry(req, md, req.session_id, time.monotonic() + settings.COMPLETE_RETRY_WINDOW_SEC):
                metrics.late_retry_pending(-1)

    # 목록은 뜰 때 한 번만 읽는다 — 그 뒤에 생기는 파일은 이 프로세스가 보내는 중인 것이다
    _left = sorted(_SPOOL.glob("*.pb"))
    if _left:
        threading.Thread(target=_replay, args=(_left,), daemon=True).start()
