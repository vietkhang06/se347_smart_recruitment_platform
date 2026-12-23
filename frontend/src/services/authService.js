import { mockAuthService } from "./mock/mockAuthService";
import { storage } from "./storage";
import { mockStore } from "./mockStore";
import { httpClient } from "./httpClient";
import { IS_API, DATA_MODE, TOKEN_KEY } from "./dataMode";

const ROLE_CODES = {
  "Ứng viên": "candidate",
  "Nhà tuyển dụng": "employer",
  "Quản trị viên": "admin"
};

const normalize = (value) =>
  String(value || "").trim().toLowerCase();

function findAccount(email) {
  const target = normalize(email);
  if (!target) return null;

  const matches = mockStore.getUsers().filter((account) =>
    [account.email, account.personalEmail].some(
      (value) => value && normalize(value) === target
    )
  );

  return matches.length === 1 ? matches[0] : null;
}

function validateAccount(account) {
  if (!account) {
    throw new Error(
      "Email chưa có trong danh sách tài khoản demo."
    );
  }

  const role = ROLE_CODES[account.role];

  if (!role) {
    throw new Error("Vai trò tài khoản không hợp lệ.");
  }

  if (
    !["Hoạt động", "Đã xác minh"].includes(account.status)
  ) {
    throw new Error(
      "Tài khoản đang bị khóa hoặc chưa được xác minh."
    );
  }

  if (
    role === "employer" &&
    !mockStore.getCompanies().some(
      (company) =>
        String(company.id) === String(account.companyId)
    )
  ) {
    throw new Error(
      "Tài khoản HR chưa liên kết với doanh nghiệp hợp lệ."
    );
  }

  return role;
}

function toSession(account, role) {
  return {
    id: account.id,
    email: normalize(account.email),
    role,
    loggedIn: true,
    name: account.contactPerson || account.name || "",
    ...(role === "employer"
      ? { companyId: account.companyId }
      : {})
  };
}

function apiSession(data) {
  const role = String(data?.role || "").toLowerCase();
  if (!data?.id || !["candidate", "employer", "admin"].includes(role)) throw new Error("Dữ liệu tài khoản từ máy chủ không hợp lệ.");
  return {
    id: data.id,
    email: normalize(data.email),
    name: data.full_name || data.fullName || "",
    avatarUrl: data.avatar_url || data.avatarUrl || "",
    role,
    loggedIn: true,
    mode: DATA_MODE,
    companies: data.companies || [],
    ...(role === "employer" ? { companyId: data.companies?.[0]?.id || null } : {})
  };
}
function persist(user) {
  storage.setUser(user);
  localStorage.setItem("matchajob_active_user_id", String(user.id));
  window.dispatchEvent(new Event("matchajob:auth-changed"));
  return user;
}

function readConfiguredAuthPath(envKey) {
  const raw = String(import.meta.env?.[envKey] || "").trim();
  return raw.startsWith("/") ? raw : "";
}

export const GOOGLE_PKCE_STORAGE_KEY = "matchajob_google_pkce_state";
let inflightGoogleCallback = { key: "", promise: null };

