import java.io.*;
import java.nio.*;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.util.*;

/**
 * 힙 덤프에서 «누가 메모리를 붙잡고 있나» 를 클래스와 필드 이름으로만 보여 준다. 값(회원 정보·비밀값)은 읽어도 출력하지 않는다.
 *
 *   java -Xmx300m HeapOwners.java backend.hprof.gz [최소 비율 %, 기본 5]
 *
 * 클래스의 static 필드에서 시작해 가장 짧은 참조 경로를 따라가고, 경로가 같은 객체를 묶어 크기를 더한다.
 * 정확한 보유 크기(dominator)는 아니다 — 여러 곳이 함께 붙잡은 객체는 가장 가까운 쪽 하나에만 잡힌다. 2GB 보다 큰 덤프는 못 읽는다.
 */
public class HeapOwners {
    static ByteBuffer b;
    static int idSize;
    static final Map<Long, String> strings = new HashMap<>();
    static final Map<Long, Long> classNameId = new HashMap<>();
    static final Map<Long, Integer> classPos = new HashMap<>();
    static final int[] SIZE = {0, 0, 0, 0, 1, 2, 4, 8, 1, 2, 4, 8};
    // 객체 목록과 id → 번호 표
    static int n, cut = -1;
    static int[] pos = new int[1 << 20];
    static long[] keys = new long[1 << 22];
    static int[] vals = new int[1 << 22];

    static long id(int p) { return idSize == 8 ? b.getLong(p) : b.getInt(p) & 0xffffffffL; }
    static int size(int type) { return type == 2 ? idSize : SIZE[type]; }
    static int slot(long k) { long h = k * 0x9E3779B97F4A7C15L; int i = (int) (h >>> 40) & (keys.length - 1);
        while (keys[i] != 0 && keys[i] != k) i = (i + 1) & (keys.length - 1); return i; }
    static int find(long k) { if (k == 0) return -1; int i = slot(k); return keys[i] == 0 ? -1 : vals[i]; }
    static void add(long k, int p) {
        if (n == pos.length) pos = Arrays.copyOf(pos, n * 2);
        if (n * 2 > keys.length) { long[] ok = keys; int[] ov = vals; keys = new long[ok.length * 2]; vals = new int[ok.length * 2];
            for (int i = 0; i < ok.length; i++) if (ok[i] != 0) { int s = slot(ok[i]); keys[s] = ok[i]; vals[s] = ov[i]; } }
        int s = slot(k); keys[s] = k; vals[s] = n; pos[n++] = p;
    }
    static String className(long c) { Long s = classNameId.get(c); return s == null ? "?" : strings.get(s).replace('/', '.'); }

    record Field(String name, int type) { }
    record Klass(long superId, List<Field> fields, List<Object[]> statics) { }
    static final Map<Long, Klass> klass = new HashMap<>();
    static Klass klass(long c) {
        return klass.computeIfAbsent(c, k -> {
            Integer at = classPos.get(k);
            if (at == null) return new Klass(0, List.of(), List.of());
            int p = at + 1 + idSize + 4; long sup = id(p); p += idSize * 6 + 4;
            int cp = b.getShort(p) & 0xffff; p += 2;
            for (int i = 0; i < cp; i++) { int t = b.get(p + 2); p += 3 + size(t); }
            int st = b.getShort(p) & 0xffff; p += 2; List<Object[]> statics = new ArrayList<>();
            for (int i = 0; i < st; i++) { long nm = id(p); int t = b.get(p + idSize); p += idSize + 1;
                if (t == 2) statics.add(new Object[]{strings.get(nm), id(p)}); p += size(t); }
            int f = b.getShort(p) & 0xffff; p += 2; List<Field> fields = new ArrayList<>();
            for (int i = 0; i < f; i++) { fields.add(new Field(strings.get(id(p)), b.get(p + idSize))); p += idSize + 1; }
            return new Klass(sup, fields, statics);
        });
    }
    static int classDumpEnd(int p) {
        p += 1 + idSize + 4 + idSize * 6 + 4; int c = b.getShort(p) & 0xffff; p += 2;
        for (int i = 0; i < c; i++) p += 3 + size(b.get(p + 2));
        c = b.getShort(p) & 0xffff; p += 2;
        for (int i = 0; i < c; i++) p += idSize + 1 + size(b.get(p + idSize));
        c = b.getShort(p) & 0xffff; return p + 2 + c * (idSize + 1);
    }

