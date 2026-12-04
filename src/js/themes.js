// @anchor(arch) #26 3e362c3c-d2ec-4631-b8a4-9cd718d1ed30 | Theme tokens | THEMES is the single source of truth for UI colours; applyTheme() emits them as CSS custom properties on <html> and exposes them to canvas code through getThemeColor(). Semantic surface tokens cover hover, buttons, terminal output, plots, selection and scrollbars; explicit canvas/plot settings still override them. User themes (Phase 3) merge a stored colour map over the last selected built-in theme; JSON import/export lives in this module. Partial overrides (Phase 4) merge a sanitised token map on top of the resolved base theme. Phase 5 adds THEME_EDITOR_TOKENS (curated token/label/group metadata for the Appearance colour editor) and themeColorToHex() for the <input type="color"> swatches.
// ============================================================
// THEMES — token table behind the CSS custom-property layer.
// ============================================================
//
// Every token is emitted on document.documentElement as `--<token>` (for example
// `bg-app` → `--bg-app`) and read from JS via getThemeColor().
//
// Extension points:
//   * User themes: stored in localStorage, merged over the last selected
//     built-in theme by mergeUserTheme() before applyTheme() emits tokens.
//   * Partial overrides: the `themeOverrides` setting is a flat token map
//     merged after the base (or user) theme by mergeThemeOverrides(). Use
//     setThemeOverride()/clearThemeOverrides() as the write hooks.
//   * New tokens: add the key to both themes. The `:root` block in
//     style-base.scss/.css only mirrors THEMES.dark so the first paint is not
//     colourless; keep the two in sync.
//   * Colour editor (Phase 5): THEME_EDITOR_TOKENS below is the curated list
//     rendered by Settings ▸ Appearance. It is hard-coded for now; a later
//     phase can derive it from THEME_TOKENS plus per-token metadata (label,
//     group, alpha support) instead of maintaining the list by hand. Add a
//     per-theme `base` field in mergeUserTheme() when inheritance becomes
//     user-selectable.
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

// ------------------------------------------------------------
// Colour editor metadata (Phase 5).
// The Appearance tab exposes this curated subset so the editor stays compact.
// A later phase can derive the list from THEME_TOKENS plus per-token metadata
// (label, group, alpha support) instead of maintaining it by hand.
// ------------------------------------------------------------

const THEME_EDITOR_TOKENS = [
  { token: "bg-app", label: "App background", group: "Backgrounds" },
  { token: "bg-panel", label: "Panel background", group: "Backgrounds" },
  { token: "bg-elevated", label: "Elevated surface", group: "Backgrounds" },
  { token: "bg-input", label: "Input background", group: "Backgrounds" },
  { token: "fg-primary", label: "Primary text", group: "Foregrounds" },
  { token: "fg-secondary", label: "Secondary text", group: "Foregrounds" },
  { token: "fg-muted", label: "Muted text", group: "Foregrounds" },
  { token: "accent", label: "Accent", group: "Accent" },
  { token: "accent-hover", label: "Accent hover", group: "Accent" },
  { token: "border", label: "Border", group: "Borders" },
  { token: "border-subtle", label: "Subtle border", group: "Borders" },
  { token: "canvas-bg", label: "Canvas background", group: "Canvas" },
  { token: "grid-color", label: "Grid color", group: "Canvas" },
  { token: "terminal-bg", label: "Terminal background", group: "Terminal" },
  { token: "terminal-fg", label: "Terminal text", group: "Terminal" },
  { token: "terminal-error", label: "Terminal error", group: "Terminal" },
  { token: "terminal-warn", label: "Terminal warning", group: "Terminal" },
  { token: "terminal-success", label: "Terminal success", group: "Terminal" },
  { token: "selection-bg", label: "Selection fill", group: "Selection" },
  { token: "selection-border", label: "Selection border", group: "Selection" },
];

// <input type="color"> only accepts #rrggbb, so swatches need an opaque hex.
// The curated editor tokens use hex/rgb()/rgba(); other syntaxes (hsl, named)
// keep the caller's fallback so the swatch never jumps to black unexpectedly.
function themeColorToHex(value, fallback) {
  const fallbackHex =
    typeof fallback === "string" && /^#[0-9a-f]{6}$/i.test(fallback.trim())
      ? fallback.trim().toLowerCase()
      : "#000000";
  if (typeof value !== "string") return fallbackHex;

  const hex = /^#([0-9a-f]{3,8})$/i.exec(value.trim());
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4)
      digits = digits
        .slice(0, 3)
        .split("")
        .map(function (c) {
          return c + c;
        })
        .join("");
    return digits.length === 6 || digits.length === 8
      ? "#" + digits.slice(0, 6).toLowerCase()
      : fallbackHex;
  }

  const rgb = /^rgba?\(([^)]*)\)$/i.exec(value.trim());
  if (!rgb) return fallbackHex;
  const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3);
  if (parts.length !== 3) return fallbackHex;
  const channels = parts.map(function (part) {
    if (/%$/.test(part)) {
      const pct = parseFloat(part);
      return Number.isFinite(pct)
        ? Math.round(Math.max(0, Math.min(100, pct)) * 2.55)
        : NaN;
    }
    const n = parseFloat(part);
    return Number.isFinite(n)
      ? Math.max(0, Math.min(255, Math.round(n)))
      : NaN;
  });
  if (!channels.every(Number.isFinite)) return fallbackHex;
  return (
    "#" +
    channels
      .map(function (c) {
        return c.toString(16).padStart(2, "0");
      })
      .join("")
  );
}

