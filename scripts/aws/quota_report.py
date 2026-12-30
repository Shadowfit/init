#!/usr/bin/env python3
"""AWS 한도와 «가장 많이 쓸 때» 필요한 양을 견준다(#1521). 읽기 호출만 한다.

    python scripts/aws/quota_report.py [--profile 이름] [--region ap-northeast-2]

가장 많이 쓸 때 = 지금 쓰는 것 + 복구용 서버 1대 + 시험 환경 1대. 교체 배포는 같은 서버 안에서 해서 더하지 않는다.

⚠️ 출력에는 계정의 한도값이 들어 있다. 이 저장소는 공개라 이슈·PR·문서에 붙이지 않는다.
권한이 없어 못 읽은 것은 «모름» 으로 나온다. «충분» 으로 치지 않는다.

종료 코드: 0 모두 충분 · 1 모자람이 있음 · 2 모름이 있음(모자람은 없음)
"""
import argparse
import json
import re
import subprocess
import sys

# 한도 코드 (Service Quotas)
VCPU = ("ec2", "L-1216C47A")       # 표준(A·C·D·H·I·M·R·T·Z) 온디맨드 vCPU
EIP = ("ec2", "L-0263D0A3")        # 탄력 IP
GP3_TIB = ("ebs", "L-7A658B76")    # gp3 저장 용량(TiB)
SNAPSHOTS = ("ebs", "L-309BACF6")  # 리전의 스냅숏 수

EXTRA_SERVERS = 2                  # 복구용 1 + 시험 환경 1
EXTRA_EIPS = 1                     # 시험 환경. 복구용 서버는 지금 주소를 옮겨 받는다
EXTRA_SNAPSHOTS = 7                # 데이터 디스크 매일 스냅숏 7개(infra/terraform/storage.tf)
STANDARD_FAMILIES = {"a", "c", "d", "h", "i", "im", "is", "m", "r", "t", "z"}
PROD_NAME = "shadowfit-prod"      # infra/terraform/variables.tf 의 name
USAGE_STATES = "pending,running,stopping,stopped"  # 멈춘 서버도 복구 중에 켤 수 있어 넣는다


class Unknown(Exception):
    pass


def make_runner(profile, region):
    base = ["aws", "--region", region, "--output", "json", "--no-cli-pager"]
    if profile:
        base += ["--profile", profile]

    def run(*args):
        try:
            done = subprocess.run(base + list(args), capture_output=True, text=True,
                                  encoding="utf-8", errors="replace", timeout=60)
        except subprocess.TimeoutExpired:
            raise Unknown("응답 없음")
        if done.returncode != 0:
            err = done.stderr
            if "AccessDenied" in err or "UnauthorizedOperation" in err:
                raise Unknown("권한 없음")
            if "Throttling" in err or "RequestLimitExceeded" in err or "TooManyRequests" in err:
                raise Unknown("호출이 너무 많음 — 잠시 뒤 다시")
            raise Unknown("조회 실패")  # 원문에는 계정 번호가 섞일 수 있어 옮기지 않는다
        return json.loads(done.stdout or "null")

    return run


def quota(run, code):
    service, quota_code = code
    return run("service-quotas", "get-service-quota", "--service-code", service,
               "--quota-code", quota_code)["Quota"]["Value"]


def servers(run):
    """(전체 서버 [크기, id, 이름, 구매 방식], 그중 운영 서버)"""
    rows = run("ec2", "describe-instances", "--filters",
               f"Name=instance-state-name,Values={USAGE_STATES}",
               "--query", "Reservations[].Instances[].[InstanceType,InstanceId,Tags[?Key=='Name']|[0].Value,InstanceLifecycle]")
    prod = [r for r in rows if r[2] == PROD_NAME]
    if len(prod) != 1:
        raise Unknown(f"운영 서버({PROD_NAME})가 1대가 아님 — 추가할 서버 크기를 알 수 없음")
    return rows, prod[0]


