#!/bin/bash
# 대상: 판 끝의 DB·로그·재시작 확인
cd ~/app; P=$(sed -n 's/^MYSQL_ROOT_PASSWORD=//p' .env)
sudo docker exec -e MYSQL_PWD="$P" shadowfit-mysql mysql -uroot -N shadowfit -e "select status,count(*),sum(total_reps) from exercise_sessions group by status"
for c in shadowfit-ai shadowfit-backend shadowfit-mysql shadowfit-ai-nginx; do echo "$c $(sudo docker inspect -f 'restart={{.RestartCount}} oom={{.State.OOMKilled}}' $c) error=$(sudo docker logs $c 2>&1 | grep -cE ' ERROR |\[error\]')"; done