const USER_THEMES_STORAGE_KEY = "nodegroid:user-themes:v1";
const THEME_BASE_STORAGE_KEY = "nodegroid:theme-base:v1";
const THEME_FILE_VERSION = 1;
const THEME_FILE_APP = "nodegroid-theme";

let currentThemeId = THEME_DEFAULT_ID;
let lastBuiltInThemeId = readStoredBaseTheme();

// ------------------------------------------------------------
// Base theme tracking — missing user-theme tokens inherit from the last
// built-in theme the user selected (dark when nothing is stored).
// ------------------------------------------------------------

function readStoredBaseTheme() {
  try {
    if (typeof localStorage === "undefined") return null;
    const stored = localStorage.getItem(THEME_BASE_STORAGE_KEY);
    if (stored && THEMES[stored]) return stored;
  } catch (e) {
    /* storage may be unavailable (private mode) */
  }
  return null;
}

function rememberBuiltInTheme(themeId) {
  if (!THEMES[themeId]) return;
  lastBuiltInThemeId = themeId;
  try {
    if (typeof localStorage !== "undefined")
      localStorage.setItem(THEME_BASE_STORAGE_KEY, themeId);
  } catch (e) {
    /* ignore */
  }
}

function getActiveBaseThemeId() {
  if (lastBuiltInThemeId && THEMES[lastBuiltInThemeId])
    return lastBuiltInThemeId;
  if (typeof getSetting === "function") {
    const selected = getSetting("theme");
    if (selected && THEMES[selected]) return selected;
  }
  return THEME_DEFAULT_ID;
}

// ------------------------------------------------------------
// User theme storage and validation
// ------------------------------------------------------------

function sanitizeThemeId(value) {
  const id = String(value == null ? "" : value).trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id) ? id : "";
}

function generateUserThemeId(existingIds) {
  const ids = existingIds instanceof Set ? existingIds : new Set(existingIds || []);
  let id = "";
  do {
    id =
      "user-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 8);
  } while (ids.has(id));
  return id;
}

// Minimal validation: accept hex, rgb()/rgba()/hsl()/hsla() and named colours.
function isValidThemeColor(value) {
  if (typeof value !== "string") return false;
  const color = value.trim();
  if (!color || color.length > 64) return false;
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return true;
  if (/^(?:rgb|rgba|hsl|hsla)\(\s*[-+.0-9%deg,\/\s]+\)$/i.test(color))
    return true;
  if (/^[a-z]{3,24}$/i.test(color)) return true;
  return false;
}

function sanitizeThemeColors(raw) {
  const colors = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return colors;
  for (const token of THEME_TOKENS) {
    if (!Object.prototype.hasOwnProperty.call(raw, token)) continue;
    if (isValidThemeColor(raw[token])) colors[token] = raw[token].trim();
  }
  return colors;
}

// Partial overrides are a flat token map stored in settings. Unknown tokens
// and invalid colours are dropped so an override can never blank a token.
function sanitizeThemeOverrides(raw) {
  return sanitizeThemeColors(raw);
}

function normalizeUserTheme(raw, options) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const colors = sanitizeThemeColors(raw.colors);
  if (!Object.keys(colors).length) return null;
  let id = sanitizeThemeId(raw.id);
  if (!id) {
    if (options && options.requireId) return null;
    id = generateUserThemeId(options && options.ids);
  }
  const name =
    typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim().slice(0, 80)
      : "Imported Theme";
  const theme = { id: id, name: name, colors: colors };
  if (typeof raw.createdAt === "string") theme.createdAt = raw.createdAt;
  return theme;
}

function getUserThemes() {
  let parsed = null;
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(USER_THEMES_STORAGE_KEY);
    if (!raw) return [];
    parsed = JSON.parse(raw);
  } catch (e) {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set();
  const themes = [];
  for (const item of parsed) {
    const theme = normalizeUserTheme(item, { requireId: true });
    if (!theme || seen.has(theme.id)) continue;
    seen.add(theme.id);
    themes.push(theme);
  }
  return themes;
}

