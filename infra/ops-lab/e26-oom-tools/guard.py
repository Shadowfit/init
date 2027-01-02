"""systemd-oomd 에게 «MySQL 은 빼고, 백엔드는 나중에» 를 알린다. 2초마다 다시 건다.
`systemctl set-property … ManagedOOMPreference=omit` 은 실행 중인 scope 에서 속성 표시만 바뀌고 cgroup 에는 쓰이지 않았다(systemd 252, 2027-01-01 확인).
컨테이너가 다시 뜨면 cgroup 이 새로 생겨 사라지기도 한다. 그래서 oomd 가 읽는 확장 속성을 직접 쓴다. guard.py <적용 기록 파일>"""
import glob, os, subprocess, sys, time

WANT = {"shadowfit-mysql": "user.oomd_omit", "shadowfit-backend": "user.oomd_avoid"}
ids = {n: subprocess.run(["docker", "inspect", "-f", "{{.Id}}", n], capture_output=True, text=True).stdout.strip() for n in WANT}
while True:
    for n, a in WANT.items():
        for d in glob.glob(f"/sys/fs/cgroup/shadowfit.slice/docker-{ids[n]}.scope"):
            try:
                if a not in os.listxattr(d):
                    os.setxattr(d, a, b"1")
                    print(time.time(), n, a, os.getxattr(d, a), file=open(sys.argv[1], "a"))
            except OSError as e:
                print(time.time(), n, e, file=open(sys.argv[1], "a"))
    time.sleep(2)