function randomBase64Url(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function sha256Base64Url(plain) {
  const encoded = new TextEncoder().encode(plain);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function getGoogleOAuthConfig() {
  const clientId = String(import.meta.env?.VITE_GOOGLE_CLIENT_ID || "").trim();
  const configuredRedirect = String(import.meta.env?.VITE_GOOGLE_REDIRECT_URI || "").trim();
  const redirectUri = configuredRedirect || `${window.location.origin}/auth/google/callback`;
  return {
    enabled: Boolean(clientId),
    clientId,
    redirectUri
  };
}

export function getAuthVerificationCapabilities() {
  return {
    verifyEmail: true,
    resendOtp: true,
    forgotPassword: true,
    resetPassword: true,
    changePassword: true
  };
}

export const authService = {
  getUser() {
    const saved = storage.getUser();
    if (!saved?.loggedIn) return null;
    if (IS_API) return saved.mode === DATA_MODE && localStorage.getItem(TOKEN_KEY) ? saved : null;
    if (saved.mode && saved.mode !== "mock") return null;
    try {
      const account = findAccount(saved.email);
      const role = validateAccount(account);
      return saved.role === role && String(saved.id) === String(account.id) && saved.expiresAt > Date.now() ? { ...toSession(account, role), mode: "mock", expiresAt: saved.expiresAt } : null;
    } catch { return null; }
  },
  async restore() {
    if (!IS_API) return this.getUser();
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return null;
    if (DATA_MODE === "api" && token.startsWith("fixture-session:")) { this.logout(); return null; }
    const data = await httpClient.get("/v1/users/me");
    if (localStorage.getItem(TOKEN_KEY) !== token) return null;
    const user = apiSession(data);
    storage.setUser(user);
    return user;
  },
  async loginWithCredentials(email, requestedRole = null, password = "") {
    if (!IS_API) {
      const account = findAccount(email);
      const role = validateAccount(account);
      await mockAuthService.verify(account, password);
      if (requestedRole && requestedRole !== role) throw new Error(`Email này thuộc vai trò ${account.role}. Hãy chọn đúng vai trò.`);
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem("matchajob_active_candidate_id");
      if (account.candidateId) localStorage.setItem("matchajob_active_candidate_id", String(account.candidateId));
      return persist({ ...toSession(account, role), mode: "mock", expiresAt: Date.now() + 8 * 60 * 60 * 1000 });
    }
    if (!password) throw new Error("Vui lòng nhập mật khẩu.");
    const response = await httpClient.post("/v1/auth/login", { email: normalize(email), password }, { auth: false });
    if (!response?.access_token) throw new Error("Máy chủ không trả token đăng nhập.");
    localStorage.setItem(TOKEN_KEY, response.access_token);
    localStorage.removeItem("matchajob_active_candidate_id");
    try {
      const user = apiSession(await httpClient.get("/v1/users/me"));
      return persist(user);
    } catch (error) { this.logout(); throw error; }
  },
  async loginWithGoogleAuthorizationCode({ code, codeVerifier, redirectUri, state }) {
    if (!IS_API) throw new Error("Đăng nhập Google chỉ khả dụng khi kết nối Backend.");
    if (!code || !codeVerifier || !redirectUri || !state) {
      throw new Error("Dữ liệu xác thực Google không hợp lệ.");
    }
    const response = await httpClient.post("/v1/auth/google", {
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      state,
      role: "CANDIDATE"
    }, { auth: false });
    if (!response?.access_token) throw new Error("Máy chủ không trả token đăng nhập Google.");
    localStorage.setItem(TOKEN_KEY, response.access_token);
    localStorage.removeItem("matchajob_active_candidate_id");
    try {
      return persist(apiSession(await httpClient.get("/v1/users/me")));
    } catch (error) {
      this.logout();
      throw error;
    }
  },
  async register({ email, password, role, name = "", companyName = "" }) {
    if (!["candidate", "employer"].includes(role)) throw new Error("Vai trò đăng ký không hợp lệ.");
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) throw new Error("Mật khẩu cần ít nhất 8 ký tự và tối đa 72 byte UTF-8.");
    if (!IS_API) return mockAuthService.register({ email, password, role, name, companyName });
    const fullName = role === "candidate" ? String(name || "").trim() : "";
    return httpClient.post(
      "/v1/auth/register",
      {
        email: normalize(email),
        password,
        role: role.toUpperCase(),
        ...(fullName ? { full_name: fullName } : {})
      },
      { auth: false }
    );
  },
  async verifyEmailOtp({ email, otp }) {
    if (!IS_API) {
      return {
        message: "Xác thực địa chỉ email thành công (mock mode).",
        status: "active",
        is_verified: true
      };
    }
    const path = readConfiguredAuthPath("VITE_AUTH_VERIFY_EMAIL_PATH") || "/v1/auth/verify-email";
    return httpClient.post(path, { email: normalize(email), otp: String(otp || "").trim() }, { auth: false });
  },
  async resendEmailOtp({ email }) {
    if (!IS_API) {
      return {
        message: "Mã xác thực mới đã được gửi (mock mode).",
        cooldown_seconds: 60,
        expires_in_minutes: 10
      };
    }
    const path = readConfiguredAuthPath("VITE_AUTH_RESEND_OTP_PATH") || "/v1/auth/resend-otp";
    return httpClient.post(path, { email: normalize(email) }, { auth: false });
  },
  async startGoogleOAuth({ role = "CANDIDATE", redirect = "", fullName = "" } = {}) {
    const config = getGoogleOAuthConfig();
    if (!config.enabled) {
      throw new Error("Google OAuth chưa được cấu hình (thiếu VITE_GOOGLE_CLIENT_ID).");
    }
    inflightGoogleCallback = { key: "", promise: null };
    const codeVerifier = randomBase64Url(48);
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const state = randomBase64Url(24);
    const nonce = randomBase64Url(24);
    const trimmedName = String(fullName || "").trim();

    sessionStorage.setItem(
      GOOGLE_PKCE_STORAGE_KEY,
      JSON.stringify({
        codeVerifier,
        state,
        nonce,
        role: String(role || "CANDIDATE").toUpperCase(),
        redirectUri: config.redirectUri,
        redirect: typeof redirect === "string" && redirect.startsWith("/") ? redirect : "",
        ...(trimmedName ? { fullName: trimmedName } : {})
      })
    );

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("nonce", nonce);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("prompt", "select_account");
    window.location.assign(authUrl.toString());
  },
  async completeGoogleOAuthCallback({ code, state }) {
    const callbackKey = `${String(code || "")}:${String(state || "")}`;
    if ((code || state) && inflightGoogleCallback.key === callbackKey && inflightGoogleCallback.promise) {
      return inflightGoogleCallback.promise;
    }

    const runPromise = (async () => {
      const rawSaved = sessionStorage.getItem(GOOGLE_PKCE_STORAGE_KEY);
      sessionStorage.removeItem(GOOGLE_PKCE_STORAGE_KEY);
      if (!rawSaved) {
        throw new Error("Phiên xác thực Google đã hết hạn hoặc không hợp lệ.");
      }
      const saved = JSON.parse(rawSaved);
      if (!state || state !== saved.state) {
        throw new Error("Tham số state Google OAuth không khớp (nghi ngờ CSRF).");
      }
      if (!code) {
        throw new Error("Thiếu authorization code từ Google.");
      }

      const response = await httpClient.post(
        "/v1/auth/google",
        {
          code,
          code_verifier: saved.codeVerifier,
          redirect_uri: saved.redirectUri,
          nonce: saved.nonce,
          state,
          role: saved.role,
          ...(saved.fullName ? { full_name: saved.fullName } : {})
        },
        { auth: false }
      );
      if (!response?.access_token) {
        throw new Error("Máy chủ không trả token đăng nhập Google.");
      }
      localStorage.setItem(TOKEN_KEY, response.access_token);
      localStorage.removeItem("matchajob_active_candidate_id");
      try {
        const user = apiSession(await httpClient.get("/v1/users/me"));
        persist(user);
        return { user, redirect: saved.redirect || "" };
      } catch (error) {
        this.logout();
        throw error;
      }
    })();

    if (code || state) {
      inflightGoogleCallback = { key: callbackKey, promise: runPromise };
      const clearCallback = () => {
        if (inflightGoogleCallback.promise === runPromise) {
          inflightGoogleCallback = { key: "", promise: null };
        }
      };
      runPromise.then(clearCallback, clearCallback);
    }

    return runPromise;
  },
  async requestPasswordReset({ email }) {
    if (!IS_API) {
      return mockAuthService.requestPasswordReset({ email: normalize(email) });
    }
    const path = readConfiguredAuthPath("VITE_AUTH_FORGOT_PASSWORD_PATH") || "/v1/auth/forgot-password";
    return httpClient.post(path, { email: normalize(email) }, { auth: false });
  },
  async confirmPasswordReset({ token, email = "", otp = "", newPassword }) {
    if (!IS_API) {
      return mockAuthService.confirmPasswordReset({ token, email: normalize(email), newPassword });
    }
    const path = readConfiguredAuthPath("VITE_AUTH_RESET_PASSWORD_PATH") || "/v1/auth/reset-password";
    return httpClient.post(
      path,
      {
        token: String(token || "").trim(),
        ...(email ? { email: normalize(email) } : {}),
        ...(otp ? { otp: String(otp).trim() } : {}),
        newPassword
      },
      { auth: false }
    );
  },
  async changePassword({ currentPassword, newPassword }) {
    if (!IS_API) {
      const currentUser = this.getUser();
      if (!currentUser?.id) throw new Error("Vui lòng đăng nhập lại để đổi mật khẩu.");
      return mockAuthService.changePassword({
        userId: currentUser.id,
        currentPassword,
        newPassword
      });
    }
    return httpClient.post("/v1/users/me/change-password", {
      currentPassword,
      newPassword
    });
  },
  login(email, requestedRole = "candidate", password = "") {
    return this.loginWithCredentials(email, requestedRole, password);
  },
  logout() {
    inflightGoogleCallback = { key: "", promise: null };
    storage.setUser(null);
    [TOKEN_KEY, "matchajob_active_user_id", "matchajob_active_candidate_id"].forEach(key => localStorage.removeItem(key));
    window.dispatchEvent(new Event("matchajob:auth-changed"));
  },
  subscribe(callback) {
    const onStorage = e => {
      if (!e.key || ["matchajob-demo-user", TOKEN_KEY, "matchajob_store_users", "matchajob_store_companies"].includes(e.key)) callback();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("matchajob:auth-changed", callback);
    if (!IS_API) window.addEventListener("matchajob:store-changed", callback);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("matchajob:auth-changed", callback);
      window.removeEventListener("matchajob:store-changed", callback);
    };
  }
};
