# 학습용 백엔드 이미지 — 미리 빌드한 jar 만 얹는다. 운영 이미지는 backend/Dockerfile(그 안에서 gradle 빌드)이다.
#
# ⚠️ Claude 선택(사용자 미확정, 2026-12-17): 이 PC 는 도커 디스크 여유가 작아서, gradle:jdk21 빌드 스테이지(이미지 + 의존성
#    캐시 약 2GB)를 도커 안에서 돌리지 않고 호스트에서 `./gradlew bootJar` 로 만든 jar 를 쓴다. 실행 스테이지는
#    backend/Dockerfile 과 같다(베이스·UID 10001·JAVA_OPTS). 운영 이미지와 «빌드 방법» 만 다르고 «실행 모양» 은 같다.
#
#   cd backend && ./gradlew bootJar -x test && cd ..
#   docker build -t shadowfit-lab/backend:dev -f infra/k8s-lab/images/backend.Dockerfile backend/build/libs
#   (컨텍스트가 jar 폴더다 — 루트 .dockerignore 가 backend/build 를 빼기 때문)
FROM eclipse-temurin:21-jre
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app
WORKDIR /app
COPY backend-0.0.1-SNAPSHOT.jar app.jar
EXPOSE 8080 6565 9090
ENV JAVA_OPTS=""
USER 10001:10001
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar app.jar"]
