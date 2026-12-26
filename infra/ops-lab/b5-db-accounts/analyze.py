"""B5 요약: analyze.py <flow·tests 폴더가 함께 든 결과 폴더>"""
import re, sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

root = Path(sys.argv[1])
rd = lambda f: f.read_text(encoding="utf-8", errors="replace").strip() if f.exists() else ""
verbs = defaultdict(set)
for d in sorted(p.parent for p in root.glob("flow-*/DONE")):
    n = lambda f: len([x for x in rd(d / f).split(",") if x and x != "NULL"])
    rule = dict(re.findall(r'rule="(\w+)"\} (\S+)', rd(d / "rules.txt")))
    log = rd(d / "backend.log")
    print(f"{d.name:12} 흐름 {rd(d / 'flow.txt').splitlines()[-1]}  파티션 {n('parts-before.txt')}→{n('parts-after.txt')}개  감시 «지났는데 남은 파티션» {rule.get('pose_partition_expired')}  거절 로그 {len(re.findall('denied', log, re.I))}")
    for s in rd(d / "statements.txt").splitlines():
        s = re.sub(r"/\*.*?\*/", " ", s).strip()
        v = s.split()[0].upper() if s else ""
        if v in ("SELECT", "INSERT", "UPDATE", "DELETE", "REPLACE", "ALTER", "CREATE", "DROP", "TRUNCATE", "CALL", "LOCK", "ANALYZE", "OPTIMIZE"):
            for t in re.findall(r"(?:from|join|into|update|table)\s+`?([a-z_]+)`?", s, re.I) or ["(표 없음)"]:
                verbs[d.name.split("-")[1], v].add(t.lower())
print("# 앱 계정이 실제로 보낸 문장 × 표")
for (a, v), t in sorted(verbs.items()):
    print(f"{a:5} {v:8} {len(t)}개" + (": " + ", ".join(sorted(t)) if v not in ("SELECT",) else ""))
print("# 시험")
for d in sorted(p.parent for p in root.glob("tests-*/DONE")):
    c, bad = Counter(), []
    for f in (d / "xml").glob("*.xml"):
        s = ET.parse(f).getroot()
        for k in ("tests", "failures", "errors", "skipped"):
            c[k] += int(s.get(k))
        bad += [f"{t.get('classname').split('.')[-1]}.{t.get('name')}: {((t.find('failure') if t.find('failure') is not None else t.find('error')).get('message') or '')[:160]}" for t in s.iter("testcase") if t.find("failure") is not None or t.find("error") is not None]
    print(f"{d.name:20} 전체 {c['tests']} 실패 {c['failures'] + c['errors']} 건너뜀 {c['skipped']}  종료 코드·시간 {rd(d / 'rc.txt')}")
    [print("     ", b) for b in bad[:12]]
