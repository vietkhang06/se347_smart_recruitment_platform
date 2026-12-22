package com.matchajob.media.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.media.dto.MediaUploadResponse;
import com.matchajob.media.model.MediaAsset;
import com.matchajob.media.repository.MediaAssetRepository;
import com.matchajob.security.ResourceOwnershipService;
import com.matchajob.user.dto.CompanyResponse;
import com.matchajob.user.dto.UpdateCompanyRequest;
import com.matchajob.user.dto.UpdateCurrentUserRequest;
import com.matchajob.user.dto.UserProfileResponse;
import com.matchajob.user.model.Company;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.CompanyMemberRepository;
import com.matchajob.user.repository.CompanyRepository;
import com.matchajob.user.repository.UserRepository;
import com.matchajob.user.service.CompanyService;
import com.matchajob.user.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Answers;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;

import java.nio.file.Path;
import java.util.Collections;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class MediaAndProfileBindingTest {

    private static final byte[] PNG_HEADER = new byte[]{
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D
    };

    @TempDir
    Path tempDir;

    @Mock
    private MediaAssetRepository mediaAssetRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private CompanyRepository companyRepository;

    @Mock
    private CompanyMemberRepository companyMemberRepository;

    @Mock
    private ResourceOwnershipService resourceOwnershipService;

    @Mock
    private JdbcTemplate jdbc;

    @Mock(answer = Answers.RETURNS_DEEP_STUBS)
    private JdbcClient jdbcClient;

    private MediaService mediaService;
    private UserService userService;
    private CompanyService companyService;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mediaService = new MediaService(mediaAssetRepository, userRepository, resourceOwnershipService, null, jdbc, tempDir.toString());
        userService = new UserService(userRepository, companyMemberRepository, mediaService, false);
        companyService = new CompanyService(companyRepository, companyMemberRepository, userRepository, resourceOwnershipService, jdbcClient, mediaService);
    }

    @Test
    @DisplayName("1. Upload media validates image magic bytes, rejects text payload, and enforces owner check")
    void uploadAndOwnershipChecks() throws Exception {
        UUID ownerId = UUID.randomUUID();
        UUID otherId = UUID.randomUUID();
        User owner = User.builder().id(ownerId).email("u@matchajob.vn").role("candidate").status("active").isVerified(true).build();
        when(userRepository.findById(ownerId)).thenReturn(Optional.of(owner));
        when(mediaAssetRepository.saveAndFlush(any(MediaAsset.class))).thenAnswer(inv -> {
            MediaAsset a = inv.getArgument(0);
            if (a.getId() == null) {
                a.setId(UUID.randomUUID());
            }
            return a;
        });

        MockMultipartFile validPng = new MockMultipartFile("file", "avatar.png", "image/png", PNG_HEADER);
        MediaUploadResponse uploaded = mediaService.uploadMedia(ownerId, validPng, MediaService.TYPE_USER_AVATAR, null);
        assertThat(uploaded.getMediaType()).isEqualTo(MediaService.TYPE_USER_AVATAR);
        assertThat(uploaded.getPublicUrl()).startsWith("/api/v1/media/");

        MockMultipartFile badText = new MockMultipartFile("file", "evil.txt", "text/plain", "not-an-image".getBytes());
        assertThatThrownBy(() -> mediaService.uploadMedia(ownerId, badText, MediaService.TYPE_USER_AVATAR, null))
                .isInstanceOf(IllegalArgumentException.class);

        MediaAsset foreignAsset = MediaAsset.builder()
                .id(uploaded.getId())
                .ownerUserId(ownerId)
                .mediaType(MediaService.TYPE_USER_AVATAR)
                .publicUrl(uploaded.getPublicUrl())
                .build();
        when(mediaAssetRepository.findForUpdateByIdAndDeletedAtIsNull(uploaded.getId())).thenReturn(Optional.of(foreignAsset));

        assertThatThrownBy(() -> mediaService.resolveBinding(otherId, null, MediaService.TYPE_USER_AVATAR, uploaded.getId(), null))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("2. User PATCH binds owned media, preserves omitted fields, clears on null, and ignores privileged fields")
    void userPatch_bindPreserveClearAndIgnorePrivileged() throws Exception {
        UUID userId = UUID.randomUUID();
        UUID mediaId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("cand@matchajob.vn")
                .fullName("Original Name")
                .phone("0901234567")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .build();
        MediaAsset asset = MediaAsset.builder()
                .id(mediaId)
                .ownerUserId(userId)
                .mediaType(MediaService.TYPE_USER_AVATAR)
                .storageKey("avatar.png")
                .publicUrl("/api/v1/media/" + mediaId)
                .build();

        java.nio.file.Files.write(tempDir.resolve("avatar.png"), PNG_HEADER);
        when(userRepository.findForProfileUpdateById(userId)).thenReturn(Optional.of(user));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(mediaAssetRepository.findForUpdateByIdAndDeletedAtIsNull(mediaId)).thenReturn(Optional.of(asset));

        UpdateCurrentUserRequest bindReq = objectMapper.readValue(
                "{\"full_name\":\"New Name\",\"avatar_media_id\":\"" + mediaId + "\",\"role\":\"admin\",\"status\":\"suspended\"}",
                UpdateCurrentUserRequest.class
        );
        UserProfileResponse afterBind = userService.updateCurrentUserProfile(userId, bindReq);
        assertThat(afterBind.getFullName()).isEqualTo("New Name");
        assertThat(afterBind.getPhone()).isEqualTo("0901234567");
        assertThat(afterBind.getAvatarMediaId()).isEqualTo(mediaId);
        assertThat(afterBind.getRole()).isEqualTo("CANDIDATE");

        UpdateCurrentUserRequest clearReq = objectMapper.readValue(
                "{\"avatar_media_id\":null}",
                UpdateCurrentUserRequest.class
        );
        UserProfileResponse afterClear = userService.updateCurrentUserProfile(userId, clearReq);
        assertThat(afterClear.getAvatarMediaId()).isNull();
        assertThat(afterClear.getAvatarUrl()).isNull();
        assertThat(afterClear.getFullName()).isEqualTo("New Name");
    }

    @Test
    @DisplayName("3. Company PATCH binds/clears logo & cover media and blocks foreign company media")
    void companyPatch_bindClearAndRejectForeign() throws Exception {
        UUID employerId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        UUID logoId = UUID.randomUUID();
        UUID foreignLogoId = UUID.randomUUID();

        Company company = Company.builder()
                .id(companyId)
                .ownerId(employerId)
                .name("Matcha Corp")
                .isVerified(false)
                .build();
        MediaAsset ownLogo = MediaAsset.builder()
                .id(logoId)
                .ownerUserId(employerId)
                .companyId(companyId)
                .mediaType(MediaService.TYPE_COMPANY_LOGO)
                .storageKey("logo.png")
                .publicUrl("/api/v1/media/" + logoId)
                .build();
        MediaAsset foreignLogo = MediaAsset.builder()
                .id(foreignLogoId)
                .ownerUserId(UUID.randomUUID())
                .companyId(UUID.randomUUID())
                .mediaType(MediaService.TYPE_COMPANY_LOGO)
                .publicUrl("/api/v1/media/" + foreignLogoId)
                .build();

        java.nio.file.Files.write(tempDir.resolve("logo.png"), PNG_HEADER);
        when(companyRepository.findForProfileUpdateById(companyId)).thenReturn(Optional.of(company));
        when(companyRepository.saveAndFlush(any(Company.class))).thenAnswer(inv -> inv.getArgument(0));
        when(resourceOwnershipService.canEmployerManageCompany(employerId, companyId)).thenReturn(true);
        when(mediaAssetRepository.findForUpdateByIdAndDeletedAtIsNull(logoId)).thenReturn(Optional.of(ownLogo));
        when(mediaAssetRepository.findForUpdateByIdAndDeletedAtIsNull(foreignLogoId)).thenReturn(Optional.of(foreignLogo));

        UpdateCompanyRequest bindLogo = objectMapper.readValue(
                "{\"logo_media_id\":\"" + logoId + "\",\"is_verified\":true}",
                UpdateCompanyRequest.class
        );
        CompanyResponse updated = companyService.updateCompany(employerId, companyId, bindLogo, true);
        assertThat(updated.getLogoMediaId()).isEqualTo(logoId);
        assertThat(updated.getIsVerified()).isFalse();

        UpdateCompanyRequest clearLogo = objectMapper.readValue("{\"logo_media_id\":null}", UpdateCompanyRequest.class);
        CompanyResponse cleared = companyService.updateCompany(employerId, companyId, clearLogo, true);
        assertThat(cleared.getLogoMediaId()).isNull();
        assertThat(cleared.getLogoUrl()).isNull();

        UpdateCompanyRequest stealLogo = objectMapper.readValue(
                "{\"logo_media_id\":\"" + foreignLogoId + "\"}",
                UpdateCompanyRequest.class
        );
        assertThatThrownBy(() -> companyService.updateCompany(employerId, companyId, stealLogo, true))
                .isInstanceOf(AccessDeniedException.class);

        // Precedence fix: logo_media_id: null + non-null logo_url must preserve logo_url (same for cover)
        UpdateCompanyRequest urlWithNullMedia = objectMapper.readValue(
                "{\"logo_media_id\":null,\"logo_url\":\"https://cdn.example.com/logo.png\",\"cover_media_id\":null,\"cover_image_url\":\"https://cdn.example.com/cover.png\"}",
                UpdateCompanyRequest.class
        );
        CompanyResponse withUrls = companyService.updateCompany(employerId, companyId, urlWithNullMedia, true);
        assertThat(withUrls.getLogoUrl()).isEqualTo("https://cdn.example.com/logo.png");
        assertThat(withUrls.getLogoMediaId()).isNull();
        assertThat(withUrls.getCoverImageUrl()).isEqualTo("https://cdn.example.com/cover.png");
        assertThat(withUrls.getCoverMediaId()).isNull();
    }

    @Test
    @DisplayName("4. Media upload boundary/negative cases: >5MB, invalid media_type, candidate company_logo, missing company_id, soft-deleted read")
    void mediaUpload_negativeAndBoundaryCases() {
        UUID candId = UUID.randomUUID();
        User cand = User.builder().id(candId).email("c@matchajob.vn").role("candidate").status("active").isVerified(true).build();
        when(userRepository.findById(candId)).thenReturn(Optional.of(cand));

        byte[] oversized = new byte[5 * 1024 * 1024 + 10];
        System.arraycopy(PNG_HEADER, 0, oversized, 0, PNG_HEADER.length);
        MockMultipartFile bigFile = new MockMultipartFile("file", "big.png", "image/png", oversized);
        assertThatThrownBy(() -> mediaService.uploadMedia(candId, bigFile, MediaService.TYPE_USER_AVATAR, null))
                .isInstanceOf(IllegalArgumentException.class);

        MockMultipartFile smallPng = new MockMultipartFile("file", "ok.png", "image/png", PNG_HEADER);
        assertThatThrownBy(() -> mediaService.uploadMedia(candId, smallPng, "invalid_type", null))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> mediaService.uploadMedia(candId, smallPng, MediaService.TYPE_COMPANY_LOGO, UUID.randomUUID()))
                .isInstanceOf(AccessDeniedException.class);

        UUID empId = UUID.randomUUID();
        User emp = User.builder().id(empId).email("e@matchajob.vn").role("employer").status("active").isVerified(true).build();
        when(userRepository.findById(empId)).thenReturn(Optional.of(emp));
        assertThatThrownBy(() -> mediaService.uploadMedia(empId, smallPng, MediaService.TYPE_COMPANY_LOGO, null))
                .isInstanceOf(IllegalArgumentException.class);

        UUID deletedId = UUID.randomUUID();
        when(mediaAssetRepository.findByIdAndDeletedAtIsNull(deletedId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> mediaService.loadMediaContent(deletedId))
                .isInstanceOf(java.util.NoSuchElementException.class);
    }
}
