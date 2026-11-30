import { mockStore } from "../mockStore";
const USERS_KEY = "matchajob_store_users";
const roles = { candidate: "Ứng viên", employer: "Nhà tuyển dụng" };
export const DEMO_PASSWORD = "Demo123!";
const normalize = value => String(value || "").trim().toLowerCase();
function error(message, status) { return Object.assign(new Error(message), { status }); }
async function digest(password, salt) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${password}`));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
}
// Mật khẩu demo không thay thế cơ chế bảo mật backend. Không dùng mật khẩu thật.
export const mockAuthService = {
  async verify(account, password) {
    const valid = account.demoPasswordHash
      ? await digest(password, account.demoPasswordSalt) === account.demoPasswordHash
      : password === DEMO_PASSWORD;
    if (!valid) throw error("Email hoặc mật khẩu không đúng.", 401);
  },
  async register({ email, password, role, name = "", companyName = "" }) {
    email = normalize(email);
    if (!roles[role]) throw error("Vai trò đăng ký không hợp lệ.", 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) throw error("Email không hợp lệ.", 400);
    if (role === "employer" && !companyName.trim()) throw error("Nhập tên doanh nghiệp.", 400);
    const salt = crypto.randomUUID();
    const hash = await digest(password, salt);
    // Đọc lại sau await để hai lần đăng ký đồng thời không tạo email trùng.
    const users = mockStore.getUsers();
    if (users.some(u => [u.email, u.personalEmail].some(v => v && normalize(v) === email))) throw error("Email đã tồn tại.", 409);
    const id = `USR-${crypto.randomUUID()}`;
    const companiesKey = "matchajob_store_companies";
    const companyId = role === "employer" ? `COMP-${crypto.randomUUID()}` : null;
    const user = { id, email, name: name.trim() || email.split("@")[0], role: roles[role], status: "Hoạt động", joined: new Date().toLocaleDateString("vi-VN"), isVerified: false,
      demoPasswordHash: hash, demoPasswordSalt: salt, ...(companyId ? { companyId, contactPerson: name.trim() } : {}) };
    const beforeUsers = localStorage.getItem(USERS_KEY);
    const beforeCompanies = localStorage.getItem(companiesKey);
    try {
      if (companyId) {
        const companies = mockStore.getCompanies();
        localStorage.setItem(companiesKey, JSON.stringify([...companies, { id: companyId, name: companyName.trim(), email, status: "Chưa xác minh", logo: "DN", location: "Chưa cập nhật" }]));
      }
      localStorage.setItem(USERS_KEY, JSON.stringify([...users, user]));
    } catch {
      for (const [key, value] of [[USERS_KEY, beforeUsers], [companiesKey, beforeCompanies]]) {
        try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* Giữ lỗi lưu ban đầu. */ }
      }
      throw error("Không lưu được tài khoản. Kiểm tra dung lượng trình duyệt.", 507);
    }
    window.dispatchEvent(new Event("matchajob:store-changed"));
    return { id, email, message: "Đăng ký demo thành công. Bạn có thể đăng nhập ngay trên trình duyệt này." };
  },
  async requestPasswordReset({ email }) {
    const target = normalize(email);
    const users = mockStore.getUsers();
    const account = users.find((u) => [u.email, u.personalEmail].some((v) => v && normalize(v) === target));
    let devResetPath = null;
    if (account) {
      const token = crypto.randomUUID().replace(/-/g, "");
      const key = "matchajob_mock_reset_tokens";
      const current = (() => {
        try { return JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { return {}; }
      })();
      current[token] = {
        userId: account.id,
        email: target,
        expiresAt: Date.now() + 15 * 60 * 1000,
        used: false
      };
      try { sessionStorage.setItem(key, JSON.stringify(current)); } catch { /* ignore */ }
      devResetPath = `/reset-password?token=${encodeURIComponent(token)}&email=${encodeURIComponent(target)}`;
    }
    return {
      message: "Nếu địa chỉ email này tồn tại trong hệ thống, chúng tôi đã gửi hướng dẫn khôi phục mật khẩu tới hộp thư của bạn.",
      expiresInMinutes: 15,
      ...(devResetPath ? { devResetPath } : {})
    };
  },
  async confirmPasswordReset({ token, newPassword }) {
    const key = "matchajob_mock_reset_tokens";
    const tokens = (() => {
      try { return JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { return {}; }
    })();
    const record = tokens[String(token || "").trim()];
    if (!record || record.used) {
      const err = error("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã được sử dụng.", 410);
      err.code = "RESET_TOKEN_INVALID";
      throw err;
    }
    if (record.expiresAt < Date.now()) {
      const err = error("Liên kết đặt lại mật khẩu đã hết hạn.", 410);
      err.code = "RESET_TOKEN_EXPIRED";
      throw err;
    }
    const users = mockStore.getUsers();
    const idx = users.findIndex((u) => String(u.id) === String(record.userId));
    if (idx === -1) {
      const err = error("Tài khoản không còn tồn tại.", 410);
      err.code = "RESET_TOKEN_INVALID";
      throw err;
    }
    const salt = crypto.randomUUID();
    const hash = await digest(newPassword, salt);
    users[idx] = { ...users[idx], demoPasswordHash: hash, demoPasswordSalt: salt };
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    tokens[String(token || "").trim()] = { ...record, used: true };
    try { sessionStorage.setItem(key, JSON.stringify(tokens)); } catch { /* ignore */ }
    window.dispatchEvent(new Event("matchajob:store-changed"));
    return { message: "Mật khẩu đã được đặt lại thành công." };
  },
  async changePassword({ userId, currentPassword, newPassword }) {
    const users = mockStore.getUsers();
    const idx = users.findIndex((u) => String(u.id) === String(userId));
    if (idx === -1) throw error("Không tìm thấy tài khoản.", 404);
    const account = users[idx];
    const valid = account.demoPasswordHash
      ? (await digest(currentPassword, account.demoPasswordSalt)) === account.demoPasswordHash
      : currentPassword === DEMO_PASSWORD;
    if (!valid) {
      const err = error("Mật khẩu hiện tại không chính xác.", 400);
      err.code = "INVALID_CURRENT_PASSWORD";
      throw err;
    }
    if (currentPassword === newPassword) {
      const err = error("Mật khẩu mới phải khác mật khẩu hiện tại.", 400);
      err.code = "SAME_PASSWORD";
      throw err;
    }
    const salt = crypto.randomUUID();
    const hash = await digest(newPassword, salt);
    users[idx] = { ...account, demoPasswordHash: hash, demoPasswordSalt: salt };
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    window.dispatchEvent(new Event("matchajob:store-changed"));
    return { message: "Đổi mật khẩu thành công." };
  }
};