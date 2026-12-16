package com.matchajob.auth.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.ToString;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class GoogleAuthRequest {

    @ToString.Exclude
    @JsonProperty("id_token")
    @JsonAlias("idToken")
    private String idToken;

    @ToString.Exclude
    private String code;

    @ToString.Exclude
    @JsonProperty("code_verifier")
    @JsonAlias("codeVerifier")
    private String codeVerifier;

    @JsonProperty("redirect_uri")
    @JsonAlias("redirectUri")
    @Size(max = 500)
    private String redirectUri;

    private String state;

    private String nonce;

    private String role;

    @JsonProperty("full_name")
    @JsonAlias({"fullName", "name"})
    @Size(max = 150)
    private String fullName;
}
