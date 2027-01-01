import json,glob,statistics as st,collections,re
rows=[]
for d in sorted(glob.glob("raw/*/"), key=lambda x:int(re.findall(r'r(\d+)-',x)[0]) if re.search(r'r\d+-',x) else 0):
    n=d.split('/')[-2] if d.endswith('/') else d.split('\\')[-2]
    n=re.split(r'[\\/]',d.rstrip('\\/'))[-1]
    def cg(f):
        o={}
        for l in open(d+f):
            p=l.split()
            if p[0]=='host': v=list(map(int,p[2:])); o['hostbusy']=(sum(v[:8])-v[3]-v[4])/100
            else: o[p[0]]=float(p[1])
        return o
    a,b=cg('before'),cg('after'); w=b['time']-a['time']
    cores={k[10:]:(b[k]-a[k])/1e6/w for k in a if k.startswith('shadowfit')}
    L=[]
    for f in glob.glob(d+'l*.log'):
        for l in open(f,encoding='utf-8',errors='replace'):
            if l.startswith('{"sessions": ') and '"requests_ok"' in l: L.append(json.loads(l))
    ok=sum(x['requests_ok'] for x in L); err=sum(x['errors'] for x in L); reps=sum(x['reps_completed'] for x in L)
    sk=collections.Counter()
    for x in L: sk.update(x['skipped'])
    rows.append((n,cores['ai'],cores['backend'],(b['hostbusy']-a['hostbusy'])/w,ok,err,reps,st.median(x['latency_ms']['p50'] for x in L),max(x['latency_ms']['p95'] for x in L),dict(sk)))
    print(f"{n:8} ai={cores['ai']:.3f} be={cores['backend']:.3f} host={rows[-1][3]:.2f} ok={ok} err={err} reps={reps} p50={rows[-1][7]:.1f} p95={rows[-1][8]:.0f} skip={dict(sk)}")
g=collections.defaultdict(list)
for r in rows:
    if not r[0].startswith('warm'): g[r[0][-1]].append(r)
for k,v in sorted(g.items()):
    ai=[r[1] for r in v]; print(k, f"ai mean={st.mean(ai):.3f} range={min(ai):.3f}-{max(ai):.3f} p50={st.mean(r[7] for r in v):.1f} p95={st.mean(r[8] for r in v):.0f}")
