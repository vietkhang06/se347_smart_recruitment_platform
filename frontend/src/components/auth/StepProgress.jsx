/**
 * Hiển thị tiến trình các bước cho luồng Authentication nhiều bước.
 * - orientation="vertical": dùng trên panel trái xanh Matcha.
 * - orientation="horizontal": dùng trên đầu form (Desktop & Mobile), hỗ trợ thanh tiến trình trực quan (`showBar`).
 * Trạng thái:
 * - Completed: màu xanh Matcha (#128052) + icon check outline.
 * - Active: xanh đậm (#0B5838) nổi bật.
 * - Upcoming: xám trung tính (#DCE3DF / #64746C).
 */
export default function StepProgress({
  steps = [],
  activeStep = 0,
  orientation = "vertical",
  variant = "default",
  showBar = false,
  ariaLabel = "Tiến trình thực hiện",
  className = ""
}) {
  if (!Array.isArray(steps) || steps.length === 0) {
    return null;
  }

  const clampedActive = Math.max(0, Math.min(activeStep, steps.length - 1));
  const orientationClass =
    orientation === "horizontal" ? "auth-steps--horizontal" : "auth-steps--vertical";
  const variantClass = variant === "on-brand" ? "auth-steps--on-brand" : "";
  const percent = Math.round(((clampedActive + 1) / steps.length) * 100);

  return (
    <div className={`auth-steps-wrapper ${className}`.trim()}>
      <ol
        className={`auth-steps ${orientationClass} ${variantClass}`.trim()}
        aria-label={ariaLabel}
      >
        {steps.map((step, index) => {
          const isCompleted = index < clampedActive;
          const isActive = index === clampedActive;
          const stateClass = isCompleted
            ? "is-completed"
            : isActive
              ? "is-active"
              : "is-upcoming";

          return (
            <li
              key={step.id || step.title || index}
              className={`auth-step-item ${stateClass}`}
              aria-current={isActive ? "step" : undefined}
              data-step-state={isCompleted ? "completed" : isActive ? "active" : "upcoming"}
            >
              <span className="auth-step-indicator" aria-hidden="true">
                {isCompleted ? (
                  <i className="bi bi-check2" />
                ) : isActive && orientation === "vertical" ? (
                  <span className="auth-step-dot" />
                ) : (
                  <span>{index + 1}</span>
                )}
              </span>
              <div className="auth-step-meta">
                {step.prefix && <span className="auth-step-prefix">{step.prefix}</span>}
                <span className="auth-step-title">{step.title}</span>
                {step.description && (
                  <span className="auth-step-desc">{step.description}</span>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {showBar && (
        <div
          className="auth-step-bar-track"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Hoàn thành ${percent}%`}
        >
          <div className="auth-step-bar-fill" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}
