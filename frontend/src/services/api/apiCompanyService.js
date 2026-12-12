import { httpClient } from "../httpClient";
import { toCompanyViewModel, toCompanyUpdateRequest } from "../../mappers/companyMapper";

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const isUUID = (str) => UUID_REGEX.test(String(str || "").trim());

/**
 * apiCompanyService (Strict API mode — không fallback sang mock khi lỗi/mất mạng)
 * - GET /v1/companies/me (Lấy thông tin công ty của HR đăng nhập)
 * - GET /v1/companies/{id} (Lấy thông tin công ty theo ID)
 * - PUT /v1/companies/{id} (Cập nhật thông tin công ty & danh sách đãi ngộ)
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

  async updateCompany(companyId, updateData) {
    let targetId = String(companyId || "").trim();
    if (!isUUID(targetId)) {
      const me = await httpClient.get("/v1/companies/me");
      if (!me?.id || !isUUID(me.id)) {
        throw new Error("Không xác định được mã doanh nghiệp để cập nhật.");
      }
      targetId = me.id;
    }

    const payload = toCompanyUpdateRequest(updateData);
    const response = await httpClient.put(
      `/v1/companies/${encodeURIComponent(targetId)}`,
      payload
    );
    if (!response || !(response.id || response.name)) {
      throw new Error("Máy chủ không xác nhận dữ liệu doanh nghiệp đã lưu.");
    }
    return toCompanyViewModel(response);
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
