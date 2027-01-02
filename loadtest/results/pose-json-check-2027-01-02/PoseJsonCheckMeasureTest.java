package com.shadowfit.service.exercise;

import com.shadowfit.model.exercise.*;
import com.shadowfit.model.member.Member;
import com.shadowfit.model.member.UserRole;
import com.shadowfit.repository.exercise.*;
import com.shadowfit.repository.member.MemberRepository;
import com.shadowfit.service.exercise.callback.PoseFrame;
import com.shadowfit.support.MySqlContainerSupport;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Consumer;

/**
 * 관절 좌표 모양 검사의 비용과, 검사가 없을 때 잘못된 좌표가 어떻게 되는지 (#1445). 측정 장치라 이 폴더에 둔다.
 * 돌리기: backend/src/test/java/com/shadowfit/service/exercise/ 로 복사한 뒤 ./gradlew test --tests PoseJsonCheckMeasureTest -i
 */
@SpringBootTest
@ActiveProfiles("race")
class PoseJsonCheckMeasureTest extends MySqlContainerSupport {
    @Autowired PoseDataService service;
    @Autowired SessionRepository sessions;
    @Autowired ExercisesRepository exercises;
    @Autowired CategoryRepository categories;
    @Autowired MemberRepository members;
    @Autowired JdbcTemplate jdbc;

    static final JsonMapper MAPPER = JsonMapper.builder().build();
    static final int JOINTS = 33;
    final Random random = new Random(1445);
    Long sessionId;
    int rep = 1;

