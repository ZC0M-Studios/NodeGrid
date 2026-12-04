// @anchor(arch) #26 3e362c3c-d2ec-4631-b8a4-9cd718d1ed30 | Theme tokens | THEMES is the single source of truth for UI colours; applyTheme() emits them as CSS custom properties on <html> and exposes them to canvas code through getThemeColor(). Semantic surface tokens cover hover, buttons, terminal output, plots, selection and scrollbars; explicit canvas/plot settings still override them.
// ============================================================
// THEMES — token table behind the CSS custom-property layer.
// ============================================================
//
// Every token is emitted on document.documentElement as `--<token>` (for example
// `bg-app` → `--bg-app`) and read from JS via getThemeColor().
//
// Extension points (later phases):
//   * User themes: merge saved token maps into THEMES before applyTheme() runs.
//   * Overrides: call applyTheme() with a theme id whose entry was cloned and patched.
//   * New tokens: add the key to both themes. The `:root` block in
//     style-base.scss/.css only mirrors THEMES.dark so the first paint is not
//     colourless; keep the two in sync.
//   * Colour editor (later phase): the semantic surface tokens under the core
//     palette (hover, buttons, terminal, plot, selection, scrollbars) are the
//     intended editing surface rather than one-off component colours.
// ============================================================

const THEME_DEFAULT_ID = "dark";

const THEMES = {
  dark: {
    "bg-app": "#040609",
    "bg-panel": "rgba(10, 13, 18, 0.94)",
    "bg-elevated": "rgba(20, 24, 30, 0.95)",
    "bg-input": "rgba(0, 0, 0, 0.5)",
    "bg-hover": "rgba(0, 220, 130, 0.08)",
    "bg-selected": "rgba(0, 220, 130, 0.18)",
    "bg-active": "rgba(0, 220, 130, 0.15)",
    "fg-primary": "#d4d8e0",
    "fg-secondary": "#cfd5dc",
    "fg-muted": "#8893a0",
    "fg-hover": "#ffffff",
    "fg-disabled": "#8893a0",
    border: "#444444",
    "border-subtle": "#333333",
    "border-hover": "#00dc82",
    "border-focus": "rgba(0, 220, 130, 0.8)",
    accent: "#00dc82",
    "accent-hover": "#43e08a",
    "accent-muted": "rgba(0, 220, 130, 0.3)",
    "canvas-bg": "#040609",
    "grid-color": "#00dc82",
    error: "#ff6b6b",
    warning: "#ffb300",
    success: "#43e08a",
    "button-bg": "rgba(30, 36, 44, 0.8)",
    "button-bg-hover": "rgba(0, 220, 130, 0.12)",
    "button-border": "#444444",
    "terminal-bg": "rgba(10, 13, 18, 0.94)",
    "terminal-fg": "#d8e8d8",
    "terminal-error": "#ffb0b0",
    "terminal-warn": "#ffd479",
    "terminal-success": "#43e08a",
    "plot-bg": "#10131a",
    "plot-grid": "#1f4a38",
    "plot-series": "#00dc82",
    "selection-bg": "rgba(0, 220, 130, 0.15)",
    "selection-border": "rgba(0, 220, 130, 0.95)",
    "scrollbar-thumb": "rgba(0, 220, 130, 0.35)",
    "scrollbar-track": "rgba(0, 0, 0, 0.25)",
  },
  light: {
    "bg-app": "#e9ebee",
    "bg-panel": "rgba(245, 248, 250, 0.97)",
    "bg-elevated": "rgba(250, 252, 255, 0.97)",
    "bg-input": "#ffffff",
    "bg-hover": "rgba(0, 150, 100, 0.08)",
    "bg-selected": "rgba(0, 150, 100, 0.12)",
    "bg-active": "rgba(0, 150, 100, 0.15)",
    "fg-primary": "#1a1d24",
    "fg-secondary": "#333842",
    "fg-muted": "#555c66",
    "fg-hover": "#000000",
    "fg-disabled": "#8893a0",
    border: "#cccccc",
    "border-subtle": "rgba(0, 0, 0, 0.1)",
    "border-hover": "#009664",
    "border-focus": "rgba(0, 150, 100, 0.8)",
    accent: "#009664",
    "accent-hover": "#00825a",
    "accent-muted": "rgba(0, 150, 100, 0.3)",
    "canvas-bg": "#eef2f5",
    "grid-color": "#009664",
    error: "#c02020",
    warning: "#b26a00",
    success: "#1a7a3c",
    "button-bg": "rgba(250, 250, 250, 0.8)",
    "button-bg-hover": "rgba(0, 150, 100, 0.10)",
    "button-border": "#cccccc",
    "terminal-bg": "rgba(250, 252, 255, 0.94)",
    "terminal-fg": "#2a2f3a",
    "terminal-error": "#c02020",
    "terminal-warn": "#ffd479",
    "terminal-success": "#1a7a3c",
    "plot-bg": "#10131a",
    "plot-grid": "#1f4a38",
    "plot-series": "#00dc82",
    "selection-bg": "rgba(0, 150, 100, 0.15)",
    "selection-border": "rgba(0, 150, 100, 0.95)",
    "scrollbar-thumb": "rgba(0, 150, 100, 0.35)",
    "scrollbar-track": "rgba(0, 0, 0, 0.06)",
  },
};

const THEME_TOKENS = Object.keys(THEMES[THEME_DEFAULT_ID]);

let currentThemeId = THEME_DEFAULT_ID;

function getTheme(themeId) {
  return THEMES[themeId] || THEMES[THEME_DEFAULT_ID];
}

function getCurrentThemeId() {
  return currentThemeId;
}

// Resolve the active theme, preferring the live `theme` setting so callers stay
// correct even before applyTheme() has run (for example during settings render).
function resolveTheme(themeId) {
  if (themeId && THEMES[themeId]) return THEMES[themeId];
  if (typeof getSetting === "function") {
    const stored = getSetting("theme");
    if (stored && THEMES[stored]) return THEMES[stored];
  }
  return getTheme(currentThemeId);
}

function getThemeColor(token, themeId) {
  const theme = resolveTheme(themeId);
  const value = theme[token];
  if (typeof value === "string" && value) return value;
  return THEMES[THEME_DEFAULT_ID][token] || "";
}

function applyTheme(themeId) {
  const id = THEMES[themeId] ? themeId : THEME_DEFAULT_ID;
  const theme = THEMES[id];
  currentThemeId = id;

  const root =
    typeof document !== "undefined" ? document.documentElement : null;
  if (root) {
    const style = root.style;
    if (style && typeof style.setProperty === "function") {
      for (const token of THEME_TOKENS) {
        style.setProperty("--" + token, getThemeColor(token, id));
      }
    }
    if (typeof root.setAttribute === "function") {
      root.setAttribute("data-theme", id);
    }
  }

  if (typeof window !== "undefined" && window.dispatchEvent) {
    try {
      if (typeof CustomEvent === "function") {
        window.dispatchEvent(
          new CustomEvent("nodegroid:theme-changed", {
            detail: { id: id, theme: theme },
          }),
        );
      }
    } catch (e) {
      /* CustomEvent unavailable only in exotic test harnesses */
    }
  }

  return theme;
}
