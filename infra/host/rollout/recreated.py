#!/usr/bin/env python3
"""배포가 MySQL·ai-nginx·edge 를 이유 없이 다시 만들었는지 본다 (#1594). deploy.sh 의 rollout 이 부른다.

    recreated.py save <파일>      # 컨테이너를 바꾸기 전
    recreated.py compare <파일>   # 바꾼 뒤. 다시 만들어진 것이 있으면 한 줄씩 찍는다

왜: 설정 파일의 «경로» 만 바뀌어도 compose 는 컨테이너를 다시 만든다. 그러면 정상으로 돌아와도 버퍼풀이 비고 80·443 이 끊긴다
(docs/postmortem/2026-12-17-mysql-recreated-every-deploy.md). RestartCount 는 새 컨테이너에서 0 이라 ContainerRestarts 지표로는 안 보인다.

판단: 컨테이너 ID 가 바뀌었는데 이미지·설정·마운트한 파일의 내용이 모두 그대로면 «이유 없이» 다시 만든 것이다.
설정에는 비밀값이 있어 해시만 저장하고, 화면에는 컨테이너 이름과 마운트 위치만 찍는다.
표준 라이브러리만 쓴다. 시험: python infra/host/rollout/test_recreated.py
"""
import hashlib
import json
import os
import subprocess
import sys

CONTAINERS = ("shadowfit-mysql", "shadowfit-ai-nginx", "shadowfit-edge")
# 이 아래 폴더는 배포가 깔아 둔 설정이라 내용을 비교한다. 그 밖의 폴더는 데이터라 읽지 않고 경로만 본다.
DEPLOYED = "/opt/shadowfit/"


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def file_hash(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def content(source, deployed=DEPLOYED):
    """마운트 원본의 내용. 못 읽으면 경로로 대신한다(경로가 바뀌면 «설정이 바뀜» 으로 본다)."""
    try:
        if os.path.isfile(source):
            return file_hash(source)
        if os.path.isdir(source) and source.startswith(deployed):
            files = sorted(os.path.join(d, f) for d, _, names in os.walk(source) for f in names)
            return [[os.path.relpath(f, source), file_hash(f)] for f in files]
    except OSError:
        pass
    return source


def fingerprint(info, deployed=DEPLOYED):
    """docker inspect 결과 하나 → {id, settings(해시), mounts{위치: 원본 경로}}"""
    config = {k: v for k, v in info["Config"].items() if k != "Hostname"}
    config["Env"] = sorted(config.get("Env") or [])
    # compose 의 라벨에는 릴리스 폴더 경로가 들어 있어 배포마다 다르다.
    config["Labels"] = {k: v for k, v in (config.get("Labels") or {}).items() if not k.startswith("com.docker.compose.")}
    host = {k: v for k, v in info["HostConfig"].items() if k not in ("Binds", "Mounts")}
    binds = [m for m in info["Mounts"] if m["Type"] == "bind"]
    mounts = [[m["Destination"], m["RW"], content(m["Source"], deployed)] for m in binds]
    mounts += [[m["Destination"], m["RW"], m["Type"]] for m in info["Mounts"] if m["Type"] != "bind"]
    networks = sorted(info["NetworkSettings"]["Networks"] or {})
    return {
        "id": info["Id"],
        "settings": digest([info["Image"], config, host, sorted(mounts, key=lambda m: m[0]), networks]),
        "mounts": {m["Destination"]: m["Source"] for m in binds},
    }


def snapshot(names=CONTAINERS):
    out = {}
    for name in names:
        p = subprocess.run(["docker", "inspect", "--type", "container", name], capture_output=True, timeout=20)
        if p.returncode == 0:   # 없는 컨테이너(첫 배포)는 비교할 것이 없다
            out[name] = fingerprint(json.loads(p.stdout)[0])
    return out


def report(before, after):
    changed, needless = [], []
    for name, new in after.items():
        old = before.get(name)
        if not old or old["id"] == new["id"]:
            continue
        if old["settings"] != new["settings"]:
            changed.append(name)
            continue
        moved = [d for d, src in new["mounts"].items() if old["mounts"].get(d) != src]
        needless.append(f"{name}(경로만 바뀐 마운트: {', '.join(moved)})" if moved else name)
    lines = []
    if changed:
        lines.append("설정이나 이미지가 바뀌어 다시 만든 컨테이너: " + ", ".join(changed))
    if needless:
        # deploy.yml 이 이 문구로 알림을 만든다. 바꾸면 거기도 고친다.
        lines.append("⚠️ 이유 없이 다시 만든 컨테이너: " + ", ".join(needless))
    return lines


def main():
    mode, path = sys.argv[1:3]
    if mode == "save":
        with open(path, "w", encoding="utf-8") as f:
            json.dump(snapshot(), f)
    elif mode == "compare":
        with open(path, encoding="utf-8") as f:
            before = json.load(f)
        for line in report(before, snapshot()):
            print(line)
    else:
        sys.exit(f"모르는 명령: {mode}")


if __name__ == "__main__":
    main()
