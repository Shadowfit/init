# 앱 계정(app)의 권한을 팔에 맞춘다. 스키마 변경은 migrator 가 맡는다. 사용: grants <팔> <DB 이름> → SQL 을 찍는다
#   one   지금처럼 앱 계정이 그 DB 의 모든 권한을 가진다(대조군)
#   dml   앱은 조회·추가·수정·삭제만
#   part  dml + pose_data 표 하나에만 ALTER·CREATE·DROP (새벽 파티션 작업 몫)
grants(){ [ "$1" = one ] && { echo "GRANT ALL ON $2.* TO 'app'@'%';"; return; }
  echo "REVOKE IF EXISTS ALL PRIVILEGES ON $2.* FROM 'app'@'%'; GRANT SELECT, INSERT, UPDATE, DELETE ON $2.* TO 'app'@'%';"
  [ "$1" != part ] || echo "GRANT ALTER, CREATE, DROP ON $2.pose_data TO 'app'@'%';"; }
