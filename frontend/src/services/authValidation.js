/**
 * Bộ hàm validation dùng chung cho toàn bộ luồng Authentication (Login, Register, Reset Password).
 * Một nguồn chân lý duy nhất — không lặp lại regex hay rule kiểm tra giữa các trang.
 */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const VN_PHONE_ALLOWED_CHARS_REGEX = /^[+\d\s.-]+$/;
export const VN_PHONE_REGEX = /^(0|\+84)([35789]\d{8}|2\d{9})$/;

export const COMPANY_SIZE_OPTIONS = [
  { value: "1-49", label: "1 – 49 nhân sự" },
  { value: "50-150", label: "50 – 150 nhân sự" },
  { value: "150-500", label: "150 – 500 nhân sự" },
  { value: "500-1000", label: "500 – 1.000 nhân sự" },
  { value: "1000+", label: "Trên 1.000 nhân sự" }
];

export function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

export function normalizePhone(value) {
  return String(value || "").replace(/[\s.-]/g, "").trim();
}

export function isValidHttpUrl(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes(".")
    );
  } catch {
    return false;
  }
}

export function validateEmail(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return "Vui lòng nhập địa chỉ email.";
  }
  if (!EMAIL_REGEX.test(trimmed) || trimmed.length > 255) {
    return "Địa chỉ email chưa đúng định dạng (VD: name@example.com).";
  }
  return "";
}

export function validateFullName(value, { required = true, label = "họ và tên" } = {}) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return required ? `Vui lòng nhập ${label}.` : "";
  }
  if (trimmed.length < 2) {
    return `${label.charAt(0).toUpperCase() + label.slice(1)} cần tối thiểu 2 ký tự.`;
  }
  if (trimmed.length > 100) {
    return `${label.charAt(0).toUpperCase() + label.slice(1)} tối đa 100 ký tự.`;
  }
  return "";
}

export function validateLoginPassword(value) {
  if (!String(value || "")) {
    return "Vui lòng nhập mật khẩu.";
  }
  return "";
}

export function evaluatePasswordCriteria(password) {
  const value = String(password || "");
  const byteLength = new TextEncoder().encode(value).length;

  const minLength = value.length >= 8;
  const maxBytes = byteLength <= 72;
  const hasUppercase = /[A-Z]/.test(value);
  const hasLowercase = /[a-z]/.test(value);
  const hasNumber = /\d/.test(value);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(value);
  const noEdgeSpaces = value === value.trim();

  const items = [
    { key: "minLength", label: "Tối thiểu 8 ký tự", met: minLength },
    { key: "hasUppercase", label: "Có chữ hoa (A–Z)", met: hasUppercase },
    { key: "hasLowercase", label: "Có chữ thường (a–z)", met: hasLowercase },
    { key: "hasNumber", label: "Có chữ số (0–9)", met: hasNumber },
    { key: "hasSpecial", label: "Có ký tự đặc biệt (!@#$...)", met: hasSpecial }
  ];

  const metCount = items.filter((item) => item.met).length;
  const allMet =
    minLength &&
    maxBytes &&
    hasUppercase &&
    hasLowercase &&
    hasNumber &&
    hasSpecial &&
    noEdgeSpaces;

  return {
    minLength,
    maxBytes,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    noEdgeSpaces,
    items,
    metCount,
    allMet
  };
}

export function validateStrongPassword(password) {
  const value = String(password || "");
  if (!value) {
    return "Vui lòng nhập mật khẩu.";
  }

  const criteria = evaluatePasswordCriteria(value);
  if (!criteria.noEdgeSpaces) {
    return "Mật khẩu không được chứa khoảng trắng ở đầu hoặc cuối.";
  }
  if (!criteria.minLength || !criteria.maxBytes) {
    return "Mật khẩu cần từ 8 ký tự đến tối đa 72 byte UTF-8.";
  }
  if (
    !criteria.hasUppercase ||
    !criteria.hasLowercase ||
    !criteria.hasNumber ||
    !criteria.hasSpecial
  ) {
    return "Mật khẩu cần đáp ứng đầy đủ các tiêu chí bảo mật bên dưới.";
  }
  return "";
}

export function validateConfirmPassword(password, confirmPassword) {
  const confirmVal = String(confirmPassword || "");
  if (!confirmVal) {
    return "Vui lòng nhập lại mật khẩu để xác nhận.";
  }
  if (confirmVal !== String(password || "")) {
    return "Mật khẩu xác nhận chưa trùng khớp.";
  }
  return "";
}

export function validateCompanyName(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return "Vui lòng nhập tên doanh nghiệp.";
  }
  if (trimmed.length < 2) {
    return "Tên doanh nghiệp cần tối thiểu 2 ký tự.";
  }
  if (trimmed.length > 150) {
    return "Tên doanh nghiệp tối đa 150 ký tự.";
  }
  return "";
}

export function validateVietnamesePhone(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "Vui lòng nhập số điện thoại liên hệ.";
  }
  if (!VN_PHONE_ALLOWED_CHARS_REGEX.test(raw)) {
    return "Số điện thoại chứa ký tự không hợp lệ. Chỉ nhập chữ số (VD: 0912345678).";
  }
  const normalized = normalizePhone(raw);
  if (!VN_PHONE_REGEX.test(normalized)) {
    return "Số điện thoại Việt Nam không hợp lệ (VD: 0912345678 hoặc +84912345678).";
  }
  return "";
}

export function validateOptionalWebsite(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return "";
  }
  if (!isValidHttpUrl(trimmed) || trimmed.length > 255) {
    return "Website doanh nghiệp không đúng định dạng URL (VD: https://doanhnghiep.vn).";
  }
  return "";
}

export function validateCompanyAddress(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return "Vui lòng nhập địa chỉ doanh nghiệp.";
  }
  if (trimmed.length < 5) {
    return "Địa chỉ doanh nghiệp cần cụ thể hơn (tối thiểu 5 ký tự).";
  }
  if (trimmed.length > 255) {
    return "Địa chỉ doanh nghiệp tối đa 255 ký tự.";
  }
  return "";
}

export function validateCompanySize(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return "Vui lòng chọn quy mô doanh nghiệp.";
  }
  if (!COMPANY_SIZE_OPTIONS.some((opt) => opt.value === trimmed)) {
    return "Quy mô doanh nghiệp không hợp lệ.";
  }
  return "";
}
