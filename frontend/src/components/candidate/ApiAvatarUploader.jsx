import { useEffect, useRef, useState } from "react";
import { Alert, Button } from "react-bootstrap";
import { AUTH_EVENTS } from "../../services/authPolicy";
import {
  candidateAvatarApi,
  resolveBackendAvatarUrl
} from "../../services/candidateAvatarApi";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

export default function ApiAvatarUploader({ user }) {
  const [selection, setSelection] = useState(null);
  const [savedUrl, setSavedUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selectedRef = useRef(null);
  const requestRef = useRef(null);

  useEffect(() => {
    const selected = selectedRef;
    const request = requestRef;
    return () => {
      request.current?.abort();
      if (selected.current?.url) URL.revokeObjectURL(selected.current.url);
    };
  }, []);

  const imageUrl = selection?.url ||
    (savedUrl === null ? resolveBackendAvatarUrl(user?.avatarUrl) : savedUrl);

  function clearSelection() {
    if (selectedRef.current?.url) {
      URL.revokeObjectURL(selectedRef.current.url);
    }
    selectedRef.current = null;
    setSelection(null);
  }

  function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    setError("");
    setNotice("");

    if (!ALLOWED_MIME.has(file.type) || file.size === 0 || file.size > MAX_BYTES) {
      setError("Chỉ nhận ảnh JPG, PNG hoặc WebP, dung lượng tối đa 5 MB.");
      return;
    }

    const url = URL.createObjectURL(file);
    clearSelection();
    selectedRef.current = { file, url };
    setSelection(selectedRef.current);
  }

  async function saveAvatar() {
    if (!selection || busy) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const uploaded = await candidateAvatarApi.uploadAvatar(selection.file, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      const updated = await candidateAvatarApi.bindAvatar(uploaded?.id, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      // Chi xac nhan thanh cong khi Backend tra URL avatar da bind.
      const nextUrl = resolveBackendAvatarUrl(updated?.avatar_url || updated?.avatarUrl);
      if (!nextUrl) {
        throw new Error("Máy chủ chưa xác nhận ảnh đại diện mới. Ảnh cũ được giữ nguyên.");
      }
      setSavedUrl(nextUrl);
      clearSelection();
      setNotice("Đã cập nhật ảnh đại diện.");
      // AuthProvider sẽ GET /users/me và cập nhật avatar trong Header.
      window.dispatchEvent(new Event(AUTH_EVENTS.AUTH_CHANGED));
    } catch (cause) {
      if (!controller.signal.aborted) {
        // Bind/upload that fails must not leave an unsaved preview visible.
        clearSelection();
        setError(cause?.message || "Không thể cập nhật ảnh đại diện. Hãy thử lại.");
      }
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function removeAvatar() {
    if (busy) return;
    if (selection) clearSelection();
    const controller = new AbortController();
    requestRef.current = controller;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      await candidateAvatarApi.clearAvatar({ signal: controller.signal });
      if (controller.signal.aborted) return;
      setSavedUrl("");
      setNotice("Đã xóa ảnh đại diện.");
      window.dispatchEvent(new Event(AUTH_EVENTS.AUTH_CHANGED));
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause?.message || "Không thể xóa ảnh đại diện. Hãy thử lại.");
      }
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section aria-label="Quản lý ảnh đại diện" className="mb-4">
      <h2 className="h6 fw-bold">Ảnh đại diện</h2>
      <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={selection ? "Xem trước ảnh đại diện" : "Ảnh đại diện hiện tại"}
            className="rounded-circle border"
            width="72"
            height="72"
            style={{ objectFit: "cover" }}
          />
        ) : (
          <span
            className="rounded-circle border d-inline-flex align-items-center justify-content-center text-secondary"
            style={{ width: 72, height: 72 }}
            aria-label="Chưa có ảnh đại diện"
          >
            <i className="bi bi-person-fill fs-3" aria-hidden="true" />
          </span>
        )}
        <div className="small text-muted">
          JPG, PNG hoặc WebP, tối đa 5 MB. Chọn ảnh để xem trước, sau đó bấm Lưu ảnh.
        </div>
      </div>
      <label className="btn btn-sm btn-outline-success mb-2 me-2">
        Chọn ảnh
        <input
          aria-label="Chọn ảnh đại diện"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="visually-hidden"
          disabled={busy}
          onChange={choose}
        />
      </label>
      {selection && (
        <>
          <Button size="sm" className="mb-2 me-2" variant="success" disabled={busy} onClick={saveAvatar}>
            {busy ? "Đang lưu…" : "Lưu ảnh"}
          </Button>
          <Button size="sm" className="mb-2 me-2" variant="outline-secondary" disabled={busy} onClick={clearSelection}>
            Hủy chọn
          </Button>
        </>
      )}
      {!selection && imageUrl && (
        <Button size="sm" className="mb-2 me-2" variant="outline-danger" disabled={busy} onClick={removeAvatar}>
          {busy ? "Đang xử lý…" : "Xóa ảnh hiện tại"}
        </Button>
      )}
      {busy && <div role="status" className="small">Đang cập nhật ảnh đại diện…</div>}
      {error && <Alert variant="danger" role="alert" className="mt-2 py-2">{error}</Alert>}
      {notice && <Alert variant="success" role="status" className="mt-2 py-2">{notice}</Alert>}
    </section>
  );
}
