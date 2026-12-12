import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import {
  getRoleLabel,
  getRoleWorkspaceLabel,
  getRoleWorkspacePath
} from "../../services/authPolicy";

export default function RequireRole({ role }) {
  const { user, loading, error, retry, sessionNotice } = useAuth() || {};
  const location = useLocation();

  if (loading) {
    return (
      <div className="container py-5" role="status">
        Đang kiểm tra phiên đăng nhập…
      </div>
    );
  }

  if (error) {
    return (
      <div className="container py-5" role="alert">
        <div className="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            onClick={retry}
          >
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to={`/login?role=${role}`}
        replace
        state={{
          from: location.pathname + location.search + location.hash,
          sessionExpired: Boolean(sessionNotice),
          sessionMessage: sessionNotice || ""
        }}
      />
    );
  }

  if (user.role !== role) {
    const workspacePath = getRoleWorkspacePath(user.role);
    const workspaceLabel = getRoleWorkspaceLabel(user.role);

    return (
      <section className="container py-5" role="alert" data-testid="forbidden-page">
        <div className="card border-0 shadow-sm p-4 p-md-5 matcha-card">
          <div className="d-flex align-items-center gap-2 text-danger mb-2">
            <i className="bi bi-shield-lock-fill fs-4" aria-hidden="true" />
            <span className="badge bg-danger bg-opacity-10 text-danger border border-danger-subtle">
              403 · Không đủ quyền truy cập
            </span>
          </div>
          <h1 className="h3 fw-bold mb-2">Bạn không có quyền truy cập trang này</h1>
          <p className="text-muted mb-4">
            Trang này dành cho vai trò <strong>{getRoleLabel(role)}</strong>. Tài khoản hiện tại
            của bạn đang đăng nhập với vai trò <strong>{getRoleLabel(user.role)}</strong> và vẫn
            được giữ nguyên phiên.
          </p>
          <div className="d-flex flex-wrap gap-2">
            {workspacePath !== "/" && (
              <Link to={workspacePath} className="btn btn-success btn-sm fw-semibold">
                {workspaceLabel}
              </Link>
            )}
            <Link to="/" className="btn btn-outline-secondary btn-sm">
              Về trang chủ
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return <Outlet />;
}
