import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import HomePage from "../pages/public/HomePage";
import { jobService } from "../services/jobService";

vi.mock("../services/dataMode", () => ({ IS_API: false }));
vi.mock("../services/jobService", () => ({
  jobService: {
    getJobsSnapshot: () => [],
    categories: vi.fn(),
    search: vi.fn(),
  },
}));
const categories = ["Design", "Marketing", "Sales"].map((name, i) => ({
  name,
  id: "key-" + i,
}));
const results = (titles, totalPages = 1) => ({
  content: titles.map((title) => ({ title })),
  totalPages,
});
function Destination() {
  return <output>{useLocation().search}</output>;
}
function open() {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/jobs" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  );
}
const button = (name) => screen.getByRole("button", { name });
const jobs = () => fireEvent.click(button("Vị trí nghề nghiệp"));
const wheel = () => screen.findByRole("group", { name: /Chọn bằng/ });
const type = (value) =>
  fireEvent.change(screen.getByLabelText("Tìm nhanh"), { target: { value } });
beforeEach(() => {
  jobService.categories.mockReset().mockResolvedValue(categories);
  jobService.search.mockReset().mockResolvedValue(results([]));
});

it("translates industry names and routes with the API id via arrows and Enter", async () => {
  open();
  const el = await wheel();
  expect(
    screen
      .getByRole("link", { name: /Xem việc Thiết kế/ })
      .getAttribute("href"),
  ).toBe("/jobs?categoryId=key-0");
  fireEvent.keyDown(el, { key: "ArrowDown" });
  fireEvent.keyDown(el, { key: "Enter" });
  expect(screen.getByText("?categoryId=key-1")).toBeTruthy();
});
it("loads the next page on demand, removes duplicates and opens the exact title", async () => {
  jobService.search
    .mockResolvedValueOnce(results(Array(50).fill("QA"), 2))
    .mockResolvedValueOnce(results([" qa ", "Data Engineer"], 2));
  open();
  jobs();
  fireEvent.click(
    await screen.findByRole("button", { name: "Tải thêm vị trí" }),
  );
  await screen.findByText("Data Engineer");
  expect(jobService.search.mock.calls.map(([q]) => [q.page, q.size])).toEqual([
    [0, 50],
    [1, 50],
  ]);
  expect(screen.getAllByText(/^qa$/i)).toHaveLength(1);
  expect(screen.queryByText("Tải thêm vị trí")).toBeNull();
  expect(button("Data Engineer").getAttribute("aria-current")).toBe("true");
  fireEvent.click(screen.getByRole("link", { name: /Xem việc Data Engineer/ }));
  expect(screen.getByText("?q=Data+Engineer")).toBeTruthy();
});
it("queries the server for titles beyond page one and debounces typing", async () => {
  jobService.search.mockImplementation(async ({ keyword }) =>
    keyword === "Cloud" ? results(["Cloud Architect"]) : results(["QA"], 2),
  );
  open();
  jobs();
  await screen.findByText("QA");
  type("Clo");
  type("Cloud");
  await screen.findByText("Cloud Architect", {}, { timeout: 4000 });
  expect(jobService.search.mock.calls.map(([q]) => q.keyword)).toEqual([
    "",
    "Cloud",
  ]);
});
it("shows empty results and recovers from API errors", async () => {
  jobService.categories.mockRejectedValueOnce(new Error("offline"));
  open();
  await screen.findByRole("alert");
  fireEvent.click(button("Thử lại"));
  await wheel();
  type("missing");
  expect(screen.getByText("Không tìm thấy kết quả")).toBeTruthy();
  jobs();
  await screen.findByText("Không tìm thấy kết quả");
});
it("aborts old searches and ignores late responses on repeated mode switches", async () => {
  let finish;
  jobService.search
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(results(["New title"]));
  open();
  jobs();
  await waitFor(() => expect(jobService.search).toHaveBeenCalledTimes(1));
  const { signal } = jobService.search.mock.calls[0][1];
  fireEvent.click(button("Nhóm ngành"));
  jobs();
  await screen.findByText("New title");
  await act(async () => finish(results(["Stale"])));
  expect(signal.aborted).toBe(true);
  expect(screen.getByText("New title")).toBeTruthy();
});
it("leaves scroll and zoom alone unless focused, throttles bursts and releases at boundaries", async () => {
  open();
  const el = await wheel();
  const scroll = (deltaY, extra = {}) =>
    fireEvent.wheel(el, { deltaY, cancelable: true, ...extra });
  expect(scroll(90)).toBe(true);
  el.focus();
  expect(scroll(-90)).toBe(true);
  expect(scroll(90, { ctrlKey: true })).toBe(true);
  expect(scroll(90, { deltaX: 150 })).toBe(true);
  expect(scroll(90)).toBe(false);
  scroll(90);
  expect(screen.getByRole("link", { name: /Xem việc Tiếp thị/ })).toBeTruthy();
  fireEvent.keyDown(el, { key: "ArrowDown" });
  expect(scroll(90)).toBe(true);
});
it("keeps vertical touch for scrolling and selects by swiping horizontally", async () => {
  open();
  const el = await wheel();
  function swipe(x, y) {
    fireEvent.touchStart(el, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchEnd(el, { changedTouches: [{ clientX: x, clientY: y }] });
  }
  swipe(98, 20);
  expect(screen.getByRole("link", { name: /Xem việc Thiết kế/ })).toBeTruthy();
  swipe(20, 98);
  expect(screen.getByRole("link", { name: /Xem việc Tiếp thị/ })).toBeTruthy();
});
