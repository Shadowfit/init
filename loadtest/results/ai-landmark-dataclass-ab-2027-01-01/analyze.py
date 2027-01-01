import json,statistics as st
runs=['d0-base','a1-base','b1-fix','b2-fix','a2-base','a3-base','b3-fix','b4-fix','a4-base']
D={r:json.load(open(f'raw/ab/{r}.json')) for r in runs}
def show(name,f,fmt):
    for i,l in enumerate(D['a1-base']['levels']):
        row=[]
        for arm in ('base','fix'):
            v=[f(D[r]['levels'][i]) for r in runs[1:] if r.endswith(arm)]
            row.append(f"{arm} "+'/'.join(fmt.format(x) for x in v)+f" med {fmt.format(st.median(v))}")
        print(l['sessions'],name,' | '.join(row),'| d0',fmt.format(f(D['d0-base']['levels'][i])))
show('ai_cpu',lambda l:l['cpu_cores']['shadowfit-ai'],'{:.3f}')
show('host',lambda l:l['host_busy_pct'],'{:.1f}')
for p in ('p50','p95','p99'): show('frames '+p,lambda l:l['frames_ms'][p],'{:.1f}')
bad=[]
for r in runs:
    for l in D[r]['levels']:
        ok=l['db_status'].get('COMPLETED',{})
        if l['errors'] or l['end_fail'] or l['not_closed'] or ok.get('sessions')!=l['sessions'] or ok.get('total_reps')!=l['reps_client']: bad.append((r,l['sessions']))
print('bad',bad,'reps',sorted({(l['sessions'],l['reps_client']) for d in D.values() for l in d['levels']}))
