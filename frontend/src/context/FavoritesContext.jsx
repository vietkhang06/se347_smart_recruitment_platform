import {
  createContext,
  useContext,
  useEffect,
  useState
} from "react";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";

const FavoritesContext = createContext();

function read(key) {
  try {
    const list = JSON.parse(
      localStorage.getItem(key) || "[]"
    );

    return Array.isArray(list)
      ? [...new Set(list.map(String))]
      : [];
  } catch {
    return [];
  }
}

function AccountFavorites({ children, account, role }) {
  const canSave = role === "candidate" && Boolean(account);
  const key = canSave ? `matchajob-favorites:${account}` : null;
  const { showToast } = useToast();

  const [favorites, setFavorites] = useState(
    () => (key ? read(key) : [])
  );

  useEffect(() => {
    if (!key) {
      setFavorites([]);
      return undefined;
    }

    const sync = (event) => {
      if (!event.key || event.key === key) {
        setFavorites(read(key));
      }
    };

    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  const toggleFavorite = (jobId) => {
    if (!role) {
      showToast("Vui lòng đăng nhập tài khoản Ứng viên để lưu việc làm.", "warning");
      return false;
    }

    if (!canSave || !key) {
      showToast("Chỉ tài khoản Ứng viên mới có thể lưu tin yêu thích.", "warning");
      return false;
    }

    const id = String(jobId);
    const current = read(key);
    const exists = current.includes(id);

    const next = exists
      ? current.filter((value) => value !== id)
      : [...current, id];

    try {
      localStorage.setItem(key, JSON.stringify(next));
      setFavorites(next);

      showToast(
        exists
          ? "Đã bỏ lưu việc làm."
          : "Đã lưu việc làm."
      );
      return true;
    } catch {
      showToast(
        "Không lưu được. Kiểm tra bộ nhớ trình duyệt.",
        "danger"
      );
      return false;
    }
  };

  return (
    <FavoritesContext.Provider
      value={{
        favorites,
        canSave,
        toggleFavorite,
        isFavorite: (id) => canSave && favorites.includes(String(id))
      }}
    >
      {children}
    </FavoritesContext.Provider>
  );
}

export function FavoritesProvider({ children }) {
  const { user } = useAuth();

  const role = user?.role || null;
  const account =
    role === "candidate" && user?.email
      ? `${role}:${user.email.trim().toLowerCase()}`
      : "";

  return (
    <AccountFavorites key={account || "anonymous"} account={account} role={role}>
      {children}
    </AccountFavorites>
  );
}

export const useFavorites = () =>
  useContext(FavoritesContext);
