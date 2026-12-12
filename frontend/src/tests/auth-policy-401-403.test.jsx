import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

import { AuthProvider } from "../context/AuthContext";
import { ToastProvider } from "../context/ToastContext";
import { ThemeProvider } from "../context/ThemeContext";
import { FavoritesProvider } from "../context/FavoritesContext";
import RequireRole from "../components/auth/RequireRole";
import Header from "../components/common/Header";
import LoginPage from "../pages/auth/LoginPage";
import { httpClient } from "../services/httpClient";
import {
  AUTH_EVENTS,
  clearSessionNotice,
  formatAuthHttpError,
  isReturnPathAllowedForRole
} from "../services/authPolicy";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/problem+json" }
  });

function renderAuthApp(initialEntry = "/employer#jobs") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <FavoritesProvider>
              <Header />
              <Routes>
                <Route path="/" element={<div>Trang chủ công khai</div>} />
                <Route path="/login" element={<LoginPage />} />
                <Route element={<RequireRole role="employer" />}>
                  <Route path="/employer/*" element={<div>Cổng Nhà tuyển dụng</div>} />
                </Route>
                <Route element={<RequireRole role="candidate" />}>
                  <Route path="/candidate/profile" element={<div>Hồ sơ Ứng viên</div>} />
                </Route>
              </Routes>
            </FavoritesProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearSessionNotice();
  vi.stubGlobal("fetch", vi.fn());
});

