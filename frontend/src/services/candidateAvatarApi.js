import { buildFullUrl, httpClient } from "./httpClient";

const MEDIA_PATH = /^\/(?:api\/)?v1\/media\/[0-9a-fA-F-]{36}(?:\/content)?$/;
const MEDIA_ID = /^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/;

// Backend trả avatar_url/logo_url/cover_image_url dạng /api/v1/media/{uuid}
// hoặc /api/v1/media/{uuid}/content. Ảnh phải lấy từ địa chỉ Backend, không phải origin Vite.
export function resolveBackendAvatarUrl(value) {
  const url = String(value ?? "").trim();
  if (/^https?:\/\//i.test(url)) return url;
  if (/^data:image\//i.test(url)) return url;
  if (MEDIA_PATH.test(url)) return buildFullUrl(url);
  return "";
}

export const resolveBackendMediaUrl = resolveBackendAvatarUrl;

export const candidateAvatarApi = {
  uploadAvatar(file, options = {}) {
    if (!(file instanceof File)) {
      throw new Error("Tệp ảnh đại diện không hợp lệ.");
    }
    const form = new FormData();
    form.append("file", file);
    form.append("media_type", "user_avatar");
    return httpClient.post("/v1/media/upload", form, options);
  },

  bindAvatar(mediaId, options = {}) {
    const id = String(mediaId ?? "").trim();
    if (!MEDIA_ID.test(id)) {
      throw new Error("Máy chủ trả mã ảnh đại diện không hợp lệ.");
    }
    return httpClient.patch("/v1/users/me", { avatar_media_id: id }, options);
  },

  clearAvatar(options = {}) {
    // Trường hiện diện với giá trị null: yêu cầu Backend xóa avatar.
    return httpClient.patch("/v1/users/me", { avatar_media_id: null }, options);
  }
};
