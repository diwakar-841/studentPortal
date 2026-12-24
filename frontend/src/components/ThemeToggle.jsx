import { useState } from "react";
import { THEME_LABELS, getTheme, nextTheme, saveTheme } from "../theme.js";

export default function ThemeToggle() {
  const [mode, setMode] = useState(getTheme);

  const change = () => {
    const next = nextTheme(mode);
    saveTheme(next);
    setMode(next);
  };

  return (
    <button type="button" className="theme-toggle" onClick={change}>
      Theme: {THEME_LABELS[mode]}
    </button>
  );
}
