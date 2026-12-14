import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

import { AuthProvider, useAuth } from "../context/AuthContext";
import { ToastProvider } from "../context/ToastContext";
import { httpClient } from "../services/httpClient";
import { clearSessionNotice } from "../services/authPolicy";

const TOKEN_KEY = "matchajob_access_token";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/problem+json" }
  });

const meOf = (id, role = "employer") => ({
  id,
  email: `${id}@matchajob.test`,
  full_name: id.toUpperCase(),
  role,
  companies: role === "employer" ? [{ id: `${id}-company` }] : []
});

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function bearer(init) {
  return new Headers(init?.headers).get("Authorization") || "";
}

function Probe() {
  const { user, loading, login } = useAuth();
  return (
    <div>
      <span data-testid="state">{loading ? "loading" : user ? `user:${user.id}` : "anonymous"}</span>
      <button type="button" onClick={() => login("new@matchajob.test", "employer", "Secret123!").catch(() => {})}>
        login-new
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <ToastProvider>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </ToastProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearSessionNotice();
  vi.stubGlobal("fetch", vi.fn());
});

describe("P7-02 — 401 của phiên cũ không phá phiên mới", () => {
  it("restore cũ trả 401 muộn trong lúc đăng nhập lại không xóa token/phiên mới", async () => {
    localStorage.setItem(TOKEN_KEY, "old-token");
    const oldMe = deferred();
    const newMe = deferred();

    fetch.mockImplementation((url, init) => {
      if (url.endsWith("/v1/auth/login")) {
        return Promise.resolve(json({ access_token: "new-token" }));
      }
      if (url.endsWith("/v1/users/me")) {
        return bearer(init) === "Bearer old-token" ? oldMe.promise : newMe.promise;
      }
      return Promise.resolve(json({}, 404));
    });

    renderProbe();
    expect(screen.getByTestId("state").textContent).toBe("loading");

    fireEvent.click(screen.getByRole("button", { name: "login-new" }));
    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("new-token"));

    // Phản hồi của phiên cũ về muộn, sau khi token mới đã được ghi.
    await act(async () => {
      oldMe.resolve(json({ code: "UNAUTHORIZED", detail: "Token expired" }, 401));
    });

    await act(async () => {
      newMe.resolve(json(meOf("new")));
    });

    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("user:new"));
    expect(localStorage.getItem(TOKEN_KEY)).toBe("new-token");
    expect(sessionStorage.getItem("matchajob_session_notice")).toBeNull();
  });

  it("request nghiệp vụ của phiên cũ trả 401 sau khi đã đăng nhập lại không đăng xuất phiên mới", async () => {
    localStorage.setItem(TOKEN_KEY, "old-token");
    const slowJobs = deferred();

    fetch.mockImplementation((url, init) => {
      const auth = bearer(init);
      if (url.endsWith("/v1/auth/login")) return Promise.resolve(json({ access_token: "new-token" }));
      if (url.endsWith("/v1/users/me")) {
        return Promise.resolve(json(meOf(auth === "Bearer old-token" ? "old" : "new")));
      }
      if (url.includes("/v1/employer/jobs")) return slowJobs.promise;
      return Promise.resolve(json({}, 404));
    });

    renderProbe();
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("user:old"));

    const pending = httpClient.get("/v1/employer/jobs").catch((error) => error);

    fireEvent.click(screen.getByRole("button", { name: "login-new" }));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("user:new"));

    await act(async () => {
      slowJobs.resolve(json({ code: "UNAUTHORIZED" }, 401));
    });
    const error = await pending;
    expect(error.status).toBe(401);

    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("user:new"));
    expect(localStorage.getItem(TOKEN_KEY)).toBe("new-token");
  });

  it("401 của phiên hiện hành vẫn đăng xuất đúng một lần", async () => {
    localStorage.setItem(TOKEN_KEY, "live-token");
    fetch.mockImplementation((url) => {
      if (url.endsWith("/v1/users/me")) return Promise.resolve(json(meOf("live")));
      return Promise.resolve(json({ code: "UNAUTHORIZED" }, 401));
    });

    renderProbe();
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("user:live"));

    await Promise.all([
      httpClient.get("/v1/employer/jobs").catch(() => {}),
      httpClient.get("/v1/employer/applications").catch(() => {})
    ]);

    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("anonymous"));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
