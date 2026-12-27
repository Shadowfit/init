"""문서의 외부 링크 중 없어진 것을 찾는다(자동화 후보 §6-15). 월간 점검(upkeep_report.py)이 부른다.

PR 은 막지 않는다 — 남의 사이트 상태다.
⚠️ Claude 선택(사용자 미확정, 2026-12-27): 후보 문서의 «주간» 대신 월간 — 점검 이슈 하나에 모은다. **없어진 것이 확실한 것만** 낸다: 404·410, 이름을 찾을 수 없는 주소.
403·429·5xx·시간 초과는 로봇을 막거나 잠시 느린 것이 많아 세기만 한다. 두 번 물어 둘 다 같을 때만 없어진 것으로 본다.
"""
from __future__ import annotations

import re
import socket
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

from docs_link_check import links_in

# 예시 주소와 우리 서비스(서버를 꺼 두는 동안 모두 실패한다)는 묻지 않는다.
SKIP_HOST = re.compile(r"(^|\.)(localhost|example\.(com|org|net)|sslip\.io|invalid|test)$|^(127|10|192\.168)\.|:\d+$")


def collect(root: Path):
    """{주소: [문서:줄]}"""
    out = {}
    for md in sorted((root / "docs").rglob("*.md")):
        for no, target in links_in(md.read_text(encoding="utf-8", errors="replace")):
            url = target.split("#")[0]
            if not url.lower().startswith(("http://", "https://")) or re.search(r"[<>{}$]", url):
                continue
            if SKIP_HOST.search(urlsplit(url).netloc.lower()):
                continue
            out.setdefault(url, []).append(f"{md.relative_to(root).as_posix()}:{no}")
    return out


def ask(url: str) -> str:
    """ok · gone:<이유> · unsure"""
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; docs-link-check/1.0)"})
    try:
        with urllib.request.urlopen(req, timeout=15):
            return "ok"
    except urllib.error.HTTPError as e:
        return f"gone:{e.code}" if e.code in (404, 410) else "unsure"
    except urllib.error.URLError as e:
        return "gone:주소 없음" if isinstance(e.reason, socket.gaierror) else "unsure"
    except Exception:   # 잘못된 응답·인코딩 — 없어졌다고 말할 근거가 아니다
        return "unsure"


def check(root: Path, ask=ask, sleep=time.sleep):
    """([(주소, 이유, [문서:줄])], 확인하지 못한 수, 전체 수)"""
    urls = collect(root)
    with ThreadPoolExecutor(8) as pool:
        first = dict(zip(urls, pool.map(ask, urls)))
        suspects = [u for u, r in first.items() if r.startswith("gone")]
        if suspects:
            sleep(10)
        second = dict(zip(suspects, pool.map(ask, suspects)))
    gone = [(u, second[u].split(":", 1)[1], urls[u]) for u in suspects if second[u] == first[u]]
    unsure = sum(r == "unsure" for r in first.values()) + sum(second[u] != first[u] and second[u] != "ok" for u in suspects)
    return gone, unsure, len(urls)
