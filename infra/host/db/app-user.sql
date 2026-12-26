-- 앱이 쓰는 DB 계정의 권한. 이 파일이 유일한 기준이다 — apply-app-user.sh(배포·CI)와 백엔드 시험(MySqlContainerSupport)이 함께 읽는다.
-- 스키마를 바꾸는 것은 Flyway 의 계정(MYSQL_USER)이다. 근거: docs/19-deployment.md §6.3
-- 읽는 쪽이 단순하게 자르므로 주석은 줄 전체로만 쓰고, 문장은 ; 로 끝낸다.
-- __SCHEMA_PATTERN__ 은 DB 이름의 _ 를 \_ 로 쓴 것이다(스키마 단위 GRANT 에서 _ 는 아무 글자나 뜻한다).
CREATE USER IF NOT EXISTS '__USER__'@'%' IDENTIFIED BY '__PASSWORD__';
GRANT SELECT, INSERT, UPDATE, DELETE ON `__SCHEMA_PATTERN__`.* TO '__USER__'@'%';
-- 새벽 파티션 정리(PoseDataPartitionScheduler)의 DROP PARTITION·REORGANIZE PARTITION 몫. 이 표 하나에만 준다.
GRANT ALTER, CREATE, DROP ON `__DB__`.pose_data TO '__USER__'@'%';