function saveUserThemes(themes) {
  const seen = new Set();
  const clean = [];
  for (const item of Array.isArray(themes) ? themes : []) {
    const theme = normalizeUserTheme(item, { requireId: true });
    if (!theme || seen.has(theme.id)) continue;
    seen.add(theme.id);
    clean.push(theme);
  }
  try {
    if (typeof localStorage !== "undefined")
      localStorage.setItem(USER_THEMES_STORAGE_KEY, JSON.stringify(clean));
  } catch (e) {
    /* ignore */
  }
  return clean;
}

function findUserTheme(themeId) {
  if (!themeId || THEMES[themeId]) return null;
  return (
    getUserThemes().find(function (theme) {
      return theme.id === themeId;
    }) || null
  );
}

function deleteUserTheme(themeId) {
  const themes = getUserThemes();
  const next = themes.filter(function (theme) {
    return theme.id !== themeId;
  });
  if (next.length === themes.length) return false;
  saveUserThemes(next);
  return true;
}

// Merge recognised user tokens over the active built-in base. Unknown tokens
// are ignored; missing tokens keep the base value.
function mergeUserTheme(userTheme) {
  const base = THEMES[getActiveBaseThemeId()] || THEMES[THEME_DEFAULT_ID];
  const merged = Object.assign({}, base);
  if (!userTheme || !userTheme.colors) return merged;
  for (const token of THEME_TOKENS) {
    const value = userTheme.colors[token];
    if (isValidThemeColor(value)) merged[token] = value;
  }
  return merged;
}

// ------------------------------------------------------------
// Partial overrides — persisted as the `themeOverrides` setting and merged
// last, so they win over built-in and imported tokens alike.
// ------------------------------------------------------------

function getThemeOverrides() {
  if (typeof getSetting !== "function") return {};
  return sanitizeThemeOverrides(getSetting("themeOverrides"));
}

function setThemeOverrides(next) {
  const clean = sanitizeThemeOverrides(next);
  if (typeof setSetting === "function") setSetting("themeOverrides", clean);
  return clean;
}

// Phase 5 colour pickers write individual tokens through this helper; it keeps
// the stored map sanitised and re-applies the active theme via setSetting().
function setThemeOverride(token, value) {
  if (THEME_TOKENS.indexOf(token) === -1) return getThemeOverrides();
  const next = getThemeOverrides();
  if (isValidThemeColor(value)) next[token] = String(value).trim();
  else delete next[token];
  return setThemeOverrides(next);
}

function clearThemeOverrides() {
  return setThemeOverrides({});
}

// Empty overrides are a true no-op: the resolved theme object is returned as-is.
function mergeThemeOverrides(theme) {
  const overrides = getThemeOverrides();
  const tokens = Object.keys(overrides);
  if (!tokens.length) return theme;
  const merged = Object.assign({}, theme);
  for (const token of tokens) merged[token] = overrides[token];
  return merged;
}

function getThemeBaseId(themeId) {
  if (THEMES[themeId]) return themeId;
  return findUserTheme(themeId) ? getActiveBaseThemeId() : THEME_DEFAULT_ID;
}

function getThemeOptions() {
  const options = [
    { value: "dark", label: "Dark" },
    { value: "light", label: "Light" },
  ];
  for (const theme of getUserThemes()) {
    options.push({ value: theme.id, label: theme.name + " (imported)" });
  }
  return options;
}

function getTheme(themeId) {
  return resolveTheme(themeId);
}

function getCurrentThemeId() {
  return currentThemeId;
}

// Resolve the active theme, preferring the live `theme` setting so callers stay
// correct even before applyTheme() has run (for example during settings render).
function resolveTheme(themeId) {
  const requested =
    themeId ||
    (typeof getSetting === "function" ? getSetting("theme") : "") ||
    currentThemeId;
  if (THEMES[requested]) return mergeThemeOverrides(THEMES[requested]);
  const user = findUserTheme(requested);
  if (user) return mergeThemeOverrides(mergeUserTheme(user));
  if (typeof getSetting === "function") {
    const stored = getSetting("theme");
    if (stored && THEMES[stored]) return mergeThemeOverrides(THEMES[stored]);
    const storedUser = findUserTheme(stored);
    if (storedUser) return mergeThemeOverrides(mergeUserTheme(storedUser));
  }
  if (THEMES[currentThemeId])
    return mergeThemeOverrides(THEMES[currentThemeId]);
  return mergeThemeOverrides(THEMES[THEME_DEFAULT_ID]);
}

