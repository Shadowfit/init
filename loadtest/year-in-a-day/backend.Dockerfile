# 저장소의 backend 이미지에 libfaketime 만 얹는다.
ARG BASE=shadowfit-year-backend-base
FROM ${BASE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends libfaketime && rm -rf /var/lib/apt/lists/* \
 && find / -xdev -name 'libfaketimeMT.so.1' -exec ln -sf {} /faketime.so \; && test -e /faketime.so
USER 10001:10001
