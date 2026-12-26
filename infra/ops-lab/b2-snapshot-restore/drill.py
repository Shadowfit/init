"""B2 디스크 스냅숏으로 DB 복구 훈련 (이슈 1203) — 내 PC 에서 돌린다. 시험용 EC2 한 대에 디스크를 붙였다 떼며 잰다.

    python drill.py <인스턴스 ID> <IP> <결과 폴더> prep | snap <판> | dump <판> | collide <판> | cold <판> | clean
prep     20GB gp3 에 B1 의 DB 를 올리고, 쓰기가 도는 채로 스냅숏을 뜬다(운영의 매일 스냅숏과 같은 조건)
snap     스냅숏 → 새 디스크 → 붙이기 → auto.cnf 지우기 → MySQL 기동
dump     빈 디스크 → 붙이기 → MySQL 초기화 → 덤프 붓기
collide  auto.cnf 를 지웠을 때와 안 지웠을 때, 옛 서버가 올린 binlog 를 덮어쓰는지
cold     스냅숏에서 만든 디스크를 MySQL 없이 바로 읽어 첫 읽기가 느린 정도를 본다
clean    만든 디스크·스냅숏을 ID 로 지우고 사라졌는지 확인한다(기록 created.txt 에 있는 것만)
Claude 선택(사용자 미확정): DB 크기(운동 100만 건, 약 1.1GB), 디스크 20GB(운영과 같음), 3판.
"""
import json, subprocess, sys, time
from pathlib import Path

ID, IP, OUT, CMD = sys.argv[1], sys.argv[2], Path(sys.argv[3]), sys.argv[4]
OUT.mkdir(parents=True, exist_ok=True)
KEY = str(Path.home() / ".ssh/shadowfit-measure.pem")
TAG = "ResourceType={},Tags=[{{Key=Project,Value=shadowfit-measure}},{{Key=Name,Value=lab-b2}}]"


def aws(*a, check=True):
    r = subprocess.run(["aws", "ec2", *a, "--output", "json"], capture_output=True, text=True, encoding="utf-8")
    if check and r.returncode:
        raise RuntimeError(r.stderr[-400:])
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else r.stderr


