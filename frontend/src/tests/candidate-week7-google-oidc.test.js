import { beforeEach, afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  post: vi.fn(), get: vi.fn()
}));
vi.mock("../services/dataMode", () => ({
  IS_API: true, DATA_MODE: "api", TOKEN_KEY: "matchajob_access_token"
}));
vi.mock("../services/httpClient", () => ({
  httpClient: { post: state.post, get: state.get }
}));

import { startCandidateGoogleOidc, completeCandidateGoogleOidc } from "../services/candidateGoogleOidc";
import { authService } from "../services/authService";

const KEY = "matchajob_candidate_google_pkce";
const GOOD_STATE = "valid-google-state";

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com");
  vi.stubGlobal("crypto", {
    getRandomValues: (bytes) => bytes.fill(42),
    subtle: { digest: async () => new Uint8Array(32).fill(19).buffer }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("P7-14 Candidate Google OAuth uses code+PKCE S256 and stores one-time state", async () => {
  const url = new URL(await startCandidateGoogleOidc());
  expect(url.hostname).toBe("accounts.google.com");
  expect(url.searchParams.get("response_type")).toBe("code");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("client_id")).toBe("test-client.apps.googleusercontent.com");
  expect(url.searchParams.get("scope")).toBe("openid email profile");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
  const pending = JSON.parse(sessionStorage.getItem(KEY));
  expect(url.searchParams.get("state")).toBe(pending.state);
  expect(pending.redirectUri).toBe(`${window.location.origin}/auth/google/callback`);
});

it("P7-14 Candidate Google callback rejects wrong CSRF state and consumes verifier", async () => {
  sessionStorage.setItem(KEY, JSON.stringify({
    state: GOOD_STATE, verifier: "verifier", redirectUri: `${window.location.origin}/auth/google/callback`, createdAt: Date.now()
  }));
  await expect(completeCandidateGoogleOidc("?code=code1&state=forged"))
    .rejects.toThrow(/không hợp lệ/);
  expect(sessionStorage.getItem(KEY)).toBeNull();
  expect(state.post).not.toHaveBeenCalled();
});

it("P7-14 Candidate Google callback exchanges code with Backend and stores JWT after GET me", async () => {
  sessionStorage.setItem(KEY, JSON.stringify({
    state: GOOD_STATE, verifier: "verifier", redirectUri: `${window.location.origin}/auth/google/callback`, createdAt: Date.now()
  }));
  state.post.mockResolvedValue({ access_token: "candidate-google-jwt" });
  state.get.mockResolvedValue({ id: "id-one", email: "test@example.com", role: "candidate" });
  const result = await completeCandidateGoogleOidc("?code=google-code&state=" + GOOD_STATE);
  expect(state.post).toHaveBeenCalledWith("/v1/auth/google", {
    code: "google-code", code_verifier: "verifier", redirect_uri: `${window.location.origin}/auth/google/callback`, state: GOOD_STATE,
    role: "CANDIDATE"
  }, { auth: false });
  expect(result.role).toBe("candidate");
  expect(localStorage.getItem("matchajob_access_token")).toBe("candidate-google-jwt");
  expect(sessionStorage.getItem(KEY)).toBeNull();
});

it("P7-14 Candidate Google backend response without token never creates a local session", async () => {
  state.post.mockResolvedValue({});
  await expect(authService.loginWithGoogleAuthorizationCode({
    code:"c", codeVerifier:"v", redirectUri: `${window.location.origin}/auth/google/callback`, state:"s"
  })).rejects.toThrow(/token/);
  expect(localStorage.getItem("matchajob_access_token")).toBeNull();
});
