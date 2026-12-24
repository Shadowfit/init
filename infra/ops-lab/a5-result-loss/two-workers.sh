#!/usr/bin/env bash
# AI 컨테이너의 워커 감시(entrypoint.sh)만 떼어 본다. 시험용 서버에서 root 로, a2-ai:rig 이미지가 있어야 한다.
# EP=<고친 entrypoint.sh 의 절대 경로, 실행 권한 필요> 를 주면 그 파일로 바꿔 본다.
# 워커 둘을 동시에(both) 또는 3초 차이로(apart) 죽이고 12초 뒤 떠 있는 uvicorn 수를 센다. 판마다 새 컨테이너.
one(){ local n=lab-ep-$1-$2 p; docker rm -f $n >/dev/null 2>&1; docker run -d --name $n -e DEBUG=false -e INTERNAL_API_TOKEN=rig-only-token -e CORS_ORIGINS='[]' -e AI_WORKER_COUNT=2 ${EP:+-v $EP:/entrypoint.sh:ro} a2-ai:rig >/dev/null
  for _ in $(seq 60); do docker exec $n python -c "import urllib.request as u;[u.urlopen(f'http://127.0.0.1:{p}/health',timeout=2) for p in(8000,8001)]" >/dev/null 2>&1 && break; sleep 1; done
  p=($(docker top $n -eo pid,args | awk '/uvicorn/{print $1}')); if [ $1 = both ]; then kill -9 ${p[@]}; else kill -9 ${p[0]}; sleep 3; kill -9 ${p[1]}; fi
  sleep 15; echo "$1-$2 죽인 수 ${#p[@]} → 떠 있는 워커 $(docker top $n -eo pid,args | grep -c uvicorn), 컨테이너 $(docker inspect -f '{{.State.Status}}' $n), 감지 $(docker logs $n 2>&1 | grep -c '종료 status')"; docker rm -f $n >/dev/null; }
for k in 1 2 3 4 5; do one both $k; done; for k in 1 2 3; do one apart $k; done; docker run --rm --entrypoint bash a2-ai:rig --version | head -1
