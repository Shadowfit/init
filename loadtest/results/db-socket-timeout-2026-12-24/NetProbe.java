import com.zaxxer.hikari.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;

/** 같은 순간 같은 단절을 팔(타임아웃 조합)마다 따로 가진 Hikari 풀로 겪게 한다. 인자: host warmSec totalSec */
public class NetProbe {
    record Arm(String name, String params) {}
    public static void main(String[] a) throws Exception {
        String host = a[0]; int warm = Integer.parseInt(a[1]), total = Integer.parseInt(a[2]);
        List<Arm> arms = List.of(
            new Arm("none", ""),
            new Arm("s10_c5", "&socketTimeout=10000&connectTimeout=5000"),
            new Arm("s30_c5", "&socketTimeout=30000&connectTimeout=5000"),
            new Arm("s60_c5", "&socketTimeout=60000&connectTimeout=5000"),
            new Arm("s60_cNone", "&socketTimeout=60000"));
        String base = "jdbc:mysql://" + host + ":3306/t?useSSL=false&allowPublicKeyRetrieval=true&rewriteBatchedStatements=true";
        try (Connection c = DriverManager.getConnection(base, "root", "probe"); Statement s = c.createStatement()) {
            s.execute("CREATE TABLE IF NOT EXISTS w(id BIGINT AUTO_INCREMENT PRIMARY KEY, arm VARCHAR(20), n INT)");
        }
        Map<Arm, HikariDataSource> pools = new LinkedHashMap<>();
        for (Arm arm : arms) {
            HikariConfig h = new HikariConfig();
            h.setJdbcUrl(base + arm.params()); h.setUsername("root"); h.setPassword("probe");
            h.setMaximumPoolSize(15); h.setConnectionTimeout(30000); h.setPoolName(arm.name());
            pools.put(arm, new HikariDataSource(h));
        }
        Thread.sleep(3000);
        ExecutorService ex = Executors.newCachedThreadPool(r -> { Thread t = new Thread(null, r, "q", 256 * 1024); t.setDaemon(true); return t; });
        long t0 = System.nanoTime();
        System.out.println("START"); System.out.flush();
        Map<String, Integer> open = new ConcurrentHashMap<>();
        Map<String, Double> pending = new ConcurrentHashMap<>();
        for (int i = 0; ; i++) {
            double now = sec(t0); if (now >= total) break;
            for (Arm arm : arms) {
                final int n = i; HikariDataSource ds = pools.get(arm);
                ex.submit(() -> {
                    double s = sec(t0), got = -1; String key = arm.name() + "/" + n, r = "OK"; pending.put(key, s);
                    try (Connection c = ds.getConnection()) {
                        got = sec(t0); c.setAutoCommit(false);
                        try (PreparedStatement p = c.prepareStatement("INSERT INTO w(arm,n) VALUES(?,?)")) { p.setString(1, arm.name()); p.setInt(2, n); p.executeUpdate(); }
                        c.commit();
                    } catch (Throwable e) { r = e.getClass().getSimpleName(); }
                    pending.remove(key);
                    System.out.printf(Locale.ROOT, "REQ\t%s\t%d\t%.2f\t%.2f\t%.2f\t%s%n", arm.name(), n, s, got, sec(t0), r);
                });
            }
            if (i == (warm + 10) * 10) for (String p : List.of("", "&connectTimeout=5000")) ex.submit(() -> {
                double s = sec(t0); String r = "OK";
                try (Connection c = DriverManager.getConnection(base + p, "root", "probe")) { } catch (Throwable e) { r = e.getClass().getSimpleName(); }
                System.out.printf(Locale.ROOT, "CONNECT\t%s\t%.2f\t%s%n", p.isEmpty() ? "none(Hikari loginTimeout 30s)" : "5s", sec(t0) - s, r);
            });
            Thread.sleep(100);
        }
        pending.forEach((k, s) -> System.out.printf(Locale.ROOT, "PENDING\t%s\t%.2f\t%.2f%n", k.replace("/", "\t"), s, sec(t0)));
        System.out.flush(); Runtime.getRuntime().halt(0);
    }
    static double sec(long t0) { return (System.nanoTime() - t0) / 1e9; }
}
