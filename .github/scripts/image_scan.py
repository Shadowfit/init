#!/usr/bin/env python3
"""새로 만든 이미지에 고칠 수 있는 CRITICAL 취약점이 있으면 실패시켜 배포를 막는다 (자동화 후보 §3-6). cd-*.yml 이 부른다.

    image_scan.py <서비스 이름> <이미지>

왜 실패시키면 배포가 막히나: deploy.yml 은 CD 가 «성공» 했을 때만 이어진다. 실패하면 배포하지 않고 Discord 로 알린다.
- 막는 것: 고친 판이 나온 CRITICAL. HIGH 는 요약에 개수와 표만 남긴다. 고친 판이 없는 것은 할 일이 없으므로 아예 안 본다.
- PR 에서는 막지 않고 경고한다. 그 PR 과 상관없는 새 취약점으로 병합까지 멈추지 않게 하려는 것이고, main 의 CD 가 다시 본다.
- 넘어갈 것은 .trivyignore.yaml 에 이유와 기한을 적는다. 급하면 deploy.yml 을 손으로 돌려 sha 태그를 준다 — 이미지는 이미 올라가 있다.
- Trivy 가 아예 못 돌았으면(DB 내려받기 실패 등) 한 번 더 하고, 그래도 안 되면 **경고만 하고 통과**한다. 밖의 서비스가 멈췄다고 우리 배포까지
  멈추지 않게. 놓친 것은 매주 도는 image-scan-weekly.yml 이 본다.
⚠️ Claude 선택(사용자 미확정, 2026-12-27): CRITICAL 만 막기 · 검사 불능이면 통과 · 무시 기한 최대 90일.

시험: python .github/scripts/test_image_scan.py
"""
import datetime
import json
import os
import subprocess
import sys
import time
from pathlib import Path

# 액션 대신 공식 이미지를 다이제스트로 고정한다 — 태그가 바뀌어도 같은 것이 돈다. image-scan-weekly.yml 의 것과 함께 올린다.
TRIVY = "aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36"
IGNORE = Path(__file__).resolve().parents[2] / ".trivyignore.yaml"
MAX_IGNORE_DAYS = 90


def ignore_problems(doc, today):
    """무시 목록에서 이유나 기한이 빠졌거나 기한이 너무 먼 항목."""
    out = []
    for e in (doc or {}).get("vulnerabilities") or []:
        name, until = e.get("id") or "(id 없음)", e.get("expired_at")
        if not e.get("id"):
            out.append(f"{name}: id 가 없다")
        if not str(e.get("statement") or "").strip():
            out.append(f"{name}: statement(이유)가 없다")
        if not isinstance(until, datetime.date):
            out.append(f"{name}: expired_at(YYYY-MM-DD)이 없다")
        elif (until - today).days > MAX_IGNORE_DAYS:
            out.append(f"{name}: expired_at 이 {MAX_IGNORE_DAYS}일보다 멀다")
    return out


def findings(report):
    """[(심각도, 취약점, 패키지, 지금 버전, 고친 버전)] — 같은 것은 한 번만, CRITICAL 부터."""
    rows = {(v["Severity"], v["VulnerabilityID"], v["PkgName"], v.get("InstalledVersion", ""), v.get("FixedVersion", ""))
            for r in report.get("Results") or [] for v in r.get("Vulnerabilities") or []}
    return sorted(rows)


def summary(service, rows, blocked):
    critical = sum(r[0] == "CRITICAL" for r in rows)
    lines = [f"## 취약점 검사 — {service}", "", f"CRITICAL {critical} · HIGH {len(rows) - critical} (고친 판이 있는 것만)"]
    if blocked:
        lines += ["", "**CRITICAL 이 있어 배포를 막았다.** 고친 판으로 올리거나, 해당 없으면 `.trivyignore.yaml` 에 이유와 기한을 적는다."]
    if rows:
        lines += ["", "| 심각도 | 취약점 | 패키지 | 지금 | 고친 판 |", "|---|---|---|---|---|"]
        lines += ["| " + " | ".join(r) + " |" for r in rows]
    return "\n".join(lines) + "\n"


def trivy(image):
    cache = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "trivy-cache"
    cache.mkdir(parents=True, exist_ok=True)
    out = subprocess.run(
        ["docker", "run", "--rm", "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", f"{cache}:/root/.cache",
         "-v", f"{IGNORE}:/ignore.yaml:ro", TRIVY, "image", "--scanners", "vuln", "--severity", "CRITICAL,HIGH", "--ignore-unfixed",
         "--ignorefile", "/ignore.yaml", "--no-progress", "--format", "json", image],
        check=True, stdout=subprocess.PIPE, encoding="utf-8").stdout
    return json.loads(out)


def main(service, image, scan=trivy, sleep=time.sleep):
    import yaml  # 러너(ubuntu-latest)에 기본으로 있다
    bad = ignore_problems(yaml.safe_load(IGNORE.read_text(encoding="utf-8")), datetime.date.today())
    if bad:
        print("::error title=.trivyignore.yaml::" + " / ".join(bad))
        return 1
    report = None
    for attempt in (1, 2):
        try:
            report = scan(image)
            break
        except (subprocess.CalledProcessError, ValueError) as e:
            print(f"검사 {attempt}번째 실패: {e}")
            if attempt == 1:
                sleep(30)
    if report is None:
        print(f"::warning title=취약점 검사 못 함 ({service})::Trivy 가 두 번 다 실패했다 — 검사하지 않고 넘어간다. 매주 검사가 다시 본다")
        return 0
    rows = findings(report)
    critical = [r for r in rows if r[0] == "CRITICAL"]
    block = bool(critical) and os.environ.get("GITHUB_EVENT_NAME") != "pull_request"
    text = summary(service, rows, block)
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(text)
    if critical:
        what = ", ".join(sorted({f"{r[1]}({r[2]})" for r in critical})[:5])
        print(f"::{'error' if block else 'warning'} title=CRITICAL 취약점 ({service})::{len(critical)}건 — {what}. "
              + ("배포를 막았다" if block else "main 에서는 배포가 막힌다"))
    return int(block)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
