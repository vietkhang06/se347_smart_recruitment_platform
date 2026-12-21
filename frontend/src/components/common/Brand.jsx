import { useTheme } from "../../context/ThemeContext";

export default function Brand({ size, variant, className = "" }) {
  const theme = useTheme()?.theme ?? "light";
  const version = variant ?? theme;
  return (
    <img
      className={`matchajob-brand ${className}`.trim()}
      src={`/brand/matchajob-${version}.svg`}
      alt="MatchaJob"
      height={size}
      width={version === "mark" ? size : Math.round(size * 1164 / 232)}
    />
  );
}
