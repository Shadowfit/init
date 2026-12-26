"""시험 사본의 백엔드에 «서버 사이 알림 전달» 을 넣는다: patch.py <저장소 사본>
내 서버에 붙은 연결에는 지금처럼 바로 보내고, 같은 내용을 Redis 채널에 올려 다른 서버가 자기 연결에 보낸다.
Redis 가 죽어도 저장과 내 서버의 전달은 그대로 되게 했다. 제품 코드가 아니다 — Claude 선택(사용자 미확정): 이 구조, Redis 응답 한도 500ms.
"""
import re, sys
from pathlib import Path

b = Path(sys.argv[1]) / "backend"
g = b / "build.gradle"
t = g.read_text(encoding="utf-8")
dep = "\timplementation 'org.springframework.boot:spring-boot-starter-websocket'\n"
assert t.count(dep) == 1
g.write_text(t.replace(dep, dep + "\timplementation 'org.springframework.boot:spring-boot-starter-data-redis'\n"), encoding="utf-8")

d = b / "src/main/java/com/shadowfit/service/group"
r = d / "GroupSocketRegistry.java"
t = r.read_text(encoding="utf-8")
for name, args, call in (("broadcast", "Long groupId, String json", 'groupId, json'), ("sendToMember", "Long memberId, String json", 'memberId, json'), ("disconnectMember", "Long memberId", 'memberId, ""')):
    old = f"public void {name}({args}) {{"
    assert t.count(old) == 1, name
    local = call.replace(', ""', "")
    t = t.replace(old, f'public void {name}({args}) {{\n        {name}Local({local});\n        bridge.publish("{name}", {call});\n    }}\n\n    void {name}Local({args}) {{')
head = "public class GroupSocketRegistry {\n"
assert t.count(head) == 1
r.write_text(t.replace(head, head + "\n    @org.springframework.beans.factory.annotation.Autowired\n    private GroupSocketBridge bridge;\n"), encoding="utf-8")
(d / "GroupSocketBridge.java").write_text('''package com.shadowfit.service.group;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

@Component
public class GroupSocketBridge {
    static final String CHANNEL = "group-socket";
    private final String me = UUID.randomUUID().toString();
    private final StringRedisTemplate redis;
    private final ObjectProvider<GroupSocketRegistry> registry;

    public GroupSocketBridge(StringRedisTemplate redis, ObjectProvider<GroupSocketRegistry> registry) {
        this.redis = redis;
        this.registry = registry;
    }

    void publish(String kind, Long id, String json) {
        try {
            redis.convertAndSend(CHANNEL, me + "|" + kind + "|" + id + "|" + json);
        } catch (RuntimeException e) {
            org.slf4j.LoggerFactory.getLogger(getClass()).warn("다른 서버로 알림 전달 실패 ({} {}): {}", kind, id, e.toString());
        }
    }

    void receive(String body) {
        String[] p = body.split("\\\\|", 4);
        if (p[0].equals(me)) {
            return;
        }
        Long id = Long.valueOf(p[2]);
        switch (p[1]) {
            case "broadcast" -> registry.getObject().broadcastLocal(id, p[3]);
            case "sendToMember" -> registry.getObject().sendToMemberLocal(id, p[3]);
            default -> registry.getObject().disconnectMemberLocal(id);
        }
    }

    @Configuration
    static class Listener {
        @Bean
        RedisMessageListenerContainer groupSocketListener(RedisConnectionFactory f, GroupSocketBridge bridge) {
            RedisMessageListenerContainer c = new RedisMessageListenerContainer();
            c.setConnectionFactory(f);
            c.addMessageListener((m, p) -> bridge.receive(new String(m.getBody(), StandardCharsets.UTF_8)), new ChannelTopic(CHANNEL));
            return c;
        }
    }
}
''', encoding="utf-8")
