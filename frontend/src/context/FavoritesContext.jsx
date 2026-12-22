
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState
} from "react";
import { IS_API } from "../services/dataMode";
import { savedJobsApi } from "../services/savedJobsApi";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";

const FavoritesContext = createContext(null);

function uniqueIds(ids) {
  return [
    ...new Set(
      ids
        .map((id) => String(id ?? "").trim())
        .filter(Boolean)
    )
  ];
}

function readMockFavorites(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? uniqueIds(value) : [];
  } catch {
    return [];
  }
}

function AccountFavorites({ children, account, role }) {
  const canSave = role === "candidate" && Boolean(account);
  const mockKey =
    !IS_API && canSave
      ? `matchajob-favorites:${account}`
      : null;

  const { showToast } = useToast();

  const [favorites, setFavorites] = useState(() =>
    mockKey ? readMockFavorites(mockKey) : []
  );
  const favoritesRef = useRef(favorites);

  const [loadingFavorites, setLoadingFavorites] = useState(
    IS_API && canSave
  );
  const [favoritesLoaded, setFavoritesLoaded] = useState(!IS_API);
  const [favoritesError, setFavoritesError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [favoritesRevision, setFavoritesRevision] = useState(0);
  const [pendingIds, setPendingIds] = useState([]);

  const pendingRef = useRef(new Set());
  const reconcileRef = useRef(false);
  const requestsRef = useRef(new Set());
  const mountedRef = useRef(false);

  const updateFavorites = useCallback((change) => {
    const next = change(favoritesRef.current);
    favoritesRef.current = next;
    setFavorites(next);
  }, []);

  // Hủy request khi đổi tài khoản hoặc rời khỏi component.
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      for (const controller of requestsRef.current) {
        controller.abort();
      }
      requestsRef.current.clear();
    };
  }, []);

  // Giữ nguyên cơ chế localStorage khi chạy Mock Mode.
  useEffect(() => {
    if (IS_API) return undefined;

    if (!mockKey) {
      updateFavorites(() => []);
      return undefined;
    }

    const sync = (event) => {
      if (!event.key || event.key === mockKey) {
        updateFavorites(() => readMockFavorites(mockKey));
      }
    };

    window.addEventListener("storage", sync);

    return () => {
      window.removeEventListener("storage", sync);
    };
  }, [mockKey, updateFavorites]);

  // API Mode: lấy danh sách ID đã lưu từ Backend.
  useEffect(() => {
    if (!IS_API || !canSave) return undefined;

    const controller = new AbortController();

    setFavoritesLoaded(false);
    setLoadingFavorites(true);
    setFavoritesError("");

    savedJobsApi
      .ids({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;

        if (!Array.isArray(data?.jobIds)) {
          throw new Error(
            "Danh sách việc làm đã lưu không hợp lệ."
          );
        }

        updateFavorites(() => uniqueIds(data.jobIds));
        setFavoritesLoaded(true);
        setFavoritesRevision((version) => version + 1);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          updateFavorites(() => []);
          setFavoritesLoaded(false);
          setFavoritesError(
            error?.message || "Không tải được việc làm đã lưu."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingFavorites(false);
        }
      });

    return () => controller.abort();
  }, [canSave, refreshVersion, updateFavorites]);

  // Đồng bộ lại từ Backend khi quay lại tab/trình duyệt.
  useEffect(() => {
    if (!IS_API || !canSave) return undefined;

    const refresh = () => {
      if (pendingRef.current.size === 0) {
        setRefreshVersion((value) => value + 1);
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [canSave]);

  const retryFavorites = () => {
    if (
      IS_API &&
      canSave &&
      pendingRef.current.size === 0
    ) {
      setRefreshVersion((value) => value + 1);
    }
  };

  const toggleFavorite = (jobId) => {
    if (!role) {
      showToast(
        "Vui lòng đăng nhập tài khoản Ứng viên để lưu việc làm.",
        "warning"
      );
      return false;
    }

    if (!canSave) {
      showToast(
        "Chỉ tài khoản Ứng viên mới có thể lưu tin yêu thích.",
        "warning"
      );
      return false;
    }

    const id = String(jobId ?? "").trim();
    if (!id) return false;

    // Mock Mode: không làm thay đổi chức năng demo cũ.
    if (!IS_API) {
      const exists = favoritesRef.current.includes(id);

      const next = exists
        ? favoritesRef.current.filter((value) => value !== id)
        : [...favoritesRef.current, id];

      try {
        localStorage.setItem(mockKey, JSON.stringify(next));
        updateFavorites(() => next);

        showToast(
          exists ? "Đã bỏ lưu việc làm." : "Đã lưu việc làm."
        );

        return true;
      } catch {
        showToast(
          "Không lưu được. Kiểm tra bộ nhớ trình duyệt.",
          "danger"
        );
        return false;
      }
    }

    // Không cho thao tác khi chưa đồng bộ xong dữ liệu.
    if (!favoritesLoaded || loadingFavorites || favoritesError) {
      showToast(
        "Danh sách đã lưu chưa sẵn sàng. Hãy thử lại.",
        "warning"
      );
      return false;
    }

    // Chặn nhiều request đồng thời cho cùng một công việc.
    if (pendingRef.current.has(id)) {
      return false;
    }

    const wasSaved = favoritesRef.current.includes(id);
    const controller = new AbortController();

    pendingRef.current.add(id);
    requestsRef.current.add(controller);

    setPendingIds([...pendingRef.current]);

    // Optimistic update: đổi trạng thái trước để UI phản hồi ngay.
    updateFavorites((current) =>
      wasSaved
        ? current.filter((value) => value !== id)
        : [...current, id]
    );

    return (async () => {
      try {
        const response = wasSaved
          ? await savedJobsApi.remove(id, {
              signal: controller.signal
            })
          : await savedJobsApi.save(id, {
              signal: controller.signal
            });

        if (response?.saved !== !wasSaved) {
          throw new Error(
            "Máy chủ trả trạng thái lưu việc làm không hợp lệ."
          );
        }

        if (
          mountedRef.current &&
          !controller.signal.aborted
        ) {
          showToast(
            wasSaved
              ? "Đã bỏ lưu việc làm."
              : "Đã lưu việc làm."
          );
        }

        return true;
      } catch (error) {
        if (
          mountedRef.current &&
          !controller.signal.aborted
        ) {
          // Rollback: khôi phục đúng công việc gặp lỗi,
          // không làm mất thay đổi của công việc khác.
          updateFavorites((current) =>
            wasSaved
              ? uniqueIds([...current, id])
              : current.filter((value) => value !== id)
          );

          if (error?.status !== 401) {
            reconcileRef.current = true;
            showToast(
              "Không cập nhật được việc làm đã lưu. Hãy thử lại.",
              "danger"
            );
          }
        }

        return false;
      } finally {
        requestsRef.current.delete(controller);
        pendingRef.current.delete(id);

        if (mountedRef.current) {
          setPendingIds([...pendingRef.current]);
          // Always refresh the saved-job page when the operation finishes,
          // including saves whose ID was not on the currently visible page.
          setFavoritesRevision((version) => version + 1);
          // On failure the server may have committed before the response
          // was lost; reconcile IDs once all parallel writes have ended.
          if (pendingRef.current.size === 0 && reconcileRef.current) {
            reconcileRef.current = false;
            setRefreshVersion((version) => version + 1);
          }
        }
      }
    })();
  };

  return (
    <FavoritesContext.Provider
      value={{
        favorites,
        canSave,
        toggleFavorite,
        isFavorite: (id) =>
          canSave &&
          (!IS_API || (favoritesLoaded && !loadingFavorites && !favoritesError)) &&
          favorites.includes(String(id)),
        loadingFavorites,
        favoritesError,
        favoritesRevision,
        retryFavorites,
        isFavoritePending: (id) =>
          pendingIds.includes(String(id))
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
    role === "candidate"
      ? IS_API
        ? String(user?.id || "")
        : String(user?.email || "").trim().toLowerCase()
      : "";

  return (
    <AccountFavorites
      key={`${IS_API ? "api" : "mock"}:${role || "anonymous"}:${account}`}
      account={account ? `candidate:${account}` : ""}
      role={role}
    >
      {children}
    </AccountFavorites>
  );
}

export const useFavorites = () => useContext(FavoritesContext);