    interface Edge { void to(String label, long target); }
    static void edges(int o, Edge e) {
        if (o == cut) return;
        int p = pos[o];
        switch (b.get(p)) {
            case 0x20 -> { for (Object[] s : klass(id(p + 1)).statics) e.to("static " + s[0], (long) s[1]); }
            case 0x21 -> { long c = id(p + 1 + idSize + 4); int q = p + 1 + idSize * 2 + 8;
                for (; c != 0; c = klass(c).superId) for (Field f : klass(c).fields) {
                    // 약한 참조는 붙잡는 것이 아니다
                    if (f.type == 2 && !(f.name.equals("referent") && className(c).equals("java.lang.ref.Reference"))) e.to(f.name, id(q));
                    q += size(f.type); } }
            case 0x22 -> { int len = b.getInt(p + 1 + idSize + 4), q = p + 1 + idSize * 2 + 8;
                for (int i = 0; i < len; i++) e.to("[]", id(q + i * idSize)); }
            default -> { }
        }
    }
    static long bytes(int o) { if (o == cut) return 0; int p = pos[o];
        return switch (b.get(p)) { case 0x21 -> 16L + b.getInt(p + 1 + idSize * 2 + 4); case 0x22 -> 16L + (long) b.getInt(p + 1 + idSize + 4) * idSize;
            case 0x23 -> 16L + (long) b.getInt(p + 1 + idSize + 4) * SIZE[b.get(p + 1 + idSize + 8)]; default -> 0L; }; }
    static String type(int o) { int p = pos[o];
        return switch (b.get(p)) { case 0x20 -> "class " + className(id(p + 1)); case 0x21 -> className(id(p + 1 + idSize + 4));
            case 0x22 -> className(id(p + 1 + idSize + 8)); default -> "기본형 배열"; }; }

    // 경로가 같은 객체의 묶음
    record Key(int parent, String type, String label) { }
    static final Map<Key, Integer> groupOf = new HashMap<>();
    static final List<Key> groups = new ArrayList<>();
    static long[] own = new long[1 << 16], count = new long[1 << 16];
    static int group(int parent, String type, String label) {
        if (parent >= 0) { Key k = groups.get(parent); if (k.type.equals(type) && k.label.equals(label)) return parent; } // 연결 리스트의 next.next…
        return groupOf.computeIfAbsent(new Key(parent, type, label), k -> { groups.add(k);
            if (groups.size() > own.length) { own = Arrays.copyOf(own, own.length * 2); count = Arrays.copyOf(count, count.length * 2); }
            return groups.size() - 1; });
    }

