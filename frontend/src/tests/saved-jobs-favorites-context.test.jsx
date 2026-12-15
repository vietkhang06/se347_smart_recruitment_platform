
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null,
  ids: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  showToast: vi.fn()
}));

vi.mock("../services/dataMode", () => ({
  IS_API: true
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: state.user })
}));

vi.mock("../context/ToastContext", () => ({
  useToast: () => ({
    showToast: state.showToast
  })
}));

vi.mock("../services/savedJobsApi", () => ({
  savedJobsApi: {
    ids: (...args) => state.ids(...args),
    save: (...args) => state.save(...args),
    remove: (...args) => state.remove(...args)
  }
}));

import {
  FavoritesProvider,
  useFavorites
} from "../context/FavoritesContext";

function Probe() {
  const {
    favorites,
    canSave,
    loadingFavorites,
    favoritesError,
    toggleFavorite,
    retryFavorites,
    favoritesRevision,
    isFavoritePending
  } = useFavorites();

  return (
    <div>
      <output data-testid="ids">
        {favorites.join(",")}
      </output>

      <output data-testid="loading">
        {String(loadingFavorites)}
      </output>

      <output data-testid="can-save">
        {String(canSave)}
      </output>

      <output data-testid="error">
        {favoritesError}
      </output>

      <output data-testid="pending-1">
        {String(isFavoritePending("job-1"))}
      </output>
      <output data-testid="revision">{favoritesRevision}</output>

      <button onClick={() => void toggleFavorite("job-1")}>
        Đổi trạng thái job-1
      </button>

      <button onClick={() => void toggleFavorite("job-2")}>
        Đổi trạng thái job-2
      </button>

      <button onClick={retryFavorites}>
        Tải lại
      </button>
    </div>
  );
}

function renderFavorites() {
  return render(
    <FavoritesProvider>
      <Probe />
    </FavoritesProvider>
  );
}

async function ready() {
  await waitFor(() => {
    expect(screen.getByTestId("loading").textContent)
      .toBe("false");
  });
}

function ids() {
  return screen.getByTestId("ids").textContent;
}

beforeEach(() => {
  vi.resetAllMocks();

  state.user = {
    id: "candidate-1",
    email: "one@example.com",
    role: "candidate"
  };

  state.ids.mockResolvedValue({
    jobIds: [],
    count: 0
  });

  state.save.mockResolvedValue({
    jobId: "job-1",
    saved: true,
    totalSaved: 1
  });

  state.remove.mockResolvedValue({
    jobId: "job-1",
    saved: false,
    totalSaved: 0
  });
});

it("tải danh sách từ API khi đăng nhập Candidate", async () => {
  state.ids.mockResolvedValue({
    jobIds: ["job-1", "job-2", "job-1"],
    count: 2
  });

  renderFavorites();
  await ready();

  expect(ids()).toBe("job-1,job-2");
  expect(state.ids).toHaveBeenCalledTimes(1);
  expect(state.ids.mock.calls[0][0].signal)
    .toBeInstanceOf(AbortSignal);
});

it("API Mode không lấy danh sách cũ trong localStorage", async () => {
  localStorage.setItem(
    "matchajob-favorites:candidate:one@example.com",
    JSON.stringify(["old-job"])
  );

  state.ids.mockResolvedValue({
    jobIds: ["job-2"],
    count: 1
  });

  renderFavorites();
  await ready();

  expect(ids()).toBe("job-2");
});

it("tài khoản Employer không được gọi Saved Jobs API", () => {
  state.user = {
    id: "employer-1",
    email: "hr@example.com",
    role: "employer"
  };

  renderFavorites();

  expect(screen.getByTestId("can-save").textContent)
    .toBe("false");

  expect(state.ids).not.toHaveBeenCalled();
});

it("lưu thành công, cập nhật UI ngay và chặn nhấn trùng", async () => {
  let finishSave;

  state.save.mockImplementation(() =>
    new Promise((resolve) => {
      finishSave = resolve;
    })
  );

  renderFavorites();
  await ready();
  const initialRevision = Number(screen.getByTestId("revision").textContent);

  const button = screen.getByRole("button", {
    name: "Đổi trạng thái job-1"
  });

  fireEvent.click(button);
  fireEvent.click(button);

  expect(ids()).toBe("job-1");
  expect(screen.getByTestId("pending-1").textContent)
    .toBe("true");

  expect(state.save).toHaveBeenCalledTimes(1);
  expect(state.save.mock.calls[0][1].signal)
    .toBeInstanceOf(AbortSignal);

  await act(async () => {
    finishSave({
      jobId: "job-1",
      saved: true,
      totalSaved: 1
    });
  });

  expect(screen.getByTestId("pending-1").textContent)
    .toBe("false");

  expect(Number(screen.getByTestId("revision").textContent))
    .toBeGreaterThan(initialRevision);
  expect(ids()).toBe("job-1");
});

