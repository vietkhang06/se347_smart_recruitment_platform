import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { postMock, getMock, assignMock } = vi.hoisted(() => ({
  postMock: vi.fn(),
  getMock: vi.fn(),
  assignMock: vi.fn()
}));

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token",
  API_BASE_URL: "http://127.0.0.1:8081/api"
}));

vi.mock("../services/httpClient", () => ({
  httpClient: {
    post: postMock,
    get: getMock
  }
}));

import { AuthProvider } from "../context/AuthContext";
import { ToastProvider } from "../context/ToastContext";
import RequireRole from "../components/auth/RequireRole";
import GoogleCallbackPage from "../pages/auth/GoogleCallbackPage";
import RegisterPage, { PENDING_EMPLOYER_ONBOARDING_KEY } from "../pages/auth/RegisterPage";

describe("Google OAuth PKCE StrictMode & Employer Register", () => {
  const originalLocation = window.location;
  const pkceKey = "matchajob_google_pkce_state";
  const candidatePkceKey = "matchajob_candidate_google_pkce";

  function renderCallback(query) {
    render(
      <MemoryRouter initialEntries={["/auth/google/callback?" + query]}>
        <Routes>
          <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
          <Route path="/login" element={<div>Login Destination</div>} />
        </Routes>
      </MemoryRouter>
    );
  }

  function storePendingCallback() {
    sessionStorage.setItem(pkceKey, JSON.stringify({
      codeVerifier: "test-verifier",
      state: "saved-state",
      nonce: "test-nonce",
      role: "CANDIDATE",
      redirectUri: "http://localhost:5173/auth/google/callback"
    }));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        origin: "http://localhost:5173",
        assign: assignMock
      }
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation
    });
  });

  it.each([
    ["authorization was canceled", "error=access_denied&state=saved-state", /bị hủy hoặc thất bại/],
    ["state is incorrect", "code=test-code&state=other-state", /state Google OAuth không khớp/]
  ])("does not create a session when %s", async (_, query, message) => {
    storePendingCallback();
    if (query.startsWith("error=")) sessionStorage.setItem(candidatePkceKey, "{}");
    renderCallback(query);

    expect((await screen.findByRole("alert")).textContent).toMatch(message);
    expect(postMock).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
    expect(localStorage.getItem("matchajob_access_token")).toBeNull();
    expect(sessionStorage.getItem(pkceKey)).toBeNull();
    expect(sessionStorage.getItem(candidatePkceKey)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Quay lại trang đăng nhập" }));
    expect(await screen.findByText("Login Destination")).toBeTruthy();
  });

  it("shows an email conflict without persisting a session", async () => {
    storePendingCallback();
    postMock.mockRejectedValueOnce(Object.assign(new Error("Email đã có tài khoản"), {
      status: 409,
      code: "GOOGLE_EMAIL_COLLISION"
    }));
    renderCallback("code=test-code&state=saved-state");

    expect((await screen.findByRole("alert")).textContent).toContain("Email đã có tài khoản");
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(getMock).not.toHaveBeenCalled();
    expect(localStorage.getItem("matchajob_access_token")).toBeNull();
  });

  it("keeps a verified Candidate on the protected profile while context refresh is pending", async () => {
    storePendingCallback();
    const account = { id: "qa-candidate", role: "CANDIDATE", full_name: "QA Candidate" };
    const background = Promise.withResolvers();
    postMock.mockResolvedValueOnce({ access_token: "qa-candidate-session" });
    getMock.mockResolvedValueOnce(account).mockReturnValueOnce(background.promise);

    render(
      <React.StrictMode>
        <MemoryRouter initialEntries={["/auth/google/callback?code=test-code&state=saved-state"]}>
          <ToastProvider>
            <AuthProvider>
              <Routes>
                <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
                <Route path="/login" element={<div>Login Destination</div>} />
                <Route element={<RequireRole role="candidate" />}>
                  <Route path="/candidate/profile" element={<div>Candidate Profile Destination</div>} />
                </Route>
              </Routes>
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </React.StrictMode>
    );

    try {
      expect((await screen.findByText(/Candidate Profile Destination|Login Destination/)).textContent).toBe("Candidate Profile Destination");
      expect(postMock).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => background.resolve(account));
    }
  });

  it("deduplicates /auth/google/callback under React.StrictMode and routes EMPLOYER to /employer", async () => {
    sessionStorage.setItem(
      "matchajob_google_pkce_state",
      JSON.stringify({
        codeVerifier: "verifier-123",
        state: "state-abc",
        nonce: "nonce-xyz",
        role: "EMPLOYER",
        redirectUri: "http://localhost:5173/auth/google/callback",
        redirect: "/employer",
        fullName: "HR Google"
      })
    );

    postMock.mockResolvedValue({ access_token: "jwt-google-employer" });
    getMock.mockResolvedValue({
      id: "u-emp-1",
      email: "hr.google@company.vn",
      full_name: "HR Google",
      role: "EMPLOYER",
      companies: []
    });

    render(
      <React.StrictMode>
        <MemoryRouter initialEntries={["/auth/google/callback?code=auth-code-1&state=state-abc"]}>
          <Routes>
            <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
            <Route path="/employer" element={<div>Employer Portal Destination</div>} />
          </Routes>
        </MemoryRouter>
      </React.StrictMode>
    );

    expect(await screen.findByText("Employer Portal Destination")).toBeTruthy();
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock).toHaveBeenCalledWith(
      "/v1/auth/google",
      expect.objectContaining({
        code: "auth-code-1",
        code_verifier: "verifier-123",
        state: "state-abc",
        nonce: "nonce-xyz",
        role: "EMPLOYER",
        full_name: "HR Google"
      }),
      { auth: false }
    );
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("initiates PKCE Google OAuth with role EMPLOYER and preserves onboarding draft when VITE_GOOGLE_CLIENT_ID is set", async () => {
    vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com");

    render(
      <MemoryRouter initialEntries={["/register?role=employer"]}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText("Họ và tên HR"), { target: { value: "Nguyễn HR" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hr@matchatech.vn" } });
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục với Google" }));

    await waitFor(() => expect(assignMock).toHaveBeenCalledTimes(1));

    const redirectTarget = new URL(assignMock.mock.calls[0][0]);
    expect(redirectTarget.origin).toBe("https://accounts.google.com");
    expect(redirectTarget.searchParams.get("client_id")).toBe("test-client-id.apps.googleusercontent.com");
    expect(redirectTarget.searchParams.get("code_challenge_method")).toBe("S256");
    expect(redirectTarget.searchParams.get("state")).toBeTruthy();
    expect(redirectTarget.searchParams.get("nonce")).toBeTruthy();

    const pkceState = JSON.parse(sessionStorage.getItem("matchajob_google_pkce_state"));
    expect(pkceState.role).toBe("EMPLOYER");
    expect(pkceState.redirect).toBe("/employer");
    expect(pkceState.fullName).toBe("Nguyễn HR");

    const onboardingDraft = JSON.parse(sessionStorage.getItem(PENDING_EMPLOYER_ONBOARDING_KEY));
    expect(onboardingDraft.fullName).toBe("Nguyễn HR");
    expect(onboardingDraft.email).toBe("hr@matchatech.vn");
  });
});
