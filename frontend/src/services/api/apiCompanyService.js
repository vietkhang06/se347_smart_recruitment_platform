import { httpClient } from "../httpClient";
import { toCompanyViewModel, toCompanyUpdateRequest } from "../../mappers/companyMapper";

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const isUUID = (str) => UUID_REGEX.test(String(str || "").trim());

/**
 * apiCompanyService (Strict API mode — không fallback sang mock khi lỗi/mất mạng)
 * - GET /v1/companies/me (Lấy thông tin công ty của HR đăng nhập)
 * - GET /v1/companies/{id} (Lấy thông tin công ty theo ID)
 * - PUT /v1/companies/{id} (Cập nhật thông tin công ty & danh sách đãi ngộ)
 * - PATCH /v1/companies/{id} (Chỉ gắn logo hoặc ảnh bìa vừa tải lên)
 */
export const apiCompanyService = {
  async getCompany(companyId = "") {
    const endpoint = isUUID(companyId)
      ? `/v1/companies/${encodeURIComponent(companyId)}`
      : "/v1/companies/me";
    const response = await httpClient.get(endpoint);
    if (!response || !(response.id || response.name)) {
      throw new Error("Dữ liệu doanh nghiệp trả về từ máy chủ không hợp lệ.");
    }
    return toCompanyViewModel(response);
  },

  async updateCompany(companyId, updateData, { includeMedia = true } = {}) {
    let targetId = String(companyId || "").trim();
    if (!isUUID(targetId)) {
      const me = await httpClient.get("/v1/companies/me");
      if (!me?.id || !isUUID(me.id)) {
        throw new Error("Không xác định được mã doanh nghiệp để cập nhật.");
      }
      targetId = me.id;
    }

    const payload = toCompanyUpdateRequest(updateData, { includeMedia });
    const response = await httpClient.put(
      `/v1/companies/${encodeURIComponent(targetId)}`,
      payload
    );
    if (!response || !(response.id || response.name)) {
      throw new Error("Máy chủ không xác nhận dữ liệu doanh nghiệp đã lưu.");
    }
    return toCompanyViewModel(response);
  },

  /**
   * Gắn ảnh đã tải lên vào công ty bằng PATCH chỉ chứa đúng một trường media,
   * để các thao tác đổi logo, đổi ảnh bìa và lưu form không ghi đè lẫn nhau.
   */
  async setCompanyMedia(companyId, mediaType, mediaId) {
    const key = { company_logo: "logo_media_id", company_cover: "cover_media_id" }[mediaType];
    if (!key) throw new Error("Loại ảnh doanh nghiệp không hợp lệ.");
    if (!isUUID(mediaId)) throw new Error("Mã tệp ảnh không hợp lệ.");

    let targetId = String(companyId || "").trim();
    if (!isUUID(targetId)) {
      const me = await httpClient.get("/v1/companies/me");
      if (!me?.id || !isUUID(me.id)) {
        throw new Error("Không xác định được mã doanh nghiệp để cập nhật ảnh.");
      }
      targetId = me.id;
    }

    const response = await httpClient.patch(
      `/v1/companies/${encodeURIComponent(targetId)}`,
      { [key]: mediaId }
    );
    if (!response || !(response.id || response.name)) {
      throw new Error("Máy chủ không xác nhận ảnh doanh nghiệp đã lưu.");
    }
    return toCompanyViewModel(response);
  },

  async uploadCompanyMedia(companyId, file, mediaType, options = {}) {
    if (!(file instanceof File)) {
      throw new Error("Tệp hình ảnh không hợp lệ.");
    }
    if (!["company_logo", "company_cover"].includes(mediaType)) {
      throw new Error("Loại ảnh doanh nghiệp không hợp lệ.");
    }

    let targetId = String(companyId || "").trim();
    if (!isUUID(targetId)) {
      const me = await httpClient.get("/v1/companies/me", options);
      if (!me?.id || !isUUID(me.id)) {
        throw new Error("Không xác định được mã doanh nghiệp để tải ảnh.");
      }
      targetId = me.id;
    }

    const form = new FormData();
    form.append("file", file);
    form.append("media_type", mediaType);
    form.append("company_id", targetId);

    const uploaded = await httpClient.post("/v1/media/upload", form, options);
    if (!uploaded?.id || !isUUID(uploaded.id)) {
      throw new Error("Máy chủ trả về mã tệp ảnh không hợp lệ.");
    }
    return uploaded;
  },

  async createCompany(companyData) {
    const payload = toCompanyUpdateRequest(companyData);
    const response = await httpClient.post("/v1/companies", payload);
    if (!response || !response.id) {
      throw new Error("Máy chủ không xác nhận tạo doanh nghiệp mới.");
    }
    return toCompanyViewModel(response);
  }
};
