# phases.py <대상 out> <부하기 out> — 돌아온 뒤 20초 구간별: 보낸 요청/초, 성공 응답/초(받은 시각), 실패율 + CPU·풀대기, 새로 연 사람 중 10초 안에 다 본 비율
import collections,sys
from pathlib import Path
T,L=Path(sys.argv[1]),Path(sys.argv[2])
for a in ['manual','fixed','jitter','burst']:
  for k in '1234':
    d=T/f'{a}-{k}'
    if not (d/'events.tsv').exists(): print(a,k,'없음'); continue
    e={n:float(x) for x,n in (y.split('\t') for y in (d/'events.tsv').read_text().splitlines())}; up=e['healthy']
    sent=collections.Counter(); ok=collections.Counter(); bad=collections.Counter(); first={}; okset=collections.defaultdict(set); last={}
    for y in open(L/f'{a}-{k}'/'requests.tsv'):
      p=y.rstrip('\n').split('\t'); s=float(p[0])-up; dur=float(p[5]); n=p[1]
      first.setdefault(n,s); b=int(s//20); sent[b]+=1
      if p[4] in('0',) or p[4]>='500': bad[b]+=1
      else: ok[int((s+dur)//20)]+=1; okset[n].add(p[3]); last[n]=max(last.get(n,-1e9),s+dur)
    E=int((e['end']-up)//20)
    print(f'{a}-{k} 보냄/초',[sent[b]//20 for b in range(E)],'성공/초',[ok[b]//20 for b in range(E)],'실패%',[100*bad[b]//max(1,sent[b]) for b in range(E)])
    after=[n for n,s in first.items() if 0<=s<e['end']-up-15]
    q=[n for n in after if len(okset[n])==5 and last[n]-first[n]<=10]
    dn=[n for n,s in first.items() if s<0 and s>=e['killed']-up]; got=sum(len(okset[n])==5 for n in dn)
    print(f'     돌아온 뒤 연 {len(after)}명 중 10초 안에 다 본 {len(q)}명({100*len(q)//len(after)}%), 끊긴 동안 연 {len(dn)}명 중 끝까지 못 본 {len(dn)-got}명, 관찰 {e["end"]-up:.0f}초')
