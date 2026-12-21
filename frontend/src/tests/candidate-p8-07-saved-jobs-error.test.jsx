import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { id: "candidate-p8", email: "p8@example.com", role: "candidate" },
  ids: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  showToast: vi.fn()
}));

vi.mock("../services/dataMode", () => ({ IS_API: true }));
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: state.user })
}));
vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: state.showToast })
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
  const { favorites, favoritesError, isFavorite, toggleFavorite, retryFavorites } =
    useFavorites();

  return (
    <div>
      <output data-testid="ids">{favorites.join(",")}</output>
      <output data-testid="heart">{String(isFavorite("job-1"))}</output>
      <output data-testid="error">{favoritesError}</output>
      <button onClick={() => void toggleFavorite("job-1")}>Lưu</button>
      <button onClick={retryFavorites}>Thử lại</button>
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.ids.mockReset();
  state.save.mockReset();
  state.remove.mockReset();
});

it("P8-07: GET 500 khong giu tim cu va khong cho luu gia", async () => {
  state.ids
    .mockResolvedValueOnce({ jobIds: ["job-1"], count: 1 })
    .mockRejectedValueOnce(
      Object.assign(new Error("HTTP 500"), { status: 500 })
    )
    .mockResolvedValueOnce({ jobIds: ["job-2"], count: 1 });

  render(<FavoritesProvider><Probe /></FavoritesProvider>);

  await waitFor(() => {
    expect(screen.getByTestId("ids").textContent).toBe("job-1");
    expect(screen.getByTestId("heart").textContent).toBe("true");
  });

  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });

  await waitFor(() => {
    expect(screen.getByTestId("error").textContent).toContain("500");
  });

  expect(screen.getByTestId("heart").textContent).toBe("false");
  expect(screen.getByTestId("ids").textContent).toBe("");

  fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
  expect(state.save).not.toHaveBeenCalled();
  expect(state.remove).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));

  await waitFor(() => {
    expect(screen.getByTestId("ids").textContent).toBe("job-2");
    expect(screen.getByTestId("error").textContent).toBe("");
  });
  expect(state.ids).toHaveBeenCalledTimes(3);
});