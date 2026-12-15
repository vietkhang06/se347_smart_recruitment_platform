import {
  act,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  favorites: ["api-1"],
  list: vi.fn(),
  retryFavorites: vi.fn(),
  revision: 0
}));

vi.mock("../services/dataMode", () => ({
  IS_API: true
}));

vi.mock("../context/FavoritesContext", () => ({
  useFavorites: () => ({
    favorites: state.favorites,
    loadingFavorites: false,
    favoritesError: "",
    retryFavorites: state.retryFavorites,
    favoritesRevision: state.revision,
    isFavorite: (id) =>
      state.favorites.includes(String(id)),
    isFavoritePending: () => false,
    toggleFavorite: vi.fn()
  })
}));

vi.mock("../services/savedJobsApi", () => ({
  savedJobsApi: {
    list: (...args) => state.list(...args)
  }
}));

vi.mock("../services/jobService", () => ({
  jobService: {
    getJobsSnapshot: () => [],
    isAcceptingApplications: () => true
  },

  mapApiJob: (raw) => ({
    ...raw,
    company: raw.companyName,
    logo: "DN",
    salary: "Thỏa thuận",
    status: raw.status === "active"
      ? "Đang tuyển"
      : raw.status,
    type: "Toàn thời gian",
    exp: "Junior",
    posted: "Hôm nay",
    match: "",
    desc: ""
  })
}));

import SavedJobsPage from "../pages/candidate/SavedJobsPage";

const item = (id, title) => ({
  jobId: id,
  title,
  companyName: "API Company",
  status: "active",
  location: "TP.HCM",
  categoryName: "Công nghệ",
  postedAt: "2026-12-12T00:00:00Z"
});

const page = (
  content,
  totalElements = content.length,
  totalPages = 1
) => ({
  content,
  totalElements,
  totalPages,
  page: 0,
  size: 8
});

const show = () =>
  render(
    <MemoryRouter>
      <SavedJobsPage />
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();

  state.favorites = ["api-1"];
  state.revision = 0;

  state.list.mockResolvedValue(
    page([item("api-1", "Frontend API")])
  );
});

it("API: tải danh sách trực tiếp từ Backend", async () => {
  let resolveList;

  state.list.mockImplementation(
    () => new Promise((resolve) => {
      resolveList = resolve;
    })
  );

  show();

  expect(screen.getByRole("status").textContent)
    .toContain("Đang tải");

  await waitFor(() =>
    expect(resolveList).toBeTypeOf("function")
  );

  await act(async () => {
    resolveList(
      page([item("api-1", "Frontend API")])
    );
  });

  expect(await screen.findByText("Frontend API"))
    .toBeTruthy();

  expect(screen.getByText("API Company"))
    .toBeTruthy();

  expect(state.list).toHaveBeenCalledWith(
    {
      page: 0,
      size: 8,
      onlyOpen: false,
      keyword: ""
    },
    expect.objectContaining({
      signal: expect.any(AbortSignal)
    })
  );
});

it("API: lỗi tải có thông báo và thử lại thành công", async () => {
  state.list
    .mockRejectedValueOnce(new Error("Không kết nối được"))
    .mockResolvedValueOnce(
      page([item("api-1", "Frontend API")])
    );

  show();

  expect((await screen.findByRole("alert")).textContent)
    .toContain("Không kết nối được");

  fireEvent.click(
    screen.getByRole("button", { name: "Thử lại" })
  );

  expect(await screen.findByText("Frontend API"))
    .toBeTruthy();

  expect(state.list).toHaveBeenCalledTimes(2);
});

it("API: tìm kiếm và lọc được gửi lên Backend", async () => {
  show();

  await screen.findByText("Frontend API");

  fireEvent.change(
    screen.getByRole("searchbox", {
      name: "Tìm việc đã lưu"
    }),
    { target: { value: "React" } }
  );

  fireEvent.click(
    screen.getByRole("checkbox")
  );

  await waitFor(() => {
    expect(state.list).toHaveBeenCalledWith(
      expect.objectContaining({
        keyword: "React",
        onlyOpen: true,
        page: 0
      }),
      expect.any(Object)
    );
  });
});

it("API: phân trang lấy dữ liệu trang kế tiếp", async () => {
  state.favorites = ["api-1", "api-2"];

  state.list.mockImplementation(({ page: current }) =>
    Promise.resolve(
      page(
        [
          item(
            current === 0 ? "api-1" : "api-2",
            current === 0 ? "Trang một" : "Trang hai"
          )
        ],
        2,
        2
      )
    )
  );

  show();

  expect(await screen.findByText("Trang một"))
    .toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", { name: "Trang sau" })
  );

  expect(await screen.findByText("Trang hai"))
    .toBeTruthy();

  expect(state.list).toHaveBeenCalledWith(
    expect.objectContaining({ page: 1 }),
    expect.any(Object)
  );
});

it("API: bộ lọc rỗng khác với chưa lưu công việc", async () => {
  state.list.mockResolvedValue(
    page([], 0, 0)
  );

  show();

  expect(
    await screen.findByText("Không có công việc khớp bộ lọc.")
  ).toBeTruthy();

  expect(
    screen.queryByText("Bạn chưa lưu công việc nào")
  ).toBeNull();
});

it("API: chưa lưu công việc nào hiển thị empty state", async () => {
  state.favorites = [];

  state.list.mockResolvedValue(
    page([], 0, 0)
  );

  show();

  expect(
    await screen.findByText("Bạn chưa lưu công việc nào")
  ).toBeTruthy();

  expect(
    screen.getByRole("button", {
      name: "Khám phá việc làm ngay"
    })
  ).toBeTruthy();
});

it("API: favorites thay đổi từ tab khác sẽ tải lại danh sách", async () => {
  state.list
    .mockResolvedValueOnce(page([item("api-1", "Tin cũ")]))
    .mockResolvedValueOnce(page([item("api-2", "Tin mới")], 1, 1));

  const view = show();

  expect(await screen.findByText("Tin cũ")).toBeTruthy();

  state.favorites = ["api-2"];
  view.rerender(
    <MemoryRouter>
      <SavedJobsPage />
    </MemoryRouter>
  );

  expect(await screen.findByText("Tin mới")).toBeTruthy();
  expect(state.list).toHaveBeenCalledTimes(2);
});


it("API: request lưu hoàn tất sẽ refresh danh sách dù ID không đổi", async () => {
  state.list
    .mockResolvedValueOnce(page([item("api-1", "Trước cập nhật")]))
    .mockResolvedValueOnce(page([item("api-1", "Sau cập nhật")]));

  const view = show();
  expect(await screen.findByText("Trước cập nhật")).toBeTruthy();

  state.revision = 1;
  view.rerender(
    <MemoryRouter>
      <SavedJobsPage />
    </MemoryRouter>
  );

  expect(await screen.findByText("Sau cập nhật")).toBeTruthy();
  expect(state.list).toHaveBeenCalledTimes(2);
});
