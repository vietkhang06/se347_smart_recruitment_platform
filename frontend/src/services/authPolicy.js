export const AUTH_EVENTS = {
  SESSION_EXPIRED: "matchajob:session-expired",
  ACCESS_DENIED: "matchajob:access-denied",
  AUTH_CHANGED: "matchajob:auth-changed"
};

export const SESSION_NOTICE_KEY = "matchajob_session_notice";

export const DEFAULT_SESSION_EXPIRED_MESSAGE =
  "Phiên đăng nhập đã hết hạn hoặc tài khoản không còn hiệu lực. Vui lòng đăng nhập lại.";

export const DEFAULT_FORBIDDEN_MESSAGE =
  "Bạn không có quyền thực hiện thao tác này.";

export const DEFAULT_INVALID_CREDENTIALS_MESSAGE =
  "Email hoặc mật khẩu không đúng.";

export const DEFAULT_DUPLICATE_EMAIL_MESSAGE =
  "Email đã tồn tại trên hệ thống MatchaJob. Vui lòng sử dụng email khác hoặc đăng nhập.";

export const DEFAULT_NETWORK_ERROR_MESSAGE =
  "Không kết nối được máy chủ. Kiểm tra kết nối mạng và thử lại.";

export function isDuplicateEmailError(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const rawMessage = String(error?.message || error?.data?.detail || error?.data?.message || "").trim();

  return (
    status === 409 ||
    code === "EMAIL_ALREADY_EXISTS" ||
    /email.*(already|exists|registered|tồn tại|đã đăng ký|đã được sử dụng)|already registered/i.test(
      rawMessage
    )
  );
}

export function formatRegisterSuccessMessage(rawMessage, role = "candidate") {
  const cleaned = String(rawMessage || "").trim();
  const isRawEnglishSuccess =
    !cleaned || /^user registered successfully\.?$/i.test(cleaned);

  if (!isRawEnglishSuccess) {
    return cleaned;
  }

  if (String(role || "").toLowerCase() === "employer") {
    return "Đăng ký tài khoản nhà tuyển dụng thành công. Vui lòng kiểm tra hộp thư để nhập mã xác thực.";
  }

  return "Đăng ký tài khoản ứng viên thành công! Vui lòng đăng nhập để bắt đầu tìm việc trên MatchaJob.";
}

export function getRoleLabel(role) {
  switch (String(role || "").toLowerCase()) {
    case "candidate":
      return "ứng viên";
    case "employer":
      return "nhà tuyển dụng";
    case "admin":
      return "quản trị viên";
    default:
      return "người dùng";
  }
}

export function getRoleHomePath(role) {
  switch (String(role || "").toLowerCase()) {
    case "employer":
      return "/employer";
    case "admin":
      return "/admin";
    default:
      return "/";
  }
}

export function getRoleWorkspacePath(role) {
  switch (String(role || "").toLowerCase()) {
    case "employer":
      return "/employer";
    case "admin":
      return "/admin";
    case "candidate":
      return "/candidate/profile";
    default:
      return "/";
  }
}

export function getRoleProfilePath(role) {
  switch (String(role || "").toLowerCase()) {
    case "employer":
      return "/employer#profile";
    case "admin":
      return "/admin#profile";
    case "candidate":
      return "/candidate/profile";
    default:
      return "/";
  }
}

export function getRoleWorkspaceLabel(role) {
  switch (String(role || "").toLowerCase()) {
    case "employer":
      return "Về cổng Nhà tuyển dụng";
    case "admin":
      return "Về cổng Quản trị";
    case "candidate":
      return "Về hồ sơ Ứng viên";
    default:
      return "Về trang chủ";
  }
}

export function isReturnPathAllowedForRole(from, role) {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) {
    return false;
  }

  const normalizedRole = String(role || "").toLowerCase();
  const allowedPrefixes =
    normalizedRole === "employer"
      ? ["/employer", "/jobs"]
      : normalizedRole === "admin"
        ? ["/admin"]
        : normalizedRole === "candidate"
          ? ["/candidate", "/jobs"]
          : [];

  return allowedPrefixes.some(
    (prefix) =>
      from === prefix ||
      ["/", "?", "#"].some((sep) => from.startsWith(prefix + sep))
  );
}

