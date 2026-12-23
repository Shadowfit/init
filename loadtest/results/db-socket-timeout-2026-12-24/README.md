# DB 응답이 끊겼을 때 타임아웃 값 비교 (2026-12-24, 로컬)

결정 문서: [`db-socket-timeout.md`](../../../docs/decisions/db-socket-timeout.md)

- `NetProbe.java` — 타임아웃 조합 5개가 각자 Hikari 풀(15)을 갖고 같은 순간 같은 단절을 겪는다. 팔마다 초당 10번 INSERT + COMMIT
- `LockProbe.java` — 락을 기다리는 UPDATE 가 타임아웃 값에 따라 어떤 예외로 끝나는지
- `run.sh` — 단절은 MySQL 컨테이너에서 앱 IP 로 가는 경로를 blackhole 로 막아 만든다(75초). `analyze.py` → `summary.tsv`, 원본은 `raw/`

## 인용할 때 떼면 안 되는 조건

1. Windows Docker Desktop 의 한 PC 안에서 쟀다. 다른 컨테이너가 떠 있었고, 2·3판은 동시에 돌렸으며 Gradle 빌드와도 겹쳤다.
2. 그래서 **복구 시간·실패 수·미완료 수(summary.tsv 뒤쪽 칸)는 결론에 쓰지 않는다** — 2·3판은 요청이 밀려 1판과 다르다. 쓰는 것은 타임아웃이 정하는 «매달린 시간» 과 예외 종류뿐이고, 이건 3판이 같다.
3. «지정 안 함» 의 약 85초는 단절을 75초에 풀어서 나온 값이다. 끝까지 두면 약 16분(2026-11-08 EC2).
4. `CONNECT` 의 30초는 같은 JVM 에서 Hikari 가 `DriverManager` 로그인 한도를 30초로 걸어 둔 상태의 값이다.

## 재현

`build/`(커밋 안 함)에 mysql-connector-j 9.7.0 · HikariCP 6.3.3 · slf4j-api 2 jar 를 넣고:

```bash
javac --release 17 -encoding UTF-8 -cp 'build/*' -d build NetProbe.java LockProbe.java
bash run.sh 1 && python analyze.py
```
