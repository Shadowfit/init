#!/usr/bin/env bash
# 시험용 EC2 의 결과를 내려받아 확인한 뒤 그 서버를 지운다. 중단된 판이 있어도 있는 만큼 받고 지운다.
#   KEY=<pem> finish.sh <인스턴스 ID> <서버의 결과 폴더> <받을 폴더>
# 받은 파일이 서버의 것과 다르면 지우지 않는다. 180분 자동 종료(a1-disk-full/userdata.sh)는 안전장치로 그대로 둔다.
set -euo pipefail
export AWS_PAGER="" MSYS_NO_PATHCONV=1
ID=${1:?} SRC=${2:?} DST=${3:?}
d(){ aws ec2 describe-instances --instance-ids "$ID" --query "Reservations[0].Instances[0].$1" --output text; }
# 이 실험이 띄운 서버만 지운다(launch.sh 가 붙이는 태그)
[[ "$(d "Tags[?Key=='Project']|[0].Value")" == shadowfit-measure && "$(d "Tags[?Key=='Name']|[0].Value")" == lab-* ]] || { echo "실험용 태그가 없다 — 지우지 않는다"; exit 1; }
VOLS=$(d 'BlockDeviceMappings[].Ebs.VolumeId')
s(){ ssh -i "${KEY:?}" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 "ec2-user@$(d PublicIpAddress)" "$@"; }
mkdir -p "$DST"; F="$DST/result-$ID.tar.gz"
want=$(s "sudo tar czf /tmp/r.tgz -C '$SRC' . && sudo sha256sum /tmp/r.tgz" | cut -d' ' -f1); s 'sudo cat /tmp/r.tgz' > "$F"
[ "$(sha256sum "$F" | cut -d' ' -f1)" = "$want" ] && tar tzf "$F" >/dev/null || { echo "받은 파일이 서버의 것과 다르다 — 서버를 남겨 둔다"; exit 1; }
tar xzf "$F" -C "$DST"; echo "받음: $(tar tzf "$F" | grep -vc '/$')개"
aws ec2 terminate-instances --instance-ids "$ID" --query 'TerminatingInstances[].CurrentState.Name' --output text
aws ec2 wait instance-terminated --instance-ids "$ID"; echo "서버: $(d State.Name)"
for v in $VOLS; do for _ in $(seq 24); do aws ec2 describe-volumes --volume-ids "$v" >/dev/null 2>"$DST/.v" || break; sleep 5; done
  grep -q InvalidVolume.NotFound "$DST/.v" && echo "볼륨 $v 삭제됨" || { echo "볼륨 $v 가 남아 있거나 확인하지 못했다"; cat "$DST/.v"; exit 1; }; done; rm -f "$DST/.v"