describe("FE Auth Policy — Quy chuẩn Token / Role / 401 / 403", () => {
  it("chuẩn hóa đúng thông điệp cho mã lỗi 401, 403, suspended, not activated và mạng", () => {
    expect(
      formatAuthHttpError(
        { status: 403, code: "ACCOUNT_SUSPENDED", message: "Account is suspended" },
        { context: "login" }
      )
    ).toContain("bị khóa");

    expect(
      formatAuthHttpError(
        { status: 403, code: "ACCOUNT_NOT_ACTIVATED", message: "Not activated" },
        { context: "login" }
      )
    ).toContain("xác minh email");

    expect(
      formatAuthHttpError(
        { status: 401, code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
        { context: "login" }
      )
    ).toBe("Email hoặc mật khẩu không đúng.");

    expect(
      formatAuthHttpError(
        { status: 401, message: "Sai mật khẩu" },
        { context: "login" }
      )
    ).toBe("Sai mật khẩu");

    expect(formatAuthHttpError({ status: 403, message: "Forbidden" })).toContain(
      "không có quyền"
    );
    expect(formatAuthHttpError({ status: 0, message: "" })).toContain("Không kết nối");
  });

  it("isReturnPathAllowedForRole chặn open redirect và đường dẫn khác vai trò", () => {
    expect(isReturnPathAllowedForRole("/employer#jobs", "employer")).toBe(true);
    expect(isReturnPathAllowedForRole("/candidate/applications", "candidate")).toBe(true);
    expect(isReturnPathAllowedForRole("/jobs/abc-123", "candidate")).toBe(true);
    expect(isReturnPathAllowedForRole("/employer#jobs", "candidate")).toBe(false);
    expect(isReturnPathAllowedForRole("/candidate/profile", "employer")).toBe(false);
    expect(isReturnPathAllowedForRole("//evil.example/employer", "employer")).toBe(false);
    expect(isReturnPathAllowedForRole("https://evil.example", "employer")).toBe(false);
  });

  it("httpClient phân biệt 401 (hết phiên) và 403 (giữ phiên, bắn access-denied), bỏ qua khi auth=false", async () => {
    const onExpired = vi.fn();
    const onDenied = vi.fn();
    window.addEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
    window.addEventListener(AUTH_EVENTS.ACCESS_DENIED, onDenied);

    try {
      // Login 401/403 (auth: false) KHÔNG bắn session-expired hay access-denied
      fetch.mockResolvedValueOnce(
        json({ code: "ACCOUNT_SUSPENDED", detail: "Account suspended" }, 403)
      );
      await expect(
        httpClient.post("/v1/auth/login", { email: "x@y.com", password: "123" }, { auth: false })
      ).rejects.toMatchObject({ status: 403, isForbidden: true, isUnauthorized: false });
      expect(onExpired).not.toHaveBeenCalled();
      expect(onDenied).not.toHaveBeenCalled();

      // Authenticated 403: giữ token, chỉ phát access-denied
      localStorage.setItem("matchajob_access_token", "valid-jwt");
      fetch.mockResolvedValueOnce(json({ code: "FORBIDDEN", detail: "Not owner" }, 403));
      await expect(httpClient.get("/v1/employer/jobs")).rejects.toMatchObject({
        status: 403,
        isForbidden: true
      });
      expect(onDenied).toHaveBeenCalledTimes(1);
      expect(onExpired).not.toHaveBeenCalled();
      expect(localStorage.getItem("matchajob_access_token")).toBe("valid-jwt");

      // Authenticated 401: phát session-expired kèm detail
      fetch.mockResolvedValueOnce(json({ code: "UNAUTHORIZED", detail: "Token expired" }, 401));
      await expect(httpClient.get("/v1/employer/jobs")).rejects.toMatchObject({
        status: 401,
        isUnauthorized: true
      });
      expect(onExpired).toHaveBeenCalledTimes(1);
      expect(onExpired.mock.calls[0][0].detail).toMatchObject({
        status: 401,
        code: "UNAUTHORIZED"
      });
    } finally {
      window.removeEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
      window.removeEventListener(AUTH_EVENTS.ACCESS_DENIED, onDenied);
    }
  });

  it("401 giữa phiên (kể cả gọi song song) tự logout 1 lần, hiện banner trên /login và cho quay lại sau đăng nhập", async () => {
    localStorage.setItem("matchajob_access_token", "expiring-token");

    fetch.mockImplementation(async (url) => {
      if (url.endsWith("/v1/users/me")) {
        const token = localStorage.getItem("matchajob_access_token");
        if (token === "expiring-token") {
          return json({
            id: "emp-1",
            email: "employer@fpt.com",
            full_name: "HR FPT",
            role: "employer",
            companies: [{ id: "comp-1" }]
          });
        }
        if (token === "fresh-token") {
          return json({
            id: "emp-1",
            email: "employer@fpt.com",
            full_name: "HR FPT",
            role: "employer",
            companies: [{ id: "comp-1" }]
          });
        }
      }
      if (url.endsWith("/v1/auth/login")) {
        return json({ access_token: "fresh-token" });
      }
      return json({ code: "UNAUTHORIZED", detail: "Token expired" }, 401);
    });

    renderAuthApp("/employer#jobs");
    await screen.findByText("Cổng Nhà tuyển dụng");

    // Giả lập 2 API cùng trả 401 song song
    await Promise.allSettled([
      httpClient.get("/v1/employer/jobs"),
      httpClient.get("/v1/employer/applications")
    ]);

    // Phải tự xóa token và đá về /login kèm banner thông báo hết phiên
    const notice = await screen.findByTestId("session-expired-notice");
    expect(notice.textContent).toContain("Token expired");
    expect(localStorage.getItem("matchajob_access_token")).toBeNull();

    // Đăng nhập lại đúng vai trò employer -> quay lại /employer
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "employer@fpt.com" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "Password123!" } });
    fireEvent.submit(screen.getByLabelText("Email").closest("form"));

    await screen.findByText("Cổng Nhà tuyển dụng");
    expect(screen.queryByTestId("session-expired-notice")).toBeNull();
  });

  it("403 sai vai trò ở Route giữ nguyên phiên và Header không lộ menu Employer cho Candidate", async () => {
    localStorage.setItem("matchajob_access_token", "cand-token");
    fetch.mockResolvedValue(
      json({
        id: "cand-1",
        email: "ankhang@example.com",
        full_name: "An Khang",
        role: "candidate",
        companies: []
      })
    );

    renderAuthApp("/employer#jobs");

    const forbidden = await screen.findByTestId("forbidden-page");
    expect(forbidden.textContent).toContain("Bạn không có quyền truy cập trang này");
    expect(forbidden.textContent).toContain("nhà tuyển dụng");
    expect(forbidden.textContent).toContain("ứng viên");
    expect(screen.getByRole("link", { name: "Về hồ sơ Ứng viên" })).toBeTruthy();

    // Token vẫn được giữ nguyên
    expect(localStorage.getItem("matchajob_access_token")).toBe("cand-token");

    // Header phải giữ menu ứng viên ("Việc làm"), KHÔNG hiện menu Employer ("Tuyển dụng")
    expect(screen.getByRole("link", { name: "Việc làm" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Tuyển dụng/i })).toBeNull();
  });

  it("403 từ API ownership khi đang đăng nhập KHÔNG làm mất phiên", async () => {
    localStorage.setItem("matchajob_access_token", "emp-token");
    fetch.mockImplementation(async (url) => {
      if (url.endsWith("/v1/users/me")) {
        return json({
          id: "emp-1",
          email: "employer@fpt.com",
          full_name: "HR FPT",
          role: "employer",
          companies: [{ id: "comp-1" }]
        });
      }
      return json({ code: "FORBIDDEN", detail: "Bạn không sở hữu tin này" }, 403);
    });

    renderAuthApp("/employer#jobs");
    await screen.findByText("Cổng Nhà tuyển dụng");

    await expect(httpClient.delete("/v1/employer/jobs/other-job")).rejects.toMatchObject({
      status: 403
    });

    await waitFor(() => {
      expect(screen.getByText("Cổng Nhà tuyển dụng")).toBeTruthy();
    });
    expect(localStorage.getItem("matchajob_access_token")).toBe("emp-token");
  });

  it("mất mạng khi restore KHÔNG xóa token và hiện nút Thử lại", async () => {
    localStorage.setItem("matchajob_access_token", "offline-token");
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    renderAuthApp("/employer#jobs");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Không kết nối");
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
    expect(localStorage.getItem("matchajob_access_token")).toBe("offline-token");
  });
});
