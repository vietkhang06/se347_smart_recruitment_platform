import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  upload: vi.fn(), bind: vi.fn(), clear: vi.fn()
}));

vi.mock("../services/candidateAvatarApi", () => ({
  candidateAvatarApi: {
    uploadAvatar: (...args) => state.upload(...args),
    bindAvatar: (...args) => state.bind(...args),
    clearAvatar: (...args) => state.clear(...args)
  },
  resolveBackendAvatarUrl: (url) =>
    url?.startsWith("/api/") ? `http://localhost:8081${url}` : (url || "")
}));

import ApiAvatarUploader from "../components/candidate/ApiAvatarUploader";
import { AUTH_EVENTS } from "../services/authPolicy";

const ID = "550e8400-e29b-41d4-a716-446655440000";
const user = { id: "candidate-1", avatarUrl: "" };

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:preview-avatar")
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn()
  });
  state.upload.mockResolvedValue({ id: ID, public_url: `/api/v1/media/${ID}` });
  state.bind.mockResolvedValue({ avatar_url: `/api/v1/media/${ID}` });
  state.clear.mockResolvedValue({ avatar_url: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function choose(type = "image/png") {
  const file = new File(["data"], "avatar.png", { type });
  fireEvent.change(screen.getByLabelText("Chọn ảnh đại diện"), {
    target: { files: [file] }
  });
  return file;
}

it("không upload file sai định dạng", () => {
  render(<ApiAvatarUploader user={user} />);
  choose("text/plain");
  expect(screen.getByRole("alert").textContent).toContain("JPG, PNG hoặc WebP");
  expect(state.upload).not.toHaveBeenCalled();
});

it("preview, hủy chọn: không đụng tới API", () => {
  render(<ApiAvatarUploader user={user} />);
  choose();
  expect(screen.getByAltText("Xem trước ảnh đại diện").getAttribute("src"))
    .toBe("blob:preview-avatar");
  fireEvent.click(screen.getByRole("button", { name: "Hủy chọn" }));
  expect(state.upload).not.toHaveBeenCalled();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-avatar");
});

it("upload và bind thành công thì báo AuthContext đồng bộ Header", async () => {
  const observer = vi.fn();
  window.addEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  try {
    render(<ApiAvatarUploader user={user} />);
    choose();
    fireEvent.click(screen.getByRole("button", { name: "Lưu ảnh" }));

    await waitFor(() => expect(state.bind).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    ));
    expect(state.upload).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Đã cập nhật ảnh đại diện.")).toBeTruthy();
    expect(observer).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  }
});

it("P8-08: bind lỗi giữ avatar cũ, không để preview giả", async () => {
  const observer = vi.fn();
  window.addEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  try {
    state.bind.mockRejectedValue(new Error("Không có quyền gắn ảnh"));
    const previous = `/api/v1/media/${ID}`;

    render(<ApiAvatarUploader user={{ ...user, avatarUrl: previous }} />);
    choose();

    fireEvent.click(screen.getByRole("button", { name: "Lưu ảnh" }));

    expect((await screen.findByRole("alert")).textContent)
      .toContain("Không có quyền gắn ảnh");

    await waitFor(() => {
      expect(screen.getByAltText("Ảnh đại diện hiện tại").getAttribute("src"))
        .toBe(`http://localhost:8081${previous}`);
    });

    expect(screen.queryByAltText("Xem trước ảnh đại diện")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-avatar");
    expect(observer).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  }
});

it("P8-08: upload lỗi không làm mất avatar đã lưu", async () => {
  state.upload.mockRejectedValue(new Error("Upload failed"));
  const previous = `/api/v1/media/${ID}`;

  render(<ApiAvatarUploader user={{ ...user, avatarUrl: previous }} />);
  choose();
  fireEvent.click(screen.getByRole("button", { name: "Lưu ảnh" }));

  expect((await screen.findByRole("alert")).textContent)
    .toContain("Upload failed");

  expect(screen.getByAltText("Ảnh đại diện hiện tại").getAttribute("src"))
    .toBe(`http://localhost:8081${previous}`);

  expect(state.bind).not.toHaveBeenCalled();
});

it("P8-08: bind 200 nhung thieu avatar URL khong bao thanh cong gia", async () => {
  const previous = `/api/v1/media/${ID}`;
  const observer = vi.fn();
  window.addEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);

  try {
    state.bind.mockResolvedValueOnce({});

    render(
      <ApiAvatarUploader
        user={{ ...user, avatarUrl: previous }}
      />
    );

    choose();
    fireEvent.click(screen.getByRole("button", { name: "Lưu ảnh" }));

    expect((await screen.findByRole("alert")).textContent)
      .toContain("chưa xác nhận");

    expect(screen.getByAltText("Ảnh đại diện hiện tại")
      .getAttribute("src"))
      .toBe(`http://localhost:8081${previous}`);

    expect(observer).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  }
});
it("xóa ảnh đã lưu và gọi đồng bộ Auth", async () => {
  const observer = vi.fn();
  window.addEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  try {
    render(<ApiAvatarUploader user={{ ...user, avatarUrl: `/api/v1/media/${ID}` }} />);
    fireEvent.click(screen.getByRole("button", { name: "Xóa ảnh hiện tại" }));
    await waitFor(() => expect(state.clear).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Đã xóa ảnh đại diện.")).toBeTruthy();
    expect(observer).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener(AUTH_EVENTS.AUTH_CHANGED, observer);
  }
});
