import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Badge from "react-bootstrap/Badge";
import Button from "react-bootstrap/Button";
import { IS_API } from "../../services/dataMode";
import { httpClient } from "../../services/httpClient";
import { AUTH_EVENTS, formatAuthHttpError } from "../../services/authPolicy";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { mockStore } from "../../services/mockStore";
import { companyService, jobService, interviewService, applicationService } from "../../services";
import {
  COMPANY_SIZE_API_OPTIONS,
  getCompanyInitials,
  getCompanySizeLabel,
  normalizeCompanySizeForApi,
  resolveCompanyMediaUrl
} from "../../mappers/companyMapper";
import MatchaSelect from "../../components/common/MatchaSelect";
import {
  normalizePhone,
  validateCompanyName,
  validateEmail,
  validateOptionalWebsite,
  validateVietnamesePhone
} from "../../services/authValidation";
import "../../styles/employer-onboarding.css";

import OverviewView from "./views/OverviewView";
import JobsView from "./views/JobsView";
import CandidatesView from "./views/CandidatesView";
import PipelineView from "./views/PipelineView";
import RankingView from "./views/RankingView";
import { toEmployerStatisticsViewModel } from "../../mappers/statisticsMapper";
import InterviewsView from "./views/InterviewsView";
import AnalyticsView from "./views/AnalyticsView";
import CompanyView from "./views/CompanyView";
import BillingView from "./views/BillingView";
import ProfileView from "./views/ProfileView";

import JobComposerModal from "./components/JobComposerModal";
import CandidateDetailModal from "./components/CandidateDetailModal";
import InterviewModal from "./components/InterviewModal";

