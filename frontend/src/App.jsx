import DataModeNotice from "./components/common/DataModeNotice";
import { Routes, Route, useLocation } from "react-router-dom";
import { useEffect } from "react";
import Header from "./components/common/Header";
import Footer from "./components/common/Footer";
import HomePage from "./pages/public/HomePage";
import JobsPage from "./pages/public/JobsPage";
import JobDetailPage from "./pages/public/JobDetailPage";
import CompaniesPage from "./pages/public/CompaniesPage";
import GuidesPage from "./pages/public/GuidesPage";
import RoleSelectPage from "./pages/auth/RoleSelectPage";
import LoginPage from "./pages/auth/LoginPage";
import RegisterPage from "./pages/auth/RegisterPage";
import EmailVerificationPage from "./pages/auth/EmailVerificationPage";
import CandidateGoogleCallbackPage from "./pages/auth/CandidateGoogleCallbackPage";
import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "./pages/auth/ResetPasswordPage";
import ProfilePage from "./pages/candidate/ProfilePage";
import SavedJobsPage from "./pages/candidate/SavedJobsPage";
import ApplicationsPage from "./pages/candidate/ApplicationsPage";
import EmployerPortal from "./pages/employer/EmployerPortal";
import AdminPortal from "./pages/admin/AdminPortal";
import RequireRole from "./components/auth/RequireRole";
import NotFoundPage from "./pages/public/NotFoundPage";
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
      </main>
      {!isAuthStandalone && <Footer />}
    </div>
  );
}