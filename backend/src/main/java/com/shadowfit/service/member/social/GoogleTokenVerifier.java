package com.shadowfit.service.member.social;

import com.shadowfit.model.member.SocialProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.List;
import java.util.Set;

/** 구글 ID 토큰 검증. <a href="https://developers.google.com/identity/gsi/web/guides/verify-google-id-token">구글 문서</a> */
@Component
public class GoogleTokenVerifier extends JwksIdTokenVerifier {

    private static final Set<String> ISSUERS = Set.of("accounts.google.com", "https://accounts.google.com");

    private final SocialProperties properties;

    public GoogleTokenVerifier(SocialProperties properties, RestClient socialRestClient, Clock clock) {
        super(socialRestClient, clock);
        this.properties = properties;
    }

    @Override
    public SocialProvider provider() {
        return SocialProvider.GOOGLE;
    }

    @Override
    protected List<String> clientIds() {
        return properties.getGoogle().getClientIds();
    }

    @Override
    protected Set<String> issuers() {
        return ISSUERS;
    }

    @Override
    protected String jwksUrl() {
        return properties.getGoogle().getJwksUrl();
    }
}
