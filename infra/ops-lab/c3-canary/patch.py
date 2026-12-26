"""시험 사본의 백엔드에 «일부 요청을 500 으로 실패시키는» 필터를 넣는다: patch.py <저장소 사본>. 비율은 /lab/rate 파일에서 요청마다 읽는다. 제품 코드가 아니다."""
import sys
from pathlib import Path

(Path(sys.argv[1]) / "backend/src/main/java/com/shadowfit/global/config/LabErrorFilter.java").write_text('''package com.shadowfit.global.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.ThreadLocalRandom;

// 요청 지표(ServerHttpObservationFilter, HIGHEST_PRECEDENCE + 1) 안쪽 — 실패가 평소처럼 지표에 잡힌다
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class LabErrorFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest q, HttpServletResponse r, FilterChain c) throws ServletException, IOException {
        if (q.getRequestURI().startsWith("/inquiries") && ThreadLocalRandom.current().nextDouble() < Double.parseDouble(Files.readString(Path.of("/lab/rate")).strip())) {
            r.setStatus(500);
            return;
        }
        c.doFilter(q, r);
    }
}
''', encoding="utf-8")
