sudo dnf -y -q install docker python3-pip >/dev/null
sudo systemctl start docker
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -sSfL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose
BX=$(curl -sSfI https://github.com/docker/buildx/releases/latest | tr -d '\r' | sed -n 's#^location:.*/tag/##p')
sudo curl -sSfL https://github.com/docker/buildx/releases/download/$BX/buildx-$BX.linux-amd64 -o /usr/local/lib/docker/cli-plugins/docker-buildx
sudo chmod +x /usr/local/lib/docker/cli-plugins/*