def host(*a):
    r = subprocess.run(["ssh", "-n", "-i", KEY, "-o", "StrictHostKeyChecking=accept-new", "-o", "LogLevel=ERROR", f"ec2-user@{IP}",
                        "sudo bash /root/init/infra/ops-lab/b2-snapshot-restore/host.sh " + " ".join(a)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        raise RuntimeError(f"{a}: {r.stdout[-600:]} {r.stderr[-600:]}")
    return r.stdout.strip()


def made(x):
    with open(OUT / "created.txt", "a") as f:
        f.write(x + "\n")


def wait(what, get, want, sec=1800):
    end = time.time() + sec
    while time.time() < end:
        if get() == want:
            return
        time.sleep(1)
    raise RuntimeError(f"{what} 이 {want} 가 되지 않았다")


def volume(snap=None):
    az = aws("describe-instances", "--instance-ids", ID)["Reservations"][0]["Instances"][0]["Placement"]["AvailabilityZone"]
    v = aws("create-volume", "--availability-zone", az, "--size", "20", "--volume-type", "gp3", "--encrypted", "--tag-specifications", TAG.format("volume"), *(["--snapshot-id", snap] if snap else []))["VolumeId"]
    made(v)
    st = lambda: aws("describe-volumes", "--volume-ids", v)["Volumes"][0]["State"]
    wait(v, st, "available")
    aws("attach-volume", "--volume-id", v, "--instance-id", ID, "--device", "/dev/sdf")
    wait(v, st, "in-use")
    return v


def detach(v):
    host("down")
    aws("detach-volume", "--volume-id", v)
    wait(v, lambda: aws("describe-volumes", "--volume-ids", v)["Volumes"][0]["State"], "available")


def drop(v):
    detach(v)
    aws("delete-volume", "--volume-id", v)


meta = OUT / "meta.json"
if CMD == "prep":
    v = volume()
    host("prep", v)
    host("ship", "/root/b2/s3", "/root/b2/state-old")
    host("write")
    time.sleep(20)
    t = time.time()
    s = aws("create-snapshot", "--volume-id", v, "--tag-specifications", TAG.format("snapshot"))
    made(s["SnapshotId"])
    t1 = time.time()
    time.sleep(20)
    host("stop")
    host("ship", "/root/b2/s3", "/root/b2/state-old")  # 스냅숏 뒤에도 옛 서버는 계속 binlog 를 올렸다
    wait("스냅숏", lambda: aws("describe-snapshots", "--snapshot-ids", s["SnapshotId"])["Snapshots"][0]["State"], "completed", 3600)
    marks = subprocess.run(["ssh", "-n", "-i", KEY, "-o", "LogLevel=ERROR", f"ec2-user@{IP}", "sudo cat /root/b2.marks"], capture_output=True, text=True).stdout.split("\n")
    old = host("state").split("\n")
    before = [int(m.split()[1]) for m in marks if len(m.split()) == 2 and float(m.split()[0]) < t - 1]
    meta.write_text(json.dumps({"snap": s["SnapshotId"], "스냅숏_완료까지초": round(time.time() - t), "스냅숏_요청초": round(t1 - t, 1), "요청전_마지막표시": max(before), "옛서버": old}, ensure_ascii=False, indent=1))
    drop(v)
    print(meta.read_text())
elif CMD in ("snap", "dump"):
    m, t0, steps = json.loads(meta.read_text()), time.time(), {}

    def step(n):
        steps[n] = round(time.time() - t0, 1)

    v = volume(m["snap"] if CMD == "snap" else None)
    step("디스크 붙임")
    if CMD == "snap":
        host("mount", v)
        host("rmuuid")
        host("up")
    else:
        host("mkfs", v)
        host("up")
        step("MySQL 초기화")
        host("dump")
    step("DB 열림")
    st = host("state").split("\n")
    r = {"단계": steps, "서버번호 바뀜": st[0] != m["옛서버"][0], "운동": st[1], "마지막 표시": st[2], "요청전 마지막 표시": m["요청전_마지막표시"]}
    if CMD == "dump":  # 방금 부은 것은 메모리에 있다 — 스냅숏 쪽과 같게 비우고 읽는다
        host("down")
        host("drop")
        host("mount", v)
        host("up")
    r["읽기"] = host("reads").split("\n")
    (OUT / f"{CMD}-{sys.argv[5]}.json").write_text(json.dumps(r, ensure_ascii=False, indent=1))
    print(json.dumps(r, ensure_ascii=False))
    drop(v)
elif CMD == "collide":
    m, r = json.loads(meta.read_text()), {}
    for how in ("지움", "안 지움"):
        v = volume(m["snap"])
        host("mount", v)
        if how == "지움":
            host("rmuuid")
        host("up")
        run = lambda c: subprocess.run(["ssh", "-n", "-i", KEY, "-o", "LogLevel=ERROR", f"ec2-user@{IP}", f"sudo bash -c '{c}'"], capture_output=True, text=True, encoding="utf-8").stdout.strip()
        tag = f"/root/b2/try-{sys.argv[5]}-{'rm' if how == '지움' else 'keep'}"
        run(f"rm -f /root/b2/overwritten; cp -a /root/b2/s3 {tag}")  # 옛 서버가 올려 둔 것의 사본에 올려 본다
        host("ship", tag, tag + "-state")  # 새 서버라 «올렸나» 기록은 비어 있다
        r[how] = {"덮어쓴 파일": run("cat /root/b2/overwritten 2>/dev/null").split("\n"), "폴더": run(f"ls {tag}/bk/mysql/binlog").split("\n")}
        drop(v)
    (OUT / f"collide-{sys.argv[5]}.json").write_text(json.dumps(r, ensure_ascii=False, indent=1))
    print(json.dumps(r, ensure_ascii=False))
elif CMD == "cold":
    v = volume(json.loads(meta.read_text())["snap"])
    host("mount", v)
    r = host("cold")
    (OUT / f"cold-{sys.argv[5]}.txt").write_text(r)
    print(r)
    drop(v)
elif CMD == "clean":
    left = 0
    for x in (OUT / "created.txt").read_text().split():
        kind, key = ("volume", "Volumes") if x.startswith("vol-") else ("snapshot", "Snapshots")
        d = aws(f"describe-{kind}s", f"--{kind}-ids", x, check=False)
        if isinstance(d, dict) and d[key]:
            assert {"Key": "Name", "Value": "lab-b2"} in d[key][0].get("Tags", []), f"{x} 에 실험 태그가 없다"
            aws(f"delete-{kind}", f"--{kind}-id", x)
            time.sleep(5)
            d = aws(f"describe-{kind}s", f"--{kind}-ids", x, check=False)
        gone = isinstance(d, str) and "NotFound" in d
        left += not gone
        print(x, "삭제됨" if gone else "남음")
    sys.exit(bool(left))