    public static void main(String[] a) throws Exception {
        Path file = Path.of(a[0]);
        try (InputStream in = Files.newInputStream(file)) {
            if (in.read() == 0x1f) { // 압축된 덤프 — 디스크의 임시 파일에 풀고 끝나면 지운다
                Path raw = Files.createTempFile("heap", ".hprof"); raw.toFile().deleteOnExit();
                try (InputStream z = new java.util.zip.GZIPInputStream(Files.newInputStream(file), 1 << 16)) { Files.copy(z, raw, StandardCopyOption.REPLACE_EXISTING); }
                catch (EOFException | java.util.zip.ZipException e) { System.out.println("⚠️ 압축 파일이 잘려 있다. 풀린 데까지만 본다."); }
                file = raw;
            }
        }
        try (FileChannel ch = FileChannel.open(file)) { b = ch.map(FileChannel.MapMode.READ_ONLY, 0, ch.size()); }
        double min = a.length > 1 ? Double.parseDouble(a[1]) : 5;
        int p = 0; while (b.get(p) != 0) p++; idSize = b.getInt(p + 1); p += 13;
        List<Integer> threads = new ArrayList<>(); List<Long> roots = new ArrayList<>();
        // 다 쓰기 전에 죽은 덤프는 끝이 잘려 있다 — 읽은 데까지만 본다
        try { while (p < b.limit()) {
            int tag = b.get(p), len = b.getInt(p + 5), q = p + 9, end = q + len;
            if (tag == 1) { byte[] s = new byte[len - idSize]; b.get(q + idSize, s); strings.put(id(q), new String(s, "UTF-8")); }
            else if (tag == 2) classNameId.put(id(q + 4), id(q + 8 + idSize));
            else if (tag == 0x0C || tag == 0x1C) while (q < end) {
                int t = b.get(q) & 0xff;
                switch (t) {
                    case 0xFF, 0x05, 0x07 -> { roots.add(id(q + 1)); q += 1 + idSize; }
                    case 0x01 -> { roots.add(id(q + 1)); q += 1 + idSize * 2; }
                    case 0x02, 0x03, 0x08 -> { roots.add(id(q + 1)); q += 1 + idSize + 8; }
                    case 0x04, 0x06 -> { roots.add(id(q + 1)); q += 1 + idSize + 4; }
                    case 0x20 -> { classPos.put(id(q + 1), q); add(id(q + 1), q); q = classDumpEnd(q); }
                    case 0x21 -> { add(id(q + 1), q); q += 1 + idSize * 2 + 8 + b.getInt(q + 1 + idSize * 2 + 4); }
                    case 0x22 -> { add(id(q + 1), q); q += 1 + idSize * 2 + 8 + b.getInt(q + 1 + idSize + 4) * idSize; }
                    case 0x23 -> { add(id(q + 1), q); q += 1 + idSize + 9 + b.getInt(q + 1 + idSize + 4) * SIZE[b.get(q + 1 + idSize + 8)]; }
                    default -> throw new IOException("모르는 기록 0x" + Integer.toHexString(t) + " @" + q);
                }
            }
            p = end;
        } } catch (IndexOutOfBoundsException e) { cut = n - 1; System.out.println("⚠️ 덤프가 끝까지 써지지 않았다. 읽은 데까지만 본다."); }
        int[] queue = new int[n], grp = new int[n]; Arrays.fill(grp, -1); int[] tail = {0}; long total = 0;
        for (long c : classPos.keySet()) { int o = find(c); grp[o] = group(-1, type(o), ""); queue[tail[0]++] = o; }
        // 스택에서 시작하는 것은 나중에 — 마침 어떤 요청이 쓰고 있던 객체의 주인이 «스택» 으로 나오지 않게
        bfs(queue, grp, tail, 0); int done = tail[0];
        for (long r : roots) { int o = find(r); if (o >= 0 && grp[o] < 0) { grp[o] = group(-1, type(o), "(스택·스레드)"); queue[tail[0]++] = o; } }
        bfs(queue, grp, tail, done);
        for (int h = 0; h < tail[0]; h++) { int o = queue[h]; long s = bytes(o); own[grp[o]] += s; count[grp[o]]++; total += s; }
        long[] sum = Arrays.copyOf(own, groups.size());
        for (int g = groups.size() - 1; g >= 0; g--) if (groups.get(g).parent >= 0) sum[groups.get(g).parent] += sum[g];
        long all = 0; for (int o = 0; o < n; o++) all += bytes(o);
        System.out.printf("객체 %,d개 %,dMiB, 그중 살아 있는 것 %,dMiB. 아래는 살아 있는 것의 %.0f%% 이상을 붙잡은 경로%n", n, all >> 20, total >> 20, min);
        Map<Integer, List<Integer>> kids = new HashMap<>();
        for (int g = 0; g < groups.size(); g++) kids.computeIfAbsent(groups.get(g).parent, k -> new ArrayList<>()).add(g);
        print(-1, 0, kids, sum, total, min);
        locals(grp, total, min, sum);
    }
    static void bfs(int[] queue, int[] grp, int[] tail, int from) {
        for (int h = from; h < tail[0]; h++) { int o = queue[h];
            edges(o, (label, target) -> { int t = find(target); if (t >= 0 && grp[t] < 0) { grp[t] = group(grp[o], type(t), label); queue[tail[0]++] = t; } }); }
    }
    static void print(int parent, int depth, Map<Integer, List<Integer>> kids, long[] sum, long total, double min) {
        kids.getOrDefault(parent, List.of()).stream().filter(g -> sum[g] * 100.0 / total >= min).sorted((x, y) -> Long.compare(sum[y], sum[x])).forEach(g -> {
            Key k = groups.get(g);
            System.out.printf("%s%s%s  %.0f%% %,dMiB, %,d개%n", "  ".repeat(Math.min(depth, 30)), k.label.isEmpty() ? "" : "." + k.label + " → ", k.type, sum[g] * 100.0 / total, sum[g] >> 20, count[g]);
            print(g, depth + 1, kids, sum, total, min); });
    }
    /** ThreadLocal 에 쌓였으면 경로가 Thread 에서 끝난다. 어느 ThreadLocal 인지는 그 객체를 가진 필드로 찾는다. */
    static void locals(int[] grp, long total, double min, long[] sum) {
        Map<Long, Integer> hits = new HashMap<>();
        for (int o = 0; o < n; o++) if (grp[o] >= 0 && b.get(pos[o]) == 0x21 && sum[grp[o]] * 100.0 / total >= min && type(o).equals("java.lang.ThreadLocal$ThreadLocalMap$Entry")) {
            int q = pos[o] + 1 + idSize * 2 + 8; long[] v = {0, 0};
            for (long c = id(pos[o] + 1 + idSize + 4); c != 0; c = klass(c).superId) for (Field f : klass(c).fields) {
                if (f.name.equals("referent")) v[0] = id(q); if (f.name.equals("value")) v[1] = id(q); q += size(f.type); }
            int t = find(v[1]); if (t >= 0) hits.merge(v[0], (int) (reach(t) >> 10), Integer::sum);
        }
        if (hits.isEmpty()) return;
        System.out.println("ThreadLocal 별로 붙잡은 크기(큰 것 3개)와 그것을 가진 필드:");
        hits.entrySet().stream().sorted((x, y) -> y.getValue() - x.getValue()).limit(3).forEach(h -> { List<String> who = new ArrayList<>();
            for (int o = 0; o < n; o++) { int from = o; edges(o, (l, t) -> { if (t == h.getKey()) who.add(type(from) + "." + l); }); }
            System.out.printf("  %,dMiB  %s%n", h.getValue() >> 10, who.stream().distinct().limit(4).toList()); });
    }
    /** 이 객체에서 닿는 크기. 값 하나가 붙잡은 목록을 재는 용도라 객체 1만 개에서 멈춘다. */
    static long reach(int start) { Set<Integer> seen = new HashSet<>(List.of(start)); ArrayDeque<Integer> q = new ArrayDeque<>(seen); long[] s = {0};
        while (!q.isEmpty() && seen.size() < 10_000) { int o = q.poll(); s[0] += bytes(o); edges(o, (l, t) -> { int x = find(t); if (x >= 0 && seen.add(x)) q.add(x); }); } return s[0]; }
}
