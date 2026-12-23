"""raw/r*.net.txt → 팔별 요약. 단절 구간은 CUT_ON/OFF 의 docker 시각을 START 줄 시각에 맞춰 잡는다."""
import glob, re, sys, datetime as d
def ts(s): return d.datetime.fromisoformat(re.sub(r'(\.\d{6})\d*', r'\1', s).replace('Z', '+00:00')).timestamp()
print("판\t팔\t단절시작\t연결쥔채_매달림(최장s)\t5초이상_매달림수\t전체최장s\t실패수\t미완료수\t복구후_첫연속성공(s)")
for f in sorted(glob.glob('raw/r*.net.txt')):
    ev = open(f.replace('net', 'events'), encoding='utf-8').read(); on, off = [ts(x) for x in re.findall(r'CUT_O\w+\s+(\S+)', ev)]
    L = [l.rstrip('\n').split(' ', 1) for l in open(f, encoding='utf-8')]
    t0 = next(ts(t) for t, m in L if m == 'START'); on -= t0; off -= t0
    arms = {}
    for _, m in L:
        p = m.split('\t')
        if p[0] == 'REQ': arms.setdefault(p[1], []).append((float(p[3]), float(p[4]), float(p[5]), p[6]))
        if p[0] == 'PENDING': arms.setdefault(p[1], []).append((float(p[3]), None, float(p[4]), 'PENDING'))
    for a, q in arms.items():
        held = [e - g for s, g, e, r in q if g is not None and g >= 0 and e > on]
        # 끝나기 1초 안에 보낸 요청은 그냥 진행 중이던 것이라 뺀다
        late = max(e for *_, e, _ in q) - 1
        pend = [e - s for s, g, e, r in q if r == 'PENDING' and s < late]
        bad = [s for s, g, e, r in q if r != 'OK' and s < late]
        rec = min((e for s, g, e, r in q if r == 'OK' and s > max(bad, default=0) and e > off), default=None)
        print(f"{f[5:7]}\t{a}\t{on:.1f}\t{max(held, default=0):.1f}\t{sum(h > 5 for h in held)}\t{max(e-s for s,g,e,r in q):.1f}\t{len(bad)-len(pend)}\t{len(pend)}\t{'' if rec is None else f'{rec-off:.1f}'}")
