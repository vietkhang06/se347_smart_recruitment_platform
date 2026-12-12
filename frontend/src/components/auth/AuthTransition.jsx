/**
 * Wrapper animation chuẩn cho cụm trang Authentication (200–300ms, GPU-only transform + opacity).
 * - mode="screen": slide nhẹ dọc + fade khi chuyển màn hình (Login -> Forgot Password).
 * - mode="form": slide ngang khi chuyển giữa các bước / màn hình (direction: "forward" | "backward").
 * - mode="fade": fade nhẹ khi chuyển OTP -> Success mà không gây gián đoạn bố cục.
 * - Tự động tắt chuyển động khi người dùng bật prefers-reduced-motion.
 */
export default function AuthTransition({
  children,
  mode = "screen",
  direction = "forward",
  transitionKey,
  className = ""
}) {
  const modeClass =
    mode === "fade"
      ? "auth-transition--fade"
      : mode === "form"
        ? direction === "backward"
          ? "auth-transition--form-backward"
          : "auth-transition--form-forward"
        : "auth-transition--screen";

  return (
    <div
      key={transitionKey}
      className={`auth-transition ${modeClass} ${className}`.trim()}
      data-transition-mode={mode}
      data-transition-direction={mode === "form" ? direction : undefined}
    >
      {children}
    </div>
  );
}
