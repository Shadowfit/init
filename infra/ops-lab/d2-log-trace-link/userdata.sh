#!/bin/bash
# a1-disk-full/userdata.sh 와 같고, 잴 커밋을 고정해 받는다(Spring↔AI 가 gRPC 인 PR 1716 의 끝 커밋).
shutdown -h +180
dnf install -y docker git python3 xfsprogs && systemctl enable --now docker
mkdir -p /root/a1 && git init -q /root/init && cd /root/init && git remote add origin https://github.com/Shadowfit/init && git fetch -q --depth 1 origin 6cd8be580de7c8926b8b5b75c72606057591d2f0 && git checkout -q FETCH_HEAD
touch /root/BOOTED