    @BeforeEach
    void seed() {
        Member m = members.saveAndFlush(Member.builder().email("pose-json@test.com").username("좌표검사").password("dummy").role(UserRole.USER).build());
        Category c = categories.findByName("LOWER").orElseGet(() -> categories.save(Category.builder().name("LOWER").build()));
        Exercise e = exercises.saveAndFlush(Exercise.builder().name("스쿼트").category(c).expectedDurationMinutes(15).build());
        sessionId = sessions.saveAndFlush(Session.builder().member(m).exercise(e).startTime(LocalDateTime.now())
                .status(Status.IN_PROGRESS).totalReps(0).difficultyLevel(1).build()).getId();
    }

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM pose_data WHERE session_id = ?", sessionId);
        jdbc.update("DELETE FROM users WHERE email = 'pose-json@test.com'");
    }

    // ── 검사 두 가지. 보는 것은 같다: 33개 배열, i 번째의 index 가 i, x·y·z 는 숫자나 null, visibility 는 숫자

    static boolean tree(String json) {
        JsonNode a;
        try { a = MAPPER.readTree(json); } catch (Exception e) { return false; }
        if (!a.isArray() || a.size() != JOINTS) return false;
        for (int i = 0; i < JOINTS; i++) {
            JsonNode j = a.get(i);
            JsonNode idx = j.get("index");
            if (idx == null || !idx.isInt() || idx.asInt() != i) return false;
            for (String k : List.of("x", "y", "z")) {
                JsonNode v = j.get(k);
                if (v == null || !(v.isNumber() || v.isNull())) return false;
            }
            JsonNode v = j.get("visibility");
            if (v == null || !v.isNumber()) return false;
        }
        return true;
    }

    static boolean stream(String json) {
        try (JsonParser p = MAPPER.createParser(json)) {
            if (p.nextToken() != JsonToken.START_ARRAY) return false;
            int i = 0;
            for (JsonToken t; (t = p.nextToken()) != JsonToken.END_ARRAY; i++) {
                if (t != JsonToken.START_OBJECT || i >= JOINTS) return false;
                int seen = 0;
                while (p.nextToken() != JsonToken.END_OBJECT) {
                    String name = p.currentName();
                    JsonToken v = p.nextToken();
                    boolean number = v == JsonToken.VALUE_NUMBER_FLOAT || v == JsonToken.VALUE_NUMBER_INT;
                    switch (name) {
                        case "index" -> { if (v != JsonToken.VALUE_NUMBER_INT || p.getIntValue() != i) return false; seen |= 1; }
                        case "x" -> { if (!number && v != JsonToken.VALUE_NULL) return false; seen |= 2; }
                        case "y" -> { if (!number && v != JsonToken.VALUE_NULL) return false; seen |= 4; }
                        case "z" -> { if (!number && v != JsonToken.VALUE_NULL) return false; seen |= 8; }
                        case "visibility" -> { if (!number) return false; seen |= 16; }
                        default -> p.skipChildren();
                    }
                }
                if (seen != 31) return false;
            }
            return i == JOINTS && p.nextToken() == null;
        } catch (Exception e) {
            return false;
        }
    }

    static void must(boolean ok) { if (!ok) throw new IllegalStateException("정상 좌표를 거절했다"); }

    /** 이름 → 회차 하나에 하는 검사. stored 는 저장할 대표 장만(5장에 1장) 본다. */
    static final Map<String, Consumer<List<PoseFrame>>> ARMS = new LinkedHashMap<>();
    static {
        ARMS.put("없음", b -> { });
        ARMS.put("트리·받은 장 전부", b -> { for (PoseFrame f : b) must(tree(f.jointCoordinates())); });
        ARMS.put("스트림·받은 장 전부", b -> { for (PoseFrame f : b) must(stream(f.jointCoordinates())); });
        ARMS.put("스트림·저장할 장만", b -> { for (int i = 0; i < b.size(); i += 5) must(stream(b.get(i).jointCoordinates())); });
    }

    String frameJson() {
        StringBuilder s = new StringBuilder("[");
        for (int i = 0; i < JOINTS; i++) {
            if (i > 0) s.append(',');
            s.append(String.format(Locale.ROOT, "{\"index\":%d,\"x\":%.6f,\"y\":%.6f,\"z\":%.6f,\"visibility\":%.4f}",
                    i, random.nextDouble(), random.nextDouble(), random.nextDouble() - 0.5, random.nextDouble()));
        }
        return s.append(']').toString();
    }

    List<PoseFrame> batch(int frames, String fixed) {
        List<PoseFrame> out = new ArrayList<>();
        int r = rep++;
        for (int i = 0; i < frames; i++) out.add(PoseFrame.builder().timestampSec(i * 0.1).jointCoordinates(fixed != null ? fixed : frameJson())
                .syncRate(72.5).repNumber(r).smoothedKneeAngle(90 + Math.abs(i - frames / 2.0)).feedbackMessage("ok").build());
        return out;
    }

    static double median(List<Double> v) { var s = v.stream().sorted().toList(); return s.get(s.size() / 2); }
    static String spread(List<Double> v) { var s = v.stream().sorted().toList(); return String.format("%.3f [%.3f~%.3f]", median(v), s.get(s.size() / 10), s.get(s.size() * 9 / 10)); }

    /** DB 없이 검사만 — 회차 하나에 드는 CPU 와 새로 만드는 메모리. 팔 순서를 판마다 돌린다. */
    @Test
    void checkOnly() {
        var mx = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
        List<String> names = new ArrayList<>(ARMS.keySet());
        for (int frames : new int[]{15, 37, 90}) {
            List<List<PoseFrame>> data = new ArrayList<>();
            for (int i = 0; i < 20; i++) data.add(batch(frames, null));
            Map<String, List<Double>> cpu = new LinkedHashMap<>(), mem = new LinkedHashMap<>();
            for (int round = -6; round < 20; round++) {
                for (int k = 0; k < names.size(); k++) {
                    String n = names.get((k + round + 24) % names.size());
                    long c = mx.getCurrentThreadCpuTime(), a = mx.getCurrentThreadAllocatedBytes(), t = System.nanoTime();
                    for (int i = 0; i < 100; i++) ARMS.get(n).accept(data.get(i % 20));
                    double ms = (System.nanoTime() - t) / 1e8, kb = (mx.getCurrentThreadAllocatedBytes() - a) / 1024.0 / 100;
                    if (round < 0) continue; // 버리는 판
                    cpu.computeIfAbsent(n, x -> new ArrayList<>()).add(ms);
                    mem.computeIfAbsent(n, x -> new ArrayList<>()).add(kb);
                }
            }
            for (String n : names) System.out.printf("RES-A 프레임 %d | %s | 회차당 ms %s | KB %.0f%n", frames, n, spread(cpu.get(n)), median(mem.get(n)));
        }
    }

    /** 저장까지 — 같은 판 안에서 «없음» 과의 차이를 본다. */
    @Test
    void withSave() {
        List<String> names = new ArrayList<>(ARMS.keySet());
        Map<String, List<Double>> ms = new LinkedHashMap<>(), diff = new LinkedHashMap<>();
        for (int round = -10; round < 60; round++) {
            Map<String, Double> one = new HashMap<>();
            for (int k = 0; k < names.size(); k++) {
                String n = names.get((k + round + 40) % names.size());
                List<Double> lap = new ArrayList<>();
                for (int i = 0; i < 7; i++) {
                    List<PoseFrame> b = batch(37, null);
                    long t = System.nanoTime();
                    ARMS.get(n).accept(b);
                    service.savePoseDataBatch(sessionId, b);
                    lap.add((System.nanoTime() - t) / 1e6);
                }
                one.put(n, median(lap));
            }
            if (round < 0) continue;
            for (String n : names) {
                ms.computeIfAbsent(n, x -> new ArrayList<>()).add(one.get(n));
                diff.computeIfAbsent(n, x -> new ArrayList<>()).add(one.get(n) - one.get("없음"));
            }
        }
        for (String n : names) System.out.printf("RES-B %s | 저장 ms %s | 없음과의 차이 %s%n", n, spread(ms.get(n)), spread(diff.get(n)));
    }

    /** 지금 코드에 잘못된 좌표를 넣는다 — 저장되는가, 두 검사가 가르는가. */
    @Test
    void badShapes() throws Exception {
        String good = frameJson();
        List<String> items = new ArrayList<>(Arrays.asList(good.substring(1, good.length() - 1).split("(?<=}),")));
        List<String> reversed = new ArrayList<>(items); Collections.reverse(reversed);
        Map<String, String> bad = new LinkedHashMap<>();
        bad.put("정상", good);
        bad.put("한 관절의 좌표가 null", good.replaceFirst("\"x\":[0-9.]+", "\"x\":null"));
        bad.put("이름이 바뀜(x→px)", good.replace("\"x\":", "\"px\":"));
        bad.put("관절 32개", "[" + String.join(",", items.subList(0, 32)) + "]");
        bad.put("순서가 거꾸로", "[" + String.join(",", reversed) + "]");
        bad.put("좌표가 문자열", good.replaceAll("\"x\":([0-9.]+)", "\"x\":\"$1\""));
        bad.put("배열을 객체로 감쌈", "{\"landmarks\":" + good + "}");
        bad.put("잘린 JSON", good.substring(0, good.length() / 2));
        bad.put("빈 문자열", "");
        StringBuilder forApp = new StringBuilder();
        for (var e : bad.entrySet()) {
            int r = rep;
            String outcome;
            try {
                service.savePoseDataBatch(sessionId, batch(10, e.getValue()));
                outcome = "저장됨";
            } catch (Exception x) {
                outcome = "실패 " + x.getClass().getSimpleName() + " → gRPC " + ExerciseGrpcService.statusForUnexpected(x).getCode();
            }
            List<String> rows = jdbc.queryForList("SELECT joint_coordinates FROM pose_data WHERE session_id = ? AND rep_number = ?", String.class, sessionId, r);
            System.out.printf("RES-C %s | %s | 행 %d | 트리 %s · 스트림 %s%n", e.getKey(), outcome, rows.size(),
                    tree(e.getValue()) ? "통과" : "거름", stream(e.getValue()) ? "통과" : "거름");
            if (!rows.isEmpty()) forApp.append(MAPPER.writeValueAsString(Map.of("name", e.getKey(), "json", rows.get(0)))).append('\n');
        }
        Files.writeString(Path.of("build", "pose-json-stored.jsonl"), forApp);
    }
}
