"""1초마다 컨테이너별 연결·대기열·파일·메모리를 적는다. watch.py <out.jsonl> (<out>.stop 이 생기면 끝)"""
import glob, json, os, re, subprocess, sys, time

OUT, NAMES = sys.argv[1], ("mysql", "ai", "backend", "ai-nginx", "edge")
rd = lambda p: open(p).read()


def pairs(p, want):  # /proc/net/netstat 꼴: 이름 줄과 값 줄이 번갈아 나온다
    ls, r = rd(p).splitlines(), {}
    for a, b in zip(ls[::2], ls[1::2]):
        r.update(zip(a.split()[1:], map(int, b.split()[1:])))
    return {k: r.get(k) for k in want}


def one(name, pid, cid):
    d = glob.glob(f"/sys/fs/cgroup/*.slice/docker-{cid}.scope")[0]
    sk = dict(re.findall(r"(\w+) (\d+)", re.search(r"TCP: (.*)", rd(f"/proc/{pid}/net/sockstat"))[1]))
    fds = [len(os.listdir(f"/proc/{p}/fd")) for p in rd(d + "/cgroup.procs").split()]
    return {"pid": pid, "fd_max": max(fds), "inuse": int(sk["inuse"]), "tw": int(sk["tw"]), "mem": int(rd(d + "/memory.current")) >> 20,
            "cpu": int(re.search(r"usage_usec (\d+)", rd(d + "/cpu.stat"))[1]), "oom": int(re.search(r"oom_kill (\d+)", rd(d + "/memory.events"))[1]),
            **pairs(f"/proc/{pid}/net/netstat", ("ListenOverflows", "ListenDrops", "TCPReqQFullDrop", "TCPReqQFullDoCookies"))}


with open(OUT, "w") as f:
    while not os.path.exists(OUT + ".stop"):
        t, row = time.time(), {}
        for l in subprocess.run(["docker", "inspect", "-f", "{{.Name}} {{.State.Pid}} {{.Id}} {{.RestartCount}}", *("shadowfit-" + n for n in NAMES)], capture_output=True, text=True).stdout.splitlines():
            n, pid, cid, rc = l.split()
            try:
                row[n[11:]] = {**one(n, int(pid), cid), "restarts": int(rc)}
            except (OSError, IndexError, ValueError):
                row[n[11:]] = {"restarts": int(rc), "down": True}
        cpu = list(map(int, rd("/proc/stat").split("\n", 1)[0].split()[1:9]))
        row["host"] = {"conntrack": int(rd("/proc/sys/net/netfilter/nf_conntrack_count")), "avail": int(re.search(r"MemAvailable:\s+(\d+)", rd("/proc/meminfo"))[1]) >> 10, "busy": sum(cpu) - cpu[3] - cpu[4], "total": sum(cpu)}
        f.write(json.dumps({"t": t, **row}) + "\n")
        f.flush()
        time.sleep(max(0, t + 1 - time.time()))
