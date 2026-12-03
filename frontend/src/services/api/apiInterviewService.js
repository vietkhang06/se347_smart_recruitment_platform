import { httpClient } from "../httpClient";
import {
  toInterviewViewModel,
  toInterviewCreateRequest,
  toInterviewUpdateRequest,
  INTERVIEW_LABEL_TO_CODE
} from "../../mappers/interviewMapper";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * apiInterviewService (Strict API mode — không fallback sang mock khi lỗi/mất mạng)
 * Giao tiếp trực tiếp với Spring Boot Backend /v1/interviews khi VITE_DATA_SOURCE=api.
 */
export const apiInterviewService = {
  async getInterviews(companyId = "", filters = {}) {
    const params = {};
    if (companyId && UUID_REGEX.test(String(companyId).trim())) {
      params.companyId = String(companyId).trim();
    }
    if (filters.status && filters.status !== "all" && filters.status !== "Tất cả") {
      params.status = filters.status;
    }

    const response = await httpClient.get("/v1/interviews", { params });
    const list = Array.isArray(response) ? response : response?.content || [];
    return list.map(toInterviewViewModel);
  },

  async getInterviewById(id) {
    const response = await httpClient.get(`/v1/interviews/${encodeURIComponent(id)}`);
    return toInterviewViewModel(response);
  },

  async createInterview(form) {
    const payload = toInterviewCreateRequest(form);
    const created = await httpClient.post("/v1/interviews", payload);
    return toInterviewViewModel(created);
  },

  async updateInterview(id, form) {
    const payload = toInterviewUpdateRequest(form);
    const updated = await httpClient.put(
      `/v1/interviews/${encodeURIComponent(id)}`,
      payload
    );
    return toInterviewViewModel(updated);
  },

  async updateInterviewStatus(id, newStatus, reason = "") {
    const statusCode = INTERVIEW_LABEL_TO_CODE[newStatus] || newStatus;
    const payload = {
      status: statusCode,
      reason: reason || undefined
    };
    const updated = await httpClient.patch(
      `/v1/interviews/${encodeURIComponent(id)}/status`,
      payload
    );
    return toInterviewViewModel(updated);
  },

  async cancelInterview(id, reason = "Nhà tuyển dụng hủy lịch") {
    const response = await httpClient.delete(`/v1/interviews/${encodeURIComponent(id)}`, {
      params: { reason }
    });
    return toInterviewViewModel(response);
  }
};
