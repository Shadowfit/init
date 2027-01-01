# usage: python table.py  (raw/ 아래 판 폴더를 읽어 표를 만든다. d0 는 버림, hold 는 10분 유지)
import glob,json,os,re,statistics as st
R='raw' if os.path.isdir('raw') else 'res'
D={}
for r in ['r1','r2','r3','r4','r5','r6']:
    for d in glob.glob(f'{R}/{r}/{r}-*'):
        n=int(d.rsplit('-',1)[1]); rows=[]
        for f in glob.glob(d+'/l*.log'):
            rows+=[json.loads(l) for l in open(f,encoding='utf-8') if l.startswith('{') and 'requests_ok' in l]
        assert len(rows)==6,(d,len(rows))
        x=D.setdefault(n,{'p50':[],'p95':[],'p99':[],'err':0,'skip':0,'cpu':[]})
        x['p50'].append(st.median(w['latency_ms']['p50'] for w in rows))
        x['p95'].append(st.median(w['latency_ms']['p95'] for w in rows))
        x['p99'].append(max(w['latency_ms']['p99'] for w in rows))
        x['err']+=sum(w['errors'] for w in rows); x['skip']+=sum(sum(w['skipped'].values()) for w in rows)
        if not os.path.exists(f'{R}/{r}/samples.txt'): continue
        S={}
        for l in open(f'{R}/{r}/samples.txt'):
            p=l.split()
            if p[1]=='host': v=list(map(int,p[2:])); S.setdefault('host',[]).append((float(p[0]),sum(v[:8]),v[3]+v[4]))
            else: S.setdefault(p[1],[]).append((float(p[0]),int(p[2])))
        t=[float(l.split()[1]) for f in glob.glob(d+'/l*.log') for l in open(f,encoding='utf-8') if l.startswith('DRIVE-START')]
        a,b=max(t)+5,min(t)+115; c={}
        for k in ['ai','backend','mysql','ai-nginx']:
            w=[z for z in S['shadowfit-'+k] if a<=z[0]<=b]; c[k]=(w[-1][1]-w[0][1])/1e6/(w[-1][0]-w[0][0])
        h=[z for z in S['host'] if a<=z[0]<=b]; c['host']=100*(1-(h[-1][2]-h[0][2])/(h[-1][1]-h[0][1]))
        x['cpu'].append(c)
print('| 세션 | 판 | p50 | p95 중앙값 (판 범위) | p99 최대 | 오류 | 건너뜀 | AI | 백엔드 | MySQL | ai-nginx | 호스트 |')
print('|'+'---|'*12)
for n in sorted(D):
    x=D[n]; m=lambda k:st.median(c[k] for c in x['cpu']) if x['cpu'] else None
    cpu=['%.2f'%m(k) for k in ['ai','backend','mysql','ai-nginx']]+['%.0f%%'%m('host')] if x['cpu'] else ['-']*5
    print('| %d | %d | %.0fms | %.0fms (%.0f~%.0f) | %.0fms | %d | %d | %s |'%(n,len(x['p95']),st.median(x['p50']),st.median(x['p95']),min(x['p95']),max(x['p95']),max(x['p99']),x['err'],x['skip'],' | '.join(cpu)))
