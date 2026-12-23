import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Col, Row } from "react-bootstrap";
import { apiApplicationService } from "../../services/api/apiApplicationService";
import { IS_API } from "../../services/dataMode";
import { getMatchingProvenance } from "../../utils/matchingProvenance";
const POLL_INTERVAL_MS = 3000;
const MAX_POLLS = 40;
const statuses = {
  NOT_STARTED: { label: "Chưa chạy đối sánh", tone: "secondary", description: "Hồ sơ này chưa có kết quả đối sánh." },
  PENDING: { label: "Đang chờ xử lý", tone: "warning", description: "Hồ sơ đang chờ lượt xử lý." },
  PROCESSING: { label: "Đang xử lý", tone: "info", description: "Hệ thống đang đối chiếu CV đã nộp với tin tuyển dụng." },
  COMPLETED: { label: "Hoàn tất", tone: "success" },
  FAILED: { label: "Xử lý thất bại", tone: "danger", description: "Quá trình đối sánh đã thất bại." }
};
const criterionLabels = { skills: "Kỹ năng", experience: "Kinh nghiệm" };
const scoreText = value => value === null ? "—" : `${value}/100`;
const accessErrors = {
  401: "Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Hãy đăng nhập lại.",
  403: "Bạn không có quyền xem kết quả đối sánh của hồ sơ này.",
  404: "Không tìm thấy hồ sơ ứng tuyển."
};
const isInProgress = status => status === "PENDING" || status === "PROCESSING";

