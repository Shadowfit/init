"""운영에서 바뀐 것을 시간순 한 목록으로 모은다 (#1474, docs/46-change-history.md).

사람이 따로 적지 않는다 — 이미 기록이 남는 네 곳을 그때그때 읽는다.
  배포         GitHub 릴리스 prod-* (공개 저장소라 토큰 없이 읽는다)
  Terraform    CloudTrail 의 쓰기 이벤트 중 Terraform 이 부른 것 (90일 보관, 조회 무료)
  비밀값       CloudTrail 의 SSM PutParameter·DeleteParameter. **이름만** 읽는다
  관리자 설정  백엔드 로그 «관리자 설정 변경 #…» (14일 보관. 그 뒤는 관리자 웹 «변경 이력»)

알람을 보낼 때 alert_forwarder.py 가 부른다. 사람은 이렇게 본다:
    python infra/terraform/lambda/recent_changes.py --hours 72 --log-group /shadowfit-prod/containers
"""
from __future__ import annotations

import argparse
import json
import os
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor, wait
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))
RELEASES_URL = "https://api.github.com/repos/Shadowfit/init/releases?per_page=30"
SOURCES = ("배포", "Terraform", "비밀값", "관리자 설정")
# 한 번의 apply 는 이벤트가 수십 개다. 이 간격 안에 이어진 것은 한 줄로 묶는다.
APPLY_GAP = timedelta(minutes=10)
MAX_PAGES = 10
_ADMIN_LINE = re.compile(r"관리자 설정 변경 #(\d+): (.+)")


@dataclass(frozen=True)
class Change:
    at: datetime
    kind: str
    who: str
    what: str
    undo: str


def _aws(name: str):
    import boto3
    from botocore.config import Config
    # 알람이 늦어지지 않게 짧게 끊는다
    return boto3.client(name, config=Config(connect_timeout=2, read_timeout=4, retries={"max_attempts": 1}))


def deploys(since: datetime, fetch=None) -> list[Change]:
    if fetch is None:
        def fetch() -> list:
            req = urllib.request.Request(RELEASES_URL, headers={"User-Agent": "shadowfit-recent-changes", "Accept": "application/vnd.github+json"})
            with urllib.request.urlopen(req, timeout=4) as res:
                return json.load(res)
    out = []
    for r in fetch():
        at = datetime.fromisoformat((r.get("published_at") or "1970-01-01T00:00:00Z").replace("Z", "+00:00"))
        if at < since or not r["tag_name"].startswith("prod-"):
            continue
        images = [m[0] for m in re.findall(r"^- (backend|ai-server|admin-web): `(?!유지)([^`]+)`", r.get("body") or "", re.M)]
        out.append(Change(at, "배포", r.get("author", {}).get("login", "?"), f"{r['tag_name']} ({', '.join(images) or '설정만'}) {r.get('html_url', '')}".strip(),
                          "이전 릴리스의 이미지로 되돌리기"))
    return out


def _events(client, since: datetime, attribute: tuple[str, str]) -> list[dict]:
    token, out = None, []
    for _ in range(MAX_PAGES):
        kwargs = {"NextToken": token} if token else {}
        page = client.lookup_events(LookupAttributes=[{"AttributeKey": attribute[0], "AttributeValue": attribute[1]}],
                                    StartTime=since, MaxResults=50, **kwargs)
        out += page.get("Events", [])
        token = page.get("NextToken")
        if not token:
            return out
    raise RuntimeError("이벤트가 너무 많아 다 읽지 못했다")


def _ok(event: dict) -> tuple[datetime, dict] | None:
    detail = json.loads(event["CloudTrailEvent"])
    # 실패한 호출은 아무것도 바꾸지 않았다
    return None if detail.get("errorCode") else (event["EventTime"].astimezone(timezone.utc), detail)


def _who(events: list[dict]) -> str:
    return ", ".join(sorted({e.get("Username") or "?" for e in events}))


