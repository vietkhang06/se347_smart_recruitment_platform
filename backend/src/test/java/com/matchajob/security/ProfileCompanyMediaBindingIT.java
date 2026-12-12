package com.matchajob.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.MatchaJobApplication;
import com.matchajob.user.model.Company;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.CompanyRepository;
import com.matchajob.user.repository.UserRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
@DisplayName("P7-18: Name Persistence, Profile/Company Updates & Media Binding IT")
class ProfileCompanyMediaBindingIT {

    private static final byte[] PNG_MAGIC_BYTES = new byte[]{
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D
    };

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private CompanyRepository companyRepository;

    private String login(String email, String password) throws Exception {
        String json = mockMvc.perform(post("/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(json).get("access_token").asText();
    }

    private UUID uploadImage(String bearer, String mediaType, UUID companyId) throws Exception {
        MockMultipartFile file = new MockMultipartFile("file", "img.png", "image/png", PNG_MAGIC_BYTES);
        var req = multipart("/v1/media/upload")
                .file(file)
                .param("media_type", mediaType)
                .header(HttpHeaders.AUTHORIZATION, bearer);
        if (companyId != null) {
            req.param("company_id", companyId.toString());
        }
        String resp = mockMvc.perform(req)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNotEmpty())
                .andExpect(jsonPath("$.public_url").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        return UUID.fromString(objectMapper.readTree(resp).get("id").asText());
    }

    @Test
    @DisplayName("1. Register with full_name persists name and supports avatar bind/replace/clear with reload")
    void registerNameAndUserAvatarBinding_persistsAcrossReload() throws Exception {
        String email = "p718.cand." + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        mockMvc.perform(post("/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass#2026!",
                                "role", "CANDIDATE",
                                "full_name", "Pham Phuc Khang"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.full_name").value("Pham Phuc Khang"));

        String bearer = "Bearer " + login(email, "StrongPass#2026!");

        // Upload & bind avatar 1
        UUID avatar1 = uploadImage(bearer, "user_avatar", null);
        mockMvc.perform(patch("/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "full_name", "Khang Updated",
                                "avatar_media_id", avatar1.toString()
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.full_name").value("Khang Updated"))
                .andExpect(jsonPath("$.avatar_media_id").value(avatar1.toString()))
                .andExpect(jsonPath("$.avatar_url").value("/api/v1/media/" + avatar1));

        // Reload GET /v1/users/me & GET /v1/media/{id}
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.full_name").value("Khang Updated"))
                .andExpect(jsonPath("$.avatar_media_id").value(avatar1.toString()));

        mockMvc.perform(get("/v1/media/{id}", avatar1))
                .andExpect(status().isOk());

        // Replace with avatar 2
        UUID avatar2 = uploadImage(bearer, "user_avatar", null);
        mockMvc.perform(patch("/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("avatar_media_id", avatar2.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatar_media_id").value(avatar2.toString()));

        // Omitting avatar_media_id preserves avatar2
        mockMvc.perform(patch("/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"phone\":\"+84901234567\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatar_media_id").value(avatar2.toString()));

        // Explicit null clears both avatar_media_id and avatar_url
        mockMvc.perform(patch("/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"avatar_media_id\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatar_media_id").doesNotExist())
                .andExpect(jsonPath("$.avatar_url").doesNotExist());
    }

    @Test
    @DisplayName("2. Company logo/cover bind, replace, clear (null), omitted preservation, and cross-owner rejection")
    void companyMediaBindingAndSecurityChecks() throws Exception {
        String emp1Email = "p718.emp1." + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
        String emp2Email = "p718.emp2." + UUID.randomUUID().toString().substring(0, 8) + "@example.com";

        mockMvc.perform(post("/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", emp1Email, "password", "StrongPass#2026!", "role", "EMPLOYER", "full_name", "Emp One"))))
                .andExpect(status().isCreated());
        mockMvc.perform(post("/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", emp2Email, "password", "StrongPass#2026!", "role", "EMPLOYER", "full_name", "Emp Two"))))
                .andExpect(status().isCreated());

        String emp1Bearer = "Bearer " + login(emp1Email, "StrongPass#2026!");
        String emp2Bearer = "Bearer " + login(emp2Email, "StrongPass#2026!");

        // Create Company 1
        String compJson = mockMvc.perform(post("/v1/companies")
                        .header(HttpHeaders.AUTHORIZATION, emp1Bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Matcha Media Corp\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        UUID company1Id = UUID.fromString(objectMapper.readTree(compJson).get("id").asText());

        // Upload logo & cover for Company 1
        UUID logoId = uploadImage(emp1Bearer, "company_logo", company1Id);
        UUID coverId = uploadImage(emp1Bearer, "company_cover", company1Id);

        // PATCH binds logo & cover while preserving omitted name
        mockMvc.perform(patch("/v1/companies/{id}", company1Id)
                        .header(HttpHeaders.AUTHORIZATION, emp1Bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "logo_media_id", logoId.toString(),
                                "cover_media_id", coverId.toString()
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Matcha Media Corp"))
                .andExpect(jsonPath("$.logo_media_id").value(logoId.toString()))
                .andExpect(jsonPath("$.cover_media_id").value(coverId.toString()));

        // Reload GET /v1/companies/{id}
        mockMvc.perform(get("/v1/companies/{id}", company1Id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.logo_media_id").value(logoId.toString()))
                .andExpect(jsonPath("$.cover_media_id").value(coverId.toString()));

        // Negative: invalid media_id -> 404; wrong media_type (using coverId for logo_media_id) -> 400
        mockMvc.perform(patch("/v1/companies/{id}", company1Id)
                        .header(HttpHeaders.AUTHORIZATION, emp1Bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"logo_media_id\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isNotFound());

        mockMvc.perform(patch("/v1/companies/{id}", company1Id)
                        .header(HttpHeaders.AUTHORIZATION, emp1Bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"logo_media_id\":\"" + coverId + "\"}"))
                .andExpect(status().isBadRequest());

        // Negative: Emp2 uploading/binding Emp1's company or media -> 403 and DB state unchanged
        UUID emp2Avatar = uploadImage(emp2Bearer, "user_avatar", null);
        mockMvc.perform(patch("/v1/users/me")
                        .header(HttpHeaders.AUTHORIZATION, emp1Bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"avatar_media_id\":\"" + emp2Avatar + "\"}"))
                .andExpect(status().isForbidden());

        User emp1 = userRepository.findByEmail(emp1Email).orElseThrow();
        assertThat(emp1.getAvatarMediaId()).isNull();

        // Negative: Privileged fields on PATCH /v1/companies/{id} are ignored
        mockMvc.perform(patch("/v1/companies/{id}", company1Id)
                        .header(HttpHeaders.AUTHORIZATION, emp1Bearer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"is_verified\":true,\"owner_id\":\"" + UUID.randomUUID() + "\",\"logo_media_id\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.is_verified").value(false))
                .andExpect(jsonPath("$.logo_media_id").doesNotExist());

        Company reloaded = companyRepository.findById(company1Id).orElseThrow();
        assertThat(reloaded.getIsVerified()).isFalse();
        assertThat(reloaded.getOwnerId()).isEqualTo(emp1.getId());
        assertThat(reloaded.getLogoMediaId()).isNull();
        assertThat(reloaded.getCoverMediaId()).isEqualTo(coverId);
    }
}
