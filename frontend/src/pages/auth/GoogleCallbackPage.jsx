import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import AuthLayout from "../../components/auth/AuthLayout";
import AuthButton from "../../components/auth/AuthButton";
import { useAuth } from "../../context/AuthContext";
import { authService, GOOGLE_PKCE_STORAGE_KEY } from "../../services/authService";
import { completeCandidateGoogleOidc, PENDING_KEY as CANDIDATE_PKCE_STORAGE_KEY } from "../../services/candidateGoogleOidc";

function resolvePostLoginRoute(user, redirectPath) {
  if (typeof redirectPath === "string" && redirectPath.startsWith("/") && !redirectPath.startsWith("//")) {
    return redirectPath;
  }
  const role = String(user?.role || "").toLowerCase();
  if (role === "admin") return "/admin";
  if (role === "employer") return "/employer";
  return "/candidate/profile";
}

export default function GoogleCallbackPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const acceptAuthenticatedUser = useAuth()?.acceptAuthenticatedUser;
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function handleCallback() {
      const oauthError = searchParams.get("error");
      if (oauthError) {
        sessionStorage.removeItem(GOOGLE_PKCE_STORAGE_KEY);
        sessionStorage.removeItem(CANDIDATE_PKCE_STORAGE_KEY);
        if (!cancelled) {
          setError("Xác thực Google bị hủy hoặc thất bại. Vui lòng thử lại.");
          setLoading(false);
        }
        return;
      }

      const code = searchParams.get("code") || "";
      const state = searchParams.get("state") || "";
      try {
        const hasSharedPkce = Boolean(sessionStorage.getItem(GOOGLE_PKCE_STORAGE_KEY));
        const hasLegacyCandidatePkce = Boolean(sessionStorage.getItem(CANDIDATE_PKCE_STORAGE_KEY));
        if (!hasSharedPkce && hasLegacyCandidatePkce) {
          const legacyUser = await completeCandidateGoogleOidc(window.location.search);
          if (!cancelled) {
            acceptAuthenticatedUser?.(legacyUser);
            navigate(resolvePostLoginRoute(legacyUser, ""), { replace: true });
          }
          return;
        }
        const result = await authService.completeGoogleOAuthCallback({ code, state });
        if (!cancelled) {
          acceptAuthenticatedUser?.(result.user);
          navigate(resolvePostLoginRoute(result.user, result.redirect), { replace: true });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Không thể hoàn tất đăng nhập Google. Vui lòng thử lại.");
          setLoading(false);
        }
      }
    }

    handleCallback();
    return () => {
      cancelled = true;
    };
  }, [acceptAuthenticatedUser, navigate, searchParams]);

  return (
    <AuthLayout
      eyebrow="MatchaJob"
      title="Đang xác thực Google"
      subtitle="Vui lòng chờ trong giây lát khi hệ thống hoàn tất đăng nhập."
      maxWidth={440}
    >
      {loading ? (
        <p className="text-muted mb-0">Đang xác minh phiên Google OIDC với máy chủ...</p>
      ) : (
        <div className="d-flex flex-column gap-3">
          {error && <div className="alert alert-danger mb-0" role="alert">{error}</div>}
          <AuthButton type="button" fullWidth onClick={() => navigate("/login", { replace: true })}>
            Quay lại trang đăng nhập
          </AuthButton>
        </div>
      )}
    </AuthLayout>
  );
}
