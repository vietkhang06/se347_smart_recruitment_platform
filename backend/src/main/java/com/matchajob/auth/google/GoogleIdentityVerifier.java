package com.matchajob.auth.google;

public interface GoogleIdentityVerifier {

    record GoogleIdentity(
            String sub,
            String email,
            boolean emailVerified,
            String fullName,
            String pictureUrl,
            String nonce
    ) {
    }

    GoogleIdentity verifyIdToken(String idToken, String expectedNonce);

    String exchangeCodeForIdToken(String code, String codeVerifier, String redirectUri);
}
