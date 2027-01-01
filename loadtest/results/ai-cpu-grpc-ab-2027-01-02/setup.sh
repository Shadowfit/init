set -euo pipefail
bash ~/deps.sh; sudo systemctl start docker
sudo pip3 install -q py-spy 2>&1 | tail -1
R(){ openssl rand -hex 16; }
PW=$(R)
cat > env <<E
MYSQL_DATABASE=shadowfit
MYSQL_USER=shadowfit
MYSQL_PASSWORD=$PW
MYSQL_ROOT_PASSWORD=$(R)
DB_USERNAME=shadowfit
DB_PASSWORD=$PW
INTERNAL_API_TOKEN=$(R)
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
CORS_ALLOWED_ORIGINS=http://localhost
FEED_PHOTO_HOST_DIR=/home/ec2-user/feed
SITE_DOMAIN=localhost
AI_MEM_LIMIT=2843m
AI_CPU_LIMIT=4
BACKEND_MEM_LIMIT=2048m
BACKEND_CPU_LIMIT=4
INNODB_BUFFER_POOL_SIZE=1G
AI_WORKER_COUNT=3
E
mkdir -p ~/feed; sudo chown -R 1000:1000 ~/feed
for arm in a b; do
  mkdir -p ~/$arm && tar -xzf ~/$arm.tgz -C ~/$arm && cp ~/docker-compose.measure.yml ~/env ~/$arm/ && mv ~/$arm/env ~/$arm/.env
  printf 'services:\n  shadowfit-backend:\n    environment:\n      SECURITY_RATELIMIT_IPPERWINDOW: "1000000"\n' > ~/$arm/rl.yml
  (cd ~/$arm && sudo docker build -q -f backend/Dockerfile -t backend:$arm . > ~/build-be-$arm.log 2>&1 && sudo docker build -q -f ai-server/Dockerfile -t ai:$arm . > ~/build-ai-$arm.log 2>&1)
  echo built $arm
done
sudo docker tag ai:a ghcr.io/shadowfit/init/ai-server:latest; sudo docker tag backend:a ghcr.io/shadowfit/init/backend:latest
cd ~/a && sudo docker compose -p m -f docker-compose.prod.yml -f docker-compose.measure.yml -f rl.yml up -d --pull missing mysql > ~/up.log 2>&1
sudo docker pull -q "$(sed -n 's/^ *image: \(nginx:.*\)/\1/p' docker-compose.prod.yml | head -1)"
sleep 60; sudo docker ps --format "{{.Names}} {{.Status}}"
