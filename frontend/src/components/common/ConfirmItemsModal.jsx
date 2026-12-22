import { useEffect, useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import Button from "react-bootstrap/Button";
import Alert from "react-bootstrap/Alert";
import Spinner from "react-bootstrap/Spinner";

function capitalizeFirst(text) {
  const str = String(text || "").trim();
  if (!str) return "";
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function inferActionVerb(confirmLabel) {
  const trimmed = String(confirmLabel || "").trim();
  if (!trimmed) return "Xóa";
  return trimmed.split(/\s+/)[0] || "Xóa";
}

/**
 * ConfirmItemsModal — Modal xác nhận thao tác trên 1 hoặc nhiều mục (xóa tin, hủy lịch…).
 * - 1 mục: hiển thị tên mục, thông tin phụ, cảnh báo hậu quả, nút "Hủy" (focus mặc định) và nút xác nhận.
 * - Nhiều mục: duyệt tuần tự từng mục ("Tin 1/3") với nút "Giữ lại", "Xóa tin này" và "Xóa tất cả N tin".
 *   Bước cuối tóm tắt "Sẽ xóa X tin, giữ lại Y tin" và gọi onConfirm MỘT lần duy nhất.
 */
export default function ConfirmItemsModal({
  show = false,
  items = [],
  itemNoun = "tin",
  confirmLabel = "Xóa tin",
  actionVerb,
  confirmOneLabel,
  confirmAllLabel,
  warningText = "Thao tác này không thể hoàn tác.",
  danger = true,
  onConfirm,
  onHide
}) {
  const safeList = Array.isArray(items) ? items : [];
  const totalCount = safeList.length;
  const isSingle = totalCount === 1;

  const verb = actionVerb || inferActionVerb(confirmLabel);
  const verbLower = verb.toLowerCase();
  const nounHeading = capitalizeFirst(itemNoun);

  const perItemLabel = confirmOneLabel || `${confirmLabel} này`;
  const allItemsLabel = confirmAllLabel || `${verb} tất cả ${totalCount} ${itemNoun}`;

  const itemsSignature = `${show ? "1" : "0"}:${safeList.map((it) => String(it?.id ?? "")).join("|")}`;

  const [sessionState, setSessionState] = useState(() => ({
    signature: itemsSignature,
    stepIndex: 0,
    markedIds: [],
    keptIds: [],
    reviewDone: false,
    error: ""
  }));
  const [submitting, setSubmitting] = useState(false);
  const [prevShow, setPrevShow] = useState(show);

  // Mỗi lần modal mở lại là một phiên mới: bỏ mọi quyết định giữ/xóa của lần mở trước,
  // kể cả khi danh sách mục không đổi.
  if (prevShow !== show) {
    setPrevShow(show);
    if (show) {
      setSessionState({
        signature: itemsSignature,
        stepIndex: 0,
        markedIds: [],
        keptIds: [],
        reviewDone: false,
        error: ""
      });
    }
  }

  const safeButtonRef = useRef(null);

  const activeState =
    sessionState.signature === itemsSignature
      ? sessionState
      : {
          signature: itemsSignature,
          stepIndex: 0,
          markedIds: [],
          keptIds: [],
          reviewDone: false,
          error: ""
        };

  const { stepIndex, markedIds, keptIds, reviewDone, error } = activeState;

  const setError = (nextError) => {
    setSessionState((prev) => ({
      ...(prev.signature === itemsSignature ? prev : activeState),
      signature: itemsSignature,
      error: nextError
    }));
  };

  useEffect(() => {
    if (!show) return undefined;
    const timer = setTimeout(() => {
      safeButtonRef.current?.focus?.();
    }, 0);
    return () => clearTimeout(timer);
  }, [show, stepIndex, reviewDone]);

  const handleClose = () => {
    if (submitting) return;
    onHide?.();
  };

  const executeConfirm = async (ids) => {
    if (submitting || !Array.isArray(ids) || ids.length === 0) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await onConfirm?.(ids);
      if (result === false) {
        setError(`Không thể ${verbLower} ${itemNoun}. Vui lòng thử lại.`);
        return;
      }
      onHide?.();
    } catch (err) {
      setError(err?.message || `Không thể ${verbLower} ${itemNoun}. Vui lòng thử lại.`);
    } finally {
      setSubmitting(false);
    }
  };

  const advanceStep = (nextMarked, nextKept) => {
    setSessionState({
      signature: itemsSignature,
      stepIndex: stepIndex + 1 >= totalCount ? stepIndex : stepIndex + 1,
      markedIds: nextMarked,
      keptIds: nextKept,
      reviewDone: stepIndex + 1 >= totalCount,
      error: ""
    });
  };

  const currentItem = safeList[stepIndex] || null;
  const singleItem = safeList[0] || null;

  const handleKeepCurrent = () => {
    if (submitting || !currentItem) return;
    advanceStep(markedIds, [...keptIds, currentItem.id]);
  };

  const handleMarkCurrent = () => {
    if (submitting || !currentItem) return;
    advanceStep([...markedIds, currentItem.id], keptIds);
  };

  const handleRestartReview = () => {
    if (submitting) return;
    setSessionState({
      signature: itemsSignature,
      stepIndex: 0,
      markedIds: [],
      keptIds: [],
      reviewDone: false,
      error: ""
    });
  };

  const markedItems = safeList.filter((it) => markedIds.includes(it.id));

  const modalTitle = isSingle
    ? `Xác nhận ${confirmLabel.toLowerCase()}`
    : reviewDone
      ? `Xác nhận ${verbLower} ${markedIds.length} ${itemNoun}`
      : `Xác nhận ${verbLower} ${totalCount} ${itemNoun}`;

  return (
    <Modal
      show={show && totalCount > 0}
      onHide={handleClose}
      centered
      keyboard={!submitting}
      backdrop={submitting ? "static" : true}
      contentClassName="emp-modal-scope"
      onEntered={() => safeButtonRef.current?.focus?.()}
    >
      <Modal.Header closeButton={!submitting}>
        <Modal.Title
          as="h3"
          className={`h6 fw-bold mb-0 d-flex align-items-center gap-2 ${
            danger ? "text-danger" : "text-success"
          }`}
        >
          <i
            className={`bi ${
              danger ? "bi-exclamation-triangle-fill" : "bi-question-circle-fill"
            }`}
            aria-hidden="true"
          />
          <span>{modalTitle}</span>
        </Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {error && (
          <Alert variant="danger" role="alert" className="py-2 px-3 small mb-3">
            <i className="bi bi-exclamation-circle me-1" aria-hidden="true" />
            {error}
          </Alert>
        )}

        {isSingle && singleItem && (
          <>
            <div className="p-3 rounded-3 bg-surface-2 border mb-3">
              <div className="fw-bold text-body">{singleItem.title}</div>
              {singleItem.meta && (
                <div className="small text-muted mt-1">{singleItem.meta}</div>
              )}
            </div>
            <p className="small text-muted mb-0">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              {warningText}
            </p>
          </>
        )}

        {!isSingle && !reviewDone && currentItem && (
          <>
            <div className="d-flex justify-content-between align-items-center mb-2 gap-2">
              <span className="fw-semibold small text-body">
                {nounHeading} {stepIndex + 1}/{totalCount}
              </span>
              {(markedIds.length > 0 || keptIds.length > 0) && (
                <span className="small text-muted">
                  Đánh dấu {verbLower}: <strong>{markedIds.length}</strong> · Giữ lại:{" "}
                  <strong>{keptIds.length}</strong>
                </span>
              )}
            </div>

            <div className="p-3 rounded-3 bg-surface-2 border mb-3">
              <div className="fw-bold text-body">{currentItem.title}</div>
              {currentItem.meta && (
                <div className="small text-muted mt-1">{currentItem.meta}</div>
              )}
            </div>

            <p className="small text-muted mb-0">
              <i className="bi bi-info-circle me-1" aria-hidden="true" />
              {warningText}
            </p>
          </>
        )}

        {!isSingle && reviewDone && (
          <>
            <div className="p-3 rounded-3 bg-surface-2 border mb-3">
              <div className="fw-bold text-body">
                Sẽ {verbLower} {markedIds.length} {itemNoun}, giữ lại {keptIds.length} {itemNoun}
              </div>
              {markedItems.length > 0 ? (
                <ul className="small text-muted mb-0 mt-2 ps-3">
                  {markedItems.map((it) => (
                    <li key={it.id} className="mb-1">
                      <span className="text-body fw-medium">{it.title}</span>
                      {it.meta ? ` — ${it.meta}` : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="small text-muted mt-1">
                  Không có {itemNoun} nào được chọn để {verbLower}
                </div>
              )}
            </div>

            {markedItems.length > 0 && (
              <p className="small text-muted mb-0">
                <i className="bi bi-info-circle me-1" aria-hidden="true" />
                {warningText}
              </p>
            )}
          </>
        )}
      </Modal.Body>

      <Modal.Footer className="d-flex flex-wrap justify-content-between align-items-center gap-2">
        {isSingle && singleItem && (
          <div className="d-flex justify-content-end gap-2 w-100">
            <Button
              ref={safeButtonRef}
              type="button"
              variant="outline-secondary"
              size="sm"
              disabled={submitting}
              onClick={handleClose}
              aria-label="Hủy thao tác"
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant={danger ? "danger" : "success"}
              size="sm"
              className="fw-bold d-inline-flex align-items-center gap-1"
              disabled={submitting}
              onClick={() => executeConfirm([singleItem.id])}
              aria-label={`${confirmLabel} ${singleItem.title}`}
            >
              {submitting ? (
                <>
                  <Spinner animation="border" size="sm" aria-hidden="true" />
                  <span>Đang xử lý…</span>
                </>
              ) : (
                confirmLabel
              )}
            </Button>
          </div>
        )}

        {!isSingle && !reviewDone && currentItem && (
          <>
            <Button
              type="button"
              variant={danger ? "danger" : "success"}
              size="sm"
              className="fw-bold d-inline-flex align-items-center gap-1"
              disabled={submitting}
              onClick={() => executeConfirm(safeList.map((it) => it.id))}
              aria-label={allItemsLabel}
            >
              {submitting ? (
                <>
                  <Spinner animation="border" size="sm" aria-hidden="true" />
                  <span>Đang xử lý…</span>
                </>
              ) : (
                allItemsLabel
              )}
            </Button>

            <div className="d-flex gap-2 ms-auto">
              <Button
                ref={safeButtonRef}
                type="button"
                variant="outline-secondary"
                size="sm"
                disabled={submitting}
                onClick={handleKeepCurrent}
                aria-label={`Giữ lại ${currentItem.title}`}
              >
                Giữ lại
              </Button>
              <Button
                type="button"
                variant={danger ? "outline-danger" : "outline-success"}
                size="sm"
                className="fw-semibold"
                disabled={submitting}
                onClick={handleMarkCurrent}
                aria-label={`${perItemLabel}: ${currentItem.title}`}
              >
                {perItemLabel}
              </Button>
            </div>
          </>
        )}

        {!isSingle && reviewDone && (
          <>
            <Button
              type="button"
              variant="outline-secondary"
              size="sm"
              disabled={submitting}
              onClick={handleRestartReview}
              aria-label="Duyệt lại danh sách"
            >
              Duyệt lại
            </Button>

            <div className="d-flex gap-2 ms-auto">
              <Button
                ref={safeButtonRef}
                type="button"
                variant="outline-secondary"
                size="sm"
                disabled={submitting}
                onClick={handleClose}
                aria-label="Hủy và đóng hộp thoại"
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant={danger ? "danger" : "success"}
                size="sm"
                className="fw-bold d-inline-flex align-items-center gap-1"
                disabled={submitting || markedIds.length === 0}
                onClick={() => executeConfirm(markedIds)}
                aria-label={`Xác nhận ${verbLower} ${markedIds.length} ${itemNoun}`}
              >
                {submitting ? (
                  <>
                    <Spinner animation="border" size="sm" aria-hidden="true" />
                    <span>Đang xử lý…</span>
                  </>
                ) : (
                  `Xác nhận ${verbLower} ${markedIds.length} ${itemNoun}`
                )}
              </Button>
            </div>
          </>
        )}
      </Modal.Footer>
    </Modal>
  );
}
