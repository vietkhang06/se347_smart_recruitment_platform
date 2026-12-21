import { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import Container from "react-bootstrap/Container";
import Nav from "react-bootstrap/Nav";
import Navbar from "react-bootstrap/Navbar";
import NavDropdown from "react-bootstrap/NavDropdown";
import Button from "react-bootstrap/Button";
import ThemeToggleSwitch from "./ThemeToggleSwitch";
import { useAuth } from "../../context/AuthContext";
import { useFavorites } from "../../context/FavoritesContext";
import { resolveBackendAvatarUrl } from "../../services/candidateAvatarApi";
import { BILLING_CHANGED_EVENT, billingService } from "../../services/billingService";

export default function Header() {
  const { user, logout } = useAuth();
  const { favorites } = useFavorites();
  const navigate = useNavigate();
  const location = useLocation();
  const currentPath = location.pathname;
  const currentHash = location.hash ? location.hash.replace("#", "") : "overview";
  const avatarSrc = resolveBackendAvatarUrl(user?.avatarUrl);

  // State quản lý đóng/mở menu trên mobile/tablet
  const [navExpanded, setNavExpanded] = useState(false);
  const closeNav = () => setNavExpanded(false);

  // Thanh điều hướng phải phản ánh đúng vai trò đã xác thực, không đổi theo URL bị chặn 403.
  const isEmployer = user?.role === "employer";
  const isAdmin = user?.role === "admin";

  // Đồng bộ tên gói dịch vụ hiện tại cho Nhà tuyển dụng (mặc định Starter;
  // tránh gọi API trực tiếp trong Header để không gây side-effect 401 khi phiên hết hạn).
  const [, setBillingTick] = useState(0);

  useEffect(() => {
    if (!isEmployer) return undefined;
    const onBillingChanged = () => setBillingTick((v) => v + 1);
    window.addEventListener(BILLING_CHANGED_EVENT, onBillingChanged);
    return () => {
      window.removeEventListener(BILLING_CHANGED_EVENT, onBillingChanged);
    };
  }, [isEmployer]);

  const activePlanName = (
    (isEmployer ? (billingService.getCachedPlanSummary(user)?.planName || "Starter") : "Starter")
  ).toUpperCase();

  // Định hướng logo: HR và Admin sẽ về Dashboard, Khách/Ứng viên sẽ về trang chủ
  const getBrandDestination = () => {
    if (isEmployer) return "/employer#overview";
    if (isAdmin) return "/admin#overview";
    return "/";
  };

  const handleBrandClick = (e) => {
    closeNav();
    if (isEmployer) {
      e.preventDefault();
      navigate("/employer#overview");
    } else if (isAdmin) {
      e.preventDefault();
      navigate("/admin#overview");
    }
  };

  const handleEmployerTabClick = (key) => {
    navigate(`/employer#${key}`);
    closeNav();
  };

  const handleAdminTabClick = (key) => {
    navigate(`/admin#${key}`);
    closeNav();
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
  };

  const handleProfileClick = () => {
    closeNav();
    if (isEmployer) {
      navigate("/employer#profile");
    } else if (isAdmin) {
      navigate("/admin#profile");
    } else {
      navigate("/candidate/profile");
    }
  };

  // Các nhóm tab Tuyển dụng và Hồ sơ dành cho HR
  const RECRUITMENT_TABS = [
    { key: "jobs", label: "Tin tuyển dụng", icon: "bi-briefcase" },
    { key: "candidates", label: "Kho ứng viên", icon: "bi-people" },
    { key: "ranking", label: "Xếp hạng AI", icon: "bi-stars" },
    { key: "pipeline", label: "Quy trình", icon: "bi-kanban" },
    { key: "interviews", label: "Phỏng vấn", icon: "bi-calendar-check" }
  ];

  const PROFILE_TABS = [
    { key: "profile", label: "Hồ sơ cá nhân", icon: "bi-person" },
    { key: "company", label: "Hồ sơ doanh nghiệp", icon: "bi-building" },
    { key: "analytics", label: "Phân tích", icon: "bi-bar-chart" },
    { key: "billing", label: "Gói dịch vụ", icon: "bi-credit-card" }
  ];

  const isRecruitmentGroupActive =
    currentPath.startsWith("/employer") &&
    RECRUITMENT_TABS.some((t) => t.key === currentHash);

  const isProfileGroupActive =
    currentPath.startsWith("/employer") &&
    PROFILE_TABS.some((t) => t.key === currentHash);

  // Nhóm tab dành cho Admin (Thu gọn theo nhóm Quản lý & Hệ thống tương tự Employer Portal)
  const ADMIN_MANAGEMENT_TABS = [
    { key: "moderation", label: "Kiểm duyệt", icon: "bi-shield-check" },
    { key: "users", label: "Người dùng", icon: "bi-people" },
    { key: "reports", label: "Báo cáo", icon: "bi-flag" },
    { key: "notifications", label: "Thông báo", icon: "bi-bell" }
  ];

  const ADMIN_SYSTEM_TABS = [
    { key: "categories", label: "Ngành nghề", icon: "bi-tags" },
    { key: "system", label: "Cấu hình", icon: "bi-sliders" },
    { key: "logs", label: "Nhật ký", icon: "bi-journal-text" }
  ];

  const isAdminManagementActive =
    currentPath.startsWith("/admin") &&
    ADMIN_MANAGEMENT_TABS.some((t) => t.key === currentHash);

  const isAdminSystemActive =
    currentPath.startsWith("/admin") &&
    ADMIN_SYSTEM_TABS.some((t) => t.key === currentHash);

  // Tab Khách / Ứng viên
  const PUBLIC_TABS = [
    { path: "/jobs", label: "Việc làm", icon: "bi-briefcase" },
    { path: "/companies", label: "Công ty", icon: "bi-buildings" },
    { path: "/guides", label: "Cẩm nang", icon: "bi-journal-text" },
    { path: "/candidate/applications", label: "Đơn ứng tuyển", icon: "bi-send" }
  ];

  return (
    <Navbar
      expand="xl"
      expanded={navExpanded}
      onToggle={setNavExpanded}
      className="navbar-matcha sticky-top p-0 shadow-sm"
      style={{ zIndex: 1020 }}
    >
      <Container fluid className="px-3 px-xl-4 d-flex align-items-center flex-wrap flex-xl-nowrap h-100">
        {/* Brand / Logo */}
        <Navbar.Brand
          as={Link}
          to={getBrandDestination()}
          onClick={handleBrandClick}
          className="d-flex align-items-center gap-2.5 me-2 me-xl-4 py-0 text-decoration-none flex-shrink-0"
          title={isEmployer ? "Bảng điều khiển HR" : isAdmin ? "Bảng điều khiển Admin" : "Trang chủ MatchaJob"}
        >
          <img src="/assets/logo.svg" alt="MatchaJob" width="34" height="34" />
          <span
            className="fw-bold fs-5 text-success mb-0"
            style={{ letterSpacing: "-0.4px" }}
          >
            MatchaJob
          </span>
        </Navbar.Brand>

        {/* Right Action Controls: Luôn hiển thị trên hàng đầu ở cả desktop và mobile/tablet */}
        <div className="d-flex align-items-center gap-2 gap-sm-3 ms-auto order-xl-last">
          {/* Theme Toggle Sliding Switch */}
          <ThemeToggleSwitch />

          {/* Favorite Jobs Badge (chỉ hiển thị khi đã đăng nhập với vai trò Ứng viên) */}
          {user?.role === "candidate" && (
            <Button
              as={Link}
              to="/candidate/saved"
              variant="outline-secondary"
              size="sm"
              className="rounded-circle p-1 d-flex align-items-center justify-content-center position-relative"
              style={{ width: "36px", height: "36px" }}
              title="Việc làm đã lưu"
              onClick={closeNav}
            >
              <i className="bi bi-heart-fill text-danger"></i>
              {favorites.length > 0 && (
                <span
                  className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger"
                  style={{ fontSize: "9px" }}
                >
                  {favorites.length}
                </span>
              )}
            </Button>
          )}

          {/* User Account / Auth Section */}
          {user ? (
            <NavDropdown
              title={
                <span className="user-avatar-pill">
                  <span className="avatar-gradient-ring">
                    <span className="avatar-gradient-inner overflow-hidden">
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt={user.name || "Avatar"}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <i className="bi bi-person-fill text-primary" style={{ fontSize: "13px" }}></i>
                      )}
                    </span>
                  </span>
                  <span className="fw-semibold small text-body d-none d-sm-inline">
                    {user.name ? user.name.split(" ")[0] : "Tài khoản"}
                  </span>
                  <i
                    className="bi bi-chevron-down text-muted"
                    style={{ fontSize: "10px" }}
                  ></i>
                </span>
              }
              id="user-account-dropdown"
              align="end"
              className="user-profile-nav-dropdown"
            >
              {/* Header: Tên, Email và Avatar viền gradient */}
              <div className="profile-dropdown-header p-3 d-flex align-items-center justify-content-between">
                <div className="overflow-hidden me-2">
                  <div
                    className="fw-bold text-body text-truncate"
                    style={{ fontSize: "14.5px" }}
                  >
                    {user.name || user.username || "Tài khoản"}
                  </div>
                  <div
                    className="text-muted text-truncate"
                    style={{ fontSize: "12px" }}
                  >
                    {user.email || (user.role === "employer" ? "recruiter@fpt.com" : user.role === "admin" ? "admin@matchajob.com" : "candidate@gmail.com")}
                  </div>
                </div>
                <div className="avatar-gradient-ring flex-shrink-0">
                  <div className="avatar-gradient-inner overflow-hidden">
                    {avatarSrc ? (
                      <img
                        src={avatarSrc}
                        alt={user.name || "Avatar"}
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                    ) : (
                      <i className="bi bi-person-fill text-primary" style={{ fontSize: "18px" }}></i>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-2">
                {/* 1. Hồ sơ (Profile) */}
                <NavDropdown.Item
                  onClick={handleProfileClick}
                  className="profile-menu-item d-flex align-items-center gap-2.5"
                >
                  <i className="bi bi-person profile-menu-icon"></i>
                  <span>Hồ sơ</span>
                </NavDropdown.Item>

                {/* 2. Gói dịch vụ hiện tại (chỉ hiển thị cho Nhà tuyển dụng) */}
                {isEmployer && (
                  <NavDropdown.Item
                    onClick={() => {
                      closeNav();
                      navigate("/employer#billing");
                    }}
                    className="profile-menu-item d-flex align-items-center justify-content-between"
                  >
                    <div className="d-flex align-items-center gap-2.5">
                      <i className="bi bi-credit-card profile-menu-icon"></i>
                      <span>Gói dịch vụ</span>
                    </div>
                    <span className="profile-plan-pill">
                      <span className="plan-dot">●</span> {activePlanName}
                    </span>
                  </NavDropdown.Item>
                )}

                {/* 3. Cài đặt (Settings) */}
                <NavDropdown.Item
                  onClick={() => {
                    closeNav();
                    if (isEmployer) navigate("/employer#company");
                    else if (isAdmin) navigate("/admin#system");
                    else navigate("/candidate/profile");
                  }}
                  className="profile-menu-item d-flex align-items-center gap-2.5"
                >
                  <i className="bi bi-gear profile-menu-icon"></i>
                  <span>Cài đặt</span>
                </NavDropdown.Item>

                {/* 4. Trung tâm trợ giúp (Help center) */}
                <NavDropdown.Item
                  onClick={() => {
                    closeNav();
                    navigate("/guides");
                  }}
                  className="profile-menu-item d-flex align-items-center gap-2.5"
                >
                  <i className="bi bi-question-circle profile-menu-icon"></i>
                  <span>Trung tâm trợ giúp</span>
                </NavDropdown.Item>

                <NavDropdown.Divider className="my-1.5" />

                {/* 5. Đăng xuất (Sign out) */}
                <NavDropdown.Item
                  onClick={() => {
                    closeNav();
                    logout();
                    navigate("/");
                  }}
                  className="profile-menu-item d-flex align-items-center gap-2.5 text-danger logout-item"
                >
                  <i className="bi bi-box-arrow-right profile-menu-icon text-danger"></i>
                  <span>Đăng xuất</span>
                </NavDropdown.Item>
              </div>
            </NavDropdown>
          ) : (
            <div className="d-flex gap-2">
              <Button
                as={Link}
                to="/login"
                variant="outline-success"
                size="sm"
                className="fw-medium py-1 px-3 small"
                onClick={closeNav}
              >
                Đăng nhập
              </Button>
              <Button
                as={Link}
                to="/role"
                variant="success"
                size="sm"
                className="fw-medium py-1 px-3 small"
                onClick={closeNav}
              >
                Đăng ký
              </Button>
            </div>
          )}

          {/* Nút Hamburger Toggle Menu chỉ hiện trên màn hình < 1200px */}
          <Navbar.Toggle
            aria-controls="main-navbar-nav"
            className="p-1 border-0 ms-1 d-xl-none"
          />
        </div>

        {/* Central Nav Links (Gom nhóm, hover dropdown trên desktop, menu xổ xuống gọn gàng trên mobile) */}
        <Navbar.Collapse id="main-navbar-nav" className="order-xl-1 flex-grow-1">
          <Nav className="mx-auto align-items-stretch gap-1 gap-xl-2 gap-xxl-3 my-0 h-100 overflow-visible">
            {isEmployer ? (
              <>
                {/* 1. Tổng quan */}
                <button
                  type="button"
                  className={`header-nav-tab ${
                    currentPath.startsWith("/employer") && currentHash === "overview"
                      ? "active"
                      : ""
                  }`}
                  onClick={() => handleEmployerTabClick("overview")}
                >
                  <i className="bi bi-speedometer2 tab-icon" aria-hidden="true"></i>
                  <span>Tổng quan</span>
                </button>

                {/* 2. Tuyển dụng (Dropdown tự mở khi hover trên desktop, hiển thị danh sách rõ ràng trên mobile) */}
                <div className="nav-hover-dropdown">
                  <button
                    type="button"
                    className={`header-nav-tab ${
                      isRecruitmentGroupActive ? "active" : ""
                    }`}
                    onClick={() => handleEmployerTabClick("jobs")}
                  >
                    <i className="bi bi-briefcase tab-icon" aria-hidden="true"></i>
                    <span>Tuyển dụng</span>
                    <i
                      className="bi bi-chevron-down ms-1 dropdown-arrow"
                      style={{ fontSize: "11px" }}
                      aria-hidden="true"
                    ></i>
                  </button>

                  <div className="dropdown-menu">
                    {RECRUITMENT_TABS.map((tab) => {
                      const isActive =
                        currentPath.startsWith("/employer") &&
                        currentHash === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          className={`dropdown-item ${isActive ? "active" : ""}`}
                          onClick={() => handleEmployerTabClick(tab.key)}
                        >
                          <i className={`bi ${tab.icon} me-2 text-muted`}></i>
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Hồ sơ (Dropdown tự mở khi hover trên desktop, hiển thị danh sách rõ ràng trên mobile) */}
                <div className="nav-hover-dropdown">
                  <button
                    type="button"
                    className={`header-nav-tab ${
                      isProfileGroupActive ? "active" : ""
                    }`}
                    onClick={() => handleEmployerTabClick("profile")}
                  >
                    <i className="bi bi-file-earmark-person tab-icon" aria-hidden="true"></i>
                    <span>Hồ sơ</span>
                    <i
                      className="bi bi-chevron-down ms-1 dropdown-arrow"
                      style={{ fontSize: "11px" }}
                      aria-hidden="true"
                    ></i>
                  </button>

                  <div className="dropdown-menu">
                    {PROFILE_TABS.map((tab) => {
                      const isActive =
                        currentPath.startsWith("/employer") &&
                        currentHash === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          className={`dropdown-item ${isActive ? "active" : ""}`}
                          onClick={() => handleEmployerTabClick(tab.key)}
                        >
                          <i className={`bi ${tab.icon} me-2 text-muted`}></i>
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : isAdmin ? (
              <>
                {/* 1. Tổng quan */}
                <button
                  type="button"
                  className={`header-nav-tab ${
                    currentPath.startsWith("/admin") && currentHash === "overview"
                      ? "active"
                      : ""
                  }`}
                  onClick={() => handleAdminTabClick("overview")}
                >
                  <i className="bi bi-speedometer2 tab-icon" aria-hidden="true"></i>
                  <span>Tổng quan</span>
                </button>

                {/* 2. Quản lý (Kiểm duyệt, Người dùng, Báo cáo, Thông báo) */}
                <div className="nav-hover-dropdown">
                  <button
                    type="button"
                    className={`header-nav-tab ${
                      isAdminManagementActive ? "active" : ""
                    }`}
                    onClick={() => handleAdminTabClick("moderation")}
                  >
                    <i className="bi bi-shield-check tab-icon" aria-hidden="true"></i>
                    <span>Quản lý</span>
                    <i
                      className="bi bi-chevron-down ms-1 dropdown-arrow"
                      style={{ fontSize: "11px" }}
                      aria-hidden="true"
                    ></i>
                  </button>

                  <div className="dropdown-menu">
                    {ADMIN_MANAGEMENT_TABS.map((tab) => {
                      const isActive =
                        currentPath.startsWith("/admin") &&
                        currentHash === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          className={`dropdown-item ${isActive ? "active" : ""}`}
                          onClick={() => handleAdminTabClick(tab.key)}
                        >
                          <i className={`bi ${tab.icon} me-2 text-muted`}></i>
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Hệ thống (Ngành nghề, Cấu hình, Nhật ký) */}
                <div className="nav-hover-dropdown">
                  <button
                    type="button"
                    className={`header-nav-tab ${
                      isAdminSystemActive ? "active" : ""
                    }`}
                    onClick={() => handleAdminTabClick("categories")}
                  >
                    <i className="bi bi-sliders tab-icon" aria-hidden="true"></i>
                    <span>Hệ thống</span>
                    <i
                      className="bi bi-chevron-down ms-1 dropdown-arrow"
                      style={{ fontSize: "11px" }}
                      aria-hidden="true"
                    ></i>
                  </button>

                  <div className="dropdown-menu">
                    {ADMIN_SYSTEM_TABS.map((tab) => {
                      const isActive =
                        currentPath.startsWith("/admin") &&
                        currentHash === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          className={`dropdown-item ${isActive ? "active" : ""}`}
                          onClick={() => handleAdminTabClick(tab.key)}
                        >
                          <i className={`bi ${tab.icon} me-2 text-muted`}></i>
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Hồ sơ */}
                <button
                  type="button"
                  className={`header-nav-tab ${
                    currentPath.startsWith("/admin") && currentHash === "profile"
                      ? "active"
                      : ""
                  }`}
                  onClick={() => handleAdminTabClick("profile")}
                >
                  <i className="bi bi-person-badge tab-icon" aria-hidden="true"></i>
                  <span>Hồ sơ</span>
                </button>
              </>
            ) : (
              PUBLIC_TABS.map((tab) => {
                const isActive = currentPath === tab.path;
                return (
                  <Link
                    key={tab.path}
                    to={tab.path}
                    className={`header-nav-tab ${isActive ? "active" : ""}`}
                    onClick={closeNav}
                  >
                    <i className={`bi ${tab.icon} tab-icon`} aria-hidden="true"></i>
                    <span>{tab.label}</span>
                  </Link>
                );
              })
            )}
          </Nav>
        </Navbar.Collapse>
      </Container>
    </Navbar>
  );
}
