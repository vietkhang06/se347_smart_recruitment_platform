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

// BE JobService.MAX_PAGE_SIZE: larger sizes are silently clamped to 50.
export const EMPLOYER_JOB_PAGE_SIZE = 50;
// Safety bound for reading every page (200 × 50 = 10,000 jobs per company set).
export const MAX_EMPLOYER_JOB_PAGES = 200;
const PAGE_FETCH_CONCURRENCY = 4;

function buildEmployerJobParams(companyId, filters) {
  const params = {};
  if (companyId && UUID_REGEX.test(String(companyId).trim())) {
    params.companyId = String(companyId).trim();
  }
  if (filters.status && filters.status !== "all" && filters.status !== "Tất cả") {
    params.status = normalizeJobStatusCode(filters.status);
  }
  return params;
}

function toEmployerJobPage(response, requestedPage, requestedSize) {
  const content = response?.content || (Array.isArray(response) ? response : []);
  const items = content.map(toJobViewModel);
  const totalElements = Number(response?.totalElements ?? response?.total_elements ?? items.length);
  const size = Number(response?.size ?? requestedSize) || requestedSize;
  const totalPages = Number(
    response?.totalPages ?? response?.total_pages ?? (totalElements > 0 ? Math.ceil(totalElements / size) : 0)
  );
  return {
    items,
    page: Number(response?.page ?? response?.number ?? requestedPage),
    size,
    totalElements: Number.isFinite(totalElements) ? totalElements : items.length,
    totalPages: Number.isFinite(totalPages) ? totalPages : 1,
    last: response?.last ?? requestedPage + 1 >= totalPages
  };
}

function filterJobsByKeyword(jobs, keyword) {
  const kw = String(keyword || "").toLowerCase().trim();
  if (!kw) return jobs;
  return jobs.filter(
    (j) =>
      j.title.toLowerCase().includes(kw) ||
      j.department.toLowerCase().includes(kw) ||
      j.skills.some((s) => s.toLowerCase().includes(kw))
  );
}

/**
 * apiJobService (Strict API mode — không fallback sang mock khi lỗi/mất mạng)
 */
export const apiJobService = {
  /** One server page with its totals (Page contract of GET /v1/employer/jobs). */
  async getEmployerJobsPage(companyId = "", filters = {}, options = {}) {
    const page = Math.max(0, Number(filters.page ?? 0) || 0);
    const size = Math.min(EMPLOYER_JOB_PAGE_SIZE, Math.max(1, Number(filters.size ?? EMPLOYER_JOB_PAGE_SIZE) || EMPLOYER_JOB_PAGE_SIZE));
    const params = { ...buildEmployerJobParams(companyId, filters), page, size };
    const response = await httpClient.get("/v1/employer/jobs", { params, ...options });
    const result = toEmployerJobPage(response, page, size);
    return { ...result, items: filterJobsByKeyword(result.items, filters.keyword) };
  },

  /**
   * Every job of the employer, read page by page. N7-01: KPI and the jobs table were
   * computed from the first page only, so counts stopped at 50.
   * TODO(P7-04): switch KPI counts to the BE Page/aggregate endpoint once it lands;
   * only this adapter and getEmployerStatistics need to change.
   */
  async getAllEmployerJobs(companyId = "", filters = {}, options = {}) {
    const baseFilters = { ...filters, keyword: "", size: EMPLOYER_JOB_PAGE_SIZE };
    const first = await apiJobService.getEmployerJobsPage(companyId, { ...baseFilters, page: 0 }, options);
    const pageCount = Math.min(first.totalPages, MAX_EMPLOYER_JOB_PAGES);
    const pages = [first];
    const remaining = [];
    for (let page = 1; page < pageCount; page += 1) remaining.push(page);

    for (let i = 0; i < remaining.length; i += PAGE_FETCH_CONCURRENCY) {
      const batch = remaining.slice(i, i + PAGE_FETCH_CONCURRENCY);
      pages.push(
        ...(await Promise.all(
          batch.map((page) => apiJobService.getEmployerJobsPage(companyId, { ...baseFilters, page }, options))
        ))
      );
    }

    // A job created/deleted between page reads can shift rows; keep one copy per id.
    const seen = new Set();
    const items = [];
    pages.forEach((page) =>
      page.items.forEach((job) => {
        const key = String(job.id);
        if (!seen.has(key)) {
          seen.add(key);
          items.push(job);
        }
      })
    );

    return {
      items: filterJobsByKeyword(items, filters.keyword),
      totalElements: first.totalElements,
      truncated: first.totalPages > MAX_EMPLOYER_JOB_PAGES
    };
  },

  /**
   * Compatible list API. With an explicit `page` it returns that page only; otherwise
   * it returns every job so callers (KPI, ranking, pipeline) see the full set.
   */
  async getEmployerJobs(companyId = "", filters = {}, options = {}) {
    if (filters.page !== undefined && filters.page !== null) {
      return (await apiJobService.getEmployerJobsPage(companyId, filters, options)).items;
    }
    return (await apiJobService.getAllEmployerJobs(companyId, filters, options)).items;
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
