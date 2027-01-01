"""로컬 compose 의 로그로 같은 분석을 돌린다. 장애를 일부러 내고 얼마나 맞히는지 재는 용도 (#1682).

    python infra/triage/run_local.py --alarm "api-down: 밖에서 /health 가 실패" --save evidence.txt   # 보내지 않고 저장만
    GEMINI_API_KEY=... python infra/triage/run_local.py --alarm "..." --send
"""
import argparse
import os
import subprocess
import sys

import analyze

CONTAINERS = ["shadowfit-backend", "shadowfit-ai", "shadowfit-ai-nginx", "shadowfit-mysql"]


def docker_logs(name: str, minutes: int, tail: int) -> list[str]:
    p = subprocess.run(["docker", "logs", "--since", f"{minutes}m", "--tail", str(tail), name],
                       capture_output=True, encoding="utf-8", errors="replace", timeout=30)
    return (p.stdout + p.stderr).splitlines()[-tail:]


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--alarm", required=True)
    p.add_argument("--minutes", type=int, default=15)
    p.add_argument("--save", help="모델에 보낼 글(가린 뒤)을 파일로 남긴다")
    p.add_argument("--send", action="store_true", help="Gemini 를 부른다. 없으면 글만 보여 준다")
    a = p.parse_args()
    lines = analyze.number_lines({n: docker_logs(n, a.minutes, 60) for n in CONTAINERS})
    text = analyze.build_input(a.alarm, lines, [])
    if a.save:
        with open(a.save, "w", encoding="utf-8") as f:
            f.write(text)
    if not a.send:
        print(text)
        return
    key = os.environ.get("GEMINI_API_KEY") or sys.exit("GEMINI_API_KEY 가 없다")
    print(analyze.report(a.alarm, analyze.parse(analyze.call_gemini(text, key), len(lines)), lines))


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    main()
