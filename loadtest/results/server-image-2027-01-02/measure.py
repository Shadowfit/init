"""새 서버가 배포를 받을 수 있게 될 때까지의 시간을 지금 방식과 미리 만든 이미지로 견준다 (#1488).

  python measure.py --profile default --out result.json

EC2 를 9대 켠다(1달러 안쪽). 서버는 30분 뒤 스스로 삭제되고, 이 스크립트가 만든 것은 실패해도 끝에서 모두 지운다.
접속하지 않는다 — 각 단계의 시각을 서버가 콘솔에 적고 `get-console-output` 으로 읽는다.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TEMPLATE = ROOT / "infra/terraform/user_data.sh.tftpl"
# terraform 의 al2023-ami-kernel-default 는 6.1 이다. 그 SSM 값을 읽을 권한이 없는 계정이라 이름으로 찾는다.
AMI_NAME = "al2023-ami-2023*-kernel-6.1-x86_64"
TYPE, TAG = "t3.medium", "shadowfit-measure"
REPEATS = 3
LIMIT_SEC = 1200
MARK = re.compile(r"SF1488 (\w+) ([\d.]+) up=([\d.]+)(?: (\S+))?")

HEAD = """#!/bin/bash
shutdown -h +30
mark() { echo "SF1488 $1 $(date +%s.%N) up=$(cut -d' ' -f1 /proc/uptime) ${2:-}" > /dev/console; }
mark script_start
"""
CLEAN = r"""
mark clean_start
systemctl stop docker docker.socket
umount /mnt/shadowfit && sed -i '\#/mnt/shadowfit#d' /etc/fstab
rm -rf /opt/shadowfit /mnt/shadowfit /tmp/* /var/tmp/* /root/.docker /root/.bash_history /home/*/.bash_history
rm -f /etc/ssh/ssh_host_* /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys
dnf -q clean all; journalctl --rotate -q; journalctl --vacuum-time=1s -q
cloud-init clean --logs; find /var/log -type f -delete; : > /etc/machine-id
n() { find "$@" 2>/dev/null | wc -l; }
mark left "hostkeys=$(n /etc/ssh/ssh_host_*),authkeys=$(n /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys),machineid=$(stat -c %s /etc/machine-id),opt=$(n /opt/shadowfit),dockerlogin=$(n /root/.docker),history=$(n /root/.bash_history /home/*/.bash_history),bigfiles_log=$(find /var/log -type f -size +0 | wc -l)"
sync; mark cleaned
"""


def user_data(baked: bool, clean: bool = False) -> str:
    s = TEMPLATE.read_text(encoding="utf-8").replace("\r\n", "\n")
    assert s.startswith("#!/bin/bash\n")
    s = HEAD + s[len("#!/bin/bash\n"):]
    # 볼륨 ID 는 켜기 전에 알 수 없어 장치 이름으로 찾는다.
    s, n = re.subn(r'^DEV=.*$', 'mark tools_ready\nDEV=/dev/sdf', s, flags=re.M)
    assert n == 1
    s = re.sub(r"\$\{(data_volume|region|ssm_prefix|deploy_bucket|backup_bucket|ai_mem_mib|ai_workers|cpus|backend_mib|buffer_pool)\}", "x", s)
    assert s.count("set -euxo pipefail") == 1
    s = s.replace("set -euxo pipefail", "set -Eeuxo pipefail\ntrap 'mark failed' ERR")
    install = re.search(r"^dnf install.*?\nsystemctl enable --now docker\n", s, flags=re.M | re.S)
    compose = re.search(r"^COMPOSE_VERSION=.*?^chmod \+x [^\n]+\n", s, flags=re.M | re.S)
    assert install and compose
    if baked:
        s = s.replace(compose[0], "docker compose version\nmark compose_done\n").replace(install[0], "systemctl enable --now docker\nmark docker_done\n")
    else:
        s = s.replace(compose[0], compose[0] + "mark compose_done\n").replace(install[0], install[0] + "mark docker_done\n")
    s += '\nmark machine "$(sha256sum /etc/machine-id | cut -c1-12)"\nmark ready\n'
    if clean:
        s += "trap - ERR\nset +e\n" + CLEAN
    return s


class Aws:
    def __init__(self, profile: str) -> None:
        self.base = ["aws", "--profile", profile, "--region", "ap-northeast-2", "--output", "json", "ec2"]

    def __call__(self, *args: str) -> dict:
        done = subprocess.run([*self.base, *args], capture_output=True, text=True, encoding="utf-8", timeout=90)
        if done.returncode:
            raise RuntimeError(f"{args[0]}: {done.stderr.strip()[-400:]}")
        return json.loads(done.stdout) if done.stdout.strip() else {}


class Round:
    def __init__(self, aws: Aws) -> None:
        self.aws, self.instances, self.groups = aws, [], []
        self.image: str | None = None
        self.stamp = time.strftime("%m%d%H%M%S")

    def group(self, outbound: bool) -> str:
        name = f"sf1488-{self.stamp}-{'open' if outbound else 'blocked'}"
        gid = self.aws("create-security-group", "--group-name", name, "--description", "shadowfit issue 1488")["GroupId"]
        self.groups.append(gid)
        if not outbound:
            self.aws("revoke-security-group-egress", "--group-id", gid, "--ip-permissions",
                     '[{"IpProtocol":"-1","IpRanges":[{"CidrIp":"0.0.0.0/0"}]}]')
        return gid

    def launch(self, arm: str, image: str, group: str, script: str) -> dict:
        with tempfile.NamedTemporaryFile("w", suffix=".sh", delete=False, encoding="utf-8", newline="\n") as f:
            f.write(script)
        tags = f"Tags=[{{Key=Project,Value={TAG}}},{{Key=Name,Value=sf1488-{arm}}}]"
        disks = [{"DeviceName": "/dev/xvda", "Ebs": {"VolumeSize": 30, "VolumeType": "gp3", "DeleteOnTermination": True}},
                 {"DeviceName": "/dev/sdf", "Ebs": {"VolumeSize": 10, "VolumeType": "gp3", "DeleteOnTermination": True}}]
        asked = time.time()
        made = self.aws("run-instances", "--image-id", image, "--instance-type", TYPE, "--count", "1", "--security-group-ids", group,
                        "--instance-initiated-shutdown-behavior", "terminate", "--user-data", f"file://{f.name}",
                        "--block-device-mappings", json.dumps(disks), "--metadata-options", "HttpTokens=required",
                        "--tag-specifications", f"ResourceType=instance,{tags}", f"ResourceType=volume,{tags}")
        iid = made["Instances"][0]["InstanceId"]
        self.instances.append(iid)
        Path(f.name).unlink()
        return {"arm": arm, "id": iid, "asked": asked}

    def watch(self, run: dict, last: str) -> dict:
        """마지막 표시나 실패가 콘솔에 나올 때까지 읽는다. 시각은 서버가 적은 것이라 읽는 간격은 결과에 영향이 없다."""
        marks: dict = {}
        while time.time() - run["asked"] < LIMIT_SEC:
            time.sleep(8)
            try:
                text = self.aws("get-console-output", "--latest", "--instance-id", run["id"]).get("Output") or ""
            except (RuntimeError, subprocess.TimeoutExpired):
                continue
            for name, at, up, extra in MARK.findall(text):
                marks.setdefault(name, {"sec": round(float(at) - run["asked"], 1), "up": float(up), **({"note": extra} if extra else {})})
            if last in marks or "failed" in marks:
                break
        print(run["arm"], {k: v["sec"] for k, v in marks.items()}, flush=True)
        return {"arm": run["arm"], "marks": marks, "ok": last in marks}

    def wait(self, what: str, *args: str) -> None:
        subprocess.run([*self.aws.base, "wait", what, *args], check=True, timeout=900)

    def clean(self) -> list[str]:
        """만든 것을 지우고, 남은 것이 있으면 돌려준다."""
        left = []

        def attempt(label: str, fn) -> None:
            try:
                fn()
            except Exception as e:  # 하나가 실패해도 나머지는 지운다
                left.append(f"{label}: {e}")

        if self.instances:
            attempt("instances", lambda: self.aws("terminate-instances", "--instance-ids", *self.instances))
            attempt("instances", lambda: self.wait("instance-terminated", "--instance-ids", *self.instances))
        if self.image:
            snaps = [m["Ebs"]["SnapshotId"] for m in self.aws("describe-images", "--image-ids", self.image)["Images"][0]["BlockDeviceMappings"]
                     if m.get("Ebs", {}).get("SnapshotId")]
            attempt("image", lambda: self.aws("deregister-image", "--image-id", self.image))
            for s in snaps:
                attempt(s, lambda s=s: self.aws("delete-snapshot", "--snapshot-id", s))
        for g in self.groups:
            attempt(g, lambda g=g: self.aws("delete-security-group", "--group-id", g))
        return left


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--profile", required=True)
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    aws = Aws(args.profile)
    r = Round(aws)
    result: dict = {"type": TYPE, "commit": subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip(),
                    "started": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    try:
        base = max(aws("describe-images", "--owners", "amazon", "--filters", f"Name=name,Values={AMI_NAME}")["Images"],
                   key=lambda i: i["CreationDate"])
        result["base"] = base["Name"]
        opened, blocked = r.group(True), r.group(False)
        now, baked = user_data(False), user_data(True)
        runs = [r.launch(f"now-{i + 1}", base["ImageId"], opened, now) for i in range(REPEATS)]
        runs.append(r.launch("now-blocked", base["ImageId"], blocked, now))
        builder = r.launch("builder", base["ImageId"], opened, user_data(False, clean=True))
        with ThreadPoolExecutor(5) as pool:
            jobs = [pool.submit(r.watch, x, "ready") for x in runs]
            built = pool.submit(r.watch, builder, "cleaned").result()
            result["builder"] = built
            if not built["ok"]:
                raise RuntimeError("이미지용 서버가 준비되지 않았다")
            aws("stop-instances", "--instance-ids", builder["id"])
            r.wait("instance-stopped", "--instance-ids", builder["id"])
            t = time.time()
            # 데이터 디스크는 이미지에 넣지 않는다
            r.image = aws("create-image", "--instance-id", builder["id"], "--name", f"sf1488-{r.stamp}", "--block-device-mappings",
                          '[{"DeviceName":"/dev/sdf","NoDevice":""}]')["ImageId"]
            r.wait("image-available", "--image-ids", r.image)
            result["image_sec"] = round(time.time() - t, 1)
            print("이미지 만들기", result["image_sec"], flush=True)
            runs2 = [r.launch(f"image-{i + 1}", r.image, opened, baked) for i in range(REPEATS)]
            runs2.append(r.launch("image-blocked", r.image, blocked, baked))
            result["runs"] = [j.result() for j in jobs + [pool.submit(r.watch, x, "ready") for x in runs2]]
    finally:
        result["left"] = r.clean()
        args.out.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
        print("남은 것:", result["left"] or "없음", flush=True)


if __name__ == "__main__":
    main()
