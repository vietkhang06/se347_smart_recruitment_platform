
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { role: "candidate" },
  favorites: [],
  loading: false,
  pending: false,
  error: "",
  toggle: vi.fn(),
  retry: vi.fn()
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: state.user })
}));

vi.mock("../context/FavoritesContext", () => ({
  useFavorites: () => ({
    isFavorite: id => state.favorites.includes(String(id)),
    toggleFavorite: state.toggle,
    loadingFavorites: state.loading,
    favoritesError: state.error,
    retryFavorites: state.retry,
    isFavoritePending: () => state.pending
  })
}));

import JobCard from "../components/jobs/JobCard";

const job = {
  id: "job-1",
  title: "React Developer",
  company: "MatchaJob",
  logo: "MJ",
  salary: "Thỏa thuận",
  location: "TP.HCM",
  type: "Toàn thời gian",
  exp: "Junior",
  posted: "Hôm nay",
  match: null
};

function show() {
  return render(
    <MemoryRouter>
      <JobCard job={job} />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();

  state.user = { role: "candidate" };
  state.favorites = [];
  state.loading = false;
  state.pending = false;
  state.error = "";
});

it("đang tải danh sách: khóa nút lưu", () => {
  state.loading = true;

  show();

  const button = screen.getByRole("button", {
    name: "Lưu việc làm"
  });

  expect(button.disabled).toBe(true);
});

it("đang gửi API: nút bị khóa và hiện loading", () => {
  state.pending = true;

  const { container } = show();

  const button = screen.getByRole("button", {
    name: "Đang cập nhật việc làm đã lưu"
  });

  expect(button.disabled).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");

  expect(
    container.querySelector(".spinner-border")
  ).toBeTruthy();

  fireEvent.click(button);

  expect(state.toggle).not.toHaveBeenCalled();
});

it("lỗi đồng bộ: trái tim đề nghị thử lại thay vì ghi dữ liệu sai", () => {
  state.error = "Không kết nối được Backend";

  show();

  const retry = screen.getByRole("button", {
    name: "Không tải được việc làm đã lưu. Thử lại"
  });
  expect(retry.disabled).toBe(false);

  fireEvent.click(retry);
  expect(state.retry).toHaveBeenCalledTimes(1);
  expect(state.toggle).not.toHaveBeenCalled();
});

it("sẵn sàng: lưu việc làm và gọi đúng ID", () => {
  show();

  const button = screen.getByRole("button", {
    name: "Lưu việc làm"
  });

  expect(button.disabled).toBe(false);

  fireEvent.click(button);

  expect(state.toggle).toHaveBeenCalledExactlyOnceWith(
    "job-1"
  );
});

it("đã lưu: nút hiển thị chức năng bỏ lưu", () => {
  state.favorites = ["job-1"];

  show();

  expect(
    screen.getByRole("button", {
      name: "Bỏ lưu việc làm"
    })
  ).toBeTruthy();
});

it("Employer không nhìn thấy nút trái tim", () => {
  state.user = { role: "employer" };

  show();

  expect(
    screen.queryByRole("button", {
      name: "Lưu việc làm"
    })
  ).toBeNull();
});


it("tin đã đóng trong Saved Jobs không mở chi tiết nhưng vẫn cho bỏ lưu", () => {
  state.favorites = ["job-1"];
  render(
    <MemoryRouter>
      <JobCard job={job} allowDetail={false} />
    </MemoryRouter>
  );
  expect(screen.getByText("React Developer").closest("a")).toBeNull();
  expect(screen.getByText("Tin không còn nhận hồ sơ")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Bỏ lưu việc làm" }));
  expect(state.toggle).toHaveBeenCalledWith("job-1");
});
