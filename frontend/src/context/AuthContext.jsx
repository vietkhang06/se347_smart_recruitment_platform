import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { authService } from "../services/authService";
import { TOKEN_KEY } from "../services/dataMode";
import {
  AUTH_EVENTS,
  DEFAULT_SESSION_EXPIRED_MESSAGE,
  clearSessionNotice,
  formatAuthHttpError,
  peekSessionNotice,
  saveSessionNotice
} from "../services/authPolicy";
import { useToast } from "./ToastContext";

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sessionNotice, setSessionNotice] = useState(() => peekSessionNotice());
  const [revision, setRevision] = useState(0);
  const { showToast } = useToast();

  const showToastRef = useRef(showToast);
  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const expireHandledRef = useRef(false);

  const dismissSessionNotice = useCallback(() => {
    clearSessionNotice();
    setSessionNotice("");
  }, []);

  const handleSessionExpired = useCallback((customMessage = "") => {
    const hadActiveSession = Boolean(
      localStorage.getItem(TOKEN_KEY) || userRef.current || authService.getUser()
    );
    if (!hadActiveSession && expireHandledRef.current) {
      return;
    }

    expireHandledRef.current = true;
    const notice = customMessage || DEFAULT_SESSION_EXPIRED_MESSAGE;
    saveSessionNotice(notice);
    setSessionNotice(notice);
    setUser(null);
    setError("");
    authService.logout();

    if (hadActiveSession) {
      showToastRef.current?.(notice, "warning");
    }
  }, []);

  useEffect(() => {
    let generation = 0;
    let alive = true;

    const restore = async (background = false) => {
      const ticket = ++generation;
      // Token this restore belongs to. A login that writes a newer token while the
      // request is in flight makes this result stale, whatever its status.
      const startedToken = localStorage.getItem(TOKEN_KEY);
      const isCurrent = () =>
        alive && ticket === generation && localStorage.getItem(TOKEN_KEY) === startedToken;
      if (!background) {
        setLoading(true);
        setUser(null);
      }
      setError("");
      try {
        const next = await authService.restore();
        if (isCurrent()) {
          if (next) {
            expireHandledRef.current = false;
          }
          setUser(next);
        }
      } catch (err) {
        if (isCurrent()) {
          if ([401, 403].includes(err?.status)) {
            handleSessionExpired(
              formatAuthHttpError(err, { context: "restore" })
            );
          } else {
            // Keep token untouched on network/server failure so user can retry.
            setError(formatAuthHttpError(err, { context: "restore" }));
          }
        }
      } finally {
        if (alive && ticket === generation) {
          setLoading(false);
        }
      }
    };

    restore();
    const unsubscribe = authService.subscribe(() => restore(true));
    const onExpired = (event) => {
      const detail = event?.detail;
      const formatted = detail
        ? formatAuthHttpError(
            {
              status: detail.status ?? 401,
              code: detail.code,
              message: detail.message
            },
            { context: "request" }
          )
        : DEFAULT_SESSION_EXPIRED_MESSAGE;
      handleSessionExpired(formatted);
    };

    const onOtherTabLogout = (event) => {
      if (event?.key !== "matchajob_logout_other_sessions_at" || !event.newValue) return;
      if (!userRef.current) return;
      const notice =
        "Mật khẩu tài khoản vừa được thay đổi ở một phiên khác. Phiên trên tab này đã được đăng xuất.";
      saveSessionNotice(notice);
      setSessionNotice(notice);
      setUser(null);
      setError("");
      showToastRef.current?.(notice, "warning");
    };

    window.addEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
    window.addEventListener("storage", onOtherTabLogout);
    return () => {
      alive = false;
      ++generation;
      unsubscribe();
      window.removeEventListener(AUTH_EVENTS.SESSION_EXPIRED, onExpired);
      window.removeEventListener("storage", onOtherTabLogout);
    };
  }, [revision, handleSessionExpired]);

  const acceptAuthenticatedUser = useCallback((next) => {
    expireHandledRef.current = false;
    dismissSessionNotice();
    setUser(next);
    setError("");
    setLoading(false);
  }, [dismissSessionNotice]);

  const login = async (email, role, password) => {
    const next = await authService.loginWithCredentials(email, role, password);
    acceptAuthenticatedUser(next);
    showToast("Đăng nhập thành công.");
    return next;
  };

  const logout = () => {
    expireHandledRef.current = false;
    clearSessionNotice();
    setSessionNotice("");
    authService.logout();
    setUser(null);
    showToast("Đã đăng xuất tài khoản.");
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || null,
        loading,
        error,
        sessionNotice,
        clearSessionNotice: dismissSessionNotice,
        retry: () => setRevision((v) => v + 1),
        login,
        acceptAuthenticatedUser,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
