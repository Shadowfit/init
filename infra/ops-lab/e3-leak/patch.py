#!/usr/bin/env python3
"""E3 — 누수를 심은 시험용 백엔드를 만든다. 저장소 코드는 안 바꾼다: 복사본의 경로를 인자로 받는다.

서비스 4곳에 세 가지를 모두 심고, 켤 자리는 실행 중에 /lab/site 파일이 정한다(blind.py 가 무작위로 고른다).
  heap     요청마다 200KB 를 계속 붙잡는다. 자리마다 담는 모양이 다르다. 할당 자체는 모두 byte[] 라 클래스 이름만으로는 자리를 알 수 없다
  abandon  커넥션을 빌려 쿼리를 하고 닫지 않는다(요청 100건마다)
  held     트랜잭션 안에서 오지 않는 응답을 기다린다(요청 100건마다)
"""
import pathlib, sys

BASE = pathlib.Path(sys.argv[1]) / "backend/src/main/java/com/shadowfit"
SITES = [
    ("service/notice/NoticeService.java", "public List<NoticeDto> published() {", "notices",
     "private final java.util.Map<String, byte[]> recent = new java.util.concurrent.ConcurrentHashMap<>();",
     "recent.put(java.util.UUID.randomUUID().toString(), com.shadowfit.LabSwitch.body());"),
    ("service/exercise/ExerciseCatalogService.java", "public List<ExerciseCatalogItemDto> getCatalog() {", "exercises",
     "private static final java.util.List<byte[]> SNAPSHOTS = java.util.Collections.synchronizedList(new java.util.ArrayList<>());",
     "SNAPSHOTS.add(com.shadowfit.LabSwitch.body());"),
    ("service/notification/NotificationService.java", "public long unreadCount(Long recipientId) {", "notifications",
     "private final ThreadLocal<java.util.List<byte[]>> buffer = ThreadLocal.withInitial(java.util.ArrayList::new);",
     "buffer.get().add(com.shadowfit.LabSwitch.body());"),
    ("service/goal/GoalService.java", "public List<GoalResponseDto> getGoals(Long memberId) {", "goals",
     "private final java.util.Queue<Runnable> pending = new java.util.concurrent.ConcurrentLinkedQueue<>();",
     "byte[] body = com.shadowfit.LabSwitch.body(); pending.add(() -> System.out.println(body.length));"),
]

for i, (path, method, table, field, keep) in enumerate(SITES):
    f = BASE / path
    s = f.read_text(encoding="utf-8")
    assert s.count(method) == 1, (path, s.count(method))
    s = s.replace(method, method + f"""
        if (com.shadowfit.LabSwitch.on("heap", {i}, 1)) {{ {keep} }}
        if (com.shadowfit.LabSwitch.on("abandon", {i}, 100)) {{
            try {{
                java.sql.Connection c = com.shadowfit.LabSwitch.ds.getConnection();
                c.createStatement().executeQuery("SELECT COUNT(*) FROM {table} WHERE id > 0").next();
            }} catch (java.sql.SQLException e) {{ throw new IllegalStateException(e); }}
        }}
        if (com.shadowfit.LabSwitch.on("held", {i}, 100)) {{ com.shadowfit.LabSwitch.callHungServer(); }}
""")
    head = s.index("{", s.index("public class "))
    s = s[:head + 1] + f"\n    {field}\n" + s[head + 1:]
    f.write_text(s, encoding="utf-8", newline="\n")

(BASE / "LabSwitch.java").write_text('''package com.shadowfit;

import java.nio.file.*;
import java.util.concurrent.atomic.AtomicLong;

/** 시험 전용(E3). /lab/site 의 «종류 자리» 를 1초마다 읽는다. */
@org.springframework.stereotype.Component
public class LabSwitch {
    public static javax.sql.DataSource ds;
    private static volatile String now = "";
    private static volatile long read;
    private static final AtomicLong calls = new AtomicLong();

    public LabSwitch(javax.sql.DataSource d) { ds = d; }

    public static boolean on(String kind, int site, int every) {
        long t = System.currentTimeMillis();
        if (t - read > 1000) {
            read = t;
            try { now = Files.readString(Path.of("/lab/site")).trim(); } catch (java.io.IOException e) { now = ""; }
        }
        return now.equals(kind + " " + site) && calls.incrementAndGet() % every == 0;
    }

    /** 16진수 글자 200KB — 0 으로만 채우면 압축 덤프가 실제보다 훨씬 작아진다. */
    public static byte[] body() {
        byte[] r = new byte[100_000];
        java.util.concurrent.ThreadLocalRandom.current().nextBytes(r);
        return java.util.HexFormat.of().formatHex(r).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
    }

    /** 연결은 받아 주지만 답하지 않는 서버 — 읽기 제한 시간이 없는 호출. */
    public static void callHungServer() {
        try (java.net.Socket s = new java.net.Socket("hung", 7)) {
            s.getInputStream().read();
        } catch (java.io.IOException e) { throw new IllegalStateException(e); }
    }
}
''', encoding="utf-8", newline="\n")
print("심은 자리", len(SITES))
