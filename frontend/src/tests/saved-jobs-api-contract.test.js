import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { savedJobsApi } from "../services/savedJobsApi";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });

beforeEach(() => {
  localStorage.setItem(
    "matchajob_access_token",
    "candidate-test-jwt"
  );
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem("matchajob_access_token");
});

it("GET ids: nhan IDs tu backend va gui JWT", async () => {
  fetch.mockResolvedValue(json({
    jobIds: ["job-1"],
    count: 1
  }));

  const response = await savedJobsApi.ids();

  expect(response.jobIds).toEqual(["job-1"]);

  const [url, init] = fetch.mock.calls[0];
  expect(url).toContain("/v1/saved-jobs/ids");
  expect(init.method).toBe("GET");
  expect(init.headers.get("Authorization"))
    .toBe("Bearer candidate-test-jwt");
});

it("GET list: gui bo loc va phan trang cho server", async () => {
  fetch.mockResolvedValue(json({
    content: [],
    totalElements: 0,
    totalPages: 0
  }));

  await savedJobsApi.list({
    page: 2,
    size: 5,
    onlyOpen: true,
    keyword: "  React  "
  });

  const url = new URL(fetch.mock.calls[0][0]);

  expect(url.pathname.endsWith("/v1/saved-jobs")).toBe(true);
  expect(url.searchParams.get("page")).toBe("2");
  expect(url.searchParams.get("size")).toBe("5");
  expect(url.searchParams.get("onlyOpen")).toBe("true");
  expect(url.searchParams.get("keyword")).toBe("React");
});

it("PUT va DELETE: goi dung endpoint va method", async () => {
  fetch.mockResolvedValueOnce(json({
    jobId: "job-1",
    saved: true,
    totalSaved: 1
  })).mockResolvedValueOnce(json({
    jobId: "job-1",
    saved: false,
    totalSaved: 0
  }));

  expect((await savedJobsApi.save("job-1")).saved).toBe(true);
  expect((await savedJobsApi.remove("job-1")).saved).toBe(false);

  expect(fetch.mock.calls.map(([url, init]) =>
    [url, init.method]
  )).toEqual([
    [expect.stringContaining("/v1/saved-jobs/job-1"), "PUT"],
    [expect.stringContaining("/v1/saved-jobs/job-1"), "DELETE"]
  ]);
});

it("GET count: tra so luong backend", async () => {
  fetch.mockResolvedValue(json({ count: 3 }));

  expect((await savedJobsApi.count()).count).toBe(3);
});

it("jobId rong: khong gui request", () => {
  expect(() => savedJobsApi.save(" "))
    .toThrow("Mã công việc không hợp lệ");

  expect(fetch).not.toHaveBeenCalled();
});

it("403: khong xoa token dang nhap", async () => {
  fetch.mockResolvedValue(json({
    detail: "Không đủ quyền"
  }, 403));

  await expect(savedJobsApi.ids())
    .rejects.toMatchObject({ status: 403 });

  expect(localStorage.getItem("matchajob_access_token"))
    .toBe("candidate-test-jwt");
});