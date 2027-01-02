"""x86 과 ARM, MediaPipe 두 판의 결과를 맞대 본다.   compare.py <산출물 폴더>"""
import json, sys
from itertools import combinations
from pathlib import Path
L = {p.stem[3:]: json.loads(p.read_text()) for p in Path(sys.argv[1]).rglob("lm-*.json")}; R = {p.stem[4:]: p.read_text() for p in Path(sys.argv[1]).rglob("rep-*.json")}
for a, b in combinations(sorted(L), 2):
    x, y = L[a], L[b]; both = [(p, q) for p, q in zip(x, y) if p and q]; d = sorted(max(abs(i[0] - j[0]), abs(i[1] - j[1])) for p, q in both for i, j in zip(p, q))
    seen = sorted(max(abs(i[0] - j[0]), abs(i[1] - j[1])) for p, q in both for i, j in zip(p, q) if min(i[2], j[2]) >= .5 and all(0 <= v <= 1 for v in i[:2] + j[:2]))
    print(f"보이는 관절만(visibility 0.5 이상, 화면 안) {a} ↔ {b}: {len(seen)}개, 중간 {seen[len(seen)//2]:.4f} p95 {seen[int(len(seen)*.95)]:.4f} 최대 {seen[-1]:.4f}")
    print(f"관절 {a} ↔ {b}: 둘 다 찾은 장 {len(both)}/{len(x)}, 한쪽만 {sum(bool(p) != bool(q) for p, q in zip(x, y))}, 좌표 차이 중간 {d[len(d)//2]:.5f} p99 {d[int(len(d)*.99)]:.5f} 최대 {d[-1]:.5f} (화면 폭·높이 = 1)")
strip = lambda t: json.dumps({k: v for k, v in json.loads(t).items() if k not in ("commit", "generated_at", "date")}, sort_keys=True)
for a, b in combinations(sorted(R), 2): print(f"횟수 보고서 {a} ↔ {b}: {'같음' if strip(R[a]) == strip(R[b]) else '다름'}")
print("보고서 항목:", list(json.loads(next(iter(R.values()))))[:12] if R else "없음")