export function formatAuthHttpError(error, { context = "request" } = {}) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const rawMessage = String(error?.message || "").trim();

  if (code === "ACCOUNT_SUSPENDED") {
    return "Tài khoản của bạn đã bị khóa bởi quản trị viên. Vui lòng liên hệ hỗ trợ.";
  }

  if (code === "ACCOUNT_NOT_ACTIVATED") {
    return "Tài khoản chưa được xác minh email. Vui lòng kích hoạt tài khoản trước khi đăng nhập.";
  }

  if (isDuplicateEmailError(error)) {
    return DEFAULT_DUPLICATE_EMAIL_MESSAGE;
  }

  if (/size must be one of/i.test(rawMessage)) {
    return "Quy mô nhân sự chưa hợp lệ. Vui lòng chọn một mức quy mô trong danh sách.";
  }

  if (context === "register" && status === 400) {
    if (/valid email|email.*invalid/i.test(rawMessage)) {
      return "Địa chỉ email chưa đúng định dạng. Vui lòng kiểm tra lại.";
    }
    if (/password.*8 characters|password.*72/i.test(rawMessage)) {
      return "Mật khẩu cần tối thiểu 8 ký tự và không vượt quá 72 byte UTF-8.";
    }
    if (/role/i.test(rawMessage)) {
      return "Vai trò đăng ký không hợp lệ. Vui lòng chọn Ứng viên hoặc Nhà tuyển dụng.";
    }
  }

  if (context === "login" && (code === "INVALID_CREDENTIALS" || status === 401)) {
    const isGenericEnglishOrStatus =
      !rawMessage ||
      /^invalid email or password\.?$/i.test(rawMessage) ||
      /^bad credentials\.?$/i.test(rawMessage) ||
      /^unauthorized\.?$/i.test(rawMessage) ||
      /^yêu cầu thất bại \(401\)\.?$/i.test(rawMessage);
    return isGenericEnglishOrStatus ? DEFAULT_INVALID_CREDENTIALS_MESSAGE : rawMessage;
  }

  if (status === 401) {
    const isGenericUnauthorized =
      !rawMessage ||
      /^unauthorized\.?$/i.test(rawMessage) ||
      /full authentication is required/i.test(rawMessage) ||
      /^yêu cầu thất bại \(401\)\.?$/i.test(rawMessage);
    return isGenericUnauthorized ? DEFAULT_SESSION_EXPIRED_MESSAGE : rawMessage;
  }

  if (status === 403) {
    const isGenericForbidden =
      !rawMessage ||
      /^forbidden\.?$/i.test(rawMessage) ||
      /^access is denied/i.test(rawMessage) ||
      /^yêu cầu thất bại \(403\)\.?$/i.test(rawMessage);
    return isGenericForbidden ? DEFAULT_FORBIDDEN_MESSAGE : rawMessage;
  }

  if (status === 0) {
    return rawMessage || DEFAULT_NETWORK_ERROR_MESSAGE;
  }

  return rawMessage || "Đã xảy ra lỗi. Vui lòng thử lại.";
}

export function saveSessionNotice(message) {
  try {
    if (message) {
      sessionStorage.setItem(SESSION_NOTICE_KEY, String(message));
    } else {
      sessionStorage.removeItem(SESSION_NOTICE_KEY);
    }
  } catch {
    // Ignore storage restriction errors in sandboxed/private browsers.
  }
}

export function peekSessionNotice() {
  try {
    return sessionStorage.getItem(SESSION_NOTICE_KEY) || "";
  } catch {
    return "";
  }
}

export function clearSessionNotice() {
  try {
    sessionStorage.removeItem(SESSION_NOTICE_KEY);
  } catch {
    // Ignore storage restriction errors.
  }
}
