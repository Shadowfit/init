"""어느 판에 어떤 누수를 켤지 무작위로 정해 봉인한다. 진단을 다 적기 전에는 answers.json 을 열지 않는다.
   blind.py plan <폴더>          판 목록을 만든다(이미 있으면 거절)
   blind.py arm  <폴더> <판>     그 판의 «종류 자리» 를 표준 출력으로 — rig.sh 가 /lab/site 에 쓴다"""
import json, pathlib, secrets, sys

cmd, d = sys.argv[1], pathlib.Path(sys.argv[2])
f = d / "answers.json"
rng = secrets.SystemRandom()
if cmd == "plan":
    if f.exists():
        sys.exit("이미 있다")
    runs = [(k, s) for k in ("heap", "abandon", "held") for s in rng.sample(range(4), 3)] + [("none", 0)]
    rng.shuffle(runs)
    detect = [("abandon", s) for s in rng.sample(range(4), 2)] + [("held", rng.randrange(4))]
    rng.shuffle(detect)
    f.write_text(json.dumps({**{f"r{i:02}": r for i, r in enumerate(runs, 1)}, **{f"d{i:02}": r for i, r in enumerate(detect, 1)}}))
else:
    print(*json.loads(f.read_text())[sys.argv[3]])