export default function MatchingResultPanel({ applicationId, active = true, onCompleted, onResultLoaded }) {
  const [state, setState] = useState({ id: null, result: null, error: null, loading: false, refreshRequired: false });
  const [now, setNow] = useState(() => Date.now());
  const request = useRef({ sequence: 0, busy: false, controller: null });
  const completed = useRef(onCompleted);
  const loaded = useRef(onResultLoaded);
  useEffect(() => { completed.current = onCompleted; }, [onCompleted]);
  useEffect(() => { loaded.current = onResultLoaded; }, [onResultLoaded]);
  const polls = useRef(0);
  const lastCompleted = useRef("");
  const load = useCallback(async (mode = "get", background = false) => {
    if (!active || !applicationId || !IS_API || request.current.busy) return;
    const effectiveMode = mode === true ? "trigger" : mode === false ? "get" : mode;
    const isMutation = effectiveMode === "trigger" || effectiveMode === "reanalyze";
    const sequence = ++request.current.sequence;
    const controller = new AbortController();
    request.current.controller = controller;
    request.current.busy = true;
    if (!background) setState(previous => ({ ...previous, id: applicationId, loading: true, error: null }));
    try {
      const result = effectiveMode === "reanalyze"
        ? await apiApplicationService.reanalyzeMatching(applicationId, { signal: controller.signal })
        : effectiveMode === "trigger"
          ? await apiApplicationService.triggerMatchingEvaluation(applicationId, { signal: controller.signal })
          : await apiApplicationService.getMatchingResult(applicationId, { signal: controller.signal });
      if (sequence !== request.current.sequence || controller.signal.aborted) return;
      if (isMutation) polls.current = 0;
      setState({ id: applicationId, result, error: null, loading: false, refreshRequired: false, pollingStopped: polls.current >= MAX_POLLS });
      loaded.current?.(result);
      const key = `${applicationId}:${result.evaluatedAt}`;
      if (result.status === "COMPLETED" && lastCompleted.current !== key) {
        lastCompleted.current = key;
        completed.current?.(result);
      }
    } catch (error) {
      if (sequence !== request.current.sequence || controller.signal.aborted) return;
      const accessDenied = Object.hasOwn(accessErrors, error.status);
      // After an uncertain POST, read the persisted status before allowing another POST.
      setState(previous => ({
        ...previous,
        id: applicationId,
        result: accessDenied ? null : previous.result,
        error,
        loading: false,
        refreshRequired: !accessDenied && (isMutation || previous.refreshRequired)
      }));
    } finally {
      if (sequence === request.current.sequence) request.current.busy = false;
    }
  }, [applicationId, active]);
  useEffect(() => {
    request.current.controller?.abort();
    request.current.sequence += 1;
    request.current.busy = false;
    polls.current = 0;
    lastCompleted.current = "";
    setState({ id: applicationId, result: null, error: null, loading: false, refreshRequired: false });
    if (active && applicationId && IS_API) void load();
    return () => {
      request.current.controller?.abort();
      request.current.sequence += 1;
      request.current.busy = false;
    };
  }, [applicationId, active, load]);
  const current = state.id === applicationId ? state : { result: null, error: null, loading: true };
  const result = current.result;
  useEffect(() => {
    if (!active || !isInProgress(result?.status) || current.loading || current.error || polls.current >= MAX_POLLS) return;
    const timer = setTimeout(() => {
      if (request.current.busy) return;
      polls.current += 1;
      void load(false, true);
    }, POLL_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [active, result, current.loading, current.error, load]);
  const retryAt = result?.retryAfter ? Date.parse(result.retryAfter) : 0;
  useEffect(() => {
    setNow(Date.now());
    if (!active || !retryAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, retryAt]);
  if (!active) return null;
  if (!IS_API) return <Alert variant="secondary">Matching API chỉ hoạt động trong chế độ API. Đặt VITE_DATA_SOURCE=api và khởi động lại Frontend.</Alert>;
  if (!applicationId) return <Alert variant="danger">Không xác định được Application ID từ Backend.</Alert>;
  const wait = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const canRun = result?.retryable && ["PENDING", "NOT_STARTED"].includes(result.status) && !current.refreshRequired && !current.error;
  const status = statuses[result?.status];
  const accessError = accessErrors[current.error?.status];
  const provenance = result?.status === "COMPLETED" && !current.error ? getMatchingProvenance(result.breakdown || {}) : null;
  const breakdown = result?.breakdown || {};
  const isValidMetric = value => typeof value === "number" && Number.isFinite(value);
  const isRealSemantic = provenance?.embeddingState === "EXTERNAL";
  const semanticScoreLabel = isRealSemantic
    ? "Điểm semantic"
    : provenance?.isFallback
      ? "Điểm vector giả lập"
      : "Điểm vector (chưa rõ nguồn)";
  const semanticSimilarityLabel = isRealSemantic
    ? "Độ tương đồng ngữ nghĩa"
    : provenance?.isFallback
      ? "Độ tương đồng vector giả lập"
      : "Độ tương đồng vector (chưa rõ nguồn)";
  const breakdownMetrics = [
    isValidMetric(breakdown.rule_score) ? ["Điểm rule-based", `${breakdown.rule_score}%`] : null,
    isValidMetric(breakdown.semantic_score) ? [semanticScoreLabel, `${breakdown.semantic_score}%`] : null,
    isValidMetric(breakdown.semantic_similarity) ? [semanticSimilarityLabel, `${breakdown.semantic_similarity}%`] : null,
    isValidMetric(breakdown.required_experience_years) ? ["Kinh nghiệm yêu cầu", `${breakdown.required_experience_years} năm`] : null,
    isValidMetric(breakdown.candidate_experience_years)
      ? ["Kinh nghiệm trong CV", `${breakdown.candidate_experience_years} năm`]
      : (isValidMetric(breakdown.required_experience_years) && breakdown.required_experience_years > 0 && result.experienceScore === null
        ? ["Kinh nghiệm trong CV", "Chưa rõ"]
        : null),
    isValidMetric(breakdown.credited_experience_years) && breakdown.experience_gated
      ? ["Kinh nghiệm được tính", `${breakdown.credited_experience_years} năm`]
      : null,
    isValidMetric(breakdown.shortlist_threshold) ? ["Ngưỡng shortlist", `${breakdown.shortlist_threshold}/100`] : null,
    isValidMetric(breakdown.review_threshold) ? ["Ngưỡng review", `${breakdown.review_threshold}/100`] : null
  ].filter(Boolean);
  const criteria = result?.status === "COMPLETED" ? {
    ...(result.skillsScore !== null ? { skills: result.skillsScore } : {}),
    ...(result.experienceScore !== null ? { experience: result.experienceScore } : {}),
    ...result.criteriaScores
  } : {};
  return (
    <section className="border rounded p-3 mb-4" aria-label="Kết quả đối sánh CV–JD">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h6 className="fw-bold mb-0">Mức độ phù hợp CV với tin tuyển dụng</h6>
        <span aria-live="polite">
          <Badge bg={current.error ? "danger" : status?.tone || "secondary"} text={!current.error && ["warning", "info"].includes(status?.tone) ? "dark" : undefined}>
            {current.error ? "Không tải được kết quả" : status?.label || "Đang tải kết quả"}
          </Badge>
        </span>
      </div>

      {current.error && (
        <Alert variant="danger">
          {accessError || current.error.message}
          {current.error.code && <div className="small mt-1">Mã lỗi {current.error.code}</div>}
          {current.refreshRequired && <div>Hãy tải lại trạng thái trước khi chạy đối sánh tiếp.</div>}
        </Alert>
      )}
      {current.loading && <p role="status" className="small text-muted mb-2">Đang liên hệ máy chủ…</p>}

      {result?.status === "COMPLETED" && !current.error && (
        <>
          {(provenance?.sourceLabel || provenance?.scoringLabel || provenance?.provider || provenance?.algorithmVersion) && (
            <div className="d-flex flex-wrap align-items-center gap-2 mb-3" data-testid="matching-provenance">
              {provenance.sourceLabel && (
                <Badge bg={provenance.badgeVariant} text={provenance.badgeVariant === "secondary" ? undefined : "dark"} className="text-wrap text-break text-start">
                  {provenance.sourceLabel}
                </Badge>
              )}
              {provenance.scoringLabel && <Badge bg={provenance.scoringBadgeVariant} text="dark" className="text-wrap text-break text-start">{provenance.scoringLabel}</Badge>}
              {provenance.provider && <Badge bg="secondary" className="text-wrap text-break text-start">Provider: {provenance.provider}</Badge>}
              {provenance.algorithmVersion && <Badge bg="light" text="dark" className="border text-wrap text-break text-start">{provenance.algorithmVersion}</Badge>}
            </div>
          )}
          <div className="p-3 mb-3 rounded bg-surface-2">
            <small>Điểm tổng</small>
            <strong className="d-block fs-3">{scoreText(result.overallScore)}</strong>
          </div>
          <strong className="small">Điểm theo tiêu chí</strong>
          {!Object.keys(criteria).length && <p className="small text-muted mt-2">Máy chủ chưa cung cấp điểm thành phần.</p>}
          <Row className="g-2 mb-3">
            {Object.entries(criteria).map(([criterion, value]) => {
              const label = criterionLabels[criterion] || criterion;
              return (
                <Col sm={6} key={criterion}>
                  <div className="small d-flex flex-wrap justify-content-between gap-1">{label} <span>{scoreText(value)}</span></div>
                  <div className="progress mt-1" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} style={{ height: 7 }}>
                    <div className="progress-bar bg-success" style={{ width: `${value}%` }} />
                  </div>
                </Col>
              );
            })}
          </Row>
          <Row className="g-3 mb-3">
            {[
              ["Kỹ năng đạt", result.matchedSkills, "success"],
              ["Kỹ năng còn thiếu", result.missingSkills, "warning"]
            ].map(([label, skills, color]) => (
              <Col sm={6} key={label}>
                <strong className="small d-block mb-2">{label} ({skills.length})</strong>
                <div className="d-flex flex-wrap gap-1">
                  {skills.length ? skills.map((skill, index) => (
                    <Badge key={`${index}:${skill}`} bg={color} text={color === "warning" ? "dark" : undefined} className="text-wrap text-break text-start">{skill}</Badge>
                  )) : <span className="small text-muted">Không có mục được báo cáo.</span>}
                </div>
              </Col>
            ))}
          </Row>
          <strong className="small">Giải thích kết quả</strong>
          <p className="small text-break" style={{ whiteSpace: "pre-wrap" }}>{result.explanation || "Máy chủ chưa cung cấp giải thích."}</p>
          {breakdownMetrics.length > 0 && (
            <Row className="g-2 mb-3" data-testid="matching-breakdown-summary">
              {breakdownMetrics.map(([label, val]) => (
                <Col xs={6} sm={4} key={label}>
                  <div className="p-2 rounded border bg-surface-2 small">
                    <div className="text-muted" style={{ fontSize: "11px" }}>{label}</div>
                    <strong className="text-break">{val}</strong>
                  </div>
                </Col>
              ))}
            </Row>
          )}
          <details className="mb-2">
            <summary className="small">Xem dữ liệu chi tiết từ API</summary>
            <pre className="small mt-2" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(result.breakdown, null, 2)}</pre>
          </details>
          <small className="text-muted">Đánh giá lúc {new Date(result.evaluatedAt).toLocaleString("vi-VN")}</small>
        </>
      )}

      {result && result.status !== "COMPLETED" && !current.error && (
        <>
          <p className="small mb-1">
            {result.status === "FAILED"
              ? (result.attemptCount != null && result.maxAttempts != null && result.attemptCount >= result.maxAttempts
                ? "Quá trình đối sánh đã thất bại sau khi hết số lần thử cho hồ sơ này."
                : (result.message ? `Quá trình đối sánh tạm thời thất bại. Chi tiết: ${result.message}` : status.description))
              : status.description}
          </p>
          <p className="small text-muted">Điểm tổng: —</p>
          {isInProgress(result.status) && (
            <p className="small text-muted">
              {current.pollingStopped
                ? "Đã dừng tự cập nhật. Bạn có thể tải lại trạng thái."
                : "Trạng thái tự cập nhật sau mỗi 3 giây."}
            </p>
          )}
          {result.attemptCount != null && result.maxAttempts != null && (
            <p className="small text-muted mb-2">Số lần thử {result.attemptCount}/{result.maxAttempts}</p>
          )}
        </>
      )}

      {!accessError && (
        <div className="d-flex flex-wrap gap-2 mt-3">
          {canRun && (
            <Button size="sm" disabled={current.loading || wait > 0} onClick={() => load("trigger")}>
              {wait > 0 ? `Thử lại sau ${wait}s` : "Chạy đối sánh"}
            </Button>
          )}
          {result?.status === "FAILED" && !current.error && (
            <Button size="sm" variant="primary" disabled={current.loading} onClick={() => { polls.current = 0; void load("reanalyze"); }}>
              Phân tích lại
            </Button>
          )}
          <Button size="sm" variant="outline-secondary" disabled={current.loading} onClick={() => { polls.current = 0; void load(); }}>
            Tải lại trạng thái
          </Button>
        </div>
      )}
    </section>
  );
}
