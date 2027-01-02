FROM python:3.12-slim
RUN pip install --no-cache-dir grpcio==1.86.1 protobuf==4.25.9 pymysql==1.1.1 requests==2.32.3
CMD ["sleep", "infinity"]
