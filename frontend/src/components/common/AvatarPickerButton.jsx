import { useId, useRef, useState } from "react";
import Spinner from "react-bootstrap/Spinner";
import { validateImageFile, formatImageUploadError } from "./imageFileValidation";

/**
 * AvatarPickerButton — Ảnh (avatar, logo, ảnh bìa) có thể bấm trực tiếp để đổi.
 * Bấm (hoặc Enter/Space khi focus) mở ngay hộp chọn tệp của máy; chọn xong là tải lên luôn.
 * Kiểm tra JPG/PNG/WebP ≤ 5 MB phía client; lỗi được trả qua onError (chuỗi tiếng Việt).
 *
 * Mặc định là avatar tròn. Truyền `children` để tự vẽ nội dung (ví dụ ảnh bìa),
 * `className`/`style` để đổi hình dạng, `overlayText` để hiện chữ cạnh biểu tượng máy ảnh.
 */
export default function AvatarPickerButton({
  id,
  imageUrl = "",
  fallbackText = "",
  alt = "Ảnh đại diện",
  size = 60,
  disabled = false,
  ariaLabel = "Đổi ảnh đại diện",
  inputLabel = "Ảnh đại diện",
  title = "Nhấn để đổi ảnh đại diện (JPG, PNG hoặc WebP, tối đa 5 MB)",
  overlayText = "",
  className = "",
  style,
  children,
  onUpload,
  onError
}) {
  const fallbackId = useId();
  const inputId = id || `${fallbackId}-image`;
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const isDisabled = disabled || uploading;
  const isCustom = children !== undefined;

  const openPicker = () => {
    if (isDisabled) return;
    inputRef.current?.click();
  };

  const handleChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const validationError = validateImageFile(file);
    if (validationError) {
      onError?.(validationError);
      return;
    }

    onError?.("");
    setUploading(true);
    try {
      await onUpload?.(file);
    } catch (err) {
      onError?.(formatImageUploadError(err));
    } finally {
      setUploading(false);
    }
  };

  const sizeStyle = isCustom
    ? {}
    : { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.37)}px` };

  return (
    <>
      <button
        type="button"
        className={`mj-avatar-picker ${isCustom ? "" : "rounded-circle flex-shrink-0"} ${className}`.trim()}
        style={{ ...sizeStyle, ...style }}
        onClick={openPicker}
        disabled={isDisabled}
        aria-label={ariaLabel}
        aria-busy={uploading || undefined}
        title={title}
      >
        {isCustom
          ? children
          : imageUrl
            ? <img src={imageUrl} alt={alt} className="mj-avatar-picker__img" />
            : <span aria-hidden="true">{fallbackText}</span>}
        <span className="mj-avatar-picker__overlay" aria-hidden="true">
          {uploading ? (
            <Spinner animation="border" size="sm" />
          ) : (
            <i className="bi bi-camera-fill"></i>
          )}
          {overlayText && <span className="ms-2 small fw-semibold">{overlayText}</span>}
        </span>
      </button>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label={inputLabel}
        className="d-none"
        tabIndex={-1}
        disabled={isDisabled}
        onChange={handleChange}
      />
    </>
  );
}
