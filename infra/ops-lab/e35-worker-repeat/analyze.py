# 126세션 측정을 작업(러너)마다 모은다.   python analyze.py <capacity.txt>
import json,re,statistics as s
R=[];cur=None
for l in open(__import__('sys').argv[1],encoding='utf-8'):
    if l.startswith('##'): cur=l.split()[1]
    if m:=re.match(r'CAP (\d) (\[.*\]) peak=(\d+)',l): x=json.loads(m[2])[0]; R.append((cur,int(m[1]),x,int(m[3])/2**20))
for w in (1,2,3):
    v=[r for r in R if r[1]==w]; js=sorted({r[0] for r in v})
    p=[round(s.median(r[2]['latency_ms']['p95'] for r in v if r[0]==j)) for j in js]; p5=[round(s.median(r[2]['latency_ms']['p50'] for r in v if r[0]==j),1) for j in js]
    c=[round(s.median(r[2]['cpu_cores']['shadowfit-ai'] for r in v if r[0]==j),2) for j in js]; pk=[round(max(r[3] for r in v if r[0]==j)) for j in js]
    wall=[max(r[2]['wall_sec'] for r in v if r[0]==j) for j in js]
    print(w,len(v),'p50',s.median(p5),p5,'p95',s.median(p),p,'cpu',s.median(c),c,'peak',s.median(pk),pk,'wall',wall,'err',sum(r[2]['errors'] for r in v),'skip',[sum(r[2]['skipped'].values()) for r in v if r[2]['skipped']])
