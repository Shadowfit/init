"""analyze.py <out 폴더> [load 로그 폴더]
1) 판마다 컨테이너 CPU(코어)와 실행 대기, 2) perf 표본을 컨테이너·함수로 묶은 상위 목록, 3) 이름이 안 보이는 몫, 4) 기다리는 시간의 종류"""
import collections, gzip, json, re, statistics as st, sys
from pathlib import Path

OUT = Path(sys.argv[1])
LOAD = Path(sys.argv[2]) if len(sys.argv) > 2 else None
NAMES = ["ai", "backend", "mysql", "ai-nginx", "edge"]
short = lambda s: s.replace("shadowfit-", "")
runs = sorted(p for p in OUT.iterdir() if (p / "DONE").exists() and re.fullmatch(r"[abcnzophygw]\d", p.name))


def rd(p):
    return {short(l.split()[0]): list(map(int, l.split()[1:])) for l in p.read_text().splitlines()}


table = collections.defaultdict(list)
for d in runs:
    b, a = rd(d / "before.txt"), rd(d / "after.txt")
    w = a["time"][0] - b["time"][0]
    row = {n: (a[n][0] - b[n][0]) / w for n in NAMES}
    row["host"] = (a["host"][0] - b["host"][0]) / w
    row["steal"], row["wait"] = (a["host"][1] - b["host"][1]) / w, {n: (a[n][1] - b[n][1]) / w for n in NAMES}
    row["sys"] = {n: (a[n][2] - b[n][2]) / max(1, a[n][0] - b[n][0]) for n in NAMES}
    if LOAD and (f := LOAD / f"load-{d.name}.log").exists():
        j = json.loads(f.read_text(encoding="utf-8").strip().splitlines()[-1])
        if "latency_ms" not in j:
            print(d.name, "부하 기록이 끝나지 않았다")
            continue
        row["p50"], row["p95"], row["err"] = j["latency_ms"]["p50"], j["latency_ms"]["p95"], j["errors"]
    table[d.name[0]].append(row)
    print(d.name, " ".join(f"{n} {row[n]:.2f}" for n in NAMES), f"호스트 {row['host']:.2f} 빼앗김 {row['steal']:.2f} | 실행 대기 " + " ".join(f"{n} {row['wait'][n]:.2f}" for n in NAMES[:3]), f"| p50 {row.get('p50')} p95 {row.get('p95')} 오류 {row.get('err')}")
LABEL = dict(a="40명 운영 그대로", b="40명 준비만", c="40명 perf", n="20명 perf", z="0명 perf", o="40명 offcpu", p="40명 헬스체크 Python(지금)", h="40명 헬스체크 bash", y="0명 헬스체크 Python(지금)", g="0명 헬스체크 bash", w="40명 perf, 5분 데운 뒤")
print("\n묶음 중앙값(최소~최대)")
for k, rs in table.items():
    m = lambda f: (lambda x: f"{st.median(x):.2f}({min(x):.2f}~{max(x):.2f})")([f(r) for r in rs])
    print(LABEL[k], len(rs), "판", " ".join(f"{n} {m(lambda r: r[n])}" for n in [*NAMES, "host"]), *(["p95", m(lambda r: r["p95"])] if "p95" in rs[0] else []))


def clean(sym, dso):
    if sym.startswith("py::"):
        f, _, p = sym[4:].partition(":")
        return f"{f} ({p.split('site-packages/')[-1].replace('/app/', '')})"
    return re.sub(r"\+0x\w+$", "", sym)


def samples(p):
    """(컨테이너, comm, 스택[(함수, dso)] 안쪽부터)"""
    pid2 = {int(l.split()[1]): short(l.split()[0]) for l in (p / "pids.txt").read_text().splitlines()}
    head, stack = None, []
    for l in gzip.open(p / "perf.txt.gz", "rt", errors="replace"):
        if l.startswith(("\t", " " * 8)) and l.strip():
            m = re.match(r"\s*[0-9a-f]+ (.*) \((.*)\)$", l.rstrip())
            if m:
                stack.append((m[1], m[2]))
        elif l.strip():
            m = re.match(r"(.*?)\s+(\d+)/(\d+)\s", l)
            head = (pid2.get(int(m[2]), "컨테이너 밖"), m[1].strip()) if m else None
        elif head:
            yield (*head, stack)
            head, stack = None, []


