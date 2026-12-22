import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() })
}));

vi.mock("../services", async () => {
  const actual = await vi.importActual("../services");
  const { apiCompanyService } = await vi.importActual("../services/api/apiCompanyService");
  return { ...actual, companyService: apiCompanyService };
});

import CompanyView from "../pages/employer/views/CompanyView";
import { apiCompanyService } from "../services/api/apiCompanyService";
import { toCompanyViewModel } from "../mappers/companyMapper";

const COMP = "44444444-4444-4444-8444-444444444441";
const L0 = "10000000-0000-4000-8000-000000000000";
const C0 = "20000000-0000-4000-8000-000000000000";
const L1 = "10000000-0000-4000-8000-000000000001";
const C1 = "20000000-0000-4000-8000-000000000001";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });

/**
 * Backend giả lập: xử lý request theo thứ tự đến, xóa mềm ảnh bị thay và trả 400 nếu
 * request còn mang media ID đã bị xóa. Phản hồi PATCH/PUT được giữ lại để test tự
 * quyết định thứ tự trả về.
 */
function createServer() {
  const state = {
    name: "Công ty A",
    address: "123 Lê Lợi, Q1",
    tax_code: "0101234567",
    email: "hr@companya.vn",
    phone: "0281234567",
    logo_media_id: L0,
    cover_media_id: C0
  };
  const deleted = new Set();
  const pending = [];
  const rejected = [];

  const dto = () => ({
    id: COMP,
    ...state,
    logo_url: `/api/v1/media/${state.logo_media_id}/content`,
    cover_image_url: `/api/v1/media/${state.cover_media_id}/content`,
    perks: []
  });

  const applyMedia = (body, key) => {
    if (!(key in body)) return true;
    const next = body[key];
    if (deleted.has(next)) return false;
    if (state[key] && state[key] !== next) deleted.add(state[key]);
    state[key] = next;
    return true;
  };

  const handler = async (url, options = {}) => {
    const method = options.method || "GET";
    if (url.endsWith("/v1/media/upload") && method === "POST") {
      const type = options.body.get("media_type");
      const id = type === "company_logo" ? L1 : C1;
      return json({ id, public_url: `/api/v1/media/${id}/content` });
    }
    if (url.endsWith(`/v1/companies/${COMP}`) && (method === "PATCH" || method === "PUT")) {
      const body = JSON.parse(options.body);
      const ok = applyMedia(body, "logo_media_id") && applyMedia(body, "cover_media_id");
      if (!ok) {
        rejected.push({ method, body });
        return json({ detail: "Media đã bị xóa" }, 400);
      }
      if (method === "PUT") {
        ["name", "address", "tax_code", "email", "phone"].forEach((key) => {
          if (key in body) state[key] = body[key];
        });
      }
      const snapshot = dto();
      return new Promise((resolve) => {
        pending.push({ method, body, release: () => resolve(json(snapshot)) });
      });
    }
    if (url.endsWith(`/v1/companies/${COMP}`) && method === "GET") {
      return json(dto());
    }
    throw new Error(`Unexpected ${method} ${url}`);
  };

  return { state, pending, rejected, handler, dto };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("matchajob_access_token", "test-employer-jwt");
  vi.clearAllMocks();
});

describe("CompanyView đổi logo, ảnh bìa và lưu form cùng lúc", () => {
  it("phản hồi đến ngược thứ tự vẫn giữ đúng cả hai media ID và dữ liệu chữ đã lưu", async () => {
    const server = createServer();
    vi.stubGlobal("fetch", vi.fn(server.handler));
    const onCompanyUpdated = vi.fn();

    render(
      <CompanyView companyData={toCompanyViewModel(server.dto())} onCompanyUpdated={onCompanyUpdated} />
    );

    const png = (name) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Logo doanh nghiệp"), { target: { files: [png("logo.png")] } });
    fireEvent.change(screen.getByLabelText("Ảnh bìa doanh nghiệp"), { target: { files: [png("cover.png")] } });
    await waitFor(() => expect(server.pending).toHaveLength(2));

    fireEvent.change(screen.getByPlaceholderText(/Số nhà, tên đường/), {
      target: { value: "456 Nguyễn Huệ, Q1" }
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));
    await waitFor(() => expect(server.pending).toHaveLength(3));

    const [logoPatch, coverPatch, savePut] = server.pending;
    expect(logoPatch).toMatchObject({ method: "PATCH", body: { logo_media_id: L1 } });
    expect(Object.keys(logoPatch.body)).toEqual(["logo_media_id"]);
    expect(coverPatch).toMatchObject({ method: "PATCH", body: { cover_media_id: C1 } });
    expect(Object.keys(coverPatch.body)).toEqual(["cover_media_id"]);
    expect(savePut.method).toBe("PUT");
    ["logo_media_id", "cover_media_id", "logo_url", "cover_image_url"].forEach((key) =>
      expect(savePut.body).not.toHaveProperty(key)
    );

    // Trả phản hồi ngược thứ tự gửi: ảnh bìa, lưu form, rồi logo.
    coverPatch.release();
    savePut.release();
    logoPatch.release();

    await waitFor(() => expect(onCompanyUpdated).toHaveBeenCalledTimes(3));
    expect(server.rejected).toEqual([]);

    // Phản hồi cuối là của PATCH logo, chụp lúc Backend còn ảnh bìa C0:
    // giao diện vẫn phải giữ C1 chứ không quay về ảnh bìa cũ.
    const last = onCompanyUpdated.mock.calls.at(-1)[0];
    expect(last.logoMediaId).toBe(L1);
    expect(last.coverMediaId).toBe(C1);
    expect(last.address).toBe("456 Nguyễn Huệ, Q1");

    const readback = await apiCompanyService.getCompany(COMP);
    expect(readback.logoMediaId).toBe(L1);
    expect(readback.coverMediaId).toBe(C1);
    expect(readback.address).toBe("456 Nguyễn Huệ, Q1");
  });
});
