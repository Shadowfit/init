# AI 서버가 보내기 전에 같은 모양을 검사하면 회차(37장)에 얼마나 드나. 직렬화 비용을 함께 적는다.
import random, statistics as st, time, orjson
from app.api.endpoints.frame_common import _landmarks_to_json
from app.models.pose import Landmark
R=random.Random(1445)
def frame(): return [Landmark(index=i,x=R.random(),y=R.random(),z=R.random()-.5,visibility=R.random()) for i in range(33)]
num=(int,float)
def check(s):
    a=orjson.loads(s)
    if type(a) is not list or len(a)!=33: return False
    for i,j in enumerate(a):
        if j.get("index")!=i or type(j.get("visibility")) not in num: return False
        for k in ("x","y","z"):
            if k not in j or not(j[k] is None or type(j[k]) in num): return False
    return True
reps=[[frame() for _ in range(37)] for _ in range(20)]; js=[[_landmarks_to_json(f) for f in r] for r in reps]
def lap(fn):
    t=time.perf_counter(); [fn(i) for i in range(20)]; return (time.perf_counter()-t)/20*1e3
def chk(i): assert all(check(s) for s in js[i])
def ser(i): [_landmarks_to_json(f) for f in reps[i]]
A,B=[],[]
for r in range(220):
    a,b=lap(chk),lap(ser)
    if r>=20: A.append(a);B.append(b)
q=lambda v:f"{st.median(v):.3f} [{st.quantiles(v,n=10)[0]:.3f}~{st.quantiles(v,n=10)[8]:.3f}]"
print("RES-D AI 검사 회차당 ms",q(A),"| 직렬화",q(B))
