"""시험 사본의 백엔드가 캐시 3종과 요청 횟수 제한을 Redis 에도 둘 수 있게 한다: patch.py <저장소 사본>
환경변수 LAB_STORE=memory|redis 로 저장 위치를, LAB_FALLBACK=on|off 로 Redis 가 안 될 때의 동작을 고른다(이미지는 하나).
  on   캐시는 DB 에서 읽고, 횟수 제한은 그 서버 메모리로 센다     off  Spring 기본 그대로(오류가 요청까지 올라간다)
제품 코드가 아니다. Claude 선택(사용자 미확정): 이 두 동작, Redis 응답 한도 500ms, 엔티티를 자바 직렬화로 넣은 것(제품이면 전용 DTO 가 맞다).
"""
import sys
from pathlib import Path

b = Path(sys.argv[1]) / "backend"
J = b / "src/main/java/com/shadowfit"


def ed(p, *rs):
    t = p.read_text(encoding="utf-8")
    for a, c in rs:
        assert t.count(a) == 1, (p.name, a, t.count(a))
        t = t.replace(a, c)
    p.write_text(t, encoding="utf-8")


dep = "\timplementation 'org.springframework.boot:spring-boot-starter-websocket'\n"
ed(b / "build.gradle", (dep, dep + "\timplementation 'org.springframework.boot:spring-boot-starter-data-redis'\n"))
for n, h in (("Exercise", "public class Exercise {"), ("ExerciseReference", "public class ExerciseReference {"), ("Category", "public class Category extends BaseTimeEntity {")):
    ed(J / f"model/exercise/{n}.java", (h, h[:-1] + "implements java.io.Serializable {"))
f = J / "dto/exercises/feedback/FeedbackTemplateDto.java"  # record 머리의 닫는 괄호 뒤에 붙인다
t = f.read_text(encoding="utf-8")
assert t.count(") {") >= 1 and "implements" not in t
f.write_text(t.replace(") {", ") implements java.io.Serializable {", 1), encoding="utf-8")
c = J / "global/security/ratelimit/FixedWindowCounter.java"
sig = {"increment": ("int", "String key", "key"), "tryAcquire": ("boolean", "String key, int limit", "key, limit"), "release": ("void", "String key", "key"), "current": ("int", "String key", "key"), "reset": ("void", "String key", "key")}
lua = {"increment": "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[2]) end; return n",
       "tryAcquire": "local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return 0 end; redis.call('INCR',KEYS[1]); if redis.call('TTL',KEYS[1])<0 then redis.call('EXPIRE',KEYS[1],ARGV[2]) end; return 1",
       "release": "if tonumber(redis.call('GET',KEYS[1]) or '0')>0 then redis.call('DECR',KEYS[1]) end; return 0",
       "current": "return tonumber(redis.call('GET',KEYS[1]) or '0')", "reset": "return redis.call('DEL',KEYS[1])"}
rs = []
for n, (ret, args, call) in sig.items():
    head = f"public {ret} {n}({args}) {{"
    lim = "limit" if "limit" in args else "0"
    local = f"{n}Local({call})"
    body = {"int": f"return (int) r;", "boolean": "return r == 1;", "void": "return;"}[ret]
    fall = f"return {local};" if ret != "void" else f"{local}; return;"
    rs.append((head, f'''{head}
        if (REDIS != null) {{
            try {{
                long r = REDIS.execute(new org.springframework.data.redis.core.script.DefaultRedisScript<>("{lua[n]}", Long.class),
                        java.util.List.of(name + key), String.valueOf({lim}), String.valueOf(windowSeconds));
                {body}
            }} catch (RuntimeException e) {{
                if (!FALLBACK) {{ throw e; }}
            }}
        }}
        {fall}
    }}

    private {ret} {n}Local({args}) {{'''))
ed(c, *rs, ("    private final int windowSeconds;\n", '''    private final int windowSeconds;
    public static volatile org.springframework.data.redis.core.StringRedisTemplate REDIS;
    private static final boolean FALLBACK = !"off".equals(System.getenv("LAB_FALLBACK"));
    private final String name;
'''), ("        this.windowSeconds = windowSeconds;\n", '''        this.windowSeconds = windowSeconds;
        this.name = "limit:" + StackWalker.getInstance(StackWalker.Option.RETAIN_CLASS_REFERENCE).getCallerClass().getSimpleName().split("\\\\$")[0] + ":" + windowSeconds + ":";
'''))
(J / "global/config/LabSharedStore.java").write_text('''package com.shadowfit.global.config;

import com.shadowfit.global.security.ratelimit.FixedWindowCounter;
import org.slf4j.LoggerFactory;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Duration;
import java.util.Collection;
import java.util.Set;
import java.util.concurrent.Callable;

@Configuration
public class LabSharedStore {
    private static final Set<String> NAMES = Set.of("feedbackTemplates", "exercises", "exerciseReferences");

    @Bean
    CacheManager cacheManager(RedisConnectionFactory f, StringRedisTemplate t) {
        if (!"redis".equals(System.getenv("LAB_STORE"))) {
            CaffeineCacheManager m = new CaffeineCacheManager();
            m.setCacheSpecification("expireAfterWrite=1h,maximumSize=500,recordStats");
            m.setCacheNames(NAMES);
            return m;
        }
        FixedWindowCounter.REDIS = t;
        RedisCacheManager redis = RedisCacheManager.builder(f)
                .cacheDefaults(RedisCacheConfiguration.defaultCacheConfig(getClass().getClassLoader()).entryTtl(Duration.ofHours(1)))
                .initialCacheNames(NAMES).build();
        redis.afterPropertiesSet();
        if ("off".equals(System.getenv("LAB_FALLBACK"))) {
            return redis;
        }
        return new CacheManager() {
            public Cache getCache(String n) { Cache c = redis.getCache(n); return c == null ? null : new Safe(c); }
            public Collection<String> getCacheNames() { return redis.getCacheNames(); }
        };
    }

    /** Redis 가 안 되면 캐시가 없는 것처럼 동작한다. */
    record Safe(Cache c) implements Cache {
        private void quiet(String what, Runnable r) {
            try { r.run(); } catch (RuntimeException e) { LoggerFactory.getLogger(Safe.class).warn("캐시 {} 실패 ({}): {}", what, c.getName(), e.toString()); }
        }
        public String getName() { return c.getName(); }
        public Object getNativeCache() { return c.getNativeCache(); }
        public ValueWrapper get(Object k) {
            ValueWrapper[] v = new ValueWrapper[1];
            quiet("읽기", () -> v[0] = c.get(k));
            return v[0];
        }
        @SuppressWarnings("unchecked")
        public <T> T get(Object k, Class<T> t) { ValueWrapper v = get(k); return v == null ? null : (T) v.get(); }
        @SuppressWarnings("unchecked")
        public <T> T get(Object k, Callable<T> loader) {
            ValueWrapper hit;
            try { hit = c.get(k); } catch (RuntimeException e) { return load(k, loader); }
            if (hit != null) { return (T) hit.get(); }
            T v = load(k, loader);
            put(k, v);
            return v;
        }
        private <T> T load(Object k, Callable<T> loader) {
            try { return loader.call(); } catch (Exception e) { throw new ValueRetrievalException(k, loader, e); }
        }
        public void put(Object k, Object v) { quiet("쓰기", () -> c.put(k, v)); }
        public void evict(Object k) { quiet("지우기", () -> c.evict(k)); }
        public void clear() { quiet("비우기", c::clear); }
    }
}
''', encoding="utf-8")
