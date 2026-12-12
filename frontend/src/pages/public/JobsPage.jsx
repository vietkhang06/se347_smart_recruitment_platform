import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Container, Row, Col, Card, Button } from "react-bootstrap";
import { jobService } from "../../services/jobService";
import { IS_API } from "../../services/dataMode";
import JobCard from "../../components/jobs/JobCard";
import MatchaSelect from "../../components/common/MatchaSelect";
import "../../styles/jobs-filter.css";

const WORK_TYPE_LABELS = {
  full_time: "Toàn thời gian",
  part_time: "Bán thời gian",
  contract: "Hợp đồng",
  hybrid: "Kết hợp",
  remote: "Từ xa"
};

const LEVEL_LABELS = {
  intern: "Intern",
  fresher: "Fresher",
  junior: "Junior",
  middle: "Middle",
  senior: "Senior",
  lead: "Lead",
  director: "Director"
};

export default function JobsPage() {
  const [params, setParams] = useSearchParams();
  const [result, setResult] = useState(null);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [retry, setRetry] = useState(0);

  const query = params.toString();
  const rawPage = Number(params.get("page"));
  const page = Number.isSafeInteger(rawPage) && rawPage >= 0 ? rawPage : 0;

  const update = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next);
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const values = Object.fromEntries(new URLSearchParams(query));
    jobService
      .search({ ...values, keyword: values.q || "", page, size: 8 }, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setResult(null);
          setError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, page, retry]);

  useEffect(() => {
    const controller = new AbortController();
    setCategoryError("");
    jobService
      .categories({ signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setCategories(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setCategoryError(err.message);
      });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (IS_API) return undefined;
    const refresh = () => setRetry((value) => value + 1);
    window.addEventListener("matchajob:store-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("matchajob:store-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const mockJobs = IS_API ? [] : jobService.getJobsSnapshot();
  const workTypes = IS_API
    ? ["full_time", "part_time", "hybrid", "remote", "contract"]
    : [...new Set(mockJobs.map((j) => j.workType || j.type).filter(Boolean))];
  const levels = IS_API
    ? ["intern", "fresher", "junior", "middle", "senior", "lead", "director"]
    : [...new Set(mockJobs.map((j) => j.level || j.exp).filter(Boolean))];
  const locations = [...new Set(mockJobs.map((job) => job.location).filter(Boolean))].sort();
  const experiences = [...new Set(mockJobs.map((job) => job.experience || job.exp).filter(Boolean))].sort();

  const activeFilterKeys = ["q", "location", "workType", "categoryId", "level", "experience"];
  const activeFilterCount = activeFilterKeys.filter((k) => Boolean(params.get(k))).length;
  const hasAnyResettableParam = activeFilterCount > 0 || Boolean(params.get("page")) || Boolean(params.get("sortBy"));

  const buildFilterOptions = (key, items) => {
    const current = params.get(key) || "";
    const mapped = items.map((item) => ({
      value: String(item.id),
      label: String(item.name)
    }));
    const hasCurrent = !current || mapped.some((opt) => opt.value === current);
    return [
      { value: "", label: "Tất cả" },
      ...(!hasCurrent ? [{ value: current, label: current }] : []),
      ...mapped
    ];
  };

  const renderFilterSelect = (label, key, icon, items) => (
    <MatchaSelect
      id={`search-${key}`}
      label={label}
      icon={icon}
      size="sm"
      highlightActive
      value={params.get(key) || ""}
      options={buildFilterOptions(key, items)}
      onChange={(nextValue) => update(key, nextValue)}
    />
  );

  const sortOptions = [
    { value: "postedAt_desc", label: "Mới nhất" },
    { value: "salary_desc", label: "Mức lương cao nhất" },
    { value: "title_asc", label: "Tên A–Z" },
    ...(!IS_API ? [{ value: "match_desc", label: "Độ phù hợp cao nhất" }] : [])
  ];

  const keywordValue = params.get("q") || "";
  const locationValue = params.get("location") || "";

  return (
    <Container className="py-5">
      <h1 className="fw-bold mb-1">Khám phá cơ hội việc làm</h1>
      <p className="text-muted mb-4">Tìm công việc phù hợp với bạn</p>

      <Row className="g-4">
        <Col lg={3} md={4}>
          <aside className="jobs-filter-card" aria-label="Bộ lọc tìm kiếm việc làm">
            <div className="jobs-filter-header">
              <div className="jobs-filter-title-wrap">
                <span className="jobs-filter-title-icon" aria-hidden="true">
                  <i className="bi bi-sliders2" />
                </span>
                <h2 className="jobs-filter-title">Bộ lọc tìm kiếm</h2>
                {activeFilterCount > 0 && (
                  <span
                    className="jobs-filter-count"
                    aria-label={`${activeFilterCount} bộ lọc đang áp dụng`}
                  >
                    {activeFilterCount}
                  </span>
                )}
              </div>

              <button
                type="button"
                className={`jobs-filter-reset-btn ${hasAnyResettableParam ? "is-active" : ""}`.trim()}
                onClick={() => setParams({})}
              >
                <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
                <span>Đặt lại</span>
              </button>
            </div>

            <div className="jobs-filter-field">
              <label htmlFor="search-keyword" className="jobs-filter-label">
                Từ khóa
              </label>
              <div className="jobs-filter-input-wrap">
                <span className="jobs-filter-input-icon" aria-hidden="true">
                  <i className="bi bi-search" />
                </span>
                <input
                  id="search-keyword"
                  type="text"
                  className="jobs-filter-input"
                  value={keywordValue}
                  onChange={(e) => update("q", e.target.value)}
                  placeholder={IS_API ? "Vị trí, địa điểm…" : "Vị trí, kỹ năng…"}
                />
                {keywordValue && (
                  <button
                    type="button"
                    className="jobs-filter-clear-btn"
                    aria-label="Xóa từ khóa"
                    onClick={() => update("q", "")}
                  >
                    <i className="bi bi-x" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {IS_API ? (
              <div className="jobs-filter-field">
                <label htmlFor="search-location" className="jobs-filter-label">
                  Địa điểm
                </label>
                <div className="jobs-filter-input-wrap">
                  <span className="jobs-filter-input-icon" aria-hidden="true">
                    <i className="bi bi-geo-alt" />
                  </span>
                  <input
                    id="search-location"
                    type="text"
                    className="jobs-filter-input"
                    value={locationValue}
                    onChange={(e) => update("location", e.target.value)}
                    placeholder="Thành phố…"
                  />
                  {locationValue && (
                    <button
                      type="button"
                      className="jobs-filter-clear-btn"
                      aria-label="Xóa địa điểm"
                      onClick={() => update("location", "")}
                    >
                      <i className="bi bi-x" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              renderFilterSelect(
                "Địa điểm",
                "location",
                "bi-geo-alt",
                locations.map((id) => ({ id, name: id }))
              )
            )}

            {renderFilterSelect(
              "Hình thức làm việc",
              "workType",
              "bi-briefcase",
              workTypes.map((id) => ({ id, name: WORK_TYPE_LABELS[id] || id }))
            )}

            {renderFilterSelect("Ngành nghề", "categoryId", "bi-grid", categories)}

            {categoryError && (
              <div className="jobs-filter-category-err" role="alert">
                <span>Không tải được ngành nghề.</span>
                <button
                  type="button"
                  className="jobs-filter-retry-btn"
                  onClick={() => setRetry((v) => v + 1)}
                >
                  Thử lại
                </button>
              </div>
            )}

            {renderFilterSelect(
              "Cấp bậc",
              "level",
              "bi-award",
              levels.map((id) => ({ id, name: LEVEL_LABELS[id] || id }))
            )}

            {!IS_API &&
              renderFilterSelect(
                "Kinh nghiệm",
                "experience",
                "bi-clock-history",
                experiences.map((id) => ({ id, name: id }))
              )}
          </aside>
        </Col>

        <Col lg={9} md={8}>
          <div className="jobs-results-toolbar">
            <span className="jobs-results-count">
              {!loading && !error && `${result?.totalElements || 0} việc làm phù hợp`}
            </span>

            <MatchaSelect
              id="jobs-sort-by"
              ariaLabel="Sắp xếp"
              icon="bi-arrow-down-up"
              size="sm"
              inline
              className="jobs-sort-control"
              value={params.get("sortBy") || "postedAt_desc"}
              options={sortOptions}
              onChange={(nextValue) => update("sortBy", nextValue)}
            />
          </div>

          {loading ? (
            <div className="py-5 text-center" role="status">
              Đang tải việc làm…
            </div>
          ) : error ? (
            <div className="alert alert-danger" role="alert">
              {error}{" "}
              <Button variant="outline-danger" onClick={() => setRetry((v) => v + 1)}>
                Thử lại
              </Button>
            </div>
          ) : !result?.content.length ? (
            <Card className="matcha-card p-5 text-center">
              <h2 className="h5">Không tìm thấy việc làm phù hợp</h2>
              <p>Thử thay đổi bộ lọc hoặc quay về trang đầu.</p>
              <Button
                variant="outline-success"
                onClick={() => (page ? update("page", "") : setParams({}))}
              >
                {page ? "Về trang đầu" : "Xóa bộ lọc"}
              </Button>
            </Card>
          ) : (
            <Row className="g-3">
              {result.content.map((job) => (
                <Col lg={6} key={job.id}>
                  <JobCard job={job} />
                </Col>
              ))}
            </Row>
          )}

          {!loading && !error && (result?.totalPages > 1 || page > 0) && (
            <nav
              className="d-flex align-items-center justify-content-between gap-2 mt-4"
              aria-label="Phân trang việc làm"
            >
              <Button
                variant="outline-success"
                disabled={page === 0}
                onClick={() => update("page", String(page - 1))}
              >
                Trước
              </Button>
              <span>
                Trang {page + 1} / {Math.max(1, result?.totalPages || 0)}
              </span>
              <Button
                variant="outline-success"
                disabled={page + 1 >= (result?.totalPages || 0)}
                onClick={() => update("page", String(page + 1))}
              >
                Sau
              </Button>
            </nav>
          )}
        </Col>
      </Row>
    </Container>
  );
}
