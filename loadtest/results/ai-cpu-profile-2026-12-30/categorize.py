import gzip,glob,re,collections
S=[]
for f in glob.glob('raw/w*.txt.gz'):
    for line in gzip.open(f,'rt',encoding='utf-8'):
        st,n=line.rstrip().rsplit(' ',1); S.append((st.split(';'),int(n)))
T=sum(n for _,n in S); print('total',T)
# 위에서부터 먼저 맞는 항목에 넣는다
rules=[('logging',r'\(logging/'),
 ('callback:http(httpx)',r'\((httpx|httpcore|h11|certifi)/'),
 ('callback:other',r'app/grpc/(spring_client|callback_pool|transport|pose_late|result_spool|complete)'),
 ('judge:angle',r'angle_calculator'),('judge:dtw',r'dtw_calculator'),
 ('judge:other',r'app/core/'),
 ('parse/validate',r'pydantic|json/decoder|app/models/|_landmarks_to_json'),
 ('app endpoint',r'app/api/'),
 ('web framework',r'(starlette|fastapi|uvicorn|anyio|asyncio)'),
]
c=collections.Counter()
for fr,n in S:
    j=';'.join(fr)
    # 잎에서 뿌리 쪽으로 처음 걸리는 «의미 있는» 프레임으로 분류
    cat=None
    if re.search(r'\(logging/',j): cat='logging'
    elif re.search(r'\((httpx|httpcore|h11)/',j): cat='callback:http(httpx)'
    else:
        for x in reversed(fr):
            for name,r in rules[2:-1]:
                if re.search(r,x): cat=name;break
            if cat: break
    c[cat or ('web framework' if re.search(rules[-1][1],j) else 'other')]+=n
for k,n in c.most_common(): print(f'{100*n/T:5.1f}% {k}')
leaf=collections.Counter()
for fr,n in S: leaf[fr[-1]]+=n
print()
for k,n in leaf.most_common(25): print(f'{100*n/T:5.1f}% {k}')
def sub(pat,label,k=8):
    d=collections.Counter(); 
    for fr,n in S:
        j=';'.join(fr)
        if re.search(pat,j):
            app=[x for x in fr if 'app/' in x]
            d[app[-1] if app else fr[-1]]+=n
    print('\n##',label,f'{100*sum(d.values())/T:.1f}%')
    for x,n in d.most_common(k): print(f'{100*n/T:5.1f}% {x}')
sub(r'\(logging/','logging callers'); sub(r'\((httpx|httpcore|h11)/','http callers'); sub(r'norm \(numpy','norm callers')

print('\n== web bucket leaves ==')
d=collections.Counter()
for fr,n in S:
    j=';'.join(fr)
    if re.search(r'\(logging/|\((httpx|httpcore|h11)/',j): continue
    if re.search(r'app/core|app/grpc|app/api|app/models|pydantic|json/decoder',j): continue
    d[re.sub(r':\d+\)',')',fr[-1])]+=n
print(f'{100*sum(d.values())/T:.1f}%')
for x,n in d.most_common(25): print(f'{100*n/T:5.1f}% {x}')
print('\n== BaseModel.__init__ callers ==')
d=collections.Counter()
for fr,n in S:
    if fr[-1].startswith('BaseModel.__init__'): d[fr[-2]+' <- '+fr[-3]]+=n
for x,n in d.most_common(8): print(f'{100*n/T:5.1f}% {x}')
