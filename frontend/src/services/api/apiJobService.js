import { httpClient } from "../httpClient";
import { toJobViewModel, toJobCreateRequest, toJobUpdateRequest } from "../../mappers/jobMapper";
import { mockJobService } from "../mock/mockJobService";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeJobStatusCode(status) {
  const raw = String(status || "").toLowerCase().trim();
  if (raw === "đang tuyển") return "active";
  if (raw === "chờ duyệt") return "pending";
  if (raw === "tạm dừng") return "paused";
  if (raw === "đã đóng") return "closed";
  if (raw === "bản nháp") return "draft";
  return raw;
}

/**
 * apiJobService (Strict API mode — không fallback sang mock khi lỗi/mất mạng)
 */
export const apiJobService = {
  async getEmployerJobs(companyId = "", filters = {}) {
    const params = {};
    if (companyId && UUID_REGEX.test(String(companyId).trim())) {
      params.companyId = String(companyId).trim();
    }
    if (filters.status && filters.status !== "all" && filters.status !== "Tất cả") {
      params.status = normalizeJobStatusCode(filters.status);
    }
    params.page = filters.page ?? 0;
    params.size = filters.size ?? 50;

    const response = await httpClient.get("/v1/employer/jobs", { params });
    const content = response?.content || (Array.isArray(response) ? response : []);
    let jobs = content.map(toJobViewModel);

    if (filters.keyword && filters.keyword.trim()) {
      const kw = filters.keyword.toLowerCase().trim();
      jobs = jobs.filter(
        (j) =>
          j.title.toLowerCase().includes(kw) ||
          j.department.toLowerCase().includes(kw) ||
          j.skills.some((s) => s.toLowerCase().includes(kw))
      );
    }
    return jobs;
  },

  async getJobById(jobId) {
    const response = await httpClient.get(`/v1/jobs/${encodeURIComponent(jobId)}`);
    if (!response || !response.id) {
      throw new Error("Không tìm thấy dữ liệu chi tiết tin tuyển dụng.");
    }
    return toJobViewModel(response);
  },

  async createJob(jobInput, companyId = "") {
    const payload = toJobCreateRequest(jobInput, companyId);
    const created = await httpClient.post("/v1/employer/jobs", payload);
    return toJobViewModel(created);
  },

  async updateJob(jobId, jobUpdate) {
    const payload = toJobUpdateRequest(jobUpdate);
    const updated = await httpClient.put(
      `/v1/employer/jobs/${encodeURIComponent(jobId)}`,
      payload
    );
    return toJobViewModel(updated);
  },

  async updateJobStatus(jobId, status) {
    const statusCode = normalizeJobStatusCode(status);
    const updated = await httpClient.patch(
      `/v1/employer/jobs/${encodeURIComponent(jobId)}/status`,
      { status: statusCode }
    );
    return toJobViewModel(updated);
  },

  async deleteJob(jobId) {
    await httpClient.delete(`/v1/employer/jobs/${encodeURIComponent(jobId)}`);
    return true;
  },

  async getCategories() {
    const response = await httpClient.get("/v1/categories");
    return Array.isArray(response) ? response : [];
  },

  async getSkills(categoryId = null) {
    const params = categoryId && UUID_REGEX.test(String(categoryId).trim())
      ? { categoryId: String(categoryId).trim() }
      : undefined;
    const response = await httpClient.get("/v1/skills", { params });
    return Array.isArray(response) ? response : [];
  },

  // Bản nháp cục bộ của trình soạn thảo (UI autosave trên trình duyệt, không phải API)
  getJobDraft: () => mockJobService.getJobDraft(),
  saveJobDraft: (draft) => mockJobService.saveJobDraft(draft),
  clearJobDraft: () => mockJobService.clearJobDraft()
};
