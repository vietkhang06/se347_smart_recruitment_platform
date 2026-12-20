import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { toRankingViewModel, toRankingListViewModel, determineScoreLevel } from "../mappers/rankingMapper";
import { applicationService } from "../services";
import RankingView from "../pages/employer/views/RankingView";

// Mock ToastContext
vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() })
}));

describe("Ranking Mapper & ViewModel", () => {
  it.each([
    { embeddingSource: "external_embedding_provider", embeddingModel: "model-a", embeddingFallbackUsed: false, scoringSource: "rules", algorithmVersion: "v1" },
    { embedding_source: "external_embedding_provider", embedding_model: "model-a", embedding_fallback_used: false, scoring_source: "rules", algorithm_version: "v1" }
  ])("preserves independent embedding provenance through ranking normalization: %j", metadata => {
    expect(toRankingListViewModel([{ scoringMode: "hybrid", fallbackUsed: true, ...metadata }])[0]).toMatchObject({
      scoringMode: "hybrid", fallbackUsed: true, embeddingSource: "external_embedding_provider",
      embeddingModel: "model-a", embeddingFallbackUsed: false, scoringSource: "rules", algorithmVersion: "v1"
    });
  });

  it("defaults absent embedding metadata to null, not external or fallback", () => {
    for (const raw of [null, {}]) {
      expect(toRankingViewModel(raw)).toMatchObject({ embeddingSource: null, embeddingModel: null, embeddingFallbackUsed: null });
    }
  });

  it.each([false, null])("preserves detailed embedding provenance and compatibility %j", compatible => {
    const metadata = { embeddingProvider: "provider-a", embeddingCompatible: compatible,
      cvEmbedding: { source: "external_embedding_provider", model: "cv-model", fallback_used: false },
      jobEmbedding: { source: "unknown", model: null, fallback_used: null } };
    expect(toRankingViewModel(metadata)).toMatchObject(metadata);
  });

  it("defaults detailed embedding provenance to null", () => {
    for (const raw of [null, {}]) {
      expect(toRankingViewModel(raw)).toMatchObject({ embeddingProvider: null, embeddingCompatible: null, cvEmbedding: null, jobEmbedding: null });
    }
  });

  it("determineScoreLevel phân loại chính xác các ngưỡng điểm", () => {
    expect(determineScoreLevel(90).level).toBe("excellent");
    expect(determineScoreLevel(85).level).toBe("excellent");
    expect(determineScoreLevel(84).level).toBe("good");
    expect(determineScoreLevel(70).level).toBe("good");
    expect(determineScoreLevel(69).level).toBe("average");
    expect(determineScoreLevel(50).level).toBe("average");
    expect(determineScoreLevel(49).level).toBe("low");
    expect(determineScoreLevel(0).level).toBe("low");
  });

  it("toRankingViewModel xử lý item chuẩn và gán initials", () => {
    const raw = {
      ranking: 1,
      applicationId: "APP-01",
      candidateId: "CAND-01",
      candidateName: "Nguyễn Văn An",
      stage: "Phỏng vấn",
      overallScore: 92,
      skillsScore: 95,
      experienceScore: 88,
      rationale: "Rất mạnh về React và TypeScript."
    };
    const vm = toRankingViewModel(raw);
    expect(vm.ranking).toBe(1);
    expect(vm.candidateName).toBe("Nguyễn Văn An");
    expect(vm.candidateInitials).toBe("VA");
    expect(vm.overallScore).toBe(92);
    expect(vm.scoreLevel).toBe("excellent");
    expect(vm.skillsScore).toBe(95);
    expect(vm.experienceScore).toBe(88);
  });

  it("toRankingViewModel xử lý an toàn dữ liệu null hoặc thiếu điểm", () => {
    const vm = toRankingViewModel(null);
    expect(vm.ranking).toBe(1);
    expect(vm.candidateName).toBe("");
    expect(vm.overallScore).toBeNull();
    expect(vm.scoreLevel).toBe("pending");
    expect(vm.candidateInitials).toBe("UV");
  });

  it("toRankingListViewModel tự động sinh thứ hạng cho mảng dữ liệu", () => {
    const items = [
      { candidateName: "B", overallScore: 80 },
      { candidateName: "A", overallScore: 90 }
    ];
    const list = toRankingListViewModel(items);
    expect(list.length).toBe(2);
    expect(list[0].ranking).toBe(1);
    expect(list[1].ranking).toBe(2);
  });
});

