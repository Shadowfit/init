#!/usr/bin/env python3
"""점검 안내를 켜고 끈다 (#1470). 운영 서버에서 root 로 돌린다. 순서는 docs/34-maintenance.md.

    maintenance.py set "2027-01-05T02:00+09:00" "2027-01-05T03:00+09:00" ["안내 문구"]
    maintenance.py extend "2027-01-05T03:30+09:00"   # 끝나는 시각만 늦춘다
    maintenance.py wait [분]                         # 진행 중인 운동이 0 이 될 때까지 기다린다(기본 30분)
    maintenance.py show
    maintenance.py end

파일 하나(service-status.json)를 쓰고 지운다. 앞단(Caddy)이 그대로 내보내므로 백엔드와 DB 가 꺼져 있어도 앱이 읽는다.
같은 파일을 백엔드(시작 30분 전부터 새 운동을 막음)와 알람 전달 Lambda(점검 중에는 소리 없이 보냄)도 읽는다.
끝나는 시각이 지나면 둘은 파일이 남아 있어도 평소대로 돌아간다.
"""
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "db"))

FILE = Path(os.environ.get("STATUS_DIR", "/mnt/shadowfit/status")) / "service-status.json"
IN_PROGRESS = "SELECT COUNT(*) FROM exercise_sessions WHERE status = 'IN_PROGRESS'"
MAX_MESSAGE = 80


def when(text):
    t = datetime.fromisoformat(text)
    if t.tzinfo is None:
        raise SystemExit(f"시간대를 붙인다(예: +09:00): {text}")
    return t.replace(microsecond=0)


def write(start, end, message):
    if end <= start:
        raise SystemExit("끝나는 시각이 시작보다 뒤여야 한다")
    if end <= datetime.now(end.tzinfo):
        raise SystemExit("끝나는 시각이 이미 지났다")
    if len(message) > MAX_MESSAGE:
        raise SystemExit(f"안내 문구는 {MAX_MESSAGE}자까지다")
    body = {"startsAt": start.isoformat(), "endsAt": end.isoformat()}
    if message:
        body["message"] = message
    FILE.parent.mkdir(parents=True, exist_ok=True)
    # 앱이 반쯤 쓰인 파일을 읽지 않게 옆에 쓰고 바꿔 끼운다
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(body, ensure_ascii=False), encoding="utf-8")
    tmp.chmod(0o644)
    tmp.replace(FILE)
    show()


def show():
    print(FILE.read_text(encoding="utf-8") if FILE.exists() else "점검 안내 없음")


def in_progress():
    import slow_query_report as base
    return int(base.mysql(IN_PROGRESS)[0])


def wait(minutes, sleep=time.sleep):
    for left in range(minutes * 2, -1, -1):
        n = in_progress()
        print(f"진행 중인 운동 {n}개", flush=True)
        if n == 0:
            return 0
        if left:
            sleep(30)
    print("아직 끝나지 않은 운동이 있다. 멈추면 그 운동은 끊긴다", file=sys.stderr)
    return 1


def main(argv):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    match argv:
        case ["set", start, end, *rest] if len(rest) <= 1:
            write(when(start), when(end), rest[0] if rest else "")
        case ["extend", end]:
            if not FILE.exists():
                raise SystemExit("켜진 점검이 없다")
            now = json.loads(FILE.read_text(encoding="utf-8"))
            write(when(now["startsAt"]), when(end), now.get("message", ""))
        case ["wait"]:
            return wait(30)
        case ["wait", minutes]:
            return wait(int(minutes))
        case ["show"]:
            show()
        case ["end"]:
            FILE.unlink(missing_ok=True)
            show()
        case _:
            raise SystemExit(__doc__)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
