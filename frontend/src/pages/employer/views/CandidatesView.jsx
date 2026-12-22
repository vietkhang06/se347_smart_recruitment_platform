import { useState } from "react";
import Card from "react-bootstrap/Card";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import InputGroup from "react-bootstrap/InputGroup";
import Badge from "react-bootstrap/Badge";
import { useToast } from "../../../context/ToastContext";
import { STAGES_PIPELINE } from "../../../mock";
import { formatNumber } from "../../../utils/formatUtils";
import MatchaSelect from "../../../components/common/MatchaSelect";

export function candidateScore(candidate) {
  const raw = candidate.matchScore ?? candidate.match;
  return raw != null && String(raw).trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
}

export function candidateClosed(candidate) {
  return Boolean(candidate.withdrawnAt) || /đã rút|từ chối|không phù hợp/i.test(candidate.stage || "");
}

export function exportCandidatesCSV(candidates) {
  const cell = value => {
    let text = String(value ?? "");
    if (/^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const rows = [
    ["Mã hồ sơ", "Họ tên", "Vị trí", "Email", "Điện thoại", "Giai đoạn", "Điểm phù hợp"],
    ...candidates.map(c => [
      c.id || c.applicationId,
      c.name || c.candidateName,
      c.appliedJobTitle || c.role || c.candidateRole,
      c.email || c.candidateEmail,
      c.phone || c.candidatePhone,
      c.stage || "Mới",
      candidateScore(c)
    ])
  ];
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "matchajob-candidates.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Helper xác định màu sắc riêng biệt cho từng trạng thái ứng viên
const getCandidateStageBadge = (stage) => {
  switch (stage) {
    case "Mới":
      return { className: "status-badge-info", label: "Mới" };
    case "Sàng lọc":
      return { className: "status-badge-purple", label: "Sàng lọc" };
    case "Bài kiểm tra":
      return { className: "status-badge-warning", label: "Bài kiểm tra" };
    case "Phỏng vấn":
      return { className: "status-badge-primary", label: "Phỏng vấn" };
    case "Đề nghị":
      return { className: "status-badge-success", label: "Đề nghị" };
    case "Đã từ chối":
    case "Từ chối":
    case "Không phù hợp":
      return { className: "status-badge-danger", label: stage };
    default:
      return { className: "status-badge-secondary", label: stage || "Mới" };
  }
};

export default function CandidatesView({ candidates = [], onOpenCandidate, onInviteCandidate }) {
  const { showToast } = useToast();
  const [search, setSearch] = useState("");
  const [jobFilter, setJobFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [matchFilter, setMatchFilter] = useState("all");

  const jobOptions = Array.from(
    new Set(candidates.map((c) => c.appliedJobTitle || c.role || c.candidateRole))
  ).filter(Boolean);

  const isFiltering = Boolean(search || jobFilter !== "all" || stageFilter !== "all" || matchFilter !== "all");

  const handleResetFilters = () => {
    setSearch("");
    setJobFilter("all");
    setStageFilter("all");
    setMatchFilter("all");
  };

  const filteredCandidates = candidates.filter((c) => {
    const name = (c.candidateName || c.name || "").toLowerCase();
    const role = (c.appliedJobTitle || c.candidateRole || c.role || "").toLowerCase();
    const skills = Array.isArray(c.skills) ? c.skills : [];
    const searchLower = (search || "").toLowerCase().trim();

    const matchSearch =
      !searchLower ||
      name.includes(searchLower) ||
      role.includes(searchLower) ||
      skills.some((s) => String(s || "").toLowerCase().includes(searchLower));

    const candidateJob = c.appliedJobTitle || c.role || c.candidateRole || "";
    const matchJob = jobFilter === "all" ? true : candidateJob === jobFilter;
    const matchStage = stageFilter === "all" ? true : (c.stage || "Mới") === stageFilter;

    const score = candidateScore(c);
    const matchScore =
      matchFilter === "all"
        ? true
        : matchFilter === "90"
        ? score !== null && score >= 90
        : score !== null && score >= 80 && score < 90;

    return matchSearch && matchJob && matchStage && matchScore;
  });

  return (
    <Card className="matcha-card p-4 border-0 shadow-sm" data-aos="fade-up">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <div>
          <div className="d-flex align-items-center gap-2">
            <h3 className="h5 fw-bold mb-0">Kho hồ sơ ứng viên nổi bật</h3>
            <Badge bg="secondary" className="bg-opacity-25 text-body">
              {formatNumber(filteredCandidates.length)} / {formatNumber(candidates.length)} hồ sơ
            </Badge>
          </div>
          <p className="text-muted small mb-0">Hồ sơ ứng viên được sàng lọc và xếp hạng theo tiêu chuẩn tuyển dụng</p>
        </div>
        <div className="d-flex gap-2 align-items-center flex-wrap">
          {isFiltering && (
            <Button variant="outline-secondary" size="sm" onClick={handleResetFilters}>
              <i className="bi bi-arrow-counterclockwise me-1" />Xóa bộ lọc
            </Button>
          )}
          <Button
            variant="outline-success"
            size="sm"
            disabled={!filteredCandidates.length}
            onClick={() => {
              try {
                exportCandidatesCSV(filteredCandidates);
                showToast("Đã tạo tệp CSV theo bộ lọc.");
              } catch (err) {
                showToast(err?.message || "Không thể xuất danh sách.", "danger");
              }
            }}
          >
            <i className="bi bi-file-earmark-spreadsheet me-1" />Xuất danh sách
          </Button>
        </div>
      </div>

      {/* Filter Strip: Tinh chỉnh kích thước cân đối, dùng MatchaSelect chuẩn dự án */}
      <div className="d-flex flex-wrap align-items-center gap-2 mb-4">
        {/* Thanh tìm kiếm: đồng bộ chiều cao 42px với MatchaSelect */}
        <div style={{ flex: "1 1 240px", maxWidth: "380px" }}>
          <InputGroup>
            <InputGroup.Text
              style={{
                height: "42px",
                backgroundColor: "var(--surface)",
                borderColor: "var(--border)",
                color: "var(--muted)",
                borderTopLeftRadius: "10px",
                borderBottomLeftRadius: "10px"
              }}
            >
              <i className="bi bi-search" />
            </InputGroup.Text>
            <Form.Control
              placeholder="Tìm theo tên ứng viên, vị trí hoặc kỹ năng..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                height: "42px",
                backgroundColor: "var(--surface)",
                borderColor: "var(--border)",
                color: "var(--text)",
                borderTopRightRadius: "10px",
                borderBottomRightRadius: "10px"
              }}
            />
          </InputGroup>
        </div>

        {/* Lọc vị trí */}
        <div className="filter-select-col">
          <MatchaSelect
            id="candidates-job-filter"
            ariaLabel="Lọc theo vị trí tuyển dụng"
            icon="bi-briefcase"
            size="sm"
            inline
            highlightActive
            value={jobFilter}
            onChange={setJobFilter}
            options={[
              { value: "all", label: "Tất cả vị trí" },
              ...jobOptions.map((job) => ({ value: job, label: job }))
            ]}
          />
        </div>

        {/* Lọc giai đoạn */}
        <div className="filter-select-col">
          <MatchaSelect
            id="candidates-stage-filter"
            ariaLabel="Lọc theo giai đoạn"
            icon="bi-funnel"
            size="sm"
            inline
            highlightActive
            value={stageFilter}
            onChange={setStageFilter}
            options={[
              { value: "all", label: "Tất cả giai đoạn" },
              ...Array.from(
                new Set([
                  ...STAGES_PIPELINE,
                  "Đã rút",
                  "Đã từ chối",
                  ...candidates.map((c) => c.stage).filter(Boolean)
                ])
              ).map((stg) => ({ value: stg, label: stg }))
            ]}
          />
        </div>

        {/* Lọc mức độ phù hợp */}
        <div className="filter-select-col">
          <MatchaSelect
            id="candidates-match-filter"
            ariaLabel="Lọc theo mức độ phù hợp"
            icon="bi-stars"
            size="sm"
            inline
            highlightActive
            value={matchFilter}
            onChange={setMatchFilter}
            options={[
              { value: "all", label: "Tất cả mức phù hợp" },
              { value: "90", label: "Từ 90% (Rất cao)" },
              { value: "80", label: "Từ 80% đến dưới 90%" }
            ]}
          />
        </div>
      </div>

      {/* Candidate Grid */}
      <Row className="g-3">
        {filteredCandidates.length === 0 ? (
          <Col xs={12}>
            <div className="text-center py-5 text-muted border border-dashed rounded bg-surface-2">
              <i className="bi bi-person-x fs-1 d-block mb-2 text-secondary opacity-50" />
              <div className="fw-semibold">Không tìm thấy ứng viên nào phù hợp</div>
              <p className="small text-muted mb-3">Thử thay đổi từ khóa tìm kiếm hoặc bỏ chọn một số tiêu chí lọc</p>
              {isFiltering && (
                <Button variant="outline-success" size="sm" onClick={handleResetFilters}>
                  <i className="bi bi-arrow-counterclockwise me-1" />
                  Đặt lại toàn bộ bộ lọc
                </Button>
              )}
            </div>
          </Col>
        ) : (
          filteredCandidates.map((c) => {
            const stageBadge = getCandidateStageBadge(c.stage);
            return (
              <Col xs={12} sm={6} lg={4} key={c.id || c.applicationId}>
                <Card className="p-3 border shadow-sm h-100 bg-surface d-flex flex-column hover-shadow transition-all">
                  <div className="d-flex align-items-center justify-content-between mb-2">
                    <div className="d-flex align-items-center gap-2 overflow-hidden">
                      <div
                        className="rounded-circle d-flex align-items-center justify-content-center fw-bold shadow-sm flex-shrink-0"
                        style={{ width: "42px", height: "42px", backgroundColor: "var(--primary)", color: "var(--on-primary)" }}
                      >
                        {c.initials || c.candidateInitials || "UV"}
                      </div>
                      <div className="overflow-hidden">
                        <h4 className="h6 fw-bold mb-0 text-truncate">{c.name || c.candidateName || "Ứng viên"}</h4>
                        <div className="text-muted small text-truncate">{c.appliedJobTitle || c.role || c.candidateRole}</div>
                      </div>
                    </div>
                    {/* Badge trạng thái với màu sắc chuyên biệt cho 5 giai đoạn */}
                    <span className={`status-badge ${stageBadge.className} flex-shrink-0 ms-1`}>
                      {stageBadge.label}
                    </span>
                  </div>

                  <div className="small text-muted mb-2 text-truncate">
                    <i className="bi bi-geo-alt me-1 text-danger" />{c.location || "Chưa cập nhật địa điểm"} · <i className="bi bi-briefcase me-1" />{c.experience || "Chưa cập nhật kinh nghiệm"}
                  </div>

                  {/* Hiển thị đầy đủ kỹ năng của ứng viên */}
                  <div className="d-flex flex-wrap align-items-start gap-1 mb-3">
                    {(Array.isArray(c.skills) ? c.skills : []).slice(0, 5).map((s, index) => (
                      <span key={`${s}-${index}`} className="candidate-skill-badge">
                        {s}
                      </span>
                    ))}
                    {(!Array.isArray(c.skills) || !c.skills.length) && <span className="small text-muted">Chưa cập nhật kỹ năng</span>}
                  </div>

                  <div className="d-flex justify-content-between align-items-center pt-2 border-top mt-auto">
                    {candidateScore(c) !== null ? (
                      <span className="text-success fw-bold small">
                        <i className="bi bi-stars me-1" />{candidateScore(c)}% phù hợp
                      </span>
                    ) : (
                      <span className="text-muted small">Chưa có điểm phù hợp</span>
                    )}
                    <div className="d-flex gap-1">
                      <Button variant="outline-secondary" size="sm" onClick={() => onOpenCandidate(c)}>
                        Hồ sơ
                      </Button>
                      <Button variant="outline-success" size="sm" disabled={candidateClosed(c)} onClick={() => onInviteCandidate(c)}>
                        Mời
                      </Button>
                    </div>
                  </div>
                </Card>
              </Col>
            );
          })
        )}
      </Row>
    </Card>
  );
}
