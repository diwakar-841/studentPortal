const KEY = "theme";
const MODES = ["system", "light", "dark"];

export const THEME_LABELS = { system: "System", light: "Light", dark: "Dark" };

export const getTheme = () => {
  try {
    const stored = localStorage.getItem(KEY);

    return MODES.includes(stored) ? stored : "system";
  } catch {
    return "system";
  }
};

export const applyTheme = (mode) => {
  const root = document.documentElement;

  if (mode === "light" || mode === "dark") root.dataset.theme = mode;
  else delete root.dataset.theme;
};

export const nextTheme = (mode) => MODES[(MODES.indexOf(mode) + 1) % MODES.length];

export const saveTheme = (mode) => {
  applyTheme(mode);

  try {
    localStorage.setItem(KEY, mode);
  } catch {
    return;
  }
};
