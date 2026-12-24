#!/bin/bash
shutdown -h +180
dnf install -y docker git python3 xfsprogs && systemctl enable --now docker
mkdir -p /root/a1 && git clone -q --depth 1 https://github.com/Shadowfit/init /root/init
touch /root/BOOTED