def kind(c, comm, stack):
    """맨 안쪽 표본을 «무슨 일» 로 묶는다."""
    sym, dso = stack[0] if stack else ("?", "?")
    if any("kernel" in d for _, d in stack[:1]) or sym.startswith("[k]"):
        names = " ".join(s for s, _ in stack)
        return "커널: 네트워크" if re.search(r"tcp_|sock_|inet_|net_rx|napi|skb|ip_", names) else "커널: 디스크" if re.search(r"blk_|xfs_|fsync|nvme", names) else "커널: 그 밖"
    return "사용자"


for group in "cnzw":
    ps = [d for d in runs if d.name[0] == group and (d / "perf.txt.gz").exists()]
    if not ps:
        continue
    by, leaf, lib, incl, unk, tot, kinds, comms = (collections.Counter() for _ in range(8))
    for p in ps:
        for c, comm, stk in samples(p):
            if comm.startswith("swapper"):
                continue
            tot["all"] += 1
            by[c] += 1
            comms[c, comm] += 1
            s, d = stk[0] if stk else ("[unknown]", "?")
            kinds[c, kind(c, comm, stk)] += 1
            if "unknown" in s:
                unk[c] += 1
            leaf[c, clean(s, d) if "unknown" not in s else f"[이름 없음] {d.rsplit('/', 1)[-1]}"] += 1
            lib[c, "커널" if "kernel" in d else "JIT 된 Java·Python 코드" if d.startswith("/tmp/perf-") else d.rsplit("/", 1)[-1]] += 1
            for f in {clean(x, y) for x, y in stk if x.startswith("py::") or ("/tmp/perf-" in y and "." in x)}:
                incl[c, f] += 1
    n = tot["all"]
    pc = lambda v: f"{100 * v / n:5.1f}%"
    print(f"\n## {LABEL[group]} — {len(ps)}판, 바쁜 표본 {n} (= {n / 99 / 30 / len(ps):.2f}코어)")
    print("컨테이너:", ", ".join(f"{c} {pc(v)}" for c, v in by.most_common()))
    print("일의 종류:", ", ".join(f"{c}/{k} {pc(v)}" for (c, k), v in kinds.most_common(14)))
    print("이름이 안 보이는 표본:", pc(sum(unk.values())), dict((c, pc(v).strip()) for c, v in unk.most_common()))
    for title, cnt, top in (("함수 상위(그 함수 자체가 쓴 몫)", leaf, 25), ("라이브러리 상위", lib, 14), ("Python·Java 함수가 부른 것까지 합친 몫", incl, 45), ("스레드 이름", comms, 22)):
        print(f"-- {title}")
        for (c, f), v in cnt.most_common(top):
            print(f"  {pc(v)} {c:10s} {f[:120]}")

off = collections.Counter()
ps = [d for d in runs if d.name[0] == "o"]
for p in ps:
    for l in (p / "off.txt").read_text(errors="replace").splitlines():
        m = re.match(r"(.*) (\d+)$", l)
        if not m:
            continue
        fr = m[1].split(";")
        k = m[1]
        why = ("락(futex)" if "futex" in k else "디스크" if re.search(r"io_schedule|blk_|xfs_|jbd2|fsync", k) else "소켓 읽기·쓰기" if re.search(r"tcp_recvmsg|sk_wait_data|unix_stream|tcp_sendmsg|inet_csk_accept", k)
               else "일감 기다림(epoll·poll·sleep)" if re.search(r"ep_poll|do_poll|nanosleep|do_select|sigtimedwait|do_wait|pipe_read", k) else "CPU 차례 기다림(밀려남)" if re.search(r"preempt|exit_to_user_mode|cond_resched|irqentry", k) else "그 밖")
        off[fr[0], why] += int(m[2])
if ps:
    print(f"\n## 기다린 시간 — {len(ps)}판 평균, 스레드·초 / 초")
    who = collections.Counter()
    for (c, _), v in off.items():
        who[c] += v
    for c, v in who.most_common(22):
        print(f"  {c:16s} " + ", ".join(f"{w} {x / 1e6 / 30 / len(ps):.2f}" for (cc, w), x in off.most_common() if cc == c))