function exportCandidatesCSV(candidates) {
  const cell = value => {
    let text = String(value ?? "");
    if (/^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  const rows = [
    ["Mã hồ sơ", "Họ tên", "Vị trí", "Email", "Điện thoại", "Giai đoạn"],
    ...candidates.map(c => [c.id, c.name || c.candidateName, c.appliedJobTitle || c.role || c.candidateRole,
      c.email || c.candidateEmail, c.phone || c.candidatePhone, c.stage || "Mới"])
  ];
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = "matchajob-candidates.csv";
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isJobAcceptingApplications(job) {
  if (!job || job.status !== "Đang tuyển") return false;
  const match = String(job.deadline || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return true;
  const deadline = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
  deadline.setHours(23, 59, 59, 999);
  return deadline >= new Date();
}

function buildEmployerActivity(jobs = [], candidates = [], interviews = []) {
  const events = [];
  interviews.slice(0, 2).forEach((iv) => {
    events.push({
      time: iv.time || iv.date || "Lịch hẹn",
      text: `Phỏng vấn: ${iv.candidate || iv.candidateName || "Ứng viên"} (${iv.role || iv.appliedJobTitle || "Vị trí"})`,
      tone: "green"
    });
  });
  const scoredCount = candidates.filter((c) => {
    const score = c.matchScore ?? c.match;
    return score != null && score !== "" && Number.isFinite(Number(score));
  }).length;
  if (scoredCount > 0) {
    events.push({
      time: "AI Ranking",
      text: `Đã chấm điểm tương thích AI cho ${scoredCount}/${candidates.length} hồ sơ`,
      tone: "purple"
    });
  }
  const activeCount = jobs.filter(isJobAcceptingApplications).length;
  events.push({
    time: "Tổng hợp",
    text: `Đang mở ${activeCount} tin · Tiếp nhận ${candidates.length} hồ sơ ứng tuyển`,
    tone: "teal"
  });
  return events.slice(0, 4);
}

function readPendingEmployerOnboarding(userEmail) {
  try {
    const raw = sessionStorage.getItem("matchajob_pending_employer_onboarding");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed?.email &&
      userEmail &&
      String(parsed.email).toLowerCase() !== String(userEmail).toLowerCase()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function SetupField({ id, label, icon, required = false, error = "", className = "", ...inputProps }) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={`emp-setup-field ${className}`.trim()}>
      <label htmlFor={id} className="emp-setup-label">
        {label}
        {required && (
          <span className="emp-setup-required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <div className="emp-setup-input-wrap">
        {icon && (
          <span className="emp-setup-input-icon" aria-hidden="true">
            <i className={`bi ${icon}`} />
          </span>
        )}
        <input
          id={id}
          required={required}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={errorId}
          className={`emp-setup-input ${error ? "is-error" : ""}`.trim()}
          {...inputProps}
        />
      </div>
      {error && (
        <p id={errorId} className="emp-setup-field-error" role="alert">
          <i className="bi bi-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

function EmployerCompanyOnboarding({ user }) {
  const { showToast } = useToast();
  const pending = readPendingEmployerOnboarding(user?.email);
  const initialSize = normalizeCompanySizeForApi(pending?.size);

  const [name, setName] = useState(pending?.companyName || "");
  const [taxCode, setTaxCode] = useState("");
  const [industry, setIndustry] = useState("Công nghệ thông tin");
  const [size, setSize] = useState(initialSize);
  const [location, setLocation] = useState("TP. Hồ Chí Minh");
  const [address, setAddress] = useState(pending?.address || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState(pending?.phone || "");
  const [website, setWebsite] = useState(pending?.website || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const clearFieldError = (key) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");

    const errors = {};
    const nameErr = validateCompanyName(name);
    if (nameErr) {
      errors.name = nameErr;
    } else if (name.trim().length < 3) {
      errors.name = "Tên doanh nghiệp tối thiểu 3 ký tự.";
    }

    const trimmedTax = taxCode.trim();
    if (trimmedTax && !/^\d{10}(-\d{3})?$/.test(trimmedTax) && !/^\d{13}$/.test(trimmedTax)) {
      errors.taxCode = "Mã số thuế gồm 10 hoặc 13 chữ số (VD: 0101234567).";
    }

    const normalizedApiSize = normalizeCompanySizeForApi(size);
    if (!normalizedApiSize) {
      errors.size = "Vui lòng chọn quy mô nhân sự.";
    }

    const websiteErr = validateOptionalWebsite(website);
    if (websiteErr) errors.website = websiteErr;

    if (email.trim()) {
      const emailErr = validateEmail(email);
      if (emailErr) errors.email = emailErr;
    }

    if (phone.trim()) {
      const phoneErr = validateVietnamesePhone(phone);
      if (phoneErr) errors.phone = phoneErr;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setBusy(true);
    try {
      const cleanedPhone = phone.trim() ? normalizePhone(phone) : "";
      await companyService.createCompany({
        name: name.trim(),
        shortName: name.trim().split(/\s+/)[0],
        taxCode: trimmedTax,
        industry: industry.trim(),
        size: normalizedApiSize,
        location: location.trim(),
        address: address.trim(),
        email: email.trim(),
        phone: cleanedPhone,
        ...(website.trim() ? { website: website.trim() } : {})
      });
      if (pending?.fullName || cleanedPhone || pending?.phone) {
        try {
          await httpClient.patch("/v1/users/me", {
            ...(pending?.fullName ? { fullName: pending.fullName } : {}),
            ...((cleanedPhone || pending?.phone) ? { phone: cleanedPhone || pending.phone } : {})
          });
        } catch {
          // Không chặn luồng chính nếu đồng bộ tên/SĐT HR gặp lỗi phụ
        }
      }
      try {
        sessionStorage.removeItem("matchajob_pending_employer_onboarding");
      } catch {
        // Bỏ qua
      }
      showToast("Đã tạo hồ sơ doanh nghiệp thành công!");
      window.dispatchEvent(new Event(AUTH_EVENTS.AUTH_CHANGED));
    } catch (err) {
      const msg = formatAuthHttpError(err) || "Không thể tạo hồ sơ doanh nghiệp.";
      setError(msg);
      showToast(msg, "danger");
    } finally {
      setBusy(false);
    }
  };

  const previewMonogram = getCompanyInitials(name.trim() || "MatchaJob");
  const previewSizeLabel = getCompanySizeLabel(size);

  return (
    <Container className="emp-setup-page py-4 py-lg-5">
      <header className="emp-setup-page-header">
        <span className="emp-setup-eyebrow">
          <i className="bi bi-building-add" aria-hidden="true" />
          <span>Cổng Nhà tuyển dụng · Thiết lập lần đầu</span>
        </span>
        <h1 className="emp-setup-heading">Thiết lập hồ sơ Doanh nghiệp</h1>
        <p className="emp-setup-desc">
          Tài khoản nhà tuyển dụng của bạn chưa liên kết với doanh nghiệp nào. Hãy tạo hồ sơ doanh nghiệp một lần để bắt đầu đăng tin tuyển dụng và quản lý ứng viên.
        </p>
      </header>

      <Row className="g-4 align-items-start">
        <Col lg={8}>
          <div className="emp-setup-card">
            {error && (
              <div className="emp-setup-alert" role="alert">
                <i className="bi bi-exclamation-circle" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate>
              <div className="emp-setup-section">
                <div className="emp-setup-section-head">
                  <span className="emp-setup-section-icon" aria-hidden="true">
                    <i className="bi bi-building" />
                  </span>
                  <h2 className="emp-setup-section-title">Thông tin doanh nghiệp</h2>
                </div>

                <div className="emp-setup-grid">
                  <SetupField
                    id="onboarding-company-name"
                    className="emp-setup-full"
                    label="Tên doanh nghiệp"
                    icon="bi-building"
                    placeholder="VD: Công ty Cổ phần Công nghệ Matcha"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError("name");
                      if (error) setError("");
                    }}
                    error={fieldErrors.name}
                    required
                    disabled={busy}
                  />

                  <SetupField
                    id="onboarding-tax-code"
                    label="Mã số thuế"
                    icon="bi-upc-scan"
                    placeholder="10 hoặc 13 chữ số"
                    value={taxCode}
                    onChange={(e) => {
                      setTaxCode(e.target.value);
                      clearFieldError("taxCode");
                    }}
                    error={fieldErrors.taxCode}
                    disabled={busy}
                  />

                  <MatchaSelect
                    id="onboarding-company-size"
                    label="Quy mô nhân sự"
                    icon="bi-people"
                    size="sm"
                    placeholder="Chọn quy mô nhân sự"
                    options={COMPANY_SIZE_API_OPTIONS}
                    value={size}
                    onChange={(nextSize) => {
                      setSize(nextSize);
                      clearFieldError("size");
                      if (error) setError("");
                    }}
                    error={fieldErrors.size}
                    required
                    showRequiredMark
                    disabled={busy}
                  />

                  <SetupField
                    id="onboarding-industry"
                    label="Lĩnh vực hoạt động"
                    icon="bi-briefcase"
                    placeholder="VD: Công nghệ thông tin"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    disabled={busy}
                  />

                  <SetupField
                    id="onboarding-website"
                    type="url"
                    label="Website doanh nghiệp"
                    icon="bi-globe2"
                    placeholder="https://doanhnghiep.vn"
                    value={website}
                    onChange={(e) => {
                      setWebsite(e.target.value);
                      clearFieldError("website");
                    }}
                    error={fieldErrors.website}
                    disabled={busy}
                  />
                </div>
              </div>

              <div className="emp-setup-section">
                <div className="emp-setup-section-head">
                  <span className="emp-setup-section-icon" aria-hidden="true">
                    <i className="bi bi-geo-alt" />
                  </span>
                  <h2 className="emp-setup-section-title">Địa điểm &amp; Liên hệ tuyển dụng</h2>
                </div>

                <div className="emp-setup-grid">
                  <SetupField
                    id="onboarding-location"
                    label="Tỉnh / Thành phố"
                    icon="bi-geo-alt"
                    placeholder="VD: TP. Hồ Chí Minh"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    disabled={busy}
                  />

                  <SetupField
                    id="onboarding-phone"
                    type="tel"
                    label="Số điện thoại liên hệ"
                    icon="bi-telephone"
                    placeholder="028 1234 5678 hoặc 0912 345 678"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      clearFieldError("phone");
                    }}
                    error={fieldErrors.phone}
                    disabled={busy}
                  />

                  <SetupField
                    id="onboarding-address"
                    className="emp-setup-full"
                    label="Địa chỉ trụ sở"
                    icon="bi-pin-map"
                    placeholder="Số nhà, đường, phường/xã, quận/huyện..."
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    disabled={busy}
                  />

                  <SetupField
                    id="onboarding-email"
                    className="emp-setup-full"
                    type="email"
                    label="Email tuyển dụng"
                    icon="bi-envelope"
                    placeholder="tuyendung@doanhnghiep.vn"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError("email");
                    }}
                    error={fieldErrors.email}
                    disabled={busy}
                  />
                </div>
              </div>

              <div className="emp-setup-footer">
                <p className="emp-setup-footnote">
                  Bạn có thể bổ sung ảnh bìa, logo và phúc lợi chi tiết trong mục <strong>Hồ sơ công ty</strong> sau khi vào cổng.
                </p>

                <button type="submit" className="emp-setup-submit" disabled={busy}>
                  {busy ? (
                    <>
                      <span className="emp-setup-spinner" aria-hidden="true" />
                      <span>Đang tạo hồ sơ doanh nghiệp…</span>
                    </>
                  ) : (
                    <>
                      <span>Hoàn tất &amp; Vào cổng Nhà tuyển dụng</span>
                      <i className="bi bi-arrow-right" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </Col>

        <Col lg={4}>
          <aside className="emp-setup-sidebar" aria-label="Xem trước thẻ doanh nghiệp">
            <div className="emp-setup-preview-card">
              <div className="emp-setup-preview-cover">
                <span className="emp-setup-preview-label">Xem trước hiển thị</span>
              </div>
              <div className="emp-setup-preview-body">
                <span className="emp-setup-monogram" aria-hidden="true">
                  {previewMonogram}
                </span>
                <h3 className="emp-setup-preview-name">
                  {name.trim() || "Tên doanh nghiệp của bạn"}
                </h3>
                <p className="emp-setup-preview-industry">
                  {industry.trim() || "Lĩnh vực hoạt động"}
                </p>

                <ul className="emp-setup-preview-meta">
                  <li>
                    <i className="bi bi-people" aria-hidden="true" />
                    <span>{previewSizeLabel || "Chưa chọn quy mô nhân sự"}</span>
                  </li>
                  <li>
                    <i className="bi bi-geo-alt" aria-hidden="true" />
                    <span>{location.trim() || "Chưa cập nhật thành phố"}</span>
                  </li>
                  {taxCode.trim() && (
                    <li>
                      <i className="bi bi-shield-check" aria-hidden="true" />
                      <span>MST: {taxCode.trim()}</span>
                    </li>
                  )}
                  {website.trim() && (
                    <li>
                      <i className="bi bi-globe2" aria-hidden="true" />
                      <span>{website.trim()}</span>
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <div className="emp-setup-tips-card">
              <h3 className="emp-setup-tips-title">Sau khi hoàn tất, bạn có thể</h3>
              <ul className="emp-setup-tips-list">
                <li>
                  <i className="bi bi-check2-circle" aria-hidden="true" />
                  <span>Đăng tin tuyển dụng ngay và quản lý trạng thái từng vị trí</span>
                </li>
                <li>
                  <i className="bi bi-check2-circle" aria-hidden="true" />
                  <span>Chấm điểm &amp; xếp hạng độ phù hợp CV–JD bằng AI Matching</span>
                </li>
                <li>
                  <i className="bi bi-check2-circle" aria-hidden="true" />
                  <span>Theo dõi pipeline ứng viên và lên lịch phỏng vấn tập trung</span>
                </li>
              </ul>
            </div>
          </aside>
        </Col>
      </Row>
    </Container>
  );
}

export default function EmployerPortal() {
  const { user } = useAuth();
  let companyId = user?.companyId || "";
  let error = "";
  if (!IS_API) {
    try { companyId = mockStore.getHRCompanyId(); }
    catch (err) { error = err.message; }
  }
  if (IS_API && user && ["employer", "Nhà tuyển dụng"].includes(user.role) && !companyId) {
    return <EmployerCompanyOnboarding user={user} />;
  }
  if (!user || !["employer", "Nhà tuyển dụng"].includes(user.role) || !companyId || error) {
    return <Container className="py-5">
      <div className="alert alert-warning">{error || "Tài khoản HR chưa liên kết với doanh nghiệp hợp lệ."}</div>
      <Link to="/login">Đến trang đăng nhập</Link>
    </Container>;
  }
  return <EmployerWorkspace key={`${user.id || user.email}:${companyId}`} companyId={companyId} />;
}

function EmployerWorkspace({ companyId }) {
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const getTab = (hash, search = "") => {
    const cleanHash = String(hash || "").replace(/^#/, "").split("?")[0];
    const queryTab = new URLSearchParams(String(search || "")).get("tab");
    const tab = cleanHash || String(queryTab || "");
    return ["overview", "jobs", "candidates", "ranking", "pipeline", "interviews", "analytics", "company", "billing", "profile"].includes(tab) ? tab : "overview";
  };
  const getInitialTab = () => getTab(location.hash, location.search);

  const [activeTab, setActiveTab] = useState(getInitialTab);

  useEffect(() => {
    setActiveTab(getTab(location.hash, location.search));
  }, [location.hash, location.search]);

  const handleTabChange = tabKey => {
    const next = getTab(tabKey);
    setActiveTab(next);
    navigate({ pathname: location.pathname, search: location.search, hash: `#${next}` });
  };

  const [company, setCompany] = useState(
    () => IS_API ? null : mockStore.getCompanies().find(item => String(item.id) === String(companyId)) || null
  );

  const [jobs, setJobs] = useState(
    () => IS_API ? [] : mockStore.getEmployerJobs(companyId)
  );

  const [candidates, setCandidates] = useState(
    () => IS_API ? [] : mockStore.getCandidates()
  );
  const candidatesRef = useRef(candidates);
  candidatesRef.current = candidates;
  const candidatesSyncSeqRef = useRef(0);
  const matchingSyncControllerRef = useRef(null);

  useEffect(() => () => {
    matchingSyncControllerRef.current?.abort();
  }, []);

  const [interviews, setInterviews] = useState(
    () => IS_API ? [] : mockStore.getInterviews()
  );

  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const refreshStoreData = useCallback(async () => {
    setLoadError("");
    const syncSeq = ++candidatesSyncSeqRef.current;
    matchingSyncControllerRef.current?.abort();
    const results = await Promise.allSettled([
      companyService.getCompany(companyId),
      jobService.getEmployerJobs(companyId),
      applicationService.getApplications(companyId),
      interviewService.getInterviews(companyId)
    ]);
    const resolvedCompany = results[0].status === "fulfilled" && results[0].value?.name ? results[0].value : null;
    const setters = [setCompany, setJobs, setCandidates, setInterviews];
    const labels = ["doanh nghiệp", "tin tuyển dụng", "ứng viên", "lịch phỏng vấn"];
    const errors = [];
    results.forEach((result, index) => {
      if (result.status === "fulfilled" && (index === 0 ? result.value?.name : Array.isArray(result.value))) {
        if (index === 1 && resolvedCompany) {
          const enrichedJobs = result.value.map((job) => ({
            ...job,
            companyName:
              !job.companyName || job.companyName === "MatchaJob Enterprise"
                ? resolvedCompany.name
                : job.companyName,
            companyLogo:
              !job.companyLogo || job.companyLogo === "MJ"
                ? (resolvedCompany.shortName || resolvedCompany.name.slice(0, 2).toUpperCase())
                : job.companyLogo
          }));
          setJobs(enrichedJobs);
        } else if (index !== 2 || syncSeq === candidatesSyncSeqRef.current) {
          setters[index](result.value);
        }
      } else {
        if (index === 2 && syncSeq === candidatesSyncSeqRef.current) setCandidates([]);
        const reason =
          result.status === "rejected"
            ? formatAuthHttpError(result.reason)
            : "Dữ liệu không hợp lệ";
        errors.push(`Không tải được ${labels[index]}: ${reason}`);
      }
    });
    setLoadError(errors.join(". "));
    setLoading(false);
  }, [companyId]);

  useEffect(() => {
    refreshStoreData();
  }, [refreshStoreData]);

  useEffect(() => {
    const handleStoreChange = () => refreshStoreData();

    window.addEventListener(
      "matchajob:store-changed",
      handleStoreChange
    );
    window.addEventListener("storage", handleStoreChange);

    return () => {
      window.removeEventListener(
        "matchajob:store-changed",
        handleStoreChange
      );
      window.removeEventListener(
        "storage",
        handleStoreChange
      );
    };
  }, [refreshStoreData]);

  const [showComposer, setShowComposer] = useState(false);
  const [composerMode, setComposerMode] = useState("create");
  const [composerJobToEdit, setComposerJobToEdit] = useState(null);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [showCandidateModal, setShowCandidateModal] = useState(false);
  const [showInterviewModal, setShowInterviewModal] = useState(false);
  const [interviewCandidate, setInterviewCandidate] = useState(null);
  const [rankingRefreshKey, setRankingRefreshKey] = useState(0);

  const handleOpenCreateJob = () => {
    setComposerMode("create");
    setComposerJobToEdit(null);
    setShowComposer(true);
  };

  const handleOpenEditJob = async (job) => {
    if (!job?.id) return;
    let jobDetail = job;
    if (IS_API) {
      try {
        const fetched = await jobService.getJobById(job.id);
        jobDetail = {
          ...job,
          ...fetched,
          companyName:
            !fetched.companyName || fetched.companyName === "MatchaJob Enterprise"
              ? (company?.name || job.companyName || fetched.companyName)
              : fetched.companyName,
          companyLogo:
            !fetched.companyLogo || fetched.companyLogo === "MJ"
              ? (company?.shortName || job.companyLogo || fetched.companyLogo)
              : fetched.companyLogo
        };
      } catch (err) {
        showToast(
          formatAuthHttpError(err) || "Không thể tải chi tiết tin tuyển dụng để chỉnh sửa.",
          "danger"
        );
        return;
      }
    }
    setComposerMode("edit");
    setComposerJobToEdit(jobDetail);
    setShowComposer(true);
  };

  const handleOpenCandidate = candidate => {
    setSelectedCandidate(candidate);
    setShowCandidateModal(true);
  };

  const handleInviteCandidate = candidate => {
    const current = candidate || mockStore.getCandidateById(candidate?.id);
    if (!current || current.withdrawnAt || /đã rút|từ chối|không phù hợp/i.test(current.stage || "")) {
      showToast("Hồ sơ không còn ở trạng thái cho phép mời phỏng vấn.", "danger");
      return;
    }
    setInterviewCandidate(current);
    setShowInterviewModal(true);
  };

  const handleCandidateStageChange = async (candidateId, nextStage) => {
    try {
      await applicationService.updateApplicationStage(candidateId, nextStage);
      await refreshStoreData();
      setSelectedCandidate(current => current && String(current.id) === String(candidateId)
        ? { ...current, stage: nextStage } : current);
      showToast(`Đã chuyển ứng viên sang giai đoạn: ${nextStage}`);
    } catch (err) {
      console.warn("Lỗi khi chuyển giai đoạn ứng viên:", err?.message);
      throw err;
    }
  };

  const handleCandidateReject = async (candidateId, reason) => {
    try {
      await applicationService.updateApplicationStage(candidateId, "Từ chối", reason);
      await refreshStoreData();
      setSelectedCandidate(current => current && String(current.id) === String(candidateId)
        ? { ...current, stage: "Từ chối", rejectReason: reason } : current);
      showToast("Đã lưu lý do từ chối ứng viên.");
    } catch (err) {
      showToast(formatAuthHttpError(err) || "Không thể từ chối hồ sơ.", "danger");
      throw err;
    }
  };

  const handleJobCreated = () => {
    refreshStoreData();
    handleTabChange("jobs");
  };

  const handleJobUpdated = () => {
    refreshStoreData();
  };

  const handleInterviewCreated = () => {
    refreshStoreData();
    handleTabChange("interviews");
  };

  const stats = toEmployerStatisticsViewModel(jobs, candidates, interviews);
  const recentActivity = buildEmployerActivity(jobs, candidates, interviews);

  const activeJobsCount = jobs.filter(isJobAcceptingApplications).length;

  if (!company) return <Container className="py-5">
    <div className={loading ? "text-muted" : "alert alert-warning"} role={loading ? "status" : "alert"}>
      {loading ? "Đang tải doanh nghiệp…" : loadError || "Không tìm thấy doanh nghiệp của tài khoản."}
    </div>
    {!loading && <Button variant="outline-success" onClick={refreshStoreData}>Thử lại</Button>}
  </Container>;

  return (
    <Container fluid className="employer-portal py-4 px-lg-5">
      {loadError && <div className="alert alert-warning" role="alert">{loadError} <Button size="sm" variant="outline-dark" onClick={refreshStoreData}>Thử lại</Button></div>}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 pb-3 border-bottom gap-3">
        <div className="d-flex align-items-center gap-3">
          <div
            className="rounded-3 d-flex align-items-center justify-content-center fw-bold shadow-sm overflow-hidden flex-shrink-0 border"
            style={{
              width: "48px",
              height: "48px",
              backgroundColor: "var(--primary)",
              color: "var(--on-primary)",
              fontSize: "15px"
            }}
          >
            {resolveCompanyMediaUrl(company.logoUrl || company.logo) ? (
              <img
                src={resolveCompanyMediaUrl(company.logoUrl || company.logo)}
                alt={company.name || "Logo doanh nghiệp"}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              getCompanyInitials(company.shortName || company.name)
            )}
          </div>
          <div>
            <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
              <h2 className="fw-bold mb-0 fs-3">{company.name}</h2>

              {company.verified && (
                <Badge
                  bg="success"
                  className="bg-opacity-10 text-success border"
                >
                  <i className="bi bi-patch-check-fill me-1" />
                  Doanh nghiệp đã xác minh
                </Badge>
              )}
            </div>

            <p className="text-muted small mb-0">
              Trung tâm quản lý tuyển dụng & nhân tài thông minh
            </p>
          </div>
        </div>

        <div className="d-flex gap-2 flex-wrap">
          <Button
            variant="outline-success"
            size="sm"
            onClick={() => {
              try { exportCandidatesCSV(candidates); showToast("Đã tạo tệp CSV ứng viên."); }
              catch (err) { showToast(err.message || "Không thể tạo tệp CSV.", "danger"); }
            }}
          >
            <i className="bi bi-download me-1" />
            Xuất danh sách ứng viên
          </Button>

          <Button
            variant="success"
            size="sm"
            className="fw-bold"
            onClick={handleOpenCreateJob}
          >
            <i className="bi bi-plus-lg me-1" />
            Tạo tin tuyển dụng
          </Button>
        </div>
      </div>

      {activeTab === "overview" && (
        <OverviewView
          employerData={{
            company,
            metrics: stats.summaryCards,
            interviews,
            candidates,
            activity: recentActivity,
            weeklyPerformance: stats.weeklyPerformance,
            isLoading: loading,
            error: loadError,
            onRetry: refreshStoreData
          }}
          onOpenComposer={handleOpenCreateJob}
          onOpenCandidate={handleOpenCandidate}
          onNavigateTab={handleTabChange}
        />
      )}

      {activeTab === "jobs" && (
        <JobsView
          jobs={jobs}
          setJobs={setJobs}
          onOpenComposer={handleOpenCreateJob}
          onEditJob={handleOpenEditJob}
          onNavigateCandidates={() =>
            handleTabChange("pipeline")
          }
        />
      )}

      {activeTab === "candidates" && (
        <CandidatesView
          candidates={candidates}
          onOpenCandidate={handleOpenCandidate}
          onInviteCandidate={handleInviteCandidate}
        />
      )}

      {activeTab === "ranking" && (
        <RankingView
          jobs={jobs}
          candidates={candidates}
          refreshTrigger={rankingRefreshKey}
          onOpenCandidate={handleOpenCandidate}
          onInviteCandidate={handleInviteCandidate}
        />
      )}

      {activeTab === "pipeline" && (
        <PipelineView
          candidates={candidates}
          interviews={interviews}
          setCandidates={setCandidates}
          onStageChange={handleCandidateStageChange}
          onOpenCandidate={handleOpenCandidate}
          onInviteCandidate={handleInviteCandidate}
          onRefreshData={refreshStoreData}
        />
      )}

      {activeTab === "interviews" && (
        <InterviewsView
          interviews={interviews}
          setInterviews={setInterviews}
          onOpenInterviewModal={() => {
            setInterviewCandidate(null);
            setShowInterviewModal(true);
          }}
        />
      )}

      {activeTab === "analytics" && (
        <AnalyticsView
          employerData={{
            company,
            jobs,
            candidates,
            interviews,
            weeklyPerformance: stats.weeklyPerformance,
            funnel: stats.recruitmentFunnel,
            sources: stats.sources
          }}
          isLoading={loading}
          error={loadError}
          onRetry={refreshStoreData}
        />
      )}

      {activeTab === "company" && (
        <CompanyView
          companyData={company}
          onCompanyUpdated={updated => { if (updated?.name) setCompany(updated); refreshStoreData(); }}
        />
      )}

      {activeTab === "billing" && (
        <BillingView
          company={company}
          activeJobsCount={activeJobsCount}
          companyId={company?.id || companyId}
          monthlyApplicationsCount={candidates.length}
        />
      )}

      {activeTab === "profile" && <ProfileView company={company} />}

      <JobComposerModal
        show={showComposer}
        onHide={() => {
          setShowComposer(false);
          setComposerJobToEdit(null);
        }}
        companyId={company?.id || companyId}
        company={company}
        mode={composerMode}
        jobToEdit={composerJobToEdit}
        onJobCreated={handleJobCreated}
        onJobUpdated={handleJobUpdated}
        onNavigateProfile={() => {
          setShowComposer(false);
          setComposerJobToEdit(null);
          handleTabChange("profile");
        }}
      />

      <CandidateDetailModal
        onMatchingCompleted={result => {
          const existing =
            candidatesRef.current.find(item => String(item.applicationId || item.id) === result.applicationId) ||
            (selectedCandidate && String(selectedCandidate.applicationId || selectedCandidate.id) === result.applicationId
              ? selectedCandidate
              : null);
          const sameResult = Boolean(
            existing &&
            (existing.matchScore ?? existing.match ?? null) === (result.overallScore ?? null) &&
            (existing.skillsScore ?? null) === (result.skillsScore ?? null) &&
            (existing.experienceScore ?? null) === (result.experienceScore ?? null) &&
            (existing.matchRationale ?? "") === (result.explanation ?? "") &&
            (!result.cvVersionId || !existing.cvVersionId || existing.cvVersionId === result.cvVersionId) &&
            (!existing.evaluatedAt || existing.evaluatedAt === result.evaluatedAt)
          );
          if (sameResult) return;

          const patch = item => String(item.applicationId || item.id) === result.applicationId
            ? {
                ...item,
                cvVersionId: result.cvVersionId || item.cvVersionId,
                match: result.overallScore,
                matchScore: result.overallScore,
                skillsScore: result.skillsScore,
                experienceScore: result.experienceScore,
                matchRationale: result.explanation,
                evaluatedAt: result.evaluatedAt || item.evaluatedAt
              }
            : item;
          setCandidates(items => items.map(patch));
          setSelectedCandidate(item => item ? patch(item) : item);
          setRankingRefreshKey(k => k + 1);
          if (IS_API) {
            matchingSyncControllerRef.current?.abort();
            const controller = new AbortController();
            matchingSyncControllerRef.current = controller;
            const syncSeq = ++candidatesSyncSeqRef.current;
            void applicationService.getApplications(companyId, {}, { signal: controller.signal })
              .then(items => {
                if (!controller.signal.aborted && syncSeq === candidatesSyncSeqRef.current && Array.isArray(items)) {
                  setCandidates(items);
                }
              })
              .catch(() => {});
          }
        }}
        candidate={selectedCandidate}
        show={showCandidateModal}
        onHide={() => setShowCandidateModal(false)}
        onInviteInterview={candidate => {
          setShowCandidateModal(false);
          handleInviteCandidate(candidate);
        }}
        onStageChange={handleCandidateStageChange}
        onRejectCandidate={handleCandidateReject}
      />

      <InterviewModal
        show={showInterviewModal}
        onHide={() => setShowInterviewModal(false)}
        candidates={candidates}
        defaultCandidate={interviewCandidate}
        onScheduleCreated={handleInterviewCreated}
      />
    </Container>
  );
}