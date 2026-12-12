
import {
  fireEvent,
  render,
  screen
} from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes
} from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { role: "candidate" },
  saved: false,
  pending: false,
  loading: false,
  error: "",
  toggle: vi.fn(),
  retry: vi.fn(),
  getJob: vi.fn()
}));

vi.mock("../services/dataMode", () => ({
  IS_API: true
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: state.user })
}));

vi.mock("../context/FavoritesContext", () => ({
  useFavorites: () => ({
    isFavorite: () => state.saved,
    toggleFavorite: state.toggle,
    loadingFavorites: state.loading,
    favoritesError: state.error,
    retryFavorites: state.retry,
    isFavoritePending: () => state.pending
  })
}));

vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() })
}));

vi.mock("../services/jobService", () => ({
  jobService: {
    getEmployerContact: () => ({}),
    getPublicJobById: (...args) => state.getJob(...args),
    isAcceptingApplications: job =>
      job?.status === "Đang tuyển"
  }
}));

vi.mock("../services/applicationService", () => ({
  ownApplications: () => []
}));

vi.mock("../components/candidate/CandidateApplyForm", () => ({
  default: () => null
}));

vi.mock("../components/common/HRContactCard", () => ({
  default: () => null
}));

import JobDetailPage from "../pages/public/JobDetailPage";

const job = {
  id: "job-1",
  title: "React Developer",
  company: "MatchaJob",
  status: "Đang tuyển",
  location: "TP.HCM",
  type: "Toàn thời gian",
  salary: "Thỏa thuận",
  category: "Công nghệ",
  exp: "Junior",
  deadline: "2027-12-31",
  description: "Phát triển ứng dụng React",
  requirements: "Kiến thức JavaScript",
  benefits: "Môi trường làm việc tốt"
};

function show() {
  return render(
    <MemoryRouter initialEntries={["/jobs/job-1"]}>
      <Routes>
        <Route
          path="/jobs/:id"
          element={<JobDetailPage />}
        />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();

  state.user = { role: "candidate" };
  state.saved = false;
  state.pending = false;
  state.loading = false;
  state.error = "";

  state.getJob.mockResolvedValue(job);
});

it("Candidate có thể lưu việc làm từ trang chi tiết", async () => {
  show();

  const button = await screen.findByRole("button", {
    name: "Lưu việc làm"
  });

  expect(button.disabled).toBe(false);

  fireEvent.click(button);

  expect(state.toggle)
    .toHaveBeenCalledExactlyOnceWith("job-1");
});

it("việc đã lưu hiển thị đúng trạng thái bỏ lưu", async () => {
  state.saved = true;

  show();

  const button = await screen.findByRole("button", {
    name: "Bỏ lưu việc làm"
  });

  expect(button.textContent)
    .toContain("Đã lưu việc làm");

  fireEvent.click(button);

  expect(state.toggle)
    .toHaveBeenCalledExactlyOnceWith("job-1");
});

it("đang gửi API: khóa nút và hiển thị loading", async () => {
  state.pending = true;

  show();

  const button = await screen.findByRole("button", {
    name: "Đang cập nhật việc làm đã lưu"
  });

  expect(button.disabled).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");

  expect(
    button.querySelector(".spinner-border")
  ).toBeTruthy();

  fireEvent.click(button);

  expect(state.toggle).not.toHaveBeenCalled();
});

it("chưa tải xong Favorites: không cho thao tác", async () => {
  state.loading = true;

  show();

  const button = await screen.findByRole("button", {
    name: "Lưu việc làm"
  });

  expect(button.disabled).toBe(true);
});

it("lỗi đồng bộ hiển thị thông báo và nút thử lại", async () => {
  state.error = "Không kết nối được Backend";

  show();

  const button = await screen.findByRole("button", {
    name: "Lưu việc làm"
  });

  expect(button.disabled).toBe(true);

  expect(screen.getByRole("alert").textContent)
    .toContain("Không kết nối được Backend");

  fireEvent.click(
    screen.getByRole("button", { name: "Thử lại" })
  );

  expect(state.retry).toHaveBeenCalledTimes(1);
});

it("Employer không có nút lưu việc làm", async () => {
  state.user = { role: "employer" };

  show();

  await screen.findByRole("heading", { name: "React Developer", level: 1 });

  expect(
    screen.queryByRole("button", {
      name: "Lưu việc làm"
    })
  ).toBeNull();

  expect(
    screen.queryByRole("button", {
      name: "Bỏ lưu việc làm"
    })
  ).toBeNull();
});
