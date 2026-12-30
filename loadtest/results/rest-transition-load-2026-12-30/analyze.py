import json,re,collections,statistics as st
runs=['d0-grpc','a1-grpc','b1-rest','b2-rest','a2-grpc','a3-grpc','b3-rest']
D={r:json.load(open(f'raw/ab/{r}.json')) for r in runs}
def show(name,f,fmt='{:.1f}'):
    print('##',name)
    for i,n in enumerate([l['sessions'] for l in D['a1-grpc']['levels']]):
        row=[]
        for arm in('grpc','rest'):
            v=[f(D[r]['levels'][i]) for r in runs[1:] if r.endswith(arm)]
            row.append(f"{arm} "+'/'.join(fmt.format(x) for x in v)+f" med {fmt.format(st.median(v))}")
        row.append('d0 '+fmt.format(f(D['d0-grpc']['levels'][i])))
        print(n,' | '.join(row))
for k in('frames_ms','start_ms','ready_ms','end_ms'):
    for p in('p50','p95','p99'): show(k+' '+p,lambda l:l[k][p])
for c in('shadowfit-ai','shadowfit-backend','shadowfit-mysql','shadowfit-ai-nginx'):
    show('cpu '+c,lambda l:l['cpu_cores'][c],'{:.3f}')
    show('mem '+c,lambda l:l['mem_mib'][c],'{:.0f}')
show('cpu total',lambda l:sum(l['cpu_cores'].values()),'{:.3f}')
show('host',lambda l:l['host_busy_pct'])
show('drain',lambda l:l['drain_sec'])
show('reps',lambda l:l['reps_client'],'{}')
print('## integrity')
for r in runs:
    for l in D[r]['levels']:
        ok=l['db_status'].get('COMPLETED',{})
        bad=(l['opened']!=l['sessions'] or l['errors'] or l['end_fail'] or l['not_closed'] or l['skipped'] or ok.get('sessions')!=l['sessions'] or ok.get('total_reps')!=l['reps_client'] or any(v!=['false',0] for v in l['oom_restarts'].values()))
        if bad: print(r,l['sessions'],l['errors'],l['end_fail'],l['not_closed'],l['skipped'],l['db_status'],l['reps_client'],l['oom_restarts'])
    print(r,'checked',len(D[r]['levels']))
print('## call latency means (ms) per level, cumulative counters diffed')
for r in runs:
    prev={}
    out=[]
    for l in D[r]['levels']:
        cur={}
        for s in l['metrics']['backend']:
            m=re.match(r'shadowfit_ai_call_latency_seconds_(count|sum)\{outcome="(\w+)",rpc="(\w+)"\} (\S+)',s)
            if m: cur[(m[3],m[2],m[1])]=float(m[4])
        o=[]
        for rpc in('start','stop'):
            c=cur.get((rpc,'ok','count'),0)-prev.get((rpc,'ok','count'),0); s=cur.get((rpc,'ok','sum'),0)-prev.get((rpc,'ok','sum'),0)
            o.append(f'{rpc} {1000*s/c:.1f} ({c:.0f})' if c else rpc+' -')
        bad=[k for k in cur if k[1]!='ok' and cur[k]]
        out.append(f"{l['sessions']}: {', '.join(o)} {bad or ''}"); prev=cur
    print(r,' ; '.join(out))
print('## ai callback outcomes / backend extra')
for r in runs:
    tot=collections.Counter()
    l=D[r]['levels'][-1]
    for s in l['metrics']['ai']:
        m=re.match(r'\d+ shadowfit_ai_spring_callback_total\{outcome="(\w+)",rpc="(\w+)"\} (\S+)',s)
        if m: tot[(m[2],m[1])]+=float(m[3])
    print(r,dict(tot))
    print('  ',[s for s in l['metrics']['backend'] if re.search(r'http_server|caller_runs|outbox_failed|rejected',s)])
    print('  ai',[s for s in l['metrics']['ai'] if re.search(r'late_pending |spool_files|sessions_reaped_total',s) and not s.endswith(' 0.0')])
