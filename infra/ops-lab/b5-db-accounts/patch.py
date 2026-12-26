"""시험의 공통 DB 연결(MySqlContainerSupport)을 두 계정으로 나눈 사본을 만든다: patch.py <저장소 사본>. 원본 저장소는 건드리지 않는다.
앱 연결은 권한을 줄인 app, Flyway 는 원래 계정(test)이 쓴다. 권한은 환경변수 LAB_ARM 으로 고르고 grants.sh 의 문장을 그대로 쓴다."""
import shutil, subprocess, sys
from pathlib import Path

p = next(Path(sys.argv[1]).glob("backend/src/test/**/MySqlContainerSupport.java"))
s = p.read_text(encoding="utf-8")
sql = lambda arm: subprocess.run([shutil.which("bash"), "-c", f"source ./grants.sh; grants {arm} test"], cwd=Path(__file__).parent, capture_output=True, text=True, check=True).stdout.replace("\n", " ")
for a, b in (("    @ServiceConnection\n", ""), ("import org.springframework.boot.testcontainers.service.connection.ServiceConnection;\n", ""),
             ("        MYSQL.start();\n", '''        MYSQL.start();
        String sql = "CREATE USER 'app'@'%' IDENTIFIED BY 'test';" + switch (System.getenv("LAB_ARM")) {
            case "one" -> "ONE"; case "dml" -> "DML"; case "part" -> "PART"; default -> throw new IllegalStateException("LAB_ARM"); };
        try (var c = java.sql.DriverManager.getConnection(MYSQL.getJdbcUrl(), "root", MYSQL.getPassword()); var st = c.createStatement()) {
            for (String one : sql.split(";")) { if (!one.isBlank()) { st.execute(one); } }
        } catch (java.sql.SQLException e) { throw new IllegalStateException(e); }
'''.replace("ONE\"", sql("one") + '"').replace("DML\"", sql("dml") + '"').replace("PART\"", sql("part") + '"')),
):
    assert s.count(a) == 1, a
    s = s.replace(a, b)
i = s.rindex("}")
s = s[:i] + '''
    @org.springframework.test.context.DynamicPropertySource
    static void labAccounts(org.springframework.test.context.DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", MYSQL::getJdbcUrl); r.add("spring.datasource.username", () -> "app"); r.add("spring.datasource.password", () -> "test");
        r.add("spring.datasource.driver-class-name", () -> "com.mysql.cj.jdbc.Driver");
        r.add("spring.flyway.url", MYSQL::getJdbcUrl); r.add("spring.flyway.user", MYSQL::getUsername); r.add("spring.flyway.password", MYSQL::getPassword);
    }
}
'''
p.write_text(s, encoding="utf-8")