describe("RankingView Component", () => {
  const mockJobs = [
    { id: "JOB-1", title: "Senior Frontend Engineer", department: "Kỹ thuật" },
    { id: "JOB-2", title: "Product Manager", department: "Sản phẩm" }
  ];

  const mockRankingItems = [
    {
      ranking: 1,
      applicationId: "APP-1",
      candidateId: "CAND-1",
      candidateName: "Trần Bảo Long",
      candidateInitials: "TL",
      stage: "Phỏng vấn",
      overallScore: 95,
      skillsScore: 96,
      experienceScore: 92,
      rationale: "Có 5 năm kinh nghiệm React, rất phù hợp.",
      appliedDate: "01/11/2026"
    },
    {
      ranking: 2,
      applicationId: "APP-2",
      candidateId: "CAND-2",
      candidateName: "Lê Minh Thảo",
      candidateInitials: "LT",
      stage: "Sàng lọc",
      overallScore: 82,
      skillsScore: 84,
      experienceScore: 80,
      rationale: "Kỹ năng chuyên môn tốt, tiềm năng cao.",
      appliedDate: "02/11/2026"
    }
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("gọi API getJobRanking khi render với jobId mặc định", async () => {
    const spy = vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(mockRankingItems);
    render(<RankingView jobs={mockJobs} />);

    // API mode adds { signal } so a stale ranking request can be aborted; mock mode
    // passes the job id only. Assert the job id and, when present, a real AbortSignal.
    await waitFor(() => {
      expect(spy).toHaveBeenCalled();
    });
    const [jobId, options] = spy.mock.calls.at(-1);
    expect(jobId).toBe("JOB-1");
    if (options !== undefined) {
      expect(options.signal).toBeInstanceOf(AbortSignal);
    }

    const elements = await screen.findAllByText("Trần Bảo Long");
    expect(elements.length).toBeGreaterThan(0);
    expect(screen.getAllByText("Lê Minh Thảo").length).toBeGreaterThan(0);
    expect(screen.getByText(/#1 Top Match/i)).toBeTruthy();
  });

  it("hiển thị trạng thái lỗi và cho phép thử lại khi API gặp sự cố", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockRejectedValueOnce(new Error("Lỗi máy chủ 500"));
    render(<RankingView jobs={mockJobs} />);

    expect(await screen.findByText("Lỗi máy chủ 500")).toBeTruthy();
    const retryBtn = screen.getByRole("button", { name: /Thử lại/i });
    expect(retryBtn).toBeTruthy();

    // Thử lại thành công
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValueOnce(mockRankingItems);
    fireEvent.click(retryBtn);

    const elements = await screen.findAllByText("Trần Bảo Long");
    expect(elements.length).toBeGreaterThan(0);
  });

  it("hiển thị trạng thái rỗng khi vị trí chưa có ứng viên", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue([]);
    render(<RankingView jobs={mockJobs} />);

    expect(await screen.findByText(/Chưa có ứng viên nào phù hợp/i)).toBeTruthy();
  });

  it("uses comparable score in list, podium and filters without changing raw details", async () => {
    const raw = [
      { ...mockRankingItems[0], overallScore: 80, rankingScore: 100 },
      { ...mockRankingItems[1], overallScore: 82, rankingScore: null }
    ];
    const items = toRankingListViewModel(raw);
    expect(items[0]).toMatchObject({ overallScore: 80, rankingScore: 100 });
    expect(items[1]).toMatchObject({ overallScore: 82, rankingScore: null });
    expect(toRankingViewModel({ overallScore: 20, rankingScore: 0 }).rankingScore).toBe(0);
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(items);
    const open = vi.fn();
    render(<RankingView jobs={mockJobs} onOpenCandidate={open} />);

    expect(await screen.findAllByText("100%")).toHaveLength(2);
    expect(screen.getAllByTitle("Điểm xếp hạng").map(node => node.textContent)).toEqual(["100%", "—"]);
    fireEvent.click(screen.getAllByRole("button", { name: /Xem hồ sơ/i })[0]);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "APP-1", matchScore: 80 }));
    fireEvent.click(screen.getByRole("combobox", { name: "Mức điểm phù hợp" }));
    fireEvent.click(screen.getByRole("option", { name: "Từ 85% (Rất phù hợp)" }));
    expect(screen.queryByText("Lê Minh Thảo")).toBeNull();
    expect(screen.getByText("100%")).toBeTruthy();
  });

  it("uses existing small typography for source and fallback provenance badges", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue([
      { ...mockRankingItems[0], scoringMode: "rule_based_fallback", fallbackUsed: true, semanticSource: "deterministic_sha256_synthetic" }
    ]);
    render(<RankingView jobs={mockJobs} />);

    const badges = await screen.findAllByText(/Chấm điểm: Rule-based dự phòng|Dự phòng: Hybrid/);
    expect(badges.length).toBeGreaterThan(0);
    badges.forEach(badge => {
      expect(badge.classList.contains("small")).toBe(true);
      expect(badge.style.fontSize).toBe("");
    });
  });

  it("lọc ứng viên theo điểm số tối thiểu", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(mockRankingItems);
    render(<RankingView jobs={mockJobs} />);

    await screen.findAllByText("Trần Bảo Long");

    // Lọc minScore >= 85 (chỉ còn Trần Bảo Long 95%, loại Lê Minh Thảo 82%)
    const minScoreSelect = screen.getByRole("combobox", { name: "Mức điểm phù hợp" });
    expect(minScoreSelect).toBeTruthy();

    fireEvent.click(minScoreSelect);
    fireEvent.click(screen.getByRole("option", { name: "Từ 85% (Rất phù hợp)" }));

    expect(screen.getAllByText("Trần Bảo Long").length).toBeGreaterThan(0);
    expect(screen.queryByText("Lê Minh Thảo")).toBeNull();
  });

  it("hiển thị badge dự phòng trực tiếp trên RankingView khi item dùng vector SHA-256 giả lập", async () => {
    const itemsWithProvenance = [
      {
        ...mockRankingItems[0],
        scoringMode: "hybrid",
        provider: "deterministic",
        fallbackUsed: true,
        semanticSource: "deterministic_sha256_synthetic"
      },
      {
        ...mockRankingItems[1],
        scoringMode: "rule_based_fallback",
        provider: "openai",
        fallbackUsed: true
      }
    ];
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(itemsWithProvenance);
    render(<RankingView jobs={mockJobs} />);

    expect((await screen.findAllByText("Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)")).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("Chấm điểm: Rule-based dự phòng")).length).toBeGreaterThan(0);
  });

  it.each(["hybrid", "rule_based_fallback"])("renders unknown embeddings neutrally in podium and list for %s", async scoringMode => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(mockRankingItems.map(item => toRankingViewModel({ ...item, scoringMode, semanticSource: "unknown", provider: "openai", fallbackUsed: true })));
    render(<RankingView jobs={mockJobs} />);
    const badges = await screen.findAllByText("Nguồn embedding: Không xác định");
    expect(badges).toHaveLength(4);
    badges.forEach(badge => expect(badge.classList.contains("bg-secondary")).toBe(true));
    expect(screen.getAllByText("Chấm điểm: Rule-based dự phòng")).toHaveLength(4);
    expect(screen.queryByText(/không có vector/)).toBeNull();
  });

  it("hạ cấp trung tính không hiển thị badge Dự phòng cho item legacy thiếu metadata nguồn", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(mockRankingItems);
    render(<RankingView jobs={mockJobs} />);

    await screen.findAllByText("Trần Bảo Long");
    expect(screen.queryByText(/Dự phòng:/i)).toBeNull();
    expect(screen.queryByText(/Nguồn:/i)).toBeNull();
  });

  it("phân biệt điểm 0 thật (0%) với điểm null (—) và bỏ qua phản hồi JOB-1 về muộn khi đã đổi sang JOB-2", async () => {
    let resolveJob1;
    const job1Promise = new Promise(resolve => { resolveJob1 = resolve; });
    const job2Items = [
      {
        ranking: 1,
        applicationId: "APP-ZERO",
        candidateId: "CAND-Z",
        candidateName: "Ứng viên Điểm 0",
        candidateInitials: "UZ",
        stage: "Mới",
        overallScore: 0,
        skillsScore: 0,
        experienceScore: null,
        rationale: "Không khớp kỹ năng yêu cầu.",
        appliedDate: "03/11/2026"
      },
      {
        ranking: 2,
        applicationId: "APP-NULL",
        candidateId: "CAND-N",
        candidateName: "Ứng viên Chưa Chấm",
        candidateInitials: "UN",
        stage: "Mới",
        overallScore: null,
        skillsScore: null,
        experienceScore: null,
        rationale: "Chưa có giải thích từ Worker.",
        appliedDate: "03/11/2026"
      }
    ];

    vi.spyOn(applicationService, "getJobRanking")
      .mockReturnValueOnce(job1Promise)
      .mockResolvedValueOnce(job2Items);

    render(<RankingView jobs={mockJobs} />);

    // Đổi sang JOB-2 trong khi JOB-1 vẫn đang pending
    const jobSelect = screen.getByRole("combobox", { name: "Vị trí tuyển dụng cần xếp hạng" });
    fireEvent.click(jobSelect);
    fireEvent.click(screen.getByRole("option", { name: /Product Manager/i }));

    await screen.findAllByText("Ứng viên Điểm 0");
    expect(screen.getAllByText("0%").length).toBeGreaterThan(0);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    // Resolve JOB-1 muộn sau khi JOB-2 đã hiển thị và đợi microtask/React flush hoàn tất
    await act(async () => {
      resolveJob1(mockRankingItems);
      await job1Promise;
    });
    expect(screen.queryAllByText("Trần Bảo Long")).toHaveLength(0);
    expect(screen.getAllByText("Ứng viên Điểm 0").length).toBeGreaterThan(0);
  });

  it("mở và mời đúng applicationId khi cùng candidateId ứng tuyển nhiều vị trí", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue([mockRankingItems[0]]);
    const onOpenCandidate = vi.fn();
    const onInviteCandidate = vi.fn();
    const candidates = [
      { id: "APP-OTHER-JOB", applicationId: "APP-OTHER-JOB", jobId: "JOB-2", candidateId: "CAND-1", name: "Trần Bảo Long" },
      { id: "APP-1", applicationId: "APP-1", jobId: "JOB-1", candidateId: "CAND-1", name: "Trần Bảo Long" }
    ];

    render(
      <RankingView
        jobs={mockJobs}
        candidates={candidates}
        onOpenCandidate={onOpenCandidate}
        onInviteCandidate={onInviteCandidate}
      />
    );
    await screen.findAllByText("Trần Bảo Long");

    fireEvent.click(screen.getByRole("button", { name: "Hồ sơ" }));
    expect(onOpenCandidate).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "APP-1" }));

    fireEvent.click(screen.getByRole("button", { name: "Mời" }));
    expect(onInviteCandidate).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "APP-1", id: "APP-1" }));
  });

  it("mời phỏng vấn dùng fallback hợp lệ khi thiếu applicationId nhưng khớp duy nhất một đơn thuộc selectedJobId", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue([
      { ...mockRankingItems[0], applicationId: "" }
    ]);
    const onInviteCandidate = vi.fn();
    const candidates = [
      { id: "APP-OTHER", applicationId: "APP-OTHER", jobId: "JOB-2", candidateId: "CAND-1", name: "Trần Bảo Long" },
      { id: "APP-1", applicationId: "APP-1", jobId: "JOB-1", candidateId: "CAND-1", name: "Trần Bảo Long" }
    ];

    render(<RankingView jobs={mockJobs} candidates={candidates} onInviteCandidate={onInviteCandidate} />);
    await screen.findAllByText("Trần Bảo Long");

    fireEvent.click(screen.getByRole("button", { name: "Mời" }));
    expect(onInviteCandidate).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "APP-1", id: "APP-1", jobId: "JOB-1" }));
  });

  it("không mở hoặc mời nhầm đơn khi thiếu applicationId và candidateId có nhiều đơn hoặc không khớp selectedJobId", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue([
      { ...mockRankingItems[0], applicationId: "" }
    ]);
    const onOpenCandidate = vi.fn();
    const onInviteCandidate = vi.fn();
    const candidates = [
      { id: "APP-OTHER", applicationId: "APP-OTHER", jobId: "JOB-2", candidateId: "CAND-1", name: "Trần Bảo Long" }
    ];

    render(
      <RankingView
        jobs={mockJobs}
        candidates={candidates}
        onOpenCandidate={onOpenCandidate}
        onInviteCandidate={onInviteCandidate}
      />
    );
    await screen.findAllByText("Trần Bảo Long");

    fireEvent.click(screen.getByRole("button", { name: "Hồ sơ" }));
    fireEvent.click(screen.getByRole("button", { name: "Mời" }));
    expect(onOpenCandidate).not.toHaveBeenCalled();
    expect(onInviteCandidate).not.toHaveBeenCalled();
  });

  it("tự động tải lại bảng xếp hạng từ API khi refreshTrigger tăng sau khi hoàn tất matching", async () => {
    const spy = vi.spyOn(applicationService, "getJobRanking")
      .mockResolvedValueOnce([mockRankingItems[0]])
      .mockResolvedValueOnce(mockRankingItems);

    const view = render(<RankingView jobs={mockJobs} refreshTrigger={0} />);
    await screen.findAllByText("Trần Bảo Long");
    expect(spy).toHaveBeenCalledTimes(1);

    view.rerender(<RankingView jobs={mockJobs} refreshTrigger={1} />);
    await screen.findAllByText("Lê Minh Thảo");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("truyền AbortSignal trong API mode, hủy request khi đổi job hoặc unmount và không để kết quả cũ ghi đè", async () => {
    vi.resetModules();
    const signals = [];
    let resolveJob1;
    const job1Promise = new Promise(resolve => { resolveJob1 = resolve; });
    const getJobRankingMock = vi.fn((jobId, options = {}) => {
      signals.push({ jobId, signal: options.signal });
      if (jobId === "JOB-1") return job1Promise;
      return Promise.resolve([{
        applicationId: "APP-2",
        candidateId: "CAND-2",
        candidateName: "Ứng viên Job 2",
        matchScore: 91,
        skillsScore: 90,
        experienceScore: 92,
        stage: "Mới",
        matchedSkills: ["Python"],
        missingSkills: [],
        explanation: "Job 2 match"
      }]);
    });

    vi.doMock("../services/dataMode", () => ({ IS_API: true }));
    vi.doMock("../services", () => ({
      applicationService: { getJobRanking: getJobRankingMock }
    }));
    vi.doMock("../context/ToastContext", () => ({
      useToast: () => ({ showToast: vi.fn() })
    }));

    try {
      const { default: ApiRankingView } = await import("../pages/employer/views/RankingView");
      const view = render(<ApiRankingView jobs={mockJobs} />);

      await waitFor(() => expect(getJobRankingMock).toHaveBeenCalledWith("JOB-1", { signal: expect.any(AbortSignal) }));
      const firstSignal = signals[0].signal;
      expect(firstSignal.aborted).toBe(false);

      // Switch to JOB-2 while JOB-1 is still pending
      fireEvent.click(screen.getByRole("combobox", { name: "Vị trí tuyển dụng cần xếp hạng" }));
      fireEvent.click(screen.getByRole("option", { name: /Product Manager/i }));

      await screen.findAllByText("Ứng viên Job 2");
      expect(firstSignal.aborted).toBe(true);
      expect(signals[1].jobId).toBe("JOB-2");
      const secondSignal = signals[1].signal;

      // Resolve stale JOB-1 response -> must NOT overwrite JOB-2 list
      await act(async () => {
        resolveJob1([{
          applicationId: "APP-1-STALE",
          candidateId: "CAND-1",
          candidateName: "Ứng viên Job 1 Cũ",
          matchScore: 55,
          skillsScore: 55,
          experienceScore: 55,
          stage: "Mới",
          matchedSkills: [],
          missingSkills: [],
          explanation: "Stale"
        }]);
        await Promise.resolve();
      });
      expect(screen.queryByText("Ứng viên Job 1 Cũ")).toBeNull();
      expect(screen.getAllByText("Ứng viên Job 2").length).toBeGreaterThan(0);

      // Unmount aborts active signal (and clean up)
      view.unmount();
      expect(secondSignal.aborted).toBe(true);
    } finally {
      vi.doUnmock("../services/dataMode");
      vi.doUnmock("../services");
      vi.doUnmock("../context/ToastContext");
      vi.resetModules();
    }
  });
});
