import { httpClient } from "./httpClient";

const resource = "/v1/saved-jobs";

function jobUrl(jobId) {
  const id = String(jobId ?? "").trim();
  if (!id) throw new Error("Mã công việc không hợp lệ.");
  return `${resource}/${encodeURIComponent(id)}`;
}

export const savedJobsApi = {
  ids(options = {}) {
    return httpClient.get(`${resource}/ids`, options);
  },

  count(options = {}) {
    return httpClient.get(`${resource}/count`, options);
  },

  list(
    { page = 0, size = 10, onlyOpen = false, keyword = "" } = {},
    options = {}
  ) {
    const query = new URLSearchParams({
      page: String(page),
      size: String(size),
      onlyOpen: String(Boolean(onlyOpen))
    });

    const searchTerm = String(keyword ?? "").trim();
    if (searchTerm) query.set("keyword", searchTerm);

    return httpClient.get(`${resource}?${query}`, options);
  },

  save(jobId, options = {}) {
    return httpClient.put(jobUrl(jobId), undefined, options);
  },

  remove(jobId, options = {}) {
    return httpClient.delete(jobUrl(jobId), options);
  }
};