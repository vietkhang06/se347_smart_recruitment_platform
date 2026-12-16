import { beforeEach, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn() }));
vi.mock("../services/httpClient", () => ({
  httpClient: client,
  buildFullUrl: (path) => `http://localhost:8081${path}`
}));

import {
  candidateAvatarApi,
  resolveBackendAvatarUrl
} from "../services/candidateAvatarApi";

const ID = "550e8400-e29b-41d4-a716-446655440000";

beforeEach(() => {
  vi.resetAllMocks();
  client.post.mockResolvedValue({ id: ID, public_url: `/api/v1/media/${ID}` });
  client.patch.mockResolvedValue({ avatar_url: `/api/v1/media/${ID}` });
});

it("gửi multipart theo controller: file + media_type=user_avatar", async () => {
  const file = new File(["image"], "avatar.png", { type: "image/png" });
  await candidateAvatarApi.uploadAvatar(file);

  expect(client.post).toHaveBeenCalledTimes(1);
  const [path, form] = client.post.mock.calls[0];
  expect(path).toBe("/v1/media/upload");
  expect(form).toBeInstanceOf(FormData);
  expect(form.get("file").name).toBe("avatar.png");
  expect(form.get("file").type).toBe("image/png");
  expect(form.get("media_type")).toBe("user_avatar");
});

it("gắn avatar vào user hiện tại bằng media ID, không sửa hồ sơ Candidate", async () => {
  await candidateAvatarApi.bindAvatar(ID);
  expect(client.patch).toHaveBeenCalledWith(
    "/v1/users/me",
    { avatar_media_id: ID },
    {}
  );
});

it("xóa avatar bằng avatar_media_id:null", async () => {
  await candidateAvatarApi.clearAvatar();
  expect(client.patch).toHaveBeenCalledWith(
    "/v1/users/me",
    { avatar_media_id: null },
    {}
  );
});

it("chặn media ID không hợp lệ trước request", () => {
  expect(() => candidateAvatarApi.bindAvatar("not-a-uuid"))
    .toThrow(/mã ảnh đại diện/);
  expect(client.patch).not.toHaveBeenCalled();
});

it("chuyển avatar_url /api/v1/media sang đúng origin Backend", () => {
  expect(resolveBackendAvatarUrl(`/api/v1/media/${ID}`))
    .toBe(`http://localhost:8081/api/v1/media/${ID}`);
  expect(resolveBackendAvatarUrl("javascript:alert(1)"))
    .toBe("");
});
