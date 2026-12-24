#!/usr/bin/env python3
"""전체 스택 검사가 실패했을 때 컨테이너 로그를 남긴다 — «무엇이 500 을 냈는지» 가 보이게.

예전에는 `docker compose logs --tail 300` 이었다. 백엔드가 dev 프로파일이라 SQL 을 전부 찍어서 300줄이 1초도 안 됐고,
정작 500 을 낸 예외는 잘려 나갔다(2026-12-25, #1239·#1248 에서 원인을 못 봤다).

남기는 것 (stack-logs/)
  <서비스>.log   처음부터 끝까지. 백엔드는 앱 로그와 예외 스택만 남기고 SQL 출력은 뺀다
  errors.log     백엔드 ERROR 와 그 스택 전부
화면에는 서로 다른 ERROR 를 앞에서부터 몇 개만 줄여 찍는다. 계약 시험이 알려 주는 응답의 timestamp 와 시각을 맞춰 보면 된다.

⚠️ Claude 선택(사용자 미확정, 2026-12-25): 화면에 찍는 오류 10종류 — 로그를 내려받지 않고도 대개 원인이 보일 만큼.
시험: python .github/scripts/test_stack_logs.py
"""
import pathlib
import re
import subprocess
import sys

SERVICES = ["shadowfit-backend", "shadowfit-ai", "ai-nginx", "mysql"]
BACKEND = "shadowfit-backend"
OUT = pathlib.Path("stack-logs")
MAX_SHOWN = 10

LOG_LINE = re.compile(r"^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d\S*\s+(TRACE|DEBUG|INFO|WARN|ERROR)\s")
# 예외 첫 줄(패키지.이름Exception: …), 스택, 이어지는 원인
TRACE_LINE = re.compile(r"^\s+at \S|^\s*(Caused by|Suppressed): |^\s*\.\.\. \d+ |^[a-z][\w$]*(\.[\w$]+)+(Exception|Error|Throwable)\b")


def blocks(lines):
    """앱 로그 한 줄과 거기 딸린 스택을 (레벨, [줄…]) 로 묶는다. 그 밖의 줄(SQL 등)은 버린다."""
    level, block = None, []
    for line in lines:
        line = line.rstrip("\r\n")
        started = LOG_LINE.match(line)
        if started:
            if block:
                yield level, block
            level, block = started.group(1), [line]
        elif block and TRACE_LINE.match(line):
            block.append(line)
    if block:
        yield level, block


def key(block):
    """같은 오류를 한 번만 보이려고 숫자·식별자를 지운다. 시각과 [cid|…] 는 매번 다르다."""
    exception = next((l for l in block[1:] if not l.lstrip().startswith("at ")), "")
    ours = next((l.strip() for l in block if l.lstrip().startswith("at com.shadowfit.")), "")
    message = block[0].split(" : ", 1)[-1]
    return re.sub(r"\d+", "N", f"{message[:120]}|{exception[:120]}|{ours}")


def brief(block):
    """화면용: 로그 줄, 예외·원인 줄, 맨 위 프레임 셋, 우리 코드 프레임."""
    frames, out = 0, [block[0]]
    for line in block[1:]:
        if line.lstrip().startswith("at "):
            frames += 1
            if frames > 3 and "at com.shadowfit." not in line:
                continue
        else:
            frames = 0
        out.append(line)
    return [l[:400] for l in out[:40]]


def write_backend(lines, out):
    """로그를 한 줄씩 읽어 두 파일에 쓴다(전체를 메모리에 올리지 않는다). 화면에 찍을 오류와 ERROR 수를 돌려준다."""
    seen, total = {}, 0
    with open(out / f"{BACKEND}.log", "w", encoding="utf-8") as full, open(out / "errors.log", "w", encoding="utf-8") as errors:
        for level, block in blocks(lines):
            text = "\n".join(block) + "\n"
            full.write(text)
            if level == "ERROR":
                total += 1
                errors.write(text)
                k = key(block)
                if k in seen:
                    seen[k][1] += 1
                else:
                    seen[k] = [block, 1]
    return list(seen.values()), total


def logs(service, **kwargs):
    return subprocess.Popen(["docker", "compose", "logs", "--no-color", "--no-log-prefix", service], **kwargs)


def main():
    OUT.mkdir(exist_ok=True)
    for service in SERVICES:
        if service != BACKEND:
            with open(OUT / f"{service}.log", "wb") as f:
                logs(service, stdout=f, stderr=subprocess.STDOUT).wait()
    with logs(BACKEND, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8", errors="replace") as p:
        found, total = write_backend(p.stdout, OUT)
    if not total:
        print("백엔드 ERROR 로그가 없다. 전체 로그는 산출물 full-stack 의 stack-logs/ 에 있다.")
        return
    print(f"백엔드 ERROR {total}건, 종류 {len(found)}개 (전체는 산출물 full-stack 의 stack-logs/errors.log)")
    for block, count in found[:MAX_SHOWN]:
        print(f"\n── {count}번")
        print("\n".join(brief(block)))
    if len(found) > MAX_SHOWN:
        print(f"\n… 나머지 {len(found) - MAX_SHOWN}종류는 errors.log 에 있다.")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
