# usage: run.sh 팔 — 백엔드·AI·ai-nginx 를 그 팔로 새로 띄운다
set -e; a=$1; cd ~/$a; C="sudo docker compose -p m -f docker-compose.prod.yml -f docker-compose.measure.yml -f rl.yml"
sudo docker tag ai:$a ghcr.io/shadowfit/init/ai-server:latest; sudo docker tag backend:$a ghcr.io/shadowfit/init/backend:latest
h(){ sudo docker inspect -f '{{.State.Health.Status}}' $1 2>/dev/null; }
$C up -d --force-recreate --no-deps --pull never shadowfit-backend > ~/up-$a.log 2>&1
for i in $(seq 90); do [ "$(h shadowfit-backend)" = healthy ] && break; sleep 2; done
$C up -d --force-recreate --no-deps --pull never shadowfit-ai ai-nginx >> ~/up-$a.log 2>&1
for i in $(seq 60); do [ "$(h shadowfit-ai)" = healthy ] && break; sleep 2; done
sleep 5
echo "arm=$a grpc_server=$(sudo docker exec shadowfit-ai sh -c 'ls app/grpc/server.py 2>/dev/null | wc -l') backend=$(h shadowfit-backend) ai=$(h shadowfit-ai)"
