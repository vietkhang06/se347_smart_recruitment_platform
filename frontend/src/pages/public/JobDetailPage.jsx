import { IS_API } from "../../services/dataMode";
import { useState, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Card from "react-bootstrap/Card";
import Button from "react-bootstrap/Button";
import Badge from "react-bootstrap/Badge";
import Modal from "react-bootstrap/Modal";
import { useAuth } from "../../context/AuthContext";
import { useFavorites } from "../../context/FavoritesContext";
import { useToast } from "../../context/ToastContext";
import { jobService } from "../../services/jobService";
import { ownApplications } from "../../services/applicationService";
import { candidateApi } from "../../services/candidateApi";
import HRContactCard from "../../components/common/HRContactCard";
import CandidateApplyForm from "../../components/candidate/CandidateApplyForm";

function readableText(value) {
  return String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/(?:li|p|div|h[1-6])>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .trim();
}

export default function JobDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth() || {};
  const {
    isFavorite,
    toggleFavorite,
    loadingFavorites = false,
    favoritesError = "",
    retryFavorites = () => {},
    isFavoritePending = () => false
  } = useFavorites();
  const { showToast } = useToast();

  const [job, setJob] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorStatus, setErrorStatus] = useState(null);
  const [retry, setRetry] = useState(0);
  const [, setApplications] = useState(() => IS_API ? [] : ownApplications());
  const [showModal, setShowModal] = useState(false);

  const [applyBusy, setApplyBusy] = useState(false);
  const [confirmedApplication, setConfirmedApplication] = useState(null);
  const [applicationCheck, setApplicationCheck] = useState(null);
  const candidateId = user?.id;
  const shouldCheckApplication = IS_API && user?.role === "candidate";
  const checkMatches = applicationCheck?.jobId === id &&
    applicationCheck?.candidateId === candidateId && applicationCheck?.retry === retry;
  const checkingApplication = shouldCheckApplication && !checkMatches;
  const applicationCheckFailed = shouldCheckApplication && checkMatches && applicationCheck.failed;

  const hrProfile = jobService.getEmployerContact();
  const fav = job ? isFavorite(job.id) : false;
  const favoritePending = job ? isFavoritePending(job.id) : false;
  const favoriteDisabled = Boolean(
    loadingFavorites || favoritesError || favoritePending
  );

  const alreadyApplied = Boolean(
    (confirmedApplication?.jobId === id && confirmedApplication?.candidateId === candidateId) ||
    (checkMatches && applicationCheck.applied) || !IS_API && job &&
      ownApplications().some(
        (application) => String(application.jobId) === String(job.id)
      )
  );

  useEffect(() => {
    if (!shouldCheckApplication || !id) return;
    const controller = new AbortController();
    async function checkApplication() {
      let page = 0;
      let applied = false;
      let failed = false;
      try {
        do {
          const result = await candidateApi.applications({ page }, { signal: controller.signal });
          applied = result.items.some(application => String(application.jobId) === String(id));
          page += 1;
          if (applied || page >= result.totalPages) break;
        } while (!controller.signal.aborted);
      } catch {
        failed = true;
      }
      if (!controller.signal.aborted) setApplicationCheck({ jobId: id, candidateId, retry, applied, failed });
    }
    checkApplication();
    return () => controller.abort();
  }, [id, candidateId, shouldCheckApplication, retry]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setErrorStatus(null); setJob(null); setShowModal(false);
    jobService.getPublicJobById(id, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setJob(data); })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(err.message);
          setErrorStatus(err?.status ?? null);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, retry]);
  useEffect(() => {
    if (IS_API) return;
    const refresh = () => { setRetry(v => v + 1); setApplications(ownApplications()); };
    window.addEventListener("matchajob:store-changed", refresh);
    return () => window.removeEventListener("matchajob:store-changed", refresh);
  }, []);
  if (loading) return <Container className="py-5" role="status">Đang tải chi tiết việc làm…</Container>;
  if (errorStatus === 401) {
    return (
      <Container className="py-5">
        <Card className="matcha-card p-5 text-center border-0 shadow-sm mx-auto" style={{ maxWidth: 560 }}>
          <i className="bi bi-lock fs-1 text-success mb-3" aria-hidden="true" />
          <h1 className="h4 fw-bold">Cần đăng nhập để xem tin tuyển dụng này</h1>
          <p className="text-muted small mb-4">
            Tin tuyển dụng này đang ở trạng thái nội bộ hoặc yêu cầu xác thực tài khoản.
          </p>
          <div className="d-flex justify-content-center gap-2">
            <Link to="/login" state={{ from: `/jobs/${id}` }} className="btn btn-success fw-semibold">
              Đăng nhập ngay
            </Link>
            <Link to="/jobs" className="btn btn-outline-secondary">
              Về danh sách việc làm
            </Link>
          </div>
        </Card>
      </Container>
    );
  }
  if (error) return <Container className="py-5"><div role="alert" className="alert alert-danger">{error}</div><Button onClick={() => setRetry(v => v + 1)}>Thử lại</Button></Container>;

  if (!jobService.isAcceptingApplications(job)) {
    return (
      <Container className="py-5">
        <Card
          className="matcha-card p-5 text-center border-0 shadow-sm mx-auto"
          style={{ maxWidth: 640 }}
        >
          <i
            className="bi bi-search fs-1 text-muted mb-3"
            aria-hidden="true"
          />
          <h1 className="h4 fw-bold">Công việc không còn khả dụng</h1>
          <p className="text-muted">
            Tin có thể chưa được duyệt, đã tạm dừng, đóng hoặc đường dẫn
            không chính xác.
          </p>
          <div>
            <Link to="/jobs" className="btn btn-success">
              Khám phá việc làm khác
            </Link>
          </div>
        </Card>
      </Container>
    );
  }

  return (
    <Container className="py-5">
      <nav aria-label="breadcrumb" className="mb-4">
        <ol className="breadcrumb small">
          <li className="breadcrumb-item">
            <Link to="/" className="text-decoration-none">
              Trang chủ
            </Link>
          </li>
          <li className="breadcrumb-item">
            <Link to="/jobs" className="text-decoration-none">
              Việc làm
            </Link>
          </li>
          <li
            className="breadcrumb-item active text-truncate"
            style={{ maxWidth: "300px" }}
          >
            {job.title}
          </li>
        </ol>
      </nav>

      <Row className="g-4">
        <Col lg={8}>
          <Card
            className="matcha-card p-4 mb-4 border-0 shadow-sm"
            data-aos="fade-up"
          >
            <div className="d-flex align-items-center gap-3 mb-3">
              <div
                className="rounded-3 d-flex align-items-center justify-content-center fw-bold text-white fs-3 shadow-sm flex-shrink-0"
                style={{
                  width: "64px",
                  height: "64px",
                  backgroundColor: "var(--primary)"
                }}
              >
                {job.logo || "FP"}
              </div>

              <div>
                <h1 className="h3 fw-bold mb-1">{job.title}</h1>
                <div className="text-muted fs-6">
                  <Link
                    to="/companies"
                    className="text-decoration-none text-muted fw-semibold"
                  >
                    {job.company}
                  </Link>
                  {" · "}
                  <span>{job.location}</span>
                </div>
              </div>
            </div>

            <div className="job-highlight-group my-3 pb-3 border-bottom">
              <span className="job-highlight-badge badge-salary">
                {String(job.salary || "Thỏa thuận")
                  .replace(
                    /(\d+),000,000\s*-\s*(\d+),000,000\s*Triệu VNĐ/i,
                    "$1 - $2 Triệu VNĐ"
                  )
                  .replace(
                    /(\d+),000,000\s*Triệu VNĐ/i,
                    "$1 Triệu VNĐ"
                  )}
              </span>

              <span className="job-highlight-badge">{job.type}</span>

              <span className="job-highlight-badge">
                {job.category || job.team || "Chuyên môn"}
              </span>

              <span className="job-highlight-badge">
                Kinh nghiệm: {job.exp || "Chưa cập nhật"}
              </span>

              {job.match != null && String(job.match).trim() !== "" && Number.isFinite(Number(job.match)) && (
                <span className="job-highlight-badge badge-match">
                  <i className="bi bi-stars me-1 text-success" />
                  {job.match}% Phù hợp
                </span>
              )}
            </div>

            {job.summary && (
              <div className="row g-2 mb-4">
                <div className="col-md-4">
                  <div className="p-3 border rounded-3 bg-surface h-100">
                    <div className="fw-bold small text-warning mb-1">
                      💡 Kiến thức ngành
                    </div>
                    <div className="small text-muted">
                      {job.summary.industry}
                    </div>
                  </div>
                </div>

                <div className="col-md-4">
                  <div className="p-3 border rounded-3 bg-surface h-100">
                    <div className="fw-bold small text-primary mb-1">
                      📐 Kỹ năng cần có
                    </div>
                    <div className="small text-muted">
                      {job.summary.required}
                    </div>
                  </div>
                </div>

                <div className="col-md-4">
                  <div className="p-3 border rounded-3 bg-surface h-100">
                    <div className="fw-bold small text-success mb-1">
                      ✏️ Kỹ năng nên có
                    </div>
                    <div className="small text-muted">
                      {job.summary.preferred}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {(job.reqTags?.length > 0 || job.specTags?.length > 0) && (
              <div className="p-3 rounded-3 mb-4 bg-surface-2 border">
                <strong className="d-block small mb-2 text-muted">
                  TIÊU CHÍ VÀ CHUYÊN MÔN:
                </strong>

                <div className="d-flex flex-wrap gap-2">
                  {job.reqTags?.map((tag) => (
                    <Badge
                      bg="success"
                      className="bg-opacity-10 text-success p-2"
                      key={tag}
                    >
                      {tag}
                    </Badge>
                  ))}

                  {job.specTags?.map((tag) => (
                    <Badge
                      bg="secondary"
                      className="bg-opacity-10 text-body p-2"
                      key={tag}
                    >
                      <i className="bi bi-tag-fill me-1" />
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="content-detail py-2">
              <h2 className="h5 fw-bold mb-3">Mô tả công việc</h2>

              {job.description ? (
                <div className="text-muted leading-relaxed" style={{ whiteSpace: "pre-wrap" }}>{readableText(job.description)}</div>
              ) : IS_API ? <p className="text-muted">Chưa cung cấp mô tả.</p> : (
                <p className="text-muted leading-relaxed">
                  {job.desc} Chúng tôi đang tìm kiếm những chuyên gia có
                  niềm đam mê mạnh mẽ với việc xây dựng sản phẩm xuất sắc,
                  giải quyết bài toán phức tạp và mang lại giá trị cao
                  nhất cho hàng triệu người sử dụng.
                </p>
              )}

              <h2 className="h5 fw-bold mt-4 mb-3">Yêu cầu ứng viên</h2>

              {job.requirements ? (
                <div className="text-muted leading-relaxed" style={{ whiteSpace: "pre-wrap" }}>{readableText(job.requirements)}</div>
              ) : IS_API ? <p className="text-muted">Chưa cung cấp thông tin.</p> : (
                <ul className="text-muted d-flex flex-column gap-2">
                  <li>
                    Kinh nghiệm làm việc từ {job.exp} trong lĩnh vực
                    tương đương.
                  </li>
                  <li>
                    Kỹ năng giao tiếp và làm việc nhóm tốt, tư duy phản
                    biện và giải quyết vấn đề hiệu quả.
                  </li>
                  <li>
                    Có tinh thần tự chủ, trách nhiệm cao trong công việc
                    và tinh thần học hỏi công nghệ liên tục.
                  </li>
                </ul>
              )}

              <h2 className="h5 fw-bold mt-4 mb-3">Quyền lợi & Đãi ngộ</h2>

              {job.benefits ? (
                <div className="text-muted leading-relaxed" style={{ whiteSpace: "pre-wrap" }}>{readableText(job.benefits)}</div>
              ) : IS_API ? <p className="text-muted">Chưa cung cấp thông tin.</p> : (
                <ul className="text-muted d-flex flex-column gap-2">
                  <li>
                    Mức thu nhập cạnh tranh từ{" "}
                    <strong>{job.salary}</strong> + Thưởng hiệu suất
                    cuối năm.
                  </li>
                  <li>
                    Gói bảo hiểm sức khỏe cao cấp cho nhân viên và người
                    thân.
                  </li>
                  <li>
                    Môi trường làm việc mở, trang bị thiết bị hiện đại
                    (MacBook Pro, màn hình 4K).
                  </li>
                  <li>
                    Chế độ làm việc linh hoạt (Flexible hours, Hybrid
                    working).
                  </li>
                </ul>
              )}

              {(job.schedule || job.address) && (
                <div className="mt-4">
                  <h2 className="h5 fw-bold mb-3">
                    Thời gian & Địa điểm làm việc
                  </h2>

                  {job.schedule ? (
                    <div className="text-muted leading-relaxed" style={{ whiteSpace: "pre-wrap" }}>{readableText(job.schedule)}</div>
                  ) : (
                    <p className="text-muted">
                      <i className="bi bi-geo-alt-fill text-danger me-2" />
                      {job.address || job.location}
                    </p>
                  )}

                  {job.mapLink && (
                    <div className="mt-2">
                      <a
                        href={job.mapLink}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-outline-success btn-sm"
                      >
                        <i className="bi bi-map me-1" />
                        Chỉ đường qua Google Maps ↗
                      </a>
                    </div>
                  )}
                </div>
              )}

              {(job.contact || !IS_API) && <div className="mt-4">
                <HRContactCard
                  contact={job.contact || hrProfile}
                  title="Thông tin liên hệ HR phụ trách"
                />
              </div>}
            </div>
          </Card>
        </Col>

        <Col lg={4}>
          <Card
            className="matcha-card p-4 border-0 shadow-sm sticky-top"
            style={{ top: "80px" }}
            data-aos="fade-left"
          >
            <h2 className="h5 fw-bold mb-3">Sẵn sàng gia nhập?</h2>

            <p className="text-muted small">
              Xem kỹ yêu cầu và chuẩn bị hồ sơ phù hợp trước khi ứng tuyển.
            </p>

            <div className="d-grid gap-2 mb-3">
              <Button
                variant={alreadyApplied ? "outline-success" : "success"}
                size="lg"
                className="fw-bold"
                disabled={alreadyApplied || checkingApplication}
                onClick={() => applicationCheckFailed ? setRetry(value => value + 1) : setShowModal(true)}
              >
                <i
                  className={`bi ${
                    alreadyApplied ? "bi-check-circle-fill" : "bi-send-fill"
                  } me-2`}
                />
                {alreadyApplied ? "Đã nộp hồ sơ" : checkingApplication ? "Đang kiểm tra hồ sơ…" : applicationCheckFailed ? "Thử kiểm tra hồ sơ lại" : "Ứng tuyển ngay"}
              </Button>

              {alreadyApplied && (
                <small className="text-success text-center">
                  Bạn đã ứng tuyển vị trí này. Theo dõi tiến trình tại
                  mục Hồ sơ đã nộp.
                </small>
              )}

              {user?.role === "candidate" && (
                <>
                  <Button
                    variant={fav ? "outline-danger" : "outline-secondary"}
                    onClick={() => void toggleFavorite(job.id)}
                    className="fw-medium"
                    disabled={favoriteDisabled}
                    aria-busy={favoritePending}
                    aria-label={
                      favoritePending
                        ? "Đang cập nhật việc làm đã lưu"
                        : fav
                          ? "Bỏ lưu việc làm"
                          : "Lưu việc làm"
                    }
                  >
                    {favoritePending ? (
                      <span
                        className="spinner-border spinner-border-sm me-2"
                        aria-hidden="true"
                      />
                    ) : (
                      <i
                        className={`bi ${
                          fav ? "bi-heart-fill text-danger" : "bi-heart"
                        } me-2`}
                        aria-hidden="true"
                      />
                    )}
                    {favoritePending
                      ? "Đang cập nhật…"
                      : fav
                        ? "Đã lưu việc làm"
                        : "Lưu việc làm"}
                  </Button>

                  {favoritesError && (
                    <div className="small text-danger" role="alert">
                      {favoritesError}
                      <Button
                        variant="link"
                        size="sm"
                        className="ms-2 p-0"
                        onClick={retryFavorites}
                      >
                        Thử lại
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>

            <hr />

            <div className="d-flex flex-column gap-3 small">
              <div>
                <span className="text-muted d-block">
                  Công ty tuyển dụng
                </span>
                <strong className="fs-6">{job.company}</strong>
              </div>

              <div>
                <span className="text-muted d-block">
                  Địa điểm làm việc
                </span>
                <strong>{job.location}</strong>
              </div>

              <div>
                <span className="text-muted d-block">Hình thức</span>
                <strong>{job.type}</strong>
              </div>

              <div>
                <span className="text-muted d-block">Hạn nộp hồ sơ</span>
                <strong>{job.deadline || "Chưa cập nhật"}</strong>
              </div>

              <div>
                <span className="text-muted d-block">Mức thu nhập</span>
                <strong className="text-success">{job.salary}</strong>
              </div>

              <div>
                <span className="text-muted d-block">HR phụ trách</span>
                <strong>{job.contact?.name || hrProfile.name || "Chưa cung cấp"}</strong>
                <div className="text-muted">
                  {job.contact?.email || hrProfile.email}
                </div>
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      <Modal
        show={showModal}
        onHide={() => { if (!applyBusy) setShowModal(false); }}
        backdrop="static"
        centered
      >
        <Modal.Header closeButton={!applyBusy}>
          <Modal.Title className="fw-bold fs-5">
            Ứng tuyển: {job.title}
          </Modal.Title>
        </Modal.Header>

        <Modal.Body>
          <CandidateApplyForm
            job={job}
            onBusy={setApplyBusy}
            onSuccess={() => {
              if (!IS_API) setApplications(ownApplications());
              setConfirmedApplication({ jobId: id, candidateId });
              setShowModal(false);
              showToast("Đã gửi hồ sơ và CV thành công!");
            }}
          />
        </Modal.Body>
      </Modal>
    </Container>
  );
}
