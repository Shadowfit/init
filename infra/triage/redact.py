"""LLM 에 보내기 전에 비밀값·개인정보의 «모양» 을 지운다 (#1682).

모양이 있는 것만 잡는다. 이름·닉네임 같은 보통 글자는 못 잡는다.
"""
import re

_RULES = [
    (re.compile(r"https://(?:ptb\.|canary\.)?(?:discord(?:app)?\.com/api/webhooks|hooks\.slack\.com/services)/\S+"), "<웹훅>"),
    (re.compile(r"eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*"), "<토큰>"),
    (re.compile(r"ExponentPushToken\[[^\]]*\]"), "<푸시토큰>"),
    (re.compile(r"(?i)\b(bearer|basic)\s+[\w.~+/=-]{8,}"), r"\1 <토큰>"),
    (re.compile(r"AIza[\w-]{30,}|AKIA[0-9A-Z]{16}"), "<키>"),
    # key=value, "key": "value", KEY: value. 이름 뒤에 붙은 말(TOKEN_SECRET 등)까지 이름으로 본다.
    (re.compile(r"""(?i)((?:password|passwd|pwd|secret|token|api[_-]?key|authorization|cookie)[\w-]*["']?\s*[=:]\s*["']?)(?!<)[^\s"',;&]+"""),
     r"\1<가림>"),
    (re.compile(r"(://)[^/\s:@]+:[^/\s@]+@"), r"\1<계정>@"),
    (re.compile(r"(Duplicate entry )'.*?'( for key)"), r"\1'<값>'\2"),
    (re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), "<이메일>"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "<IP>"),
    # IPv6: 16진 묶음 4개 이상이거나 :: 가 있는 것. 시각(12:34:56)은 묶음이 3개라 남는다.
    (re.compile(r"\b(?:[0-9a-fA-F]{1,4}:){4,7}[0-9a-fA-F]{1,4}\b|\b(?:[0-9a-fA-F]{1,4}:){1,6}:(?:[0-9a-fA-F]{1,4})?"), "<IP>"),
]


def redact(text: str) -> str:
    for pattern, replacement in _RULES:
        text = pattern.sub(replacement, text)
    return text