def terraform(since: datetime, client=None) -> list[Change]:
    client = client or _aws("cloudtrail")
    found = sorted(((x[0], x[1], e) for e in _events(client, since, ("ReadOnly", "false"))
                    if (x := _ok(e)) and "Terraform/" in x[1].get("userAgent", "")
                    # 상태 파일 잠금·저장은 plan 만 해도 생긴다
                    and x[1].get("eventSource") != "s3.amazonaws.com"), key=lambda t: t[0])
    groups: list[list] = []
    for item in found:
        if groups and item[0] - groups[-1][-1][0] <= APPLY_GAP:
            groups[-1].append(item)
        else:
            groups.append([item])
    out = []
    for g in groups:
        names = list(dict.fromkeys(d["eventName"] for _, d, _ in g))
        more = f" 외 {len(names) - 5}가지" if len(names) > 5 else ""
        out.append(Change(g[-1][0], "Terraform", _who([e for _, _, e in g]), f"{len(g)}번 변경: {', '.join(names[:5])}{more}",
                          "바꾼 커밋을 되돌리고 다시 apply"))
    return out


def secrets(since: datetime, client=None) -> list[Change]:
    client = client or _aws("cloudtrail")
    out = []
    for name, verb in (("PutParameter", "바꿈"), ("DeleteParameter", "지움")):
        for e in _events(client, since, ("EventName", name)):
            ok = _ok(e)
            if ok:
                # 요청 내용은 이름만 꺼낸다. 값은 CloudTrail 이 가려 두지만 읽지도 않는다.
                param = (ok[1].get("requestParameters") or {}).get("name", "?")
                out.append(Change(ok[0], "비밀값", _who([e]), f"{param} {verb}", "비밀값 문서(docs/25-secret-leak.md)대로 다시 넣고 재시작"))
    return out


def _log_text(line: str) -> str:
    """운영 로그는 한 줄 JSON 이다(logback-spring.xml). 글자 형식이면 그대로 쓴다."""
    try:
        return json.loads(line)["message"]
    except (ValueError, KeyError, TypeError):
        return line


def admin(since: datetime, client=None, log_group: str = "") -> list[Change]:
    client = client or _aws("logs")
    token, out = None, []
    for _ in range(MAX_PAGES):
        kwargs = {"nextToken": token} if token else {}
        page = client.filter_log_events(logGroupName=log_group, startTime=int(since.timestamp() * 1000),
                                        filterPattern='"관리자 설정 변경"', **kwargs)
        for e in page.get("events", []):
            m = _ADMIN_LINE.search(_log_text(e["message"]))
            if m:
                out.append(Change(datetime.fromtimestamp(e["timestamp"] / 1000, timezone.utc), "관리자 설정", "관리자 웹 «변경 이력»에서 확인",
                                  f"#{m[1]} {m[2].strip()}", "관리자 웹에서 이전 값으로"))
        token = page.get("nextToken")
        if not token:
            return out
    raise RuntimeError("로그가 너무 많아 다 읽지 못했다")


def collect(since: datetime, log_group: str, timeout: float = 9.0, readers=None) -> tuple[list[Change], list[str]]:
    """(최근 것부터, 확인 못 한 곳). 한 곳이 실패해도 나머지는 낸다 — «없다» 와 «못 봤다» 를 섞지 않는다."""
    readers = readers or {"배포": deploys, "Terraform": terraform, "비밀값": secrets, "관리자 설정": lambda s: admin(s, log_group=log_group)}
    pool = ThreadPoolExecutor(len(readers))
    futures = {kind: pool.submit(read, since) for kind, read in readers.items()}
    wait(futures.values(), timeout=timeout)
    changes, missed = [], []
    for kind, f in futures.items():
        if f.done() and not f.exception():
            changes += f.result()
        else:
            missed.append(kind)
    pool.shutdown(wait=False, cancel_futures=True)
    return sorted(changes, key=lambda c: c.at, reverse=True), missed


def lines(changes: list[Change], missed: list[str], limit: int = 6, undo: bool = False) -> list[str]:
    out = [f"- {c.at.astimezone(KST):%m-%d %H:%M} [{c.kind}] {c.what} · {c.who}" + (f" · 되돌리기: {c.undo}" if undo else "") for c in changes[:limit]]
    if len(changes) > limit:
        out.append(f"- 그 밖에 {len(changes) - limit}건")
    if missed:
        out.append(f"- 확인 못 함: {', '.join(missed)}")
    return out or ["- 없음"]


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--hours", type=int, default=24)
    p.add_argument("--log-group", default=os.environ.get("LOG_GROUP", "/shadowfit-prod/containers"))
    args = p.parse_args()
    changes, missed = collect(datetime.now(timezone.utc) - timedelta(hours=args.hours), args.log_group, timeout=60)
    print("\n".join(lines(changes, missed, limit=200, undo=True)))


if __name__ == "__main__":
    main()
