#!/usr/bin/env python3
"""기한이 지나면 서비스가 멈추는 것을 60·14·3일 전에 알린다 (#1473).

    python .github/scripts/expiry_check.py --out report.md --comment comment.md [--previous 이전본문.md] [--domain example.com]

- 목록은 docs/33-expiry-list.md 의 표 하나다. 날짜를 못 읽으면 정상으로 넘기지 않고 «확인 못 함» 으로 적는다.
- 인증서는 표의 만료일이 «자동» 이고, --domain 이 있을 때 실제로 접속해 읽는다. 서버가 꺼져 있으면 --domain 을 주지 않는다.
- 매일 돌지만 단계(60→14→3→지남)가 새로 올라간 날에만 comment 파일을 채운다. 이슈 본문 수정은 메일이 안 가기 때문이다.
  지난 단계는 본문 끝의 주석에 남겨 두고 --previous 로 다시 읽는다. 예약 실행이 하루 빠져도 다음 날 알린다.
종료 코드: 0 알릴 것 없음 · 10 있음. 표준 라이브러리만 쓴다. 시험: python .github/scripts/test_expiry_check.py
"""
import argparse
import re
import socket
import ssl
import sys
from datetime import date, datetime, timezone
from pathlib import Path

LIST = Path(__file__).resolve().parents[2] / "docs/33-expiry-list.md"
HEADER = ["이름", "만료일", "쓰는 곳", "맡은 사람", "바꾸는 방법", "지나면 생기는 일"]
STAGES = (60, 14, 3)   # 이슈 #1473 에 적힌 값
# ⚠️ Claude 선택(사용자 미확정, 2026-12-30): 인증서는 60일을 뺀다. Caddy 가 만료 30일쯤 전에 스스로 갱신해, 60일로 보면 늘 울린다.
AUTO_STAGES = (14, 3)
NO_DATE = ("없음", "아직 없음")   # 기한이 없는 것 · 아직 쓰지 않는 것
CERT_HOSTS = ("api", "ai", "admin")
MARK = re.compile(r"<!-- 단계: (.*?) -->")


def read_list(text):
    rows, inside = [], False
    for line in text.splitlines():
        if not line.startswith("|"):
            inside = False
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells == HEADER:
            inside = True
        elif inside and not set(line) <= set("|:- "):
            rows.append(dict(zip(HEADER, cells)))
    if not rows:
        raise SystemExit(f"{LIST.name} 에서 표를 못 읽었다 — 머리글이 {HEADER} 인지 볼 것")
    return rows


def cert_expiry(host):
    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    with socket.create_connection((host, 443), timeout=10) as s:
        with context.wrap_socket(s, server_hostname=host) as t:
            end = ssl.cert_time_to_seconds(t.getpeercert()["notAfter"])
    return datetime.fromtimestamp(end, timezone.utc).date()


def stage_of(days, stages=STAGES):
    """남은 날수가 들어가는 가장 급한 단계. 0 = 지남, None = 아직 멀었다."""
    if days < 0:
        return 0
    return min((s for s in stages if days <= s), default=None)


def check(rows, today, domain="", read_cert=cert_expiry):
    """(알릴 것 [(이름, 만료일, 남은 날, 단계, 행)], 확인 못 한 것 [(이름, 이유)])"""
    due, unknown = [], []

    def add(name, end, row, stages=STAGES):
        days = (end - today).days
        stage = stage_of(days, stages)
        if stage is not None:
            due.append((name, end, days, stage, row))

    for row in rows:
        name, value = row["이름"], row.get("만료일", "")
        if value in NO_DATE:
            continue
        if value == "자동":
            for host in (f"{h}.{domain}" for h in CERT_HOSTS) if domain else ():
                try:
                    add(f"{name} {host.split('.')[0]}", read_cert(host), row, AUTO_STAGES)
                except (OSError, ValueError, KeyError) as e:   # 이미 만료된 인증서도 여기로 온다(검증 실패)
                    unknown.append((f"{name} {host.split('.')[0]}", f"인증서를 읽지 못했다({type(e).__name__})"))
            continue
        try:
            add(name, date.fromisoformat(value), row)
        except ValueError:
            unknown.append((name, "만료일을 아직 모른다" if value in ("", "모름") else f"날짜로 읽을 수 없다: {value}"))
    return sorted(due, key=lambda d: d[2]), unknown


def left(days):
    return f"{days}일 남음" if days >= 0 else f"{-days}일 지남"


def previous_stages(body):
    m = MARK.search(body)
    return dict(p.rsplit("=", 1) for p in m.group(1).split("; ") if "=" in p) if m else {}


def render(due, unknown):
    lines = []
    if due:
        lines += ["## 곧 만료되거나 지난 것", "", "| 이름 | 만료일 | 맡은 사람 | 바꾸는 방법 | 지나면 생기는 일 |", "|---|---|---|---|---|"]
        # 표의 링크는 docs/ 기준 상대 경로라 이슈에서는 글자만 남긴다.
        plain = lambda t: re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", t)
        lines += [f"| {n} | {e} ({left(d)}) | {r['맡은 사람']} | {plain(r['바꾸는 방법'])} | {plain(r['지나면 생기는 일'])} |" for n, e, d, _, r in due] + [""]
    if unknown:
        lines += ["## 확인 못 함", "", "정상이라는 뜻이 아니다. 날짜를 확인해 표에 적는다.", ""] + [f"- {n}: {why}" for n, why in unknown] + [""]
    lines.append("목록: `docs/33-expiry-list.md`. 바꾼 뒤 표의 날짜를 고치면 다음 날 이 이슈에서 빠진다.")
    state = [f"{n}={s}" for n, _, _, s, _ in due] + [f"{n}=?" for n, _ in unknown]
    return "\n".join(lines) + f"\n\n<!-- 단계: {'; '.join(state)} -->\n"


def news(due, unknown, before):
    """어제보다 급해졌거나 새로 확인하지 못하게 된 것만."""
    lines = [f"- {n}: {e} ({left(d)})" for n, e, d, s, _ in due
             if not before.get(n, "?").isdigit() or s < int(before[n])]
    return lines + [f"- {n}: {why}" for n, why in unknown if n not in before]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--comment", required=True)
    ap.add_argument("--previous")
    ap.add_argument("--domain", default="")
    ap.add_argument("--list", type=Path, default=LIST)
    ap.add_argument("--today", type=date.fromisoformat, default=date.today())
    a = ap.parse_args()
    due, unknown = check(read_list(a.list.read_text(encoding="utf-8")), a.today, a.domain)
    before = previous_stages(Path(a.previous).read_text(encoding="utf-8")) if a.previous else {}
    Path(a.out).write_text(render(due, unknown), encoding="utf-8")
    lines = news(due, unknown, before)
    Path(a.comment).write_text("새로 알릴 것\n\n" + "\n".join(lines) + "\n" if lines else "", encoding="utf-8")
    print(f"알릴 것 {len(due)} · 확인 못 함 {len(unknown)} · 새로 바뀐 것 {len(lines)}")
    return 10 if due or unknown else 0


if __name__ == "__main__":
    sys.exit(main())
