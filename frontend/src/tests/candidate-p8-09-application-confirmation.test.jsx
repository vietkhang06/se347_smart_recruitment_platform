import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  load: vi.fn(),
  apply: vi.fn()
}));

vi.mock("../services/profileService", () => ({
  candidateProfileService: {
    load: (...args) => state.load(...args)
  }
}));

vi.mock("../services/candidateApi", () => ({
  candidateApi: {
    apply: (...args) => state.apply(...args)
  }
}));

vi.mock("../components/candidate/ApiCvManager", () => ({
  default: ({ onSelect }) => (
    <button type="button" onClick={() => onSelect("cv-version-A")}>
      Chọn CV A
    </button>
  )
}));

import ApiApplyForm from "../components/candidate/ApiApplyForm";

function setup(onSuccess = vi.fn()) {
  render(
    <MemoryRouter>
      <ApiApplyForm
        job={{ id: "job-1", title: "Frontend Developer" }}
        onSuccess={onSuccess}
      />
    </MemoryRouter>
  );
  return onSuccess;
}

async function submit() {
  fireEvent.click(await screen.findByRole("button", {
    name: "Chọn CV A"
  }));
  fireEvent.change(screen.getByLabelText("Thư giới thiệu"), {
    target: { value: "Ứng tuyển Frontend" }
  });
  fireEvent.click(screen.getByLabelText(/Tôi xác nhận CV/));
  fireEvent.click(screen.getByRole("button", {
    name: "Xác nhận gửi hồ sơ"
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  state.load.mockResolvedValue({ id: "candidate-1" });
});

it("P8-09: response thieu applicationId khong duoc bao nop thanh cong", async () => {
  state.apply.mockResolvedValue({});

  const onSuccess = setup();
  await submit();

  expect((await screen.findByRole("alert")).textContent)
    .toContain("chưa xác nhận mã đơn");

  expect(state.apply).toHaveBeenCalledWith(
    "job-1",
    "cv-version-A",
    "Ứng tuyển Frontend"
  );

  expect(onSuccess).not.toHaveBeenCalled();
  expect(screen.queryByText("Đã gửi hồ sơ thành công.")).toBeNull();
});

it("P8-09: applicationId hop le xac nhan dung CV da chon", async () => {
  const response = { applicationId: "application-123" };
  state.apply.mockResolvedValue(response);

  const onSuccess = setup();
  await submit();

  await waitFor(() => {
    expect(onSuccess).toHaveBeenCalledWith(response);
  });

  expect(state.apply).toHaveBeenCalledTimes(1);
  expect(state.apply).toHaveBeenCalledWith(
    "job-1",
    "cv-version-A",
    "Ứng tuyển Frontend"
  );

  expect(await screen.findByText("Đã gửi hồ sơ thành công."))
    .toBeTruthy();
});