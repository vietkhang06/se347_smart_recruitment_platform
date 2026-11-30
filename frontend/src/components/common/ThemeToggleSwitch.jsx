import { useTheme } from "../../context/ThemeContext";

export default function ThemeToggleSwitch({ className = "" }) {
  const { theme = "light", toggleTheme } = useTheme() || {};
  if (!toggleTheme) return null;

  return (
    <button
      type="button"
      className={`theme-toggle-switch ${theme === "dark" ? "is-dark" : "is-light"} ${className}`.trim()}
      onClick={toggleTheme}
      aria-label="Chuyển chế độ sáng / tối"
      title={
        theme === "dark"
          ? "Chuyển sang Giao diện Sáng"
          : "Chuyển sang Giao diện Tối"
      }
    >
      <span className="theme-toggle-track">
        <i className="bi bi-sun-fill theme-icon-sun" aria-hidden="true"></i>
        <i className="bi bi-moon-stars-fill theme-icon-moon" aria-hidden="true"></i>
      </span>
      <span className="theme-toggle-thumb">
        {theme === "dark" ? (
          <i className="bi bi-moon-stars-fill" aria-hidden="true"></i>
        ) : (
          <i className="bi bi-sun-fill" aria-hidden="true"></i>
        )}
      </span>
    </button>
  );
}
