package com.shadowfit.service.member.social;

import com.shadowfit.global.error.BusinessException;
import com.shadowfit.global.error.ErrorCode;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.LocatorAdapter;
import io.jsonwebtoken.ProtectedHeader;
import io.jsonwebtoken.security.Jwk;
import io.jsonwebtoken.security.Jwks;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.security.Key;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 제공자의 공개키(JWKS)로 ID 토큰을 확인하는 공통 부분 — 서명·{@code iss}·{@code aud}·{@code exp}. 구글과 애플이 쓴다. */
@Slf4j
abstract class JwksIdTokenVerifier implements SocialTokenVerifier {

    /** 모르는 kid 를 담은 토큰을 계속 보내 제공자를 두드리게 하지 못하도록, 다시 받는 간격의 하한. */
    private static final Duration MIN_REFETCH = Duration.ofMinutes(1);

    private final RestClient restClient;
    private final Clock clock;

    private volatile Map<String, Key> keys = Map.of();
    private Instant fetchedAt = Instant.MIN;

    JwksIdTokenVerifier(RestClient restClient, Clock clock) {
        this.restClient = restClient;
        this.clock = clock;
    }

    protected abstract List<String> clientIds();

    protected abstract Set<String> issuers();

    protected abstract String jwksUrl();

    @Override
    public SocialIdentity verify(String token) {
        var clientIds = clientIds().stream().filter(id -> !id.isBlank()).toList();
        if (clientIds.isEmpty()) {
            throw new BusinessException(ErrorCode.SOCIAL_LOGIN_UNAVAILABLE);
        }
        Claims claims;
        try {
            claims = Jwts.parser()
                    .keyLocator(new LocatorAdapter<Key>() {
                        @Override
                        protected Key locate(ProtectedHeader header) {
                            return keyFor(header.getKeyId());
                        }
                    })
                    .clock(() -> Date.from(clock.instant()))
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
        } catch (JwtException | IllegalArgumentException e) {
            throw new BusinessException(ErrorCode.SOCIAL_TOKEN_INVALID);
        }
        // exp 는 파서가 «있으면» 검사한다 — 없는 토큰은 받지 않는다.
        if (claims.getExpiration() == null || !issuers().contains(claims.getIssuer())
                || claims.getAudience() == null || claims.getAudience().stream().noneMatch(clientIds::contains)
                || claims.getSubject() == null) {
            throw new BusinessException(ErrorCode.SOCIAL_TOKEN_INVALID);
        }
        Object verified = claims.get("email_verified");
        return new SocialIdentity(provider(), claims.getSubject(), claims.get("email", String.class),
                Boolean.TRUE.equals(verified) || "true".equals(verified));
    }

    private Key keyFor(String kid) {
        if (kid == null) {
            throw new BusinessException(ErrorCode.SOCIAL_TOKEN_INVALID);
        }
        Key key = keys.get(kid);
        if (key == null) {
            key = refetch().get(kid);
        }
        if (key == null) {
            throw new BusinessException(ErrorCode.SOCIAL_TOKEN_INVALID);
        }
        return key;
    }

    private synchronized Map<String, Key> refetch() {
        Instant now = clock.instant();
        if (!keys.isEmpty() && Duration.between(fetchedAt, now).compareTo(MIN_REFETCH) < 0) {
            return keys;
        }
        try {
            String body = restClient.get().uri(jwksUrl()).retrieve().body(String.class);
            Map<String, Key> fresh = new HashMap<>();
            for (Jwk<?> jwk : Jwks.setParser().build().parse(body).getKeys()) {
                fresh.put(jwk.getId(), jwk.toKey());
            }
            keys = Map.copyOf(fresh);
            fetchedAt = now;
            return keys;
        } catch (RestClientException | JwtException | IllegalArgumentException e) {
            log.warn("{} 공개키를 받지 못했다: {}", provider(), e.toString());
            throw new BusinessException(ErrorCode.SOCIAL_LOGIN_UNAVAILABLE);
        }
    }
}
