package com.shadowfit.service.member.social;

import com.shadowfit.model.member.SocialProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.List;
import java.util.Set;

/** Apple identity token 검증. {@code aud} 는 iOS 앱의 번들 id 다. */
@Component
public class AppleTokenVerifier extends JwksIdTokenVerifier {

    private static final Set<String> ISSUERS = Set.of("https://appleid.apple.com");

    private final SocialProperties properties;

    public AppleTokenVerifier(SocialProperties properties, RestClient socialRestClient, Clock clock) {
        super(socialRestClient, clock);
        this.properties = properties;
    }

    @Override
    public SocialProvider provider() {
        return SocialProvider.APPLE;
    }

    @Override
    protected List<String> clientIds() {
        return properties.getApple().getClientIds();
    }

    @Override
    protected Set<String> issuers() {
        return ISSUERS;
    }

    @Override
    protected String jwksUrl() {
        return properties.getApple().getJwksUrl();
    }
}
