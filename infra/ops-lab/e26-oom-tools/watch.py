"""0.25초마다 메모리와 압박(PSI)을 적는다. 서버가 멈춰도 적도록 자기 메모리를 잠그고, 끝날 때 한 번에 쓴다. watch.py <out.tsv> (<out>.stop 이 생기면 끝)
열: 시각, 남은 메모리 MB, PSI memory some·full 누적 us, PSI io full 누적 us, mysql·ai·backend MB(없으면 -1)"""
import ctypes, glob, os, subprocess, sys, time

out = sys.argv[1]
ids = [subprocess.run(["docker", "inspect", "-f", "{{.Id}}", "shadowfit-" + n], capture_output=True, text=True).stdout.strip() for n in ("mysql", "ai", "backend")]
paths = [glob.glob(f"/sys/fs/cgroup/*.slice/docker-{i}.scope") for i in ids]
paths = [p[0] + "/memory.current" for p in paths]
buf = [None] * 20000
open("/proc/self/oom_score_adj", "w").write("-1000")
if ctypes.CDLL(None, use_errno=True).mlockall(3):
    sys.exit("mlockall 실패")


def rd(p):
    try:
        with open(p) as f:
            return f.read()
    except OSError:
        return ""


def psi(p):
    return [l.rsplit("total=", 1)[1] for l in rd(p).splitlines()]


n = 0
while not os.path.exists(out + ".stop") and n < len(buf):
    t = time.time()
    avail = next(int(l.split()[1]) // 1024 for l in rd("/proc/meminfo").splitlines() if l.startswith("MemAvailable"))
    buf[n] = "\t".join([f"{t:.2f}", str(avail), *psi("/proc/pressure/memory"), psi("/proc/pressure/io")[1],
                        *(str(int(rd(p) or -1048576) >> 20) for p in paths)])
    n += 1
    time.sleep(max(0, t + 0.25 - time.time()))
with open(out, "w") as f:
    f.write("\n".join(buf[:n]) + "\n")
