package com.matchajob.auth.google;

import lombok.Getter;
import lombok.Setter;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Getter
@Setter
@ToString
@Component
@ConfigurationProperties(prefix = "app.auth.google")
public class GoogleOAuthProperties {

    private boolean enabled = false;

    private String clientId = "";

    @ToString.Exclude
    private String clientSecret = "";

    private String redirectUri = "http://localhost:5173/auth/google/callback";

    private String allowedRedirectUris = "";

    private String jwksUri = "https://www.googleapis.com/oauth2/v3/certs";

    private String tokenUri = "https://oauth2.googleapis.com/token";

    private boolean allowVerifiedEmailLink = false;
}
