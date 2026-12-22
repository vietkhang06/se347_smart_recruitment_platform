import { Link } from "react-router-dom";
import Brand from "../../components/common/Brand";
import AuthTransition from "../../components/auth/AuthTransition";
import "../../styles/auth.css";
import styles from "../MatchaPreview.module.css";

export default function AccountScene({
  role,
  title = "Đăng nhập",
  eyebrow = "MatchaJob",
  subtitle = role ? null : "Dùng email hoặc tài khoản Google của bạn.",
  brandTag,
  brandTitle,
  brandDescription,
  backAction,
  transitionMode,
  transitionDirection,
  transitionKey,
  children,
}) {
  const employer = role === "employer";
  const employerTitle =
    employer && typeof brandTitle === "string"
      ? brandTitle.split(/(?<=,) | (?=đến gần)/)
      : null;

  const headline = employer
    ? ["Tìm đúng người.", "Cùng phát triển."]
    : role
      ? ["Hành trình mới.", "Rất hợp với bạn."]
      : ["Hôm nay, bạn", "muốn làm gì?"];
  const description =
    brandDescription ||
    (role
      ? "Một tài khoản để khám phá việc phù hợp, tạo hồ sơ của riêng bạn hoặc kết nối với ứng viên tiềm năng."
      : "Xem lại công việc đã lưu, cập nhật CV hoặc kiểm tra tin mới từ nhà tuyển dụng.");

  return (
    <div className={"auth-shell " + styles.scene}>
      <div className={styles.stage}>
        <div className={styles.story}>
          <Link className={styles.brand} to="/">
            <Brand size={33} />
          </Link>
          <span className={styles.tag}>
            {brandTag ??
              (role ? "MatchaJob / Bắt đầu" : "Chào mừng bạn trở lại")}
          </span>
          <h1>
            {employerTitle?.length === 2 ? (
              <>
                {employerTitle[0]}{" "}
                <br />
                <em>{employerTitle[1]}</em>
              </>
            ) : (
              brandTitle || (
                <>
                  {headline[0]}{" "}
                  <br />
                  <em>{headline[1]}</em>
                </>
              )
            )}
          </h1>
          <p>{description}</p>
        </div>
        <div aria-hidden="true" className={styles.accents}>
          <span className={styles.arrow}>↗</span>
          <div className={styles.mini}>
            <strong>
              ✦{" "}
              {brandTag
                ? "Bảo mật tài khoản"
                : employer
                  ? "Kết nối với ứng viên"
                  : role
                    ? "Bắt đầu theo cách của bạn"
                    : "Một bước gần hơn"}
            </strong>
            <span>
              {brandTag
                ? "Xác thực qua email"
                : employer
                  ? "Xây dựng đội ngũ của bạn"
                  : role
                    ? "Tìm việc hoặc tuyển người"
                    : "Tới công việc phù hợp"}
            </span>
          </div>
          <div className={styles.stamp}>
            ✳
            <span>
              Matcha
              <br />
              Job
            </span>
          </div>
        </div>
        <section className={styles.panel} aria-label={title}>
          <AuthTransition
            mode={transitionMode}
            direction={transitionDirection}
            transitionKey={transitionKey}
          >
            <div className={styles.bar}>
              {backAction && (
                <button
                  type="button"
                  className={styles.back}
                  onClick={backAction.onClick}
                  disabled={backAction.disabled}
                >
                  <i className="bi bi-arrow-left" aria-hidden="true" /> Quay lại
                </button>
              )}
              <small>{eyebrow}</small>
            </div>
            <h2 className={styles.heading}>{title}</h2>
            {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
            {children}
          </AuthTransition>
        </section>
      </div>
    </div>
  );
}
