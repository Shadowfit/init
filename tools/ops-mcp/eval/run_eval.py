"""README 의 질문 10개를 실제 모델에게 던지고 부른 도구와 답을 적는다. 채점은 rubric.md 로 사람이 한다.

    python run_eval.py <mcp 가 깔린 파이썬> <결과 폴더> [반복 횟수=3]

모델은 빈 폴더에서, 사용자 설정·스킬·내장 도구 없이 ops-mcp 만 가지고 뜬다.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from seed import API, PASSWORD, call, email

HERE = Path(__file__).resolve().parent
MODEL = "claude-sonnet-5-6"
QUESTIONS = [
    "오늘 몇 번 운동했고 상태별로 몇 건이야?",
    "최근 2주 운동 수가 줄었어?",
    "전달에 실패한 이벤트가 왜 쌓였어?",
    "밤 작업이 다 돌았어?",
    "운동 데이터가 어디서 빠졌어?",
    "주간 리포트가 규칙 문장으로 나간 게 왜 늘었어?",
    "가입한 사람이 첫 운동까지 가?",
    "운동 화면에서 어디까지 가고 멈춰?",
    "판정 설정을 최근에 바꿨어?",
    "확인 안 한 판정 신고가 뭐야?",
]


def ask(question, config, cwd):
    done = subprocess.run(
        [shutil.which("claude"), "-p", "--model", MODEL, "--output-format", "stream-json", "--verbose",
         "--mcp-config", str(config), "--strict-mcp-config", "--setting-sources", "project", "--disable-slash-commands",
         "--no-session-persistence", "--tools", "", "--allowedTools", "mcp__shadowfit-ops"],
        input=question, capture_output=True, text=True, encoding="utf-8", cwd=cwd, timeout=300)
    events = [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]
    blocks = [b for e in events if e.get("type") in ("assistant", "user") for b in e["message"]["content"] if isinstance(b, dict)]
    result = next((e for e in events if e.get("type") == "result"), {})
    return {"question": question,
            "calls": [{"tool": b["name"], "input": b["input"]} for b in blocks if b.get("type") == "tool_use"],
            "toolResults": [b.get("content") for b in blocks if b.get("type") == "tool_result"],
            "answer": result.get("result"), "error": None if result and not result.get("is_error") else done.stderr[-500:]}


def main(python, out, rounds=3):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="mcpq-"))
    config = work / "mcp.json"
    config.write_text(json.dumps({"mcpServers": {"shadowfit-ops": {
        "command": python, "args": [str(HERE.parent / "server.py")],
        "env": {"OPS_BASE_URL": API, "OPS_PROMETHEUS_URL": "http://127.0.0.1:29091", "PYTHONUTF8": "1"}}}}),
        encoding="utf-8")
    for r in range(1, int(rounds) + 1):
        for i, question in enumerate(QUESTIONS, 1):
            path = out / f"r{r}-q{i:02d}.json"
            if path.exists():
                continue
            token = call("POST", "/member/login", {"email": email(0), "password": PASSWORD})["accessToken"]
            (HERE.parent / ".token").write_text(token, encoding="utf-8")
            row = ask(question, config, work)
            path.write_text(json.dumps(row, ensure_ascii=False, indent=1), encoding="utf-8")
            print(path.name, [c["tool"].split("__")[-1] for c in row["calls"]], row["error"] or "", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:])
