import DataModeNotice from "./components/common/DataModeNotice";
import { Routes, Route, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import Header from "./components/common/Header";
import Footer from "./components/common/Footer";
import HomePage from "./pages/public/HomePage";
import RequireRole from "./components/auth/RequireRole";

// P7-26: routes are split into their own chunks so the landing page does not ship
// the portals, charts and auth flows (the single bundle was 1.38 MB before).
const JobsPage = lazy(() => import("./pages/public/JobsPage"));
const JobDetailPage = lazy(() => import("./pages/public/JobDetailPage"));
const CompaniesPage = lazy(() => import("./pages/public/CompaniesPage"));
const GuidesPage = lazy(() => import("./pages/public/GuidesPage"));
const RoleSelectPage = lazy(() => import("./pages/auth/RoleSelectPage"));
const LoginPage = lazy(() => import("./pages/auth/LoginPage"));
const RegisterPage = lazy(() => import("./pages/auth/RegisterPage"));
const EmailVerificationPage = lazy(() => import("./pages/auth/EmailVerificationPage"));
const CandidateGoogleCallbackPage = lazy(() => import("./pages/auth/CandidateGoogleCallbackPage"));
const ForgotPasswordPage = lazy(() => import("./pages/auth/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("./pages/auth/ResetPasswordPage"));
const ProfilePage = lazy(() => import("./pages/candidate/ProfilePage"));
const SavedJobsPage = lazy(() => import("./pages/candidate/SavedJobsPage"));
const ApplicationsPage = lazy(() => import("./pages/candidate/ApplicationsPage"));
const EmployerPortal = lazy(() => import("./pages/employer/EmployerPortal"));
const AdminPortal = lazy(() => import("./pages/admin/AdminPortal"));
const NotFoundPage = lazy(() => import("./pages/public/NotFoundPage"));

function RouteFallback() {
  return (
    <div className="container py-5 d-flex align-items-center gap-2 text-muted" role="status">
      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
      <span>Đang tải trang…</span>
    </div>
  );
}
import { useAuth } from "./context/AuthContext";
import { authService } from "./services/authService";
import { TOKEN_KEY } from "./services/dataMode";
import { useAOS } from "./hooks/useAOS";

const AUTH_ALWAYS_STANDALONE_ROUTES = new Set([
  "/role",
  "/login",
  "/register",
  "/verify-email",
  "/auth/google/callback"
]);

const AUTH_GUEST_ONLY_STANDALONE_ROUTES = new Set([
  "/forgot-password",
  "/reset-password"
]);

export default function App() {
  const location = useLocation();
  const auth = useAuth() || {};
  let hasStoredSessionHint = false;
  try {
    hasStoredSessionHint = Boolean(localStorage.getItem(TOKEN_KEY) || authService.getUser?.());
  } catch {
    hasStoredSessionHint = false;
  }
  const isLoggedInOrRestoring =
    Boolean(auth.user) || (Boolean(auth.loading) && hasStoredSessionHint);
  useAOS();

  // Khi người dùng ĐÃ ĐĂNG NHẬP, trang /forgot-password và /reset-password
  // hiển thị trong giao diện web có Header & Footer thay vì giao diện đăng nhập bên ngoài.
  const isAuthStandalone =
    AUTH_ALWAYS_STANDALONE_ROUTES.has(location.pathname) ||
    (!isLoggedInOrRestoring && AUTH_GUEST_ONLY_STANDALONE_ROUTES.has(location.pathname));

  // Scroll to top on route change
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="d-flex flex-column min-vh-100">
      {!isAuthStandalone && <Header />}
      {!isAuthStandalone && <DataModeNotice />}
      <main className={isAuthStandalone ? "flex-grow-1 d-flex flex-column" : "flex-grow-1"}>
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<HomePage />} />
          <Route path="/jobs" element={<JobsPage />} />
          <Route path="/jobs/:id" element={<JobDetailPage />} />
          <Route path="/companies" element={<CompaniesPage />} />
          <Route path="/guides" element={<GuidesPage />} />
          <Route path="/candidate/applications" element={<ApplicationsPage />} />

          {/* Auth Routes */}
          <Route path="/role" element={<RoleSelectPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<EmailVerificationPage />} />
          <Route path="/auth/google/callback" element={<CandidateGoogleCallbackPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/* Candidate Routes */}
          <Route element={<RequireRole role="candidate" />}>
          <Route path="/candidate/profile" element={<ProfilePage />} />
          <Route path="/candidate/saved" element={<SavedJobsPage />} />

          </Route>

          {/* Employer & Admin Portals */}
          <Route element={<RequireRole role="employer" />}><Route path="/employer/*" element={<EmployerPortal />} /></Route>
          <Route element={<RequireRole role="admin" />}><Route path="/admin/*" element={<AdminPortal />} /></Route>

          {/* Fallback */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </main>
      {!isAuthStandalone && <Footer />}
    </div>
  );
}