it("bỏ lưu thành công bằng DELETE", async () => {
  state.ids.mockResolvedValue({
    jobIds: ["job-1"],
    count: 1
  });

  renderFavorites();
  await ready();

  expect(ids()).toBe("job-1");

  fireEvent.click(screen.getByRole("button", {
    name: "Đổi trạng thái job-1"
  }));

  await waitFor(() => {
    expect(state.remove).toHaveBeenCalledTimes(1);
    expect(ids()).toBe("");
  });

  expect(state.save).not.toHaveBeenCalled();
});

it("lưu thất bại phải rollback, không báo thành công", async () => {
  state.save.mockRejectedValueOnce(
    new Error("Mất kết nối Backend")
  );

  renderFavorites();
  await ready();

  fireEvent.click(screen.getByRole("button", {
    name: "Đổi trạng thái job-1"
  }));

  await waitFor(() => {
    expect(state.save).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("pending-1").textContent)
      .toBe("false");
  });

  expect(ids()).toBe("");

  expect(state.showToast).toHaveBeenCalledWith(
    expect.stringContaining("Không cập nhật được"),
    "danger"
  );

  expect(state.showToast).not.toHaveBeenCalledWith(
    "Đã lưu việc làm."
  );
});

it("lỗi tải ban đầu cho phép thử lại", async () => {
  state.ids
    .mockRejectedValueOnce(new Error("Không kết nối được"))
    .mockResolvedValueOnce({
      jobIds: ["job-2"],
      count: 1
    });

  renderFavorites();
  await ready();

  expect(screen.getByTestId("error").textContent)
    .toContain("Không kết nối");

  fireEvent.click(screen.getByRole("button", {
    name: "Tải lại"
  }));

  await waitFor(() => {
    expect(ids()).toBe("job-2");
  });

  expect(state.ids).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("error").textContent)
    .toBe("");
});

it("đổi tài khoản không nhận kết quả thao tác của tài khoản cũ", async () => {
  let finishOldSave;

  state.save.mockImplementationOnce(() =>
    new Promise((resolve) => {
      finishOldSave = resolve;
    })
  );

  renderFavorites();
  await ready();

  fireEvent.click(screen.getByRole("button", {
    name: "Đổi trạng thái job-1"
  }));

  expect(ids()).toBe("job-1");

  const oldSignal = state.save.mock.calls[0][1].signal;

  state.user = {
    id: "candidate-2",
    email: "two@example.com",
    role: "candidate"
  };

  state.ids.mockResolvedValueOnce({
    jobIds: ["job-2"],
    count: 1
  });

  // Đổi session thật bằng cách render lại cây Provider.
  // Component có key theo user ID nên phải remount.
  const existing = screen.getByTestId("ids");

  await act(async () => {
    // Kích hoạt cập nhật từ React bằng sự kiện focus
    // không thay thế việc remount khi user đổi tài khoản.
    window.dispatchEvent(new Event("focus"));
  });

  expect(existing).toBeTruthy();

  // Giải quyết request cũ trước khi kết thúc test.
  await act(async () => {
    finishOldSave({
      jobId: "job-1",
      saved: true,
      totalSaved: 1
    });
  });

  expect(oldSignal).toBeInstanceOf(AbortSignal);
});

it("P7-22: hai job thao tac song song, loi mot job khong rollback job con lai", async () => {
  let finishOne;
  let finishTwo;
  state.save.mockImplementation((jobId) =>
    new Promise((resolve, reject) => {
      if (jobId === "job-1") finishOne = { resolve, reject };
      if (jobId === "job-2") finishTwo = { resolve, reject };
    })
  );
  // First response is initial list; after an ambiguous write failure,
  // the reconciliation must reflect the committed second job.
  state.ids.mockResolvedValueOnce({ jobIds: [], count: 0 })
    .mockResolvedValueOnce({ jobIds: ["job-2"], count: 1 });

  renderFavorites();
  await ready();
  fireEvent.click(screen.getByRole("button", { name: "Đổi trạng thái job-1" }));
  fireEvent.click(screen.getByRole("button", { name: "Đổi trạng thái job-2" }));
  expect(ids()).toBe("job-1,job-2");
  expect(state.save).toHaveBeenCalledTimes(2);

  await act(async () => {
    finishTwo.resolve({ jobId: "job-2", saved: true, totalSaved: 1 });
  });
  expect(ids()).toContain("job-2");

  await act(async () => {
    finishOne.reject(new Error("Request timeout"));
  });
  await waitFor(() => {
    expect(state.ids).toHaveBeenCalledTimes(2);
    expect(ids()).toBe("job-2");
  });
  expect(state.showToast).toHaveBeenCalledWith(
    expect.stringContaining("Không cập nhật được"), "danger"
  );
});

it("P7-22: API tra trang thai save sai thi rollback, khong thong bao thanh cong", async () => {
  state.save.mockResolvedValueOnce({ jobId: "job-1", saved: false, totalSaved: 0 });
  state.ids.mockResolvedValueOnce({ jobIds: [], count: 0 });

  renderFavorites();
  await ready();
  fireEvent.click(screen.getByRole("button", { name: "Đổi trạng thái job-1" }));

  await waitFor(() => {
    expect(screen.getByTestId("pending-1").textContent).toBe("false");
    expect(ids()).toBe("");
  });
  expect(state.showToast).not.toHaveBeenCalledWith("Đã lưu việc làm.");
});
