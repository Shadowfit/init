# 운영과 같은 MySQL 에 libfaketime 만 얹는다.
# 빌드 컨텍스트는 저장소의 mysql/ 이다: docker build -f mysql.Dockerfile ../../mysql
FROM mysql:8.4.13@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea
RUN microdnf install -y oracle-epel-release-el9 && microdnf install -y libfaketime && microdnf clean all \
 && find / -xdev -name 'libfaketimeMT.so.1' -exec ln -sf {} /faketime.so \; && test -e /faketime.so
# Windows 에서 마운트하면 권한이 777 로 보여 MySQL 이 이 설정을 무시한다. 그래서 복사한다.
COPY --chmod=644 my.cnf /etc/mysql/conf.d/charset.cnf