function getThemeColor(token, themeId) {
  const theme = resolveTheme(themeId);
  const value = theme[token];
  if (typeof value === "string" && value) return value;
  return THEMES[THEME_DEFAULT_ID][token] || "";
}

function getEffectiveTheme(themeId) {
  const requested =
    themeId ||
    (typeof getSetting === "function" ? getSetting("theme") : "") ||
    currentThemeId;
  const user = findUserTheme(requested);
  const id = THEMES[requested]
    ? requested
    : user
      ? requested
      : THEME_DEFAULT_ID;
  const colors = mergeThemeOverrides(
    user ? mergeUserTheme(user) : Object.assign({}, THEMES[id]),
  );
  const name = user ? user.name : id === "light" ? "Light" : "Dark";
  return { id: id, name: name, colors: colors };
}

// ------------------------------------------------------------
// Theme JSON import / export
// ------------------------------------------------------------

function exportEffectiveThemeJSON(themeId) {
  const effective = getEffectiveTheme(themeId);
  return {
    version: THEME_FILE_VERSION,
    app: THEME_FILE_APP,
    theme: { name: effective.name, colors: effective.colors },
  };
}

function themeFileSlug(name) {
  const slug = String(name || "theme")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "theme";
}

function downloadCurrentThemeJSON(themeId) {
  const data = exportEffectiveThemeJSON(themeId);
  const filename =
    "nodegroid-theme-" + themeFileSlug(data.theme.name) + ".json";
  if (typeof downloadJSONFile === "function") {
    downloadJSONFile(data, filename);
  } else if (
    typeof document !== "undefined" &&
    typeof Blob === "function" &&
    typeof URL !== "undefined"
  ) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }
  if (typeof toast === "function") toast("Theme exported");
  return data;
}

function extractThemePayload(data) {
  if (!data || typeof data !== "object")
    throw new Error("Theme file is not a JSON object.");
  if (data.app !== undefined && data.app !== THEME_FILE_APP)
    throw new Error("Unsupported theme file.");
  if (data.version !== undefined && data.version !== THEME_FILE_VERSION)
    throw new Error("Unsupported theme version: " + data.version);
  const theme =
    data.theme && typeof data.theme === "object" ? data.theme : data;
  if (
    !theme.colors ||
    typeof theme.colors !== "object" ||
    Array.isArray(theme.colors)
  )
    throw new Error("Theme file must contain a colors object.");
  return theme;
}

function importThemeData(data) {
  const payload = extractThemePayload(data);
  const existing = getUserThemes();
  const ids = new Set(
    existing.map(function (theme) {
      return theme.id;
    }),
  );
  for (const id of Object.keys(THEMES)) ids.add(id);
  let id = sanitizeThemeId(payload.id);
  if (!id || ids.has(id)) id = generateUserThemeId(ids);
  const theme = normalizeUserTheme(
    { id: id, name: payload.name, colors: payload.colors },
    { requireId: true },
  );
  if (!theme) throw new Error("Theme contains no recognised colour tokens.");
  existing.push(theme);
  saveUserThemes(existing);
  return theme;
}

function openThemeImportPicker() {
  if (typeof document === "undefined") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.style.display = "none";
  input.onchange = function (e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (evt) {
      try {
        const theme = importThemeData(JSON.parse(evt.target.result));
        if (typeof setSetting === "function") setSetting("theme", theme.id);
        if (
          typeof settingsModalIsOpen === "function" &&
          settingsModalIsOpen() &&
          typeof renderSettingsBody === "function"
        )
          renderSettingsBody(currentSettingsTab());
        if (typeof toast === "function")
          toast('Imported theme "' + theme.name + '"');
      } catch (err) {
        alert(
          "Failed to import theme: " +
            (err && err.message ? err.message : err),
        );
      }
    };
    reader.onerror = function () {
      alert("Failed to read theme file.");
    };
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
  setTimeout(function () {
    input.remove();
  }, 0);
}

function applyTheme(themeId) {
  const user = themeId && !THEMES[themeId] ? findUserTheme(themeId) : null;
  const id = THEMES[themeId] ? themeId : user ? themeId : THEME_DEFAULT_ID;
  if (THEMES[id]) rememberBuiltInTheme(id);
  const theme = mergeThemeOverrides(
    user ? mergeUserTheme(user) : THEMES[id],
  );
  currentThemeId = id;

  const root =
    typeof document !== "undefined" ? document.documentElement : null;
  if (root) {
    const style = root.style;
    if (style && typeof style.setProperty === "function") {
      for (const token of THEME_TOKENS) {
        const value = theme[token];
        style.setProperty(
          "--" + token,
          typeof value === "string" && value
            ? value
            : THEMES[THEME_DEFAULT_ID][token] || "",
        );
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
