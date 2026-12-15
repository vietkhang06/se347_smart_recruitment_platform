import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Card from "react-bootstrap/Card";
import Button from "react-bootstrap/Button";
import { IS_API } from "../../services/dataMode";
import { useFavorites } from "../../context/FavoritesContext";
import { savedJobsApi } from "../../services/savedJobsApi";
import { jobService, mapApiJob } from "../../services/jobService";
import JobCard from "../../components/jobs/JobCard";

const PAGE_SIZE = 8;

function mapSavedJob(item) {
  if (!item?.jobId || !item?.title) {
    throw new Error("Dữ liệu việc làm đã lưu không hợp lệ.");
  }

  return mapApiJob({
    ...item,
    id: String(item.jobId),
    category: { name: item.categoryName || "" }
  });
}

export default function SavedJobsPage() {
  const {
    favorites = [],
    loadingFavorites = false,
    favoritesError = "",
    favoritesRevision = 0,
    retryFavorites,
    isFavoritePending = () => false
  } = useFavorites();

  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);

  const [jobs, setJobs] = useState(() => jobService.getJobsSnapshot());
  const [loading, setLoading] = useState(IS_API);
  const [error, setError] = useState("");
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const favoritesKey = favorites.join(",");

  // API Mode: debounce để không gửi request theo từng phím.
  useEffect(() => {
    if (!IS_API) return undefined;

    const timer = setTimeout(() => {
      setKeyword(query.trim());
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  // API Mode: Backend xử lý tìm kiếm, lọc và phân trang.
  useEffect(() => {
    if (!IS_API || loadingFavorites || favoritesError) {
      return undefined;
    }

    const controller = new AbortController();

    setLoading(true);
    setError("");

    savedJobsApi.list(
      {
        page,
        size: PAGE_SIZE,
        onlyOpen,
        keyword
      },
      { signal: controller.signal }
    )
      .then((data) => {
        if (controller.signal.aborted) return;

        if (
          !Array.isArray(data?.content) ||
          !Number.isFinite(Number(data?.totalElements)) ||
          !Number.isFinite(Number(data?.totalPages))
        ) {
          throw new Error("Dữ liệu danh sách đã lưu không hợp lệ.");
        }

        const pages = Math.max(0, Number(data.totalPages));

        // Trường hợp xóa công việc cuối cùng của trang hiện tại.
        if (page > 0 && page >= pages) {
          setPage(Math.max(0, pages - 1));
          return;
        }

        setJobs(data.content.map(mapSavedJob));
        setTotalElements(Math.max(0, Number(data.totalElements)));
        setTotalPages(pages);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err?.message || "Không tải được việc làm đã lưu."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    loadingFavorites,
    favoritesError,
    favoritesKey,
    favoritesRevision,
    page,
    onlyOpen,
    keyword,
    retry
  ]);

  // Mock Mode: giữ nguyên cơ chế cập nhật dữ liệu demo.
  useEffect(() => {
    if (IS_API) return undefined;

    const refresh = () => {
      setJobs(jobService.getJobsSnapshot());
    };

    window.addEventListener("matchajob:store-changed", refresh);
    window.addEventListener("storage", refresh);

    return () => {
      window.removeEventListener("matchajob:store-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  // Giữ thẻ đang DELETE cho tới khi request hoàn tất.
  const savedJobs = jobs.filter(
    (job) =>
      favorites.includes(String(job.id)) ||
      (IS_API && isFavoritePending(job.id))
  );

  // Mock lọc cục bộ; API đã lọc từ server.
  const visibleJobs = IS_API
    ? savedJobs
    : savedJobs.filter(
        (job) =>
          (!onlyOpen || jobService.isAcceptingApplications(job)) &&
          `${job.title} ${job.company}`
            .toLowerCase()
            .includes(query.trim().toLowerCase())
      );

  const isFiltered = Boolean(query.trim() || onlyOpen);

  const retryAll = () => {
    if (favoritesError) {
      retryFavorites?.();
    }

    setRetry((value) => value + 1);
  };

  if (favoritesError) {
    return (
      <Container className="py-5">
        <p role="alert">{favoritesError}</p>
        <Button onClick={retryAll}>Thử lại</Button>
      </Container>
    );
  }

  if (loading || (IS_API && loadingFavorites)) {
    return (
      <Container className="py-5" role="status">
        Đang tải việc làm đã lưu…
      </Container>
    );
  }

  if (error) {
    return (
      <Container className="py-5">
        <p role="alert">{error}</p>
        <Button onClick={retryAll}>Thử lại</Button>
      </Container>
    );
  }

  return (
    <Container className="py-5">
      <div className="mb-4">
        <h1 className="fw-bold mb-1">
          Cơ hội việc làm đã lưu
        </h1>

        <p className="text-muted">
          Theo dõi các vị trí tuyển dụng bạn đang quan tâm (
          {favorites.length} vị trí)
          {IS_API && isFiltered
            ? ` · ${totalElements} kết quả phù hợp`
            : ""}
        </p>
      </div>

      <div className="d-flex flex-wrap gap-3 align-items-center mb-4">
        <input
          type="search"
          className="form-control"
          style={{ flex: "1 1 260px" }}
          aria-label="Tìm việc đã lưu"
          placeholder="Tìm theo tên công việc hoặc công ty…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (IS_API) setPage(0);
          }}
        />

        <label className="small">
          <input
            type="checkbox"
            className="form-check-input me-2"
            checked={onlyOpen}
            onChange={(event) => {
              setOnlyOpen(event.target.checked);
              if (IS_API) setPage(0);
            }}
          />
          Chỉ hiển thị tin đang tuyển
        </label>
      </div>

      {visibleJobs.length === 0 ? (
        favorites.length > 0 || isFiltered ? (
          <p className="text-muted">
            Không có công việc khớp bộ lọc.
          </p>
        ) : (
          <Card
            className="matcha-card p-5 text-center border-0 shadow-sm"
            data-aos="zoom-in"
          >
            <div className="fs-1 text-danger mb-2">
              <i className="bi bi-heart" />
            </div>

            <h4 className="fw-bold">
              Bạn chưa lưu công việc nào
            </h4>

            <p className="text-muted small">
              Hãy bấm biểu tượng trái tim tại các tin tuyển dụng
              để xem lại tại đây bất kỳ lúc nào.
            </p>

            <div>
              <Button as={Link} to="/jobs" variant="success">
                Khám phá việc làm ngay
              </Button>
            </div>
          </Card>
        )
      ) : (
        <Row className="g-4">
          {visibleJobs.map((job, index) => (
            <Col lg={6} key={job.id}>
              <JobCard
                job={job}
                aosDelay={index * 80}
                allowDetail={!IS_API || job.acceptingApplications !== false}
              />
            </Col>
          ))}
        </Row>
      )}

      {IS_API && totalPages > 1 && (
        <nav
          aria-label="Phân trang việc làm đã lưu"
          className="d-flex justify-content-center align-items-center gap-3 mt-4"
        >
          <Button
            variant="outline-secondary"
            disabled={page === 0}
            onClick={() =>
              setPage((value) => Math.max(0, value - 1))
            }
          >
            Trang trước
          </Button>

          <span>
            Trang {page + 1}/{totalPages}
          </span>

          <Button
            variant="outline-secondary"
            disabled={page >= totalPages - 1}
            onClick={() => setPage((value) => value + 1)}
          >
            Trang sau
          </Button>
        </nav>
      )}
    </Container>
  );
}
