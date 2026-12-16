import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("../services/httpClient", () => ({ httpClient: api }));
vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

import { authService } from "../services/authService";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VITE_AUTH_VERIFY_EMAIL_PATH", "");
  vi.stubEnv("VITE_AUTH_RESEND_OTP_PATH", "");
  api.post.mockResolvedValue({ status: "pending_verification" });
});

afterEach(() => vi.unstubAllEnvs());

it("P7-14: Candidate register sends backend full_name without altering Employer payload", async () => {
  await authService.register({
    email: " CANDIDATE@EXAMPLE.COM ",
    password: "Matcha123!",
    role: "candidate",
    name: "Nguyễn Văn An"
  });
  expect(api.post).toHaveBeenCalledWith(
    "/v1/auth/register",
    {
      email: "candidate@example.com",
      password: "Matcha123!",
      role: "CANDIDATE",
      full_name: "Nguyễn Văn An"
    },
    { auth: false }
  );

  await authService.register({
    email: "employer@example.com",
    password: "Matcha123!",
    role: "employer",
    name: "Employer Test"
  });
  expect(api.post).toHaveBeenLastCalledWith(
    "/v1/auth/register",
    {
      email: "employer@example.com",
      password: "Matcha123!",
      role: "EMPLOYER"
    },
    { auth: false }
  );
});

it("P7-14: OTP verification uses actual Backend Auth contract", async () => {
  await authService.verifyEmailOtp({
    email: " USER@EXAMPLE.COM ", otp: "123456"
  });
  expect(api.post).toHaveBeenCalledWith(
    "/v1/auth/verify-email",
    { email: "user@example.com", otp: "123456" },
    { auth: false }
  );
});

it("P7-14: resend OTP uses actual Backend Auth contract", async () => {
  await authService.resendEmailOtp({ email: " USER@EXAMPLE.COM " });
  expect(api.post).toHaveBeenCalledWith(
    "/v1/auth/resend-otp",
    { email: "user@example.com" },
    { auth: false }
  );
});

it("P7-14: configured endpoint overrides remain compatible", async () => {
  vi.stubEnv("VITE_AUTH_VERIFY_EMAIL_PATH", "/v1/auth/custom-verify");
  vi.stubEnv("VITE_AUTH_RESEND_OTP_PATH", "/v1/auth/custom-resend");
  await authService.verifyEmailOtp({ email: "a@example.com", otp: "000111" });
  await authService.resendEmailOtp({ email: "a@example.com" });
  expect(api.post.mock.calls.map(call => call[0])).toEqual([
    "/v1/auth/custom-verify", "/v1/auth/custom-resend"
  ]);
});
