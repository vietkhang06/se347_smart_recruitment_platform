import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { ThemeProvider } from "../context/ThemeContext";
import { ToastProvider } from "../context/ToastContext";
import { AuthProvider } from "../context/AuthContext";
import { FavoritesProvider } from "../context/FavoritesContext";
import Header from "../components/common/Header";
import RequireRole from "../components/auth/RequireRole";
import { authService } from "../services/authService";
import { httpClient, HttpError } from "../services/httpClient";
import {
  AUTH_EVENTS,
  DEFAULT_SESSION_EXPIRED_MESSAGE,
  clearSessionNotice,
  peekSessionNotice
} from "../services/authPolicy";
import { TOKEN_KEY } from "../services/dataMode";

const CANDIDATE_USER = {
  id: "cand-101",
  email: "candidate@matchajob.vn",
  name: "Nguyễn An Khang",
  role: "candidate",
  loggedIn: true
};

const EMPLOYER_USER = {
  id: "emp-202",
  email: "hr@fpt.com",
  name: "Trần Lan Anh",
  role: "employer",
  companyId: "cmp-1",
  loggedIn: true
};

const ADMIN_USER = {
  id: "adm-303",
  email: "admin@matchajob.vn",
  name: "Quản trị Hệ thống",
  role: "admin",
  loggedIn: true
};

function mockJsonResponse(status, body, contentType = "application/problem+json") {
  const raw = body == null ? "" : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": contentType }),
    text: async () => raw
  };
}

function LoginProbe() {
  const location = useLocation();
  return (
    <div data-testid="login-probe">
      <span data-testid="login-path">{location.pathname + location.search}</span>
      <span data-testid="login-from">{location.state?.from || ""}</span>
      <span data-testid="login-expired">{String(Boolean(location.state?.sessionExpired))}</span>
    </div>
  );
}

