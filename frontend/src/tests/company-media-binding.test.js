import { describe, expect, it } from "vitest";
import { toCompanyUpdateRequest, toCompanyViewModel } from "../mappers/companyMapper";
import { buildFullUrl } from "../services/httpClient";

const COMP_ID = "44444444-4444-4444-8444-444444444441";
const LOGO_MEDIA_ID = "11111111-1111-4111-8111-111111111111";
const COVER_MEDIA_ID = "22222222-2222-4222-8222-222222222222";
const RESOLVED_LOGO_URL = buildFullUrl(`/api/v1/media/${LOGO_MEDIA_ID}/content`);
const RESOLVED_COVER_URL = buildFullUrl(`/api/v1/media/${COVER_MEDIA_ID}`);

const BASE_COMPANY = {
  id: COMP_ID,
  name: "MatchaJob Enterprise",
  shortName: "MatchaJob",
  taxCode: "0319000001",
  industry: "Công nghệ thông tin",
  size: "150-500",
  location: "TP. Hồ Chí Minh",
  address: "Quận 7, TP.HCM",
  website: "https://matchajob.vn",
  email: "hr@matchajob.vn",
  phone: "0281234567",
  about: "Giới thiệu doanh nghiệp",
  perks: ["Bảo hiểm sức khỏe"]
};

describe("companyMapper — giữ liên kết media khi lưu công ty", () => {
  it("toCompanyViewModel giữ nguyên logoUrlRaw/coverImageUrlRaw, logoMediaId/coverMediaId và resolve URL hiển thị", () => {
    const vm = toCompanyViewModel({
      id: COMP_ID,
      name: "MatchaJob Enterprise",
      logo_url: `/api/v1/media/${LOGO_MEDIA_ID}/content`,
      logo_media_id: LOGO_MEDIA_ID,
      cover_image_url: `/api/v1/media/${COVER_MEDIA_ID}`,
      cover_media_id: COVER_MEDIA_ID
    });

    expect(vm.logoUrlRaw).toBe(`/api/v1/media/${LOGO_MEDIA_ID}/content`);
    expect(vm.coverImageUrlRaw).toBe(`/api/v1/media/${COVER_MEDIA_ID}`);
    expect(vm.logoMediaId).toBe(LOGO_MEDIA_ID);
    expect(vm.coverMediaId).toBe(COVER_MEDIA_ID);
    expect(vm.logoUrl).toBe(RESOLVED_LOGO_URL);
    expect(vm.logo).toBe(vm.logoUrl);
    expect(vm.coverImageUrl).toBe(RESOLVED_COVER_URL);
    expect(vm.coverImage).toBe(vm.coverImageUrl);
  });

  it("(1) vm có logo resolved tuyệt đối + logoMediaId -> payload có logo_media_id, không có logo_url", () => {
    const payload = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      logo: RESOLVED_LOGO_URL,
      logoUrl: RESOLVED_LOGO_URL,
      logoUrlRaw: `/api/v1/media/${LOGO_MEDIA_ID}/content`,
      logoMediaId: LOGO_MEDIA_ID
    });

    expect(payload.logo_media_id).toBe(LOGO_MEDIA_ID);
    expect(Object.prototype.hasOwnProperty.call(payload, "logo_url")).toBe(false);
  });

  it("(2) upload bìa khi logo đã có media id -> payload giữ logo_media_id và gửi cover_media_id, không gửi URL media backend", () => {
    const vmFromApi = toCompanyViewModel({
      id: COMP_ID,
      name: BASE_COMPANY.name,
      logo_url: `/api/v1/media/${LOGO_MEDIA_ID}/content`,
      logo_media_id: LOGO_MEDIA_ID
    });

    const payload = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      ...vmFromApi,
      coverMediaId: COVER_MEDIA_ID
    });

    expect(payload.logo_media_id).toBe(LOGO_MEDIA_ID);
    expect(payload.cover_media_id).toBe(COVER_MEDIA_ID);
    expect(Object.prototype.hasOwnProperty.call(payload, "logo_url")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(payload, "cover_image_url")).toBe(false);
  });

  it("(3) vm có URL media backend nhưng không có id -> bỏ hẳn logo_url và cover_image_url khỏi payload", () => {
    const fromAbsolute = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      logoUrl: RESOLVED_LOGO_URL,
      coverImageUrl: `/api/v1/media/${COVER_MEDIA_ID}`
    });

    expect(Object.prototype.hasOwnProperty.call(fromAbsolute, "logo_url")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(fromAbsolute, "logo_media_id")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(fromAbsolute, "cover_image_url")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(fromAbsolute, "cover_media_id")).toBe(false);

    const fromRelativeV1 = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      logoUrl: `/v1/media/${LOGO_MEDIA_ID}/content`,
      coverImageUrl: buildFullUrl("/files/cover.png")
    });

    expect(Object.prototype.hasOwnProperty.call(fromRelativeV1, "logo_url")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(fromRelativeV1, "cover_image_url")).toBe(false);

    const fromVmWithoutIds = toCompanyUpdateRequest(
      toCompanyViewModel({
        id: COMP_ID,
        name: BASE_COMPANY.name,
        logo_url: `/api/v1/media/${LOGO_MEDIA_ID}/content`,
        cover_image_url: `/api/v1/media/${COVER_MEDIA_ID}/content`
      })
    );

    expect(Object.prototype.hasOwnProperty.call(fromVmWithoutIds, "logo_url")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(fromVmWithoutIds, "cover_image_url")).toBe(false);
  });

  it("(4) URL ngoài https://example.com/a.png (hoặc data:image ở mock) không media id -> logo_url/cover_image_url giữ nguyên", () => {
    const payload = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      logoUrl: "https://example.com/a.png",
      coverImageUrl: "data:image/png;base64,iVBORw0KGgo="
    });

    expect(payload.logo_url).toBe("https://example.com/a.png");
    expect(Object.prototype.hasOwnProperty.call(payload, "logo_media_id")).toBe(false);
    expect(payload.cover_image_url).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(Object.prototype.hasOwnProperty.call(payload, "cover_media_id")).toBe(false);
  });

  it("(5) xóa ảnh (logoMediaId/coverMediaId === null) -> gửi media_id null và url null", () => {
    const clearLogoPayload = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      logoMediaId: null,
      logoUrl: "",
      coverMediaId: COVER_MEDIA_ID,
      coverImageUrl: RESOLVED_COVER_URL
    });

    expect(clearLogoPayload.logo_media_id).toBeNull();
    expect(clearLogoPayload.logo_url).toBeNull();
    expect(clearLogoPayload.cover_media_id).toBe(COVER_MEDIA_ID);
    expect(Object.prototype.hasOwnProperty.call(clearLogoPayload, "cover_image_url")).toBe(false);

    const clearCoverPayload = toCompanyUpdateRequest({
      ...BASE_COMPANY,
      logoMediaId: LOGO_MEDIA_ID,
      logoUrl: RESOLVED_LOGO_URL,
      coverMediaId: null,
      coverImageUrl: ""
    });

    expect(clearCoverPayload.cover_media_id).toBeNull();
    expect(clearCoverPayload.cover_image_url).toBeNull();
    expect(clearCoverPayload.logo_media_id).toBe(LOGO_MEDIA_ID);
    expect(Object.prototype.hasOwnProperty.call(clearCoverPayload, "logo_url")).toBe(false);
  });
});
