import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { getRoleHomePath } from "../../services/authPolicy";
import { completeCandidateGoogleOidc } from "../../services/candidateGoogleOidc";

export default function CandidateGoogleCallbackPage() {
  const navigate = useNavigate();
  const { user } = useAuth() || {};
  const attempted = useRef(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (attempted.current) return; // React StrictMode must not redeem code twice.
    attempted.current = true;
    completeCandidateGoogleOidc(window.location.search)
      .then(setResult)
      .catch((cause) => setError(cause?.message || "Xác thực Google thất bại."));
  }, []);

  useEffect(() => {
    // AuthContext refreshes after authService persists the new Google JWT.
    if (result?.id && user?.id === result.id) {
      navigate(getRoleHomePath(user.role), { replace: true });
    }
  }, [result, user, navigate]);

  return (
    <div className="container py-5" role={error ? "alert" : "status"}>
      {error ? <><p>{error}</p><Link to="/login">Quay lại đăng nhập</Link></>
        : <p>Đang hoàn tất đăng nhập Google…</p>}
    </div>
  );
}
