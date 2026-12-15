
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null,
  ids: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  toast: vi.fn()
}));

vi.mock("../services/dataMode", () => ({ IS_API: true }));
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: state.user })
}));
vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: state.toast })
}));
vi.mock("../services/savedJobsApi", () => ({
  savedJobsApi: {
    ids: (...args) => state.ids(...args),
    save: (...args) => state.save(...args),
    remove: (...args) => state.remove(...args)
  }
}));

import { FavoritesProvider, useFavorites } from "../context/FavoritesContext";

function Probe() {
  const { favorites, canSave, toggleFavorite, loadingFavorites } = useFavorites();

  return (
    <div>
      <output data-testid="favorites">{favorites.join(",")}</output>
      <output data-testid="can-save">{String(canSave)}</output>
      <output data-testid="loading">{String(loadingFavorites)}</output>
      <button onClick={() => void toggleFavorite("job-1")}>Đổi job-1</button>
      <button onClick={() => void toggleFavorite("job-2")}>Đổi job-2</button>
    </div>
  );
}

function tree() {
  return <FavoritesProvider><Probe /></FavoritesProvider>;
}

const getIds = () => screen.getByTestId("favorites").textContent;
const user = (id) => ({
  id,
  email: `${id}@example.com`,
  role: "candidate"
});

beforeEach(() => {
  vi.resetAllMocks();
  state.user = user("candidate-a");
  state.ids.mockResolvedValue({ jobIds: [], count: 0 });
  state.save.mockResolvedValue({ jobId: "job-1", saved: true });
  state.remove.mockResolvedValue({ jobId: "job-1", saved: false });
});

it("chuyển Candidate A sang B: hủy PUT cũ và không lẫn dữ liệu", async () => {
  let resolveSave;

  state.ids.mockImplementation(() => Promise.resolve({
    jobIds: state.user.id === "candidate-a" ? ["only-a"] : ["only-b"],
    count: 1
  }));

  state.save.mockImplementation(() => new Promise((resolve) => {
    resolveSave = resolve;
  }));

  const view = render(tree());

  await waitFor(() => expect(getIds()).toBe("only-a"));
  await waitFor(() =>
    expect(screen.getByTestId("loading").textContent).toBe("false")
  );

  fireEvent.click(screen.getByRole("button", { name: "Đổi job-1" }));

  expect(getIds()).toBe("only-a,job-1");
  expect(state.save).toHaveBeenCalledTimes(1);

  const oldSignal = state.save.mock.calls[0][1].signal;

  state.user = user("candidate-b");
  view.rerender(tree());

  await waitFor(() => expect(getIds()).toBe("only-b"));
  expect(oldSignal.aborted).toBe(true);

  await act(async () => {
    resolveSave({ jobId: "job-1", saved: true });
  });

  expect(getIds()).toBe("only-b");
  expect(state.toast).not.toHaveBeenCalledWith("Đã lưu việc làm.");

  state.user = null;
  view.rerender(tree());

  expect(getIds()).toBe("");
  expect(screen.getByTestId("can-save").textContent).toBe("false");
});

it("GET cũ phản hồi muộn sau khi đổi tài khoản không ghi đè B", async () => {
  let resolveOldLoad;

  state.ids
    .mockImplementationOnce(() => new Promise((resolve) => {
      resolveOldLoad = resolve;
    }))
    .mockResolvedValueOnce({ jobIds: ["only-b"], count: 1 });

  const view = render(tree());

  expect(state.ids).toHaveBeenCalledTimes(1);
  const oldSignal = state.ids.mock.calls[0][0].signal;

  state.user = user("candidate-b");
  view.rerender(tree());

  await waitFor(() => expect(getIds()).toBe("only-b"));
  expect(oldSignal.aborted).toBe(true);

  await act(async () => {
    resolveOldLoad({ jobIds: ["only-a"], count: 1 });
  });

  expect(getIds()).toBe("only-b");
});

it("focus trở lại tab tải trạng thái mới từ server", async () => {
  state.ids
    .mockResolvedValueOnce({ jobIds: ["job-1"], count: 1 })
    .mockResolvedValueOnce({ jobIds: ["job-2"], count: 1 });

  render(tree());

  await waitFor(() => expect(getIds()).toBe("job-1"));

  act(() => window.dispatchEvent(new Event("focus")));

  await waitFor(() => expect(getIds()).toBe("job-2"));
  expect(state.ids).toHaveBeenCalledTimes(2);
});

it("hai công việc thao tác đồng thời: lỗi một job chỉ rollback job đó", async () => {
  state.save.mockImplementation((id) =>
    id === "job-1"
      ? Promise.reject(new Error("Network offline"))
      : Promise.resolve({ jobId: "job-2", saved: true })
  );

  render(tree());

  await waitFor(() =>
    expect(screen.getByTestId("loading").textContent).toBe("false")
  );

  fireEvent.click(screen.getByRole("button", { name: "Đổi job-1" }));
  fireEvent.click(screen.getByRole("button", { name: "Đổi job-2" }));

  await waitFor(() => {
    expect(state.save).toHaveBeenCalledTimes(2);
    expect(getIds()).toBe("job-2");
  });

  expect(state.toast).toHaveBeenCalledWith(
    expect.stringContaining("Không cập nhật được"),
    "danger"
  );
});
