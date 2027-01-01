set -euo pipefail
sudo dnf -y -q install docker python3-pip >/dev/null
sudo systemctl start docker
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -sSfL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose
BX=$(curl -sSfI https://github.com/docker/buildx/releases/latest | tr -d '\r' | sed -n 's#^location:.*/tag/##p')
sudo curl -sSfL https://github.com/docker/buildx/releases/download/$BX/buildx-$BX.linux-amd64 -o /usr/local/lib/docker/cli-plugins/docker-buildx
sudo chmod +x /usr/local/lib/docker/cli-plugins/*
mkdir -p ~/app ~/feed && tar -xzf ~/code.tgz -C ~/app && cp ~/docker-compose.measure.yml ~/app/
cd ~/app
R(){ openssl rand -hex 16; }
cat > .env <<E
MYSQL_DATABASE=shadowfit
MYSQL_USER=shadowfit
MYSQL_PASSWORD=$(R)
MYSQL_ROOT_PASSWORD=$(R)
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
echo "DB_USERNAME=shadowfit" >> .env; echo "DB_PASSWORD=$(sed -n 's/^MYSQL_PASSWORD=//p' .env)" >> .env
sudo chown -R 1000:1000 ~/feed || true
printf 'services:\n  shadowfit-backend:\n    environment:\n      SECURITY_RATELIMIT_IPPERWINDOW: "1000000"\n' > rl.yml
sudo docker build -q -f backend/Dockerfile -t ghcr.io/shadowfit/init/backend:latest . > b1.log 2>&1
# 팔 셋: a = 미들웨어 변경 전, b = 지금 main, c = main + #1717
cp -r ~/app ~/a && cp ~/auth_before.py ~/a/ai-server/app/middleware/auth.py
mkdir -p ~/c && tar -xzf ~/c.tgz -C ~/c
for arm in a:$HOME/a b:$HOME/app c:$HOME/c; do (cd ${arm#*:} && sudo docker build -q -f ai-server/Dockerfile -t ai:${arm%%:*} . > ~/build-${arm%%:*}.log 2>&1); done
sudo docker tag ai:b ghcr.io/shadowfit/init/ai-server:latest
sudo docker compose -f docker-compose.prod.yml -f docker-compose.measure.yml -f rl.yml up -d --pull missing mysql shadowfit-backend shadowfit-ai ai-nginx > up.log 2>&1
sleep 90; sudo docker ps --format "{{.Names}} {{.Status}}"
