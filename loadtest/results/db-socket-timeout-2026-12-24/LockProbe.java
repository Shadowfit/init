import java.sql.*;
import java.util.*;

/** 다른 트랜잭션이 행을 쥔 동안 기다리는 UPDATE 가 어떤 예외로 끝나나 (innodb_lock_wait_timeout 기본 50초). 인자: host */
public class LockProbe {
    public static void main(String[] a) throws Exception {
        String base = "jdbc:mysql://" + a[0] + ":3306/t?useSSL=false&allowPublicKeyRetrieval=true";
        Connection h = DriverManager.getConnection(base, "root", "probe"); Statement hs = h.createStatement();
        hs.execute("DROP TABLE IF EXISTS l"); hs.execute("CREATE TABLE l(id INT PRIMARY KEY, v INT)");
        hs.execute("INSERT INTO l VALUES(1,0),(2,0),(3,0)");
        h.setAutoCommit(false); hs.executeUpdate("UPDATE l SET v=1");
        List<Thread> ts = new ArrayList<>(); int id = 0;
        for (int st : new int[]{10, 30, 60}) {
            int row = ++id;
            Thread t = new Thread(() -> {
                long t0 = System.nanoTime();
                try {
                    Connection c = DriverManager.getConnection(base + "&connectTimeout=5000&socketTimeout=" + st * 1000, "root", "probe");
                    long cid; try (ResultSet r = c.createStatement().executeQuery("SELECT CONNECTION_ID()")) { r.next(); cid = r.getLong(1); }
                    try { c.createStatement().executeUpdate("UPDATE l SET v=9 WHERE id=" + row); System.out.println("??? 성공"); }
                    catch (SQLException e) {
                        double s = (System.nanoTime() - t0) / 1e9; Thread.sleep(1000);
                        String left = "없음";
                        try (Connection m = DriverManager.getConnection(base, "root", "probe"); ResultSet r = m.createStatement().executeQuery("SELECT state FROM information_schema.processlist WHERE id=" + cid)) { if (r.next()) left = "남음[" + r.getString(1) + "]"; }
                        System.out.printf(Locale.ROOT, "LOCK\tsocketTimeout=%d\t%.1fs\t%s\terrno=%d\tsqlstate=%s\t연결유효=%s\t1초뒤 서버스레드=%s%n", st, s, e.getClass().getSimpleName(), e.getErrorCode(), e.getSQLState(), !c.isClosed() && c.isValid(2), left);
                    }
                } catch (Exception e) { e.printStackTrace(); }
            });
            t.start(); ts.add(t);
        }
        for (Thread t : ts) t.join();
        h.rollback();
    }
}
