import { IS_API } from "../../services/dataMode";
import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import styles from "../MatchaPreview.module.css";
import JobCard from "../../components/jobs/JobCard";
import { jobService } from "../../services/jobService";

export default function HomePage() {
  const page = useRef(null);
  useEffect(() => {
    if (
      !window.IntersectionObserver ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.remove(styles.waiting);
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.08 },
    );
    const sections = page.current.querySelectorAll("[data-reveal]");
    sections.forEach((section) => {
      section.classList.add(styles.waiting);
      observer.observe(section);
    });
    return () => {
      observer.disconnect();
      sections.forEach((section) => section.classList.remove(styles.waiting));
    };
  }, []);

  const [apiLoading, setApiLoading] = useState(IS_API);
  const [apiError, setApiError] = useState("");
  const [reload, setReload] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [location, setLocation] = useState("");
  const [jobs, setJobs] = useState(() => jobService.getJobsSnapshot());
  const navigate = useNavigate();

  useEffect(() => {
    if (!IS_API) return;
    const controller = new AbortController();
    jobService
      .search({ size: 8 }, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setJobs(data.content);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setApiError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setApiLoading(false);
      });
    return () => controller.abort();
  }, [reload]);
  useEffect(() => {
    if (IS_API) return;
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

  const handleSearch = (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (keyword) params.set("q", keyword);
    if (location) params.set("location", location);
    navigate(`/jobs?${params.toString()}`);
  };

  const publicJobs = jobs.filter((job) =>
    jobService.isAcceptingApplications(job),
  );
  const featuredJobs = publicJobs.slice(0, 4);

  return (
    <div ref={page} className={styles.home}>
      <section className={styles.hero}>
        <div className={styles.grid}>
          <div>
            <small>MatchaJob / Cơ hội đúng gu</small>
            <h1>
              Việc hợp với bạn.
              <br />
              <em>Đường dài bắt đầu ở đây.</em>
            </h1>
            <p>
              Khám phá công việc, chuẩn bị CV và theo dõi hành trình ứng tuyển
              trong một không gian thật dễ dùng.
            </p>
            <form onSubmit={handleSearch} className={styles.search}>
              <input
                aria-label="Từ khóa"
                placeholder="Vị trí, kỹ năng hoặc công ty..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              <select
                aria-label="Địa điểm"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              >
                <option value="">Toàn quốc</option>
                <option>TP. Hồ Chí Minh</option>
                <option>Hà Nội</option>
                <option>Đà Nẵng</option>
              </select>
              <button className={styles.cta}>Khám phá việc làm ↗</button>
            </form>
            <div className={styles.tips}>
              Gợi ý{" "}
              {publicJobs.slice(0, 3).map((job) => (
                <Link
                  key={job.id}
                  to={"/jobs?q=" + encodeURIComponent(job.title)}
                >
                  {job.title}
                </Link>
              ))}
            </div>
          </div>
          <div className={styles.art}>
            <div>
              <small>Việc làm phù hợp</small>
              <strong>{featuredJobs[0]?.title || "Tìm việc theo ngành"}</strong>
              {featuredJobs[0]?.location}
            </div>
            <div>
              <small>Hồ sơ của bạn</small>
              <strong>Hoàn thiện CV</strong>Thêm kỹ năng và kinh nghiệm
            </div>
            <div>
              <small>Hành trình ứng tuyển</small>
              <strong>Theo dõi hồ sơ</strong>Chuẩn bị cho vòng tiếp theo
            </div>
          </div>
        </div>
      </section>
      <section className={styles.featured}>
        <div className={styles.wrap}>
          <div data-reveal className={styles.edge}>
            <h2>Cơ hội việc làm nổi bật</h2>
            <Link to="/jobs">Xem tất cả ↗</Link>
          </div>
          {apiLoading ? (
            <p role="status">Đang tải việc làm…</p>
          ) : apiError ? (
            <div role="alert">
              {apiError}{" "}
              <button
                onClick={() => {
                  setApiLoading(true);
                  setApiError("");
                  setReload((n) => n + 1);
                }}
              >
                Thử lại
              </button>
            </div>
          ) : featuredJobs.length ? (
            <div className={styles.cards}>
              {featuredJobs.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </div>
          ) : (
            <p>Chưa có việc làm đang tuyển.</p>
          )}
        </div>
      </section>
      <CareerPicker />
      <section data-reveal className={styles.cv}>
        <div>
          <small>Sẵn sàng trình bày khác biệt hơn</small>
          <h2>
            CV rõ nét.
            <br />
            Cơ hội rõ ràng.
          </h2>
          <p>Cập nhật hồ sơ để nhà tuyển dụng hiểu hơn về bạn.</p>
          <Link className={styles.cta} to="/candidate/profile">
            Quản lý hồ sơ ↗
          </Link>
        </div>
        <div aria-hidden="true">
          <small>Hồ sơ ứng viên</small>
          <h3>Kinh nghiệm làm việc</h3>
          <hr />
          <hr />
          <hr />
          <strong>Kỹ năng · Học vấn</strong>
        </div>
      </section>
      <section className={styles.wrap}>
        <small>Cho nhà tuyển dụng</small>
        <div data-reveal className={styles.edge}>
          <h2>Tuyển đúng người, dễ theo dõi.</h2>
          <Link className={styles.cta} to="/employer">
            Khu vực tuyển dụng ↗
          </Link>
        </div>
        <div className={styles.steps}>
          {[
            "Xây dựng trang công ty",
            "Quản lý tin tuyển dụng",
            "Lựa chọn ứng viên",
          ].map((label, i) => (
            <div key={label}>
              <small>0{i + 1} / MatchaJob</small>
              <strong>{label}</strong>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const industryLabels = new Map([
  ["IT / Software", "Công nghệ"],
  ["Marketing", "Tiếp thị"],
  ["Sales", "Kinh doanh"],
  ["Design", "Thiết kế"],
  ["Human Resources", "Nhân sự"],
  ["Finance / Accounting", "Tài chính / Kế toán"],
  ["Customer Service", "Dịch vụ khách hàng"],
  ["Data / Analytics", "Dữ liệu / Phân tích"],
]);

function CareerPicker() {
  const [categories, setCategories] = useState([]);
  const [index, setIndex] = useState(0);
  const [positions, setPositions] = useState([]);
  const [query, setQuery] = useState("");
  const [byJob, setByJob] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      if (byJob) {
        const result = await jobService.search({ size: 50 }, { signal });
        if (!signal.aborted)
          setPositions(
            [...new Set(result.content.map((job) => job.title))].map(
              (name) => ({ id: name, name }),
            ),
          );
      } else {
        const data = await jobService.categories({ signal });
        if (!signal.aborted)
          setCategories(
            data.map((item) => ({
              ...item,
              originalName: item.name,
              name: industryLabels.get(item.name) ?? item.name,
            })),
          );
      }
    }
    load()
      .catch((err) => {
        if (!signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [byJob, retry]);
  const term = query.trim().toLocaleLowerCase("vi");
  const choices = (byJob ? positions : categories).filter(
    (item) =>
      item.name.toLocaleLowerCase("vi").includes(term) ||
      item.originalName?.toLocaleLowerCase("vi").includes(term),
  );
  const active = !loading && !error ? choices[index] : null;
  const params = new URLSearchParams();
  if (active)
    params.set(byJob ? "q" : "categoryId", byJob ? active.name : active.id);
  const url = "/jobs?" + params;
  function switchMode(next) {
    setIndex(0);
    if (next !== byJob) {
      setLoading(true);
      setError("");
    }
    setByJob(next);
    setQuery("");
  }
  return (
    <section className={styles.grid}>
      <div data-reveal>
        <small>Khám phá theo nhóm ngành</small>
        <h2>
          Chọn một hướng đi.
          <br />
          Để cơ hội tự mở ra.
        </h2>
        <div className={styles.roles}>
          <button aria-pressed={!byJob} onClick={() => switchMode(false)}>
            Nhóm ngành
          </button>
          <button aria-pressed={byJob} onClick={() => switchMode(true)}>
            Vị trí nghề nghiệp
          </button>
        </div>
        <input
          className={styles.filter}
          aria-label="Tìm nhanh"
          placeholder={byJob ? "Tìm vị trí…" : "Tìm nhóm ngành…"}
          value={query}
          onChange={(e) => {
            setIndex(0);
            setQuery(e.target.value);
          }}
        />
        <Link className={styles.cta} to={url}>
          Xem việc {active?.name || "tất cả ngành"} ↗
        </Link>
      </div>
      <div data-reveal className={styles.wheel}>
        {loading ? (
          <span role="status">Đang tải…</span>
        ) : error ? (
          <button
            onClick={() => {
              setLoading(true);
              setError("");
              setRetry((n) => n + 1);
            }}
          >
            Thử lại
          </button>
        ) : choices.length ? (
          <CareerWheel
            items={choices}
            index={index}
            setIndex={setIndex}
            url={url}
          />
        ) : (
          "Không tìm thấy kết quả"
        )}
      </div>
    </section>
  );
}

function CareerWheel({ items, index, setIndex, url }) {
  const root = useRef(null);
  const start = useRef(null);
  const count = items.length;
  const navigate = useNavigate();
  function turn(step) {
    setIndex((i) => (i + step + count) % count);
  }
  useEffect(() => {
    if (count < 2) return;
    const node = root.current;

    function scroll(event) {
      if (
        event.ctrlKey ||
        !event.deltaY ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      )
        return;
      event.preventDefault();

      setIndex((i) => (i + Math.sign(event.deltaY) + count) % count);
    }
    node.addEventListener("wheel", scroll, { passive: false });
    return () => node.removeEventListener("wheel", scroll);
  }, [count, setIndex]);
  return (
    <div
      ref={root}
      className={styles.reel}
      role="group"
      aria-label="Chọn bằng cuộn, vuốt hoặc phím mũi tên"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          turn(e.key === "ArrowUp" ? -1 : 1);
        } else if (e.key === "Enter" && e.target === e.currentTarget)
          navigate(url);
      }}
      onTouchStart={(e) => {
        start.current = e.touches.length === 1 ? e.touches[0].clientY : null;
      }}
      onTouchCancel={() => {
        start.current = null;
      }}
      onTouchEnd={(e) => {
        if (start.current === null) return;
        const distance = start.current - e.changedTouches[0].clientY;
        start.current = null;
        if (Math.abs(distance) > 25) turn(Math.sign(distance));
      }}
    >
      {[-1, 0, 1].map((offset) => {
        const item = items[(index + offset + count) % count];
        if (
          offset &&
          (count === 1 ||
            (count === 2 && (index === 0 ? offset < 0 : offset > 0)))
        )
          return <span key={offset} />;
        return (
          <button
            type="button"
            key={offset}
            tabIndex={-1}
            aria-current={offset === 0 || undefined}
            aria-live={offset === 0 ? "polite" : undefined}
            onClick={() => (offset ? turn(offset) : navigate(url))}
          >
            <span key={item.id}>{item.name}</span>
          </button>
        );
      })}
    </div>
  );
}
