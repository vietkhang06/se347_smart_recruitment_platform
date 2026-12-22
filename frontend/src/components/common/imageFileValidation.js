/** Kiểm tra tệp ảnh (JPG/PNG/WebP ≤ 5 MB) và chuẩn hóa lỗi upload sang tiếng Việt. */
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_EXT = /\.(jpe?g|png|webp)$/i;
const FORBIDDEN_EXT = /\.(gif|svg)$/i;

export function validateImageFile(file) {
  if (!(file instanceof File)) {
    return "Tệp ảnh không hợp lệ. Vui lòng chọn lại.";
  }

  const mime = String(file.type || "").toLowerCase().trim();
  const name = String(file.name || "").trim();

  if (mime === "image/gif" || mime === "image/svg+xml" || FORBIDDEN_EXT.test(name)) {
    return "Không hỗ trợ định dạng GIF hoặc SVG. Vui lòng chọn ảnh JPG, PNG hoặc WebP.";
  }

  const validMime = mime ? ALLOWED_MIME.has(mime) : ALLOWED_EXT.test(name);
  if (!validMime) {
    return "Định dạng ảnh không hợp lệ. Chỉ chấp nhận tệp JPG, PNG hoặc WebP.";
  }

  if (file.size === 0) {
    return "Tệp ảnh trống hoặc bị hỏng. Vui lòng chọn ảnh khác.";
  }

  if (file.size > MAX_BYTES) {
    return "Dung lượng ảnh vượt quá 5 MB. Vui lòng chọn ảnh nhỏ hơn.";
  }

  return "";
}

export function formatImageUploadError(error) {
  const status = Number(error?.status);
  const rawMessage = String(error?.message || "").trim();

  if (status === 413 || /413|payload too large|file too large|maximum upload size/i.test(rawMessage)) {
    return "Ảnh vượt quá dung lượng tối đa 5 MB cho phép trên máy chủ. Vui lòng chọn ảnh nhẹ hơn.";
  }

  if (status === 403) {
    return "Bạn không có quyền tải lên hoặc thay đổi ảnh này.";
  }

  if (status === 401) {
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  }

  if (status === 400) {
    const looksGenericEnglish =
      !rawMessage ||
      /^(bad request|invalid|unsupported|yêu cầu thất bại \(400\))/i.test(rawMessage);
    if (looksGenericEnglish) {
      return "Ảnh không hợp lệ. Chỉ nhận JPG, PNG hoặc WebP (mỗi cạnh ≤ 8192 px và ≤ 4 MP).";
    }
    return rawMessage;
  }

  if (status === 0) {
    return rawMessage || "Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.";
  }

  return rawMessage || "Không thể xử lý ảnh. Vui lòng thử lại.";
}
