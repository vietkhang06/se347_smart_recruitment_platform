import { IS_API } from "./dataMode";
import { authService } from "./authService";

export const PENDING_KEY = "matchajob_candidate_google_pkce";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const CALLBACK_PATH = "/auth/google/callback";

function base64Url(bytes) {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function secureRandom() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

export async function startCandidateGoogleOidc() {
  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
  if (!IS_API || !clientId) {
    throw new Error("Đăng nhập Google chưa được cấu hình cho môi trường API.");
  }
  if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
    throw new Error("Trình duyệt không hỗ trợ xác thực Google an toàn.");
  }

  const verifier = secureRandom();
  const state = secureRandom();
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(verifier)
  );
  const challenge = base64Url(new Uint8Array(digest));
  const redirectUri = `${window.location.origin}${CALLBACK_PATH}`;

  sessionStorage.setItem(PENDING_KEY, JSON.stringify({
    state, verifier, redirectUri, createdAt: Date.now()
  }));

  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export async function completeCandidateGoogleOidc(search) {
  const params = new URLSearchParams(search || "");
  const raw = sessionStorage.getItem(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY); // single-use CSRF+PKCE credentials
  const denied = params.get("error");
  if (denied) throw new Error("Xác thực Google đã bị hủy hoặc từ chối.");
  let pending;
  try { pending = JSON.parse(raw || "null"); } catch { pending = null; }
  const state = params.get("state");
  const code = params.get("code");
  const redirectUri = `${window.location.origin}${CALLBACK_PATH}`;

  if (!pending?.state || !state || !code || pending.state !== state ||
      pending.redirectUri !== redirectUri || !pending.verifier ||
      Date.now() - Number(pending.createdAt) > 10 * 60 * 1000 ||
      Date.now() < Number(pending.createdAt)) {
    throw new Error("Phiên xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.");
  }
  return authService.loginWithGoogleAuthorizationCode({
    code, codeVerifier: pending.verifier, redirectUri, state
  });
}