function renderProtectedRoutes({ initialEntry, includeHeader = false }) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <FavoritesProvider>
              {includeHeader && <Header />}
              <Routes>
                <Route path="/" element={<div data-testid="home-page">Trang chủ</div>} />
                <Route path="/login" element={<LoginProbe />} />
                <Route
                  path="/candidate/profile"
                  element={<div data-testid="candidate-page">Hồ sơ ứng viên</div>}
                />
                <Route element={<RequireRole role="employer" />}>
                  <Route
                    path="/employer/*"
                    element={<div data-testid="employer-portal">Cổng nhà tuyển dụng</div>}
                  />
                </Route>
                <Route element={<RequireRole role="admin" />}>
                  <Route
                    path="/admin/*"
                    element={<div data-testid="admin-portal">Cổng quản trị</div>}
                  />
                </Route>
              </Routes>
            </FavoritesProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe("FE_AUTH_401_403_POLICY: route guards và xử lý 401/403 trong phiên", () => {
  let fetchSpy;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearSessionNotice();
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(mockJsonResponse(200, { jobIds: [] }, "application/json"));
  });

  afterEach(() => {
    sessionStorage.clear();
    clearSessionNotice();
    vi.restoreAllMocks();
  });

  it("chuyển khách chưa đăng nhập truy cập trực tiếp /employer sang /login?role=employer và giữ state.from", async () => {
    vi.spyOn(authService, "restore").mockResolvedValue(null);

    renderProtectedRoutes({ initialEntry: "/employer#jobs" });

    const loginProbe = await screen.findByTestId("login-probe");
    expect(loginProbe).toBeTruthy();
    expect(screen.getByTestId("login-path").textContent).toBe("/login?role=employer");
    expect(screen.getByTestId("login-from").textContent).toBe("/employer#jobs");
    expect(screen.getByTestId("login-expired").textContent).toBe("false");
    expect(screen.queryByTestId("employer-portal")).toBeNull();
  });

  it("chuyển khách chưa đăng nhập truy cập trực tiếp /admin sang /login?role=admin và không đánh dấu hết phiên", async () => {
    vi.spyOn(authService, "restore").mockResolvedValue(null);

    renderProtectedRoutes({ initialEntry: "/admin#users" });

    const loginProbe = await screen.findByTestId("login-probe");
    expect(loginProbe).toBeTruthy();
    expect(screen.getByTestId("login-path").textContent).toBe("/login?role=admin");
    expect(screen.getByTestId("login-from").textContent).toBe("/admin#users");
    expect(screen.getByTestId("login-expired").textContent).toBe("false");
    expect(screen.queryByTestId("admin-portal")).toBeNull();
  });

  it("chặn 403 khi ứng viên mở /employer, giữ nguyên phiên và Header giữ đúng menu ứng viên", async () => {
    localStorage.setItem(TOKEN_KEY, "valid-candidate-token");
    vi.spyOn(authService, "restore").mockResolvedValue(CANDIDATE_USER);
    const logoutSpy = vi.spyOn(authService, "logout");

    renderProtectedRoutes({ initialEntry: "/employer#jobs", includeHeader: true });

    const forbidden = await screen.findByTestId("forbidden-page");
    expect(forbidden.getAttribute("role")).toBe("alert");
    expect(forbidden.textContent).toContain("403");
    expect(forbidden.textContent).toContain("nhà tuyển dụng");
    expect(forbidden.textContent).toContain("ứng viên");

    const workspaceLink = screen.getByRole("link", { name: "Về hồ sơ Ứng viên" });
    expect(workspaceLink.getAttribute("href")).toBe("/candidate/profile");

    // Giữ nguyên phiên và Header phản ánh đúng vai trò thật (candidate)
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("valid-candidate-token");
    expect(screen.getByRole("link", { name: "Việc làm" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tuyển dụng" })).toBeNull();
    expect(screen.queryByTestId("employer-portal")).toBeNull();
  });

  it("chặn 403 khi nhà tuyển dụng mở /admin, giữ nguyên phiên và Header giữ đúng menu nhà tuyển dụng", async () => {
    localStorage.setItem(TOKEN_KEY, "valid-employer-token");
    vi.spyOn(authService, "restore").mockResolvedValue(EMPLOYER_USER);
    const logoutSpy = vi.spyOn(authService, "logout");

    renderProtectedRoutes({ initialEntry: "/admin#moderation", includeHeader: true });

    const forbidden = await screen.findByTestId("forbidden-page");
    expect(forbidden.getAttribute("role")).toBe("alert");
    expect(forbidden.textContent).toContain("quản trị viên");
    expect(forbidden.textContent).toContain("nhà tuyển dụng");

    const workspaceLink = screen.getByRole("link", { name: "Về cổng Nhà tuyển dụng" });
    expect(workspaceLink.getAttribute("href")).toBe("/employer");

    expect(logoutSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBe("valid-employer-token");
    expect(screen.getByRole("button", { name: "Tuyển dụng" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Quản lý" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hệ thống" })).toBeNull();
    expect(screen.queryByTestId("admin-portal")).toBeNull();
  });

  it("cho phép đúng vai trò truy cập /employer và /admin", async () => {
    vi.spyOn(authService, "restore").mockResolvedValue(ADMIN_USER);

    renderProtectedRoutes({ initialEntry: "/admin#overview" });

    expect(await screen.findByTestId("admin-portal")).toBeTruthy();
    expect(screen.queryByTestId("forbidden-page")).toBeNull();
  });

  it("đăng xuất phiên khi request có Bearer token khớp hiện tại trả 401 và chuyển về /login kèm sessionExpired", async () => {
    localStorage.setItem(TOKEN_KEY, "active-employer-token");
    vi.spyOn(authService, "restore").mockImplementation(async () =>
      localStorage.getItem(TOKEN_KEY) ? EMPLOYER_USER : null
    );

    renderProtectedRoutes({ initialEntry: "/employer#jobs" });
    expect(await screen.findByTestId("employer-portal")).toBeTruthy();

    const onExpired = vi.fn();
    window.addEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);

    fetchSpy.mockResolvedValueOnce(
      mockJsonResponse(401, {
        code: "UNAUTHORIZED",
        detail: "Unauthorized"
      })
    );

    try {
      await act(async () => {
        await expect(httpClient.get("/v1/employer/jobs")).rejects.toMatchObject({
          name: "HttpError",
          status: 401,
          isUnauthorized: true
        });
      });

      await waitFor(() => {
        expect(screen.getByTestId("login-probe")).toBeTruthy();
      });

      expect(onExpired).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
      expect(peekSessionNotice()).toBe(DEFAULT_SESSION_EXPIRED_MESSAGE);
      expect(screen.getByTestId("login-path").textContent).toBe("/login?role=employer");
      expect(screen.getByTestId("login-from").textContent).toBe("/employer#jobs");
      expect(screen.getByTestId("login-expired").textContent).toBe("true");
    } finally {
      window.removeEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
    }
  });

  it("không đăng xuất nhầm khi request cũ trả 401 sau lúc token trong localStorage đã được làm mới", async () => {
    localStorage.setItem(TOKEN_KEY, "stale-token-v1");
    vi.spyOn(authService, "restore").mockImplementation(async () =>
      localStorage.getItem(TOKEN_KEY) ? EMPLOYER_USER : null
    );

    renderProtectedRoutes({ initialEntry: "/employer#jobs" });
    expect(await screen.findByTestId("employer-portal")).toBeTruthy();

    const onExpired = vi.fn();
    window.addEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);

    let resolveStaleRequest;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStaleRequest = resolve;
        })
    );

    try {
      const stalePromise = httpClient.get("/v1/employer/jobs");

      const [, init] = fetchSpy.mock.calls.at(-1);
      expect(init.headers.get("Authorization")).toBe("Bearer stale-token-v1");

      // Giả lập phiên đã được làm mới sang token mới trước khi request cũ trả về 401
      localStorage.setItem(TOKEN_KEY, "refreshed-token-v2");

      await act(async () => {
        resolveStaleRequest(
          mockJsonResponse(401, {
            code: "UNAUTHORIZED",
            detail: "Token expired"
          })
        );
        await expect(stalePromise).rejects.toThrow(HttpError);
      });

      expect(onExpired).not.toHaveBeenCalled();
      expect(localStorage.getItem(TOKEN_KEY)).toBe("refreshed-token-v2");
      expect(peekSessionNotice()).toBe("");
      expect(screen.getByTestId("employer-portal")).toBeTruthy();
      expect(screen.queryByTestId("login-probe")).toBeNull();
    } finally {
      window.removeEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
    }
  });

  it("chống spam thông báo khi nhiều API song song cùng trả 401 trong một phiên", async () => {
    localStorage.setItem(TOKEN_KEY, "parallel-session-token");
    vi.spyOn(authService, "restore").mockImplementation(async () =>
      localStorage.getItem(TOKEN_KEY) ? EMPLOYER_USER : null
    );

    renderProtectedRoutes({ initialEntry: "/employer#overview" });
    expect(await screen.findByTestId("employer-portal")).toBeTruthy();

    fetchSpy
      .mockResolvedValueOnce(
        mockJsonResponse(401, { code: "UNAUTHORIZED", detail: "Unauthorized" })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(401, { code: "UNAUTHORIZED", detail: "Unauthorized" })
      );

    await act(async () => {
      const results = await Promise.allSettled([
        httpClient.get("/v1/employer/jobs"),
        httpClient.get("/v1/employer/applications")
      ]);
      expect(results[0].status).toBe("rejected");
      expect(results[1].status).toBe("rejected");
    });

    await waitFor(() => {
      expect(screen.getByTestId("login-probe")).toBeTruthy();
    });

    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(screen.getAllByText(DEFAULT_SESSION_EXPIRED_MESSAGE)).toHaveLength(1);
  });

  it("giữ nguyên phiên khi API trả 403 trong phiên hợp lệ và chỉ phát sự kiện access-denied", async () => {
    localStorage.setItem(TOKEN_KEY, "valid-employer-token-403");
    vi.spyOn(authService, "restore").mockImplementation(async () =>
      localStorage.getItem(TOKEN_KEY) ? EMPLOYER_USER : null
    );

    renderProtectedRoutes({ initialEntry: "/employer#jobs" });
    expect(await screen.findByTestId("employer-portal")).toBeTruthy();

    const onExpired = vi.fn();
    const onDenied = vi.fn();
    window.addEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
    window.addEventListener(AUTH_EVENTS.ACCESS_DENIED, onDenied);

    fetchSpy.mockResolvedValueOnce(
      mockJsonResponse(403, { code: "FORBIDDEN", detail: "Forbidden" })
    );

    try {
      await act(async () => {
        await expect(httpClient.get("/v1/employer/jobs/other-company")).rejects.toMatchObject({
          name: "HttpError",
          status: 403,
          isForbidden: true
        });
      });

      expect(onDenied).toHaveBeenCalledTimes(1);
      expect(onExpired).not.toHaveBeenCalled();
      expect(localStorage.getItem(TOKEN_KEY)).toBe("valid-employer-token-403");
      expect(screen.getByTestId("employer-portal")).toBeTruthy();
      expect(screen.queryByTestId("login-probe")).toBeNull();
    } finally {
      window.removeEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
      window.removeEventListener(AUTH_EVENTS.ACCESS_DENIED, onDenied);
    }
  });
});
