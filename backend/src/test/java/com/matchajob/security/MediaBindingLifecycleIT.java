package com.matchajob.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.MatchaJobApplication;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MediaBindingLifecycleIT {
    @TempDir
    static Path uploads;

    @DynamicPropertySource
    static void mediaDirectories(DynamicPropertyRegistry properties) {
        properties.add("matchajob.media.upload-dir", () -> uploads.toString());
        properties.add("matchajob.media.directory", () -> uploads.toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtTokenProvider tokens;
    @Autowired TransactionTemplate transaction;

    private final List<UUID> users = new ArrayList<>();

    enum Kind {
        AVATAR("user_avatar", "avatar", "avatar_media_id", "avatar_url"),
        LOGO("company_logo", "company_logo", "logo_media_id", "logo_url"),
        COVER("company_cover", "company_cover", "cover_media_id", "cover_image_url");

        final String type;
        final String purpose;
        final String idField;
        final String urlField;

        Kind(String type, String purpose, String idField, String urlField) {
            this.type = type;
            this.purpose = purpose;
            this.idField = idField;
            this.urlField = urlField;
        }
    }

    record Actor(UUID id, String bearer, UUID company) {}
    record Image(UUID id, String url, boolean purposeUpload) {}

    @AfterEach
    void cleanDatabase() {
        for (UUID id : users) {
            jdbc.update("DELETE FROM companies WHERE owner_id = ?", id);
        }
        for (UUID id : users) {
            jdbc.update("DELETE FROM media_objects WHERE owner_id = ?", id);
            jdbc.update("DELETE FROM users WHERE id = ?", id);
        }
    }

    @ParameterizedTest
    @EnumSource(Kind.class)
    void checksRoleOwnerAndPurposeAndKeepsOldImageOnFailure(Kind kind) throws Exception {
        Actor actor = actor(kind != Kind.AVATAR);
        Actor foreign = actor(kind != Kind.AVATAR);
        Image current = upload(actor, kind, false);
        bind(actor, kind, current).andExpect(status().isOk());

        Image foreignImage = upload(foreign, kind, false);
        bind(actor, kind, foreignImage).andExpect(status().isForbidden());
        update(actor, kind, Map.of(kind.urlField, "http://localhost" + foreignImage.url())).andExpect(status().isForbidden());
        deleteAs(foreign, current).andExpect(status().isForbidden());

        Image wrongPurpose = upload(kind == Kind.AVATAR ? actor(true) : actor,
                kind == Kind.LOGO ? Kind.COVER : Kind.LOGO, false);
        bind(actor, kind, wrongPurpose).andExpect(status().isBadRequest());
        update(actor, kind, Map.of(kind.idField, UUID.randomUUID())).andExpect(status().isNotFound());

        Image deleted = upload(actor, kind, false);
        deleteAs(actor, deleted).andExpect(status().isNoContent());
        bind(actor, kind, deleted).andExpect(status().isNotFound());
        update(actor, kind, Map.of(kind.urlField, deleted.url())).andExpect(status().isNotFound());

        Image missingFile = upload(actor, kind, false);
        String storageKey = jdbc.queryForObject("SELECT storage_key FROM media_assets WHERE id = ?",
                String.class, missingFile.id());
        Files.delete(uploads.resolve(storageKey));
        bind(actor, kind, missingFile).andExpect(status().isNotFound());
        assertBound(actor, kind, current);

        deleteAs(actor, current).andExpect(status().isConflict());
        Image replacement = upload(actor, kind, false);
        bind(actor, kind, replacement).andExpect(status().isOk());
        assertBound(actor, kind, replacement);
        mvc.perform(get(contentPath(current))).andExpect(status().isNotFound());
        deleteAs(actor, current).andExpect(status().isNoContent());
        clearAndDelete(actor, kind, replacement);
    }

    @Test
    void companyPatchRollsBackValidLogoWhenCoverIsRejectedAndRetainsMemberAccess() throws Exception {
        Actor employer = actor(true);
        Actor candidate = actor(false);
        Actor otherEmployer = actor(true);
        Image logo = upload(employer, Kind.LOGO, false);
        Image cover = upload(employer, Kind.COVER, false);
        update(employer, Kind.LOGO, Map.of(Kind.LOGO.idField, logo.id(), Kind.COVER.idField, cover.id()))
                .andExpect(status().isOk());

        Image newLogo = upload(employer, Kind.LOGO, false);
        update(employer, Kind.LOGO, Map.of(Kind.LOGO.idField, newLogo.id(), Kind.COVER.idField, newLogo.id()))
                .andExpect(status().isBadRequest());
        assertBound(employer, Kind.LOGO, logo);
        assertBound(employer, Kind.COVER, cover);

        Actor candidateAtCompany = new Actor(candidate.id(), candidate.bearer(), employer.company());
        bind(candidateAtCompany, Kind.LOGO, newLogo).andExpect(status().isForbidden());
        mvc.perform(multipart("/v1/media/upload").file(png()).param("media_type", Kind.LOGO.type)
                        .param("company_id", employer.company().toString())
                        .header(HttpHeaders.AUTHORIZATION, candidate.bearer()))
                .andExpect(status().isForbidden());
        Actor member = new Actor(otherEmployer.id(), otherEmployer.bearer(), employer.company());
        jdbc.update("INSERT INTO company_members(company_id,user_id,role,joined_at) VALUES (?,?,'member',now())",
                employer.company(), member.id());
        bind(member, Kind.LOGO, newLogo).andExpect(status().isOk());
        assertBound(employer, Kind.LOGO, newLogo);
        mvc.perform(get(contentPath(logo))).andExpect(status().isNotFound());
        deleteAs(member, newLogo).andExpect(status().isForbidden());
    }

    @ParameterizedTest
    @EnumSource(Kind.class)
    void checksOwnershipAndPurposeForUrlBindings(Kind kind) throws Exception {
        Actor actor = actor(true);
        Actor foreign = actor(true);
        Image current = upload(actor, kind, true);
        bind(actor, kind, current).andExpect(status().isOk());
        bind(actor, kind, upload(foreign, kind, true)).andExpect(status().isForbidden());
        bind(actor, kind, upload(actor, kind == Kind.LOGO ? Kind.COVER : Kind.LOGO, true))
                .andExpect(status().isBadRequest());
        update(actor, kind, Map.of(kind.urlField, "/api/v1/media/" + UUID.randomUUID() + "/content"))
                .andExpect(status().isNotFound());
        Image deleted = upload(actor, kind, true);
        deleteAs(actor, deleted).andExpect(status().isNoContent());
        bind(actor, kind, deleted).andExpect(status().isNotFound());
        assertBound(actor, kind, current);
        deleteAs(actor, current).andExpect(status().isConflict());
        Image replacement = upload(actor, kind, true);
        bind(actor, kind, replacement).andExpect(status().isOk());
        mvc.perform(get(contentPath(current))).andExpect(status().isNotFound());
        clearAndDelete(actor, kind, replacement);
    }

    @Test
    void unchangedUrlSurvivesMemberUpdateAndSharedMediaIsRetiredOnlyAfterTheLastClear() throws Exception {
        Actor owner = actor(true);
        Actor colleague = actor(true);
        jdbc.update("INSERT INTO company_members(company_id,user_id,role,joined_at) VALUES (?,?,'member',now())",
                owner.company(), colleague.id());
        Actor member = new Actor(colleague.id(), colleague.bearer(), owner.company());
        Image logo = upload(owner, Kind.LOGO, true);
        bind(owner, Kind.LOGO, logo).andExpect(status().isOk());

        var created = mvc.perform(post("/v1/companies").header(HttpHeaders.AUTHORIZATION, owner.bearer())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("name", "Shared logo QA", "logo_url", logo.url()))))
                .andExpect(status().isCreated());
        UUID secondCompany = UUID.fromString(body(created).get("id").asText());
        Actor anotherCompany = new Actor(owner.id(), owner.bearer(), secondCompany);

        update(member, Kind.LOGO, Map.of("address", "Địa chỉ QA", "logo_url", logo.url()))
                .andExpect(status().isOk());
        assertThat(profile(owner, Kind.LOGO).path("address").asText()).isEqualTo("Địa chỉ QA");
        bind(member, Kind.LOGO, upload(colleague, Kind.LOGO, true)).andExpect(status().isOk());
        assertBound(anotherCompany, Kind.LOGO, logo);
        deleteAs(owner, logo).andExpect(status().isConflict());
        clearAndDelete(anotherCompany, Kind.LOGO, logo);
    }

    @ParameterizedTest
    @EnumSource(Kind.class)
    void keepsExternalUrlsWithSpacesAndPipes(Kind kind) throws Exception {
        Actor actor = actor(kind != Kind.AVATAR);
        String url = "https://cdn.example.test/my image.png?variant=original|large";
        update(actor, kind, Map.of(kind.urlField, url)).andExpect(status().isOk());
        assertThat(profile(actor, kind).path(kind.urlField).asText()).isEqualTo(url);
    }

    @ParameterizedTest
    @EnumSource(Kind.class)
    void concurrentBindAndDeleteSerializeInBothOrders(Kind kind) throws Exception {
        Actor actor = actor(kind != Kind.AVATAR);
        for (boolean purposeUpload : List.of(false, true)) {
            Image boundFirst = upload(actor, kind, purposeUpload);
            assertThat(orderedRace(() -> code(bind(actor, kind, boundFirst)), () -> code(deleteAs(actor, boundFirst))))
                    .containsExactly(200, 409);
            assertBound(actor, kind, boundFirst);
            clearAndDelete(actor, kind, boundFirst);

            Image deletedFirst = upload(actor, kind, purposeUpload);
            assertThat(orderedRace(() -> code(deleteAs(actor, deletedFirst)), () -> code(bind(actor, kind, deletedFirst))))
                    .containsExactly(204, 404);
            assertThat(profile(actor, kind).path(kind.urlField).isTextual()).isFalse();
            mvc.perform(get(contentPath(deletedFirst))).andExpect(status().isNotFound());
        }
    }

    private List<Integer> orderedRace(Callable<Integer> first, Callable<Integer> second) throws Exception {
        var firstHasLock = new CountDownLatch(1);
        var secondStarted = new CountDownLatch(1);
        var commitFirst = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var firstResult = pool.submit(() -> transaction.execute(tx -> {
                int status = assertDoesNotThrow(first::call);
                firstHasLock.countDown();
                assertThat(assertDoesNotThrow(() -> commitFirst.await(10, TimeUnit.SECONDS))).isTrue();
                return status;
            }));
            try {
                assertThat(firstHasLock.await(10, TimeUnit.SECONDS)).isTrue();
                var secondResult = pool.submit(() -> {
                    secondStarted.countDown();
                    return second.call();
                });
                assertThat(secondStarted.await(5, TimeUnit.SECONDS)).isTrue();
                assertThrows(TimeoutException.class, () -> secondResult.get(250, TimeUnit.MILLISECONDS));
                commitFirst.countDown();
                return List.of(firstResult.get(5, TimeUnit.SECONDS), secondResult.get(5, TimeUnit.SECONDS));
            } finally {
                commitFirst.countDown();
            }
        }
    }

    private Actor actor(boolean employer) throws Exception {
        UUID id = UUID.randomUUID();
        users.add(id);
        jdbc.update("""
                INSERT INTO users(id,email,password_hash,full_name,role,status,is_verified)
                VALUES (?,?,?,'P8 QA',?,'active',true)
                """, id, id + "@example.test", "test-only", employer ? "employer" : "candidate");
        String bearer = "Bearer " + tokens.generateToken(id);
        UUID company = null;
        if (employer) {
            var response = mvc.perform(post("/v1/companies").header(HttpHeaders.AUTHORIZATION, bearer)
                            .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"P8 QA Company\"}"))
                    .andExpect(status().isCreated());
            company = UUID.fromString(body(response).get("id").asText());
        }
        return new Actor(id, bearer, company);
    }

    private Image upload(Actor actor, Kind kind, boolean purposeUpload) throws Exception {
        var request = multipart(purposeUpload ? "/v1/media" : "/v1/media/upload").file(png())
                .header(HttpHeaders.AUTHORIZATION, actor.bearer());
        if (purposeUpload) {
            request.param("purpose", kind.purpose);
        } else {
            request.param("media_type", kind.type);
            if (kind != Kind.AVATAR) request.param("company_id", actor.company().toString());
        }
        JsonNode response = body(mvc.perform(request).andExpect(status().isCreated()));
        return new Image(UUID.fromString(response.get("id").asText()),
                response.get(purposeUpload ? "url" : "public_url").asText(), purposeUpload);
    }

    private ResultActions bind(Actor actor, Kind kind, Image image) throws Exception {
        return image.purposeUpload()
                ? update(actor, kind, Map.of(kind.urlField, image.url()))
                : update(actor, kind, Map.of(kind.idField, image.id()));
    }

    private ResultActions update(Actor actor, Kind kind, Map<String, ?> fields) throws Exception {
        return mvc.perform(patch(profilePath(actor, kind)).header(HttpHeaders.AUTHORIZATION, actor.bearer())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(fields)));
    }

    private void clearAndDelete(Actor actor, Kind kind, Image image) throws Exception {
        update(actor, kind, Collections.singletonMap(image.purposeUpload() ? kind.urlField : kind.idField, null))
                .andExpect(status().isOk());
        assertThat(profile(actor, kind).path(kind.urlField).isTextual()).isFalse();
        mvc.perform(get(contentPath(image))).andExpect(status().isNotFound());
        deleteAs(actor, image).andExpect(status().isNoContent());
    }

    private void assertBound(Actor actor, Kind kind, Image image) throws Exception {
        JsonNode profile = profile(actor, kind);
        assertThat(profile.path(kind.urlField).asText()).isEqualTo(image.url());
        if (!image.purposeUpload()) assertThat(profile.path(kind.idField).asText()).isEqualTo(image.id().toString());
        mvc.perform(get(contentPath(image))).andExpect(status().isOk()).andExpect(content().bytes(png().getBytes()));
    }

    private JsonNode profile(Actor actor, Kind kind) throws Exception {
        return body(mvc.perform(get(profilePath(actor, kind)).header(HttpHeaders.AUTHORIZATION, actor.bearer()))
                .andExpect(status().isOk()));
    }

    private String profilePath(Actor actor, Kind kind) {
        return kind == Kind.AVATAR ? "/v1/users/me" : "/v1/companies/" + actor.company();
    }

    private String contentPath(Image image) {
        return image.url().substring("/api".length());
    }

    private ResultActions deleteAs(Actor actor, Image image) throws Exception {
        return mvc.perform(delete("/v1/media/{id}", image.id()).header(HttpHeaders.AUTHORIZATION, actor.bearer()));
    }

    private JsonNode body(ResultActions result) throws Exception {
        return json.readTree(result.andReturn().getResponse().getContentAsByteArray());
    }

    private int code(ResultActions result) {
        return result.andReturn().getResponse().getStatus();
    }

    private MockMultipartFile png() throws Exception {
        try (var input = getClass().getResourceAsStream("/media/gk.png")) {
            return new MockMultipartFile("file", "p8.png", "image/png", input.readAllBytes());
        }
    }
}