def standard_on_demand(row):
    """표준 온디맨드 한도를 쓰는 서버인가. Spot, G·P·inf·trn·dl 등은 한도가 따로다."""
    family = re.match(r"[a-z]*", row[0]).group()
    return row[3] != "spot" and family in STANDARD_FAMILIES


def vcpu_need(run):
    rows, prod = servers(run)
    rows = [r for r in rows if standard_on_demand(r)]
    if prod not in rows:
        raise Unknown("운영 서버가 표준 온디맨드가 아님")
    info = run("ec2", "describe-instance-types", "--instance-types", *sorted({r[0] for r in rows}),
               "--query", "InstanceTypes[].[InstanceType,VCpuInfo.DefaultVCpus]")
    per_type = dict(info)
    return sum(per_type[r[0]] for r in rows) + EXTRA_SERVERS * per_type[prod[0]]


def eip_need(run):
    return len(run("ec2", "describe-addresses", "--query", "Addresses[].PublicIp")) + EXTRA_EIPS


def gp3_need_tib(run):
    _, prod = servers(run)
    volumes = run("ec2", "describe-volumes", "--filters", "Name=volume-type,Values=gp3",
                  "--query", "Volumes[].[Size,Attachments[0].InstanceId]")
    extra = sum(size for size, owner in volumes if owner == prod[1])
    return (sum(size for size, _ in volumes) + EXTRA_SERVERS * extra) / 1024


def snapshot_need(run):
    return len(run("ec2", "describe-snapshots", "--owner-ids", "self",
                   "--query", "Snapshots[].SnapshotId")) + EXTRA_SNAPSHOTS


def eip_limit(run):
    try:
        return quota(run, EIP)
    except Unknown:
        # Service Quotas 권한이 없어도 계정 속성으로 읽히는 값
        values = run("ec2", "describe-account-attributes", "--attribute-names", "vpc-max-elastic-ips",
                     "--query", "AccountAttributes[0].AttributeValues[0].AttributeValue")
        return float(values)


CHECKS = [
    ("vCPU (표준 온디맨드)", vcpu_need, lambda r: quota(r, VCPU)),
    ("고정 IP", eip_need, eip_limit),
    ("gp3 디스크 (TiB)", gp3_need_tib, lambda r: quota(r, GP3_TIB)),
    ("스냅숏 (개)", snapshot_need, lambda r: quota(r, SNAPSHOTS)),
]


def judge(need, limit):
    return "모자람" if need > limit else "충분"


def report(run, checks=CHECKS):
    rows = []
    for name, need_fn, limit_fn in checks:
        values, reasons = [], []
        for fn in (need_fn, limit_fn):
            try:
                values.append(fn(run))
            except Unknown as why:
                values.append(None)
                reasons.append(str(why))
        need, limit = values
        verdict = "모름" if reasons else judge(need, limit)
        rows.append((name, need, limit, verdict, ", ".join(dict.fromkeys(reasons))))
    return rows


def exit_code(rows):
    verdicts = {row[3] for row in rows}
    if "모자람" in verdicts:
        return 1
    return 2 if "모름" in verdicts else 0


def main():
    parser = argparse.ArgumentParser(description="AWS 한도와 필요한 양 견주기(#1521)")
    parser.add_argument("--profile")
    parser.add_argument("--region", default="ap-northeast-2")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):  # Windows 콘솔
        sys.stdout.reconfigure(encoding="utf-8")

    rows = report(make_runner(args.profile, args.region))
    show = lambda v: "-" if v is None else f"{v:g}"
    print("| 항목 | 가장 많이 쓸 때 | 한도 | 남는 양 | 판정 |")
    print("| :--- | ---: | ---: | ---: | :--- |")
    for name, need, limit, verdict, why in rows:
        left = None if need is None or limit is None else limit - need
        print(f"| {name} | {show(need)} | {show(limit)} | {show(left)} | {verdict}{f' ({why})' if why else ''} |")
    print("\n⚠️ 한도값이 들어 있다. 공개 이슈·PR 에 붙이지 않는다.")
    return exit_code(rows)


if __name__ == "__main__":
    sys.exit(main())
