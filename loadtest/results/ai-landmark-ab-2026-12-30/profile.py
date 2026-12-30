import gzip,glob,re,json,collections
for arm in ('base','fix'):
    S=[]
    for f in glob.glob(f'profile/{arm}/w*.txt.gz'):
        for line in gzip.open(f,'rt',encoding='utf-8'):
            st,n=line.rstrip().rsplit(' ',1); S.append((st.split(';'),int(n)))
    T=sum(n for _,n in S)
    def share(p): return sum(n for fr,n in S if re.search(p,';'.join(fr)))
    lm=share(r'DeviceFrame\.landmarks'); j=share(r'JSONDecoder'); tj=share(r'_landmarks_to_json')
    print(arm,'samples',T,'landmarks',lm,f'{100*lm/T:.1f}%','rest',T-lm,'| json',j,'to_json',tj)
