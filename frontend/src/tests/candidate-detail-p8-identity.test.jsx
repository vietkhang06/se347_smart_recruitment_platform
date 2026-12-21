import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { downloadCv } = vi.hoisted(() => ({ downloadCv: vi.fn() }));
vi.mock("../services/dataMode", () => ({ IS_API: true }));
vi.mock("../services", () => ({ applicationService: { getApplicationHistory: vi.fn().mockResolvedValue([]) } }));
vi.mock("../services/httpClient", () => ({ httpClient: { get: (...args) => downloadCv(...args) } }));
vi.mock("../components/matching/MatchingResultPanel", () => ({
  default: ({ applicationId, onResultLoaded }) => (
    <button
      type="button"
      onClick={() => onResultLoaded({ applicationId, cvVersionId: `CV-${applicationId}` })}
    >
      Load CV for {applicationId}
    </button>
  )
}));

import CandidateDetailModal from "../pages/employer/components/CandidateDetailModal";

beforeEach(() => {
  downloadCv.mockReset().mockResolvedValue(new Blob(["synthetic pdf"]));
  vi.spyOn(window, "open").mockImplementation(() => null);
});

it("loads the CV version returned for the active application when one candidate has multiple applications", async () => {
  const first = {
    id: "APP-1", applicationId: "APP-1", candidateId: "CAND-1", name: "Synthetic Candidate",
    stage: "Mới", cvSnapshotUrl: "private-cv-reference"
  };
  const second = { ...first, id: "APP-2", applicationId: "APP-2" };
  const props = { show: true, onHide: vi.fn(), candidate: first };
  const view = render(<CandidateDetailModal {...props} />);

  fireEvent.click(screen.getByRole("button", { name: "Load CV for APP-1" }));
  fireEvent.click(screen.getByRole("button", { name: "Xem tệp CV" }));
  await waitFor(() => expect(downloadCv).toHaveBeenLastCalledWith(
    "/v1/candidates/CAND-1/cv/CV-APP-1/download?disposition=inline",
    { responseType: "blob" }
  ));

  view.rerender(<CandidateDetailModal {...props} candidate={second} />);
  fireEvent.click(screen.getByRole("button", { name: "Load CV for APP-2" }));
  fireEvent.click(screen.getByRole("button", { name: "Xem tệp CV" }));
  await waitFor(() => expect(downloadCv).toHaveBeenLastCalledWith(
    "/v1/candidates/CAND-1/cv/CV-APP-2/download?disposition=inline",
    { responseType: "blob" }
  ));
});
