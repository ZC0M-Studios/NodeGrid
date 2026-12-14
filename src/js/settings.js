// @anchor(arch) #17 12f8fb49-8958-4bb9-b60e-c09b40bf61a0 | Settings schema & persistence | SETTINGS_DEFS drives the modal, localStorage, apply hooks and config import/export.
// ============================================================
// SETTINGS — single source of truth for every user option.
// ============================================================
//
// SETTINGS_DEFS describes every option (tab → fields). The settings modal is
// generated from this schema, and import/export operates on the flat SETTINGS
// object keyed by field.key. Add an option here once and it automatically
// appears in the modal, persists to localStorage and round-trips through
// config import/export.
// ============================================================

const SETTINGS_STORAGE_KEY = "nodegroid:settings:v1";
const SETTINGS_FILE_VERSION = 1;

// Unique accent per node category (also editable in Appearance).
const DEFAULT_CATEGORY_COLORS = {
  Flow: "#43A047",
  Layout: "#607D8B",
  Output: "#00897B",
  Input: "#7CB342",
  Constants: "#1E88E5",
  Math: "#8E24AA",
  Logic: "#D81B60",
  String: "#00ACC1",
  Convert: "#F4511E",
  Data: "#FB8C00",
  Variables: "#6D4C41",
  Validation: "#26A69A",
  Functions: "#3949AB",
  Files: "#827717",
};

const SETTINGS_TABS = [
  { id: "general", label: "General", icon: "⚙" },
  { id: "appearance", label: "Appearance", icon: "◐" },
  { id: "editor", label: "Editor / Interaction", icon: "✥" },
  { id: "execution", label: "Execution", icon: "▶" },
  { id: "plotting", label: "Plotting", icon: "📈" },
  { id: "config", label: "Config", icon: "⇄" },
];

const SETTINGS_DEFS = [
  {
    id: "general",
    title: "General",
    description: "Global application behaviour.",
    fields: [
      {
        key: "confirmDestructive",
        label: "Confirm destructive actions",
        type: "boolean",
        default: true,
        hint: "Ask before clearing the graph, deleting functions or replacing state.",
      },
      {
        key: "showHints",
        label: "Show shortcut hint bar",
        type: "boolean",
        default: true,
      },
      {
        key: "showToasts",
        label: "Show status toasts",
        type: "boolean",
        default: true,
      },
      {
        key: "autosaveSession",
        label: "Autosave session to browser",
        type: "boolean",
        default: false,
        hint: "When enabled, the graph is stored in localStorage on exit and restored on next load.",
      },
      {
        key: "autosaveWorkspace",
        label: "Autosave workspace layout",
        type: "boolean",
        default: true,
        hint: "Restore panel layout, visibility and plotting preferences automatically.",
      },
      {
        key: "terminalMaxLines",
        label: "Terminal line limit",
        type: "number",
        default: 2000,
        min: 100,
        max: 20000,
        step: 100,
      },
      {
        key: "maxUndoStates",
        label: "Undo history depth",
        type: "number",
        default: 50,
        min: 10,
        max: 200,
        step: 10,
      },
      {
        key: "defaultExportLanguage",
        label: "Default code export language",
        type: "select",
        default: "javascript",
        options: [
          { value: "javascript", label: "JavaScript" },
          { value: "pseudocode", label: "Pseudocode" },
          { value: "python", label: "Python" },
          { value: "cpp", label: "C++" },
        ],
      },
    ],
  },
  {
    id: "appearance",
    title: "Appearance",
    description: "Theme, canvas, node and overlay visuals.",
    fields: [
      {
        key: "theme",
        label: "Theme",
        type: "select",
        default: "dark",
        options: getThemeOptions,
        hint: "Built-in or imported. The 🌓 button toggles Dark/Light.",
      },
      {
        key: "themeOverrides",
        label: "Theme overrides",
        type: "theme-overrides",
        default: {},
        hint: "Override individual colour tokens on top of the selected theme. Pick with the swatch or type a CSS colour (rgb/rgba keeps transparency); clearing a value restores the theme colour.",
      },
      {
        key: "",
        type: "theme-manager",
        label: "Theme files",
        hint: "Import a theme JSON file, export the current effective theme, or remove imported themes. Missing tokens follow the theme's `extends` parent, or the last selected built-in theme.",
      },
      {
        key: "canvasBackground",
        label: "Canvas background",
        type: "color",
        default: "",
        themeToken: "canvas-bg",
        hint: "Unset follows the active theme.",
      },
      {
        key: "showGrid",
        label: "Show canvas grid",
        type: "boolean",
        default: true,
      },
      {
        key: "gridSize",
        label: "Grid spacing",
        type: "range",
        default: 32,
        min: 8,
        max: 200,
        step: 2,
      },
      {
        key: "gridColor",
        label: "Grid color",
        type: "color",
        default: "",
        themeToken: "grid-color",
        hint: "Unset follows the active theme.",
      },
      {
        key: "gridOpacity",
        label: "Grid opacity",
        type: "range",
        default: 0.12,
        min: 0.02,
        max: 0.6,
        step: 0.01,
      },
      {
        key: "gridMajorEvery",
        label: "Major grid every",
        type: "number",
        default: 4,
        min: 1,
        max: 10,
        step: 1,
        hint: "Draw a brighter line every N cells.",
      },
      {
        key: "showMinimap",
        label: "Show minimap",
        type: "boolean",
        default: true,
      },
      {
        key: "showZoomBadge",
        label: "Show zoom badge",
        type: "boolean",
        default: true,
      },
      {
        key: "wireWidth",
        label: "Data wire width",
        type: "range",
        default: 2,
        min: 1,
        max: 8,
        step: 0.5,
      },
      {
        key: "execWireWidth",
        label: "Exec wire width",
        type: "range",
        default: 3,
        min: 1,
        max: 10,
        step: 0.5,
      },
      {
        key: "categoryColors",
        label: "Category colors",
        type: "colorMap",
        default: DEFAULT_CATEGORY_COLORS,
        categories: Object.keys(DEFAULT_CATEGORY_COLORS),
        hint: "Each palette category gets a unique node title color.",
      },
    ],
  },
  {
    id: "editor",
    title: "Editor / Interaction",
    description: "How nodes move, snap and organise.",
    fields: [
      {
        key: "snapToGrid",
        label: "Snap nodes to grid",
        type: "boolean",
        default: false,
      },
      {
        key: "snapGridSize",
        label: "Snap step",
        type: "number",
        default: 16,
        min: 2,
        max: 128,
        step: 1,
      },
      {
        key: "alignmentGuides",
        label: "Smart alignment guides",
        type: "boolean",
        default: true,
      },
      {
        key: "alignmentThreshold",
        label: "Guide snap distance",
        type: "range",
        default: 6,
        min: 1,
        max: 24,
        step: 1,
        hint: "Screen pixels within which edges/centres snap together.",
      },
      {
        key: "wheelZoomSpeed",
        label: "Wheel zoom speed",
        type: "range",
        default: 1,
        min: 0.2,
        max: 3,
        step: 0.1,
      },
      {
        key: "zoomMin",
        label: "Minimum zoom",
        type: "range",
        default: 0.2,
        min: 0.05,
        max: 1,
        step: 0.05,
      },
      {
        key: "zoomMax",
        label: "Maximum zoom",
        type: "range",
        default: 3,
        min: 1,
        max: 6,
        step: 0.25,
      },
      {
        key: "doubleClickInsertReroute",
        label: "Double-click a wire inserts a reroute",
        type: "boolean",
        default: true,
      },
      {
        key: "rerouteHealing",
        label: "Heal wires when a reroute is deleted",
        type: "boolean",
        default: true,
      },
      {
        key: "bringToFrontOnSelect",
        label: "Bring selected nodes to front",
        type: "boolean",
        default: true,
      },
    ],
  },
  {
    id: "execution",
    title: "Execution",
    description: "Play mode animation and interpreter safety limits.",
    fields: [
      {
        key: "playSpeed",
        label: "Step delay (ms)",
        type: "range",
        default: 200,
        min: 0,
        max: 800,
        step: 10,
        hint: "Mirrors the speed slider in the top bar.",
      },
      {
        key: "maxIterations",
        label: "Max exec steps",
        type: "number",
        default: 100000,
        min: 1000,
        max: 10000000,
        step: 1000,
      },
      {
        key: "whileLoopLimit",
        label: "While-loop safety limit",
        type: "number",
        default: 10000,
        min: 100,
        max: 1000000,
        step: 100,
      },
      {
        key: "maxCallDepth",
        label: "Max function call depth",
        type: "number",
        default: 64,
        min: 4,
        max: 512,
        step: 4,
      },
      {
        key: "highlightActiveNode",
        label: "Highlight active node",
        type: "boolean",
        default: true,
      },
      {
        key: "animateWires",
        label: "Animate traversed wires",
        type: "boolean",
        default: true,
      },
      {
        key: "autoOpenOutput",
        label: "Open output panel on log",
        type: "boolean",
        default: true,
      },
      {
        key: "autoOpenPlot",
        label: "Open plot panel on plot",
        type: "boolean",
        default: true,
      },
      {
        key: "autoFitOnPlay",
        label: "Fit view when Play starts",
        type: "boolean",
        default: false,
      },
      {
        key: "recordTrace",
        label: "Record execution trace",
        type: "boolean",
        default: true,
        hint: "Enables the timeline scrubber, trace table and profiling heatmap.",
      },
      {
        key: "maxTraceSteps",
        label: "Trace step limit",
        type: "number",
        default: 10000,
        min: 100,
        max: 200000,
        step: 100,
      },
      {
        key: "traceValueCap",
        label: "Trace value capture size",
        type: "number",
        default: 200,
        min: 20,
        max: 5000,
        step: 20,
        hint: "Maximum characters/items captured per value in the trace.",
      },
      {
        key: "deterministicSeed",
        label: "Deterministic random seed",
        type: "number",
        default: 0,
        min: 0,
        max: 2147483647,
        step: 1,
        hint: "0 = off. A positive seed makes Random nodes reproducible.",
      },
      {
        key: "showHeatmap",
        label: "Show execution heatmap",
        type: "boolean",
        default: false,
      },
      {
        key: "complexitySamples",
        label: "Complexity scan samples",
        type: "number",
        default: 6,
        min: 3,
        max: 10,
        step: 1,
      },
      {
        key: "testTolerance",
        label: "Test float tolerance",
        type: "number",
        default: 1e-9,
        min: 0,
        max: 1,
        step: 0.000000001,
      },
      {
        key: "autoOpenTraceBar",
        label: "Show timeline after a run",
        type: "boolean",
        default: true,
      },
    ],
  },
  {
    id: "plotting",
    title: "Plotting",
    description: "Defaults for the floating plot panel.",
    fields: [
      {
        key: "plotType",
        label: "Chart type",
        type: "select",
        default: "auto",
        options: [
          { value: "auto", label: "Per series" },
          { value: "line", label: "Line (override)" },
          { value: "scatter", label: "Scatter (override)" },
          { value: "bar", label: "Bar (override)" },
          { value: "area", label: "Area (override)" },
          { value: "step", label: "Step (override)" },
        ],
        hint: "“Per series” uses each Plot Series node's own style.",
      },
      {
        key: "plotShowAxes",
        label: "Show axes",
        type: "boolean",
        default: true,
      },
      {
        key: "plotShowLabels",
        label: "Show labels",
        type: "boolean",
        default: true,
      },
      { key: "plotTitle", label: "Chart title", type: "string", default: "" },
      { key: "plotXLabel", label: "X axis label", type: "string", default: "X" },
      { key: "plotYLabel", label: "Y axis label", type: "string", default: "Y" },
      { key: "plotY2Label", label: "Right Y axis label", type: "string", default: "" },
      {
        key: "plotShowLegend",
        label: "Show legend",
        type: "boolean",
        default: true,
      },
      {
        key: "plotLegendPosition",
        label: "Legend position",
        type: "select",
        default: "top-right",
        options: [
          { value: "top-right", label: "Top right" },
          { value: "top-left", label: "Top left" },
          { value: "bottom-right", label: "Bottom right" },
          { value: "bottom-left", label: "Bottom left" },
        ],
      },
      {
        key: "plotTickFormat",
        label: "Tick number format",
        type: "select",
        default: "auto",
        options: [
          { value: "auto", label: "Auto" },
          { value: "fixed", label: "Fixed decimals" },
          { value: "scientific", label: "Scientific" },
        ],
      },
      { key: "plotLogX", label: "Logarithmic X scale", type: "boolean", default: false },
      { key: "plotLogY", label: "Logarithmic Y scale", type: "boolean", default: false },
      { key: "plotRefLines", label: "Reference lines (x=2, y=10)", type: "string", default: "" },
      { key: "plotBarOpacity", label: "Bar opacity", type: "range", default: 0.45, min: 0.05, max: 1, step: 0.05 },
      { key: "plotAreaOpacity", label: "Area opacity", type: "range", default: 0.25, min: 0.05, max: 1, step: 0.05 },
      {
        key: "plotGridScale",
        label: "Grid scale",
        type: "range",
        default: 40,
        min: 5,
        max: 200,
        step: 5,
      },
      {
        key: "plotBackground",
        label: "Background",
        type: "color",
        default: "#10131a",
      },
      {
        key: "plotGridColor",
        label: "Grid / axis color",
        type: "color",
        default: "#1f4a38",
      },
      {
        key: "plotLineWidth",
        label: "Line width",
        type: "range",
        default: 1.5,
        min: 0.5,
        max: 10,
        step: 0.5,
      },
      {
        key: "plotPointSize",
        label: "Point size",
        type: "range",
        default: 2,
        min: 1,
        max: 10,
        step: 0.5,
      },
      {
        key: "plotSeriesColor",
        label: "Fallback series color",
        type: "color",
        default: "#00dc82",
      },
    ],
  },
  {
    id: "config",
    title: "Config",
    description: "Import, export and reset configuration.",
    fields: [
      {
        key: "",
        label: "Settings",
        type: "action-group",
        actions: [
          { action: "export-settings", label: "Export Settings…" },
          { action: "import-settings", label: "Import Settings…" },
          { action: "reset-settings", label: "Reset All Settings" },
        ],
      },
      {
        key: "",
        label: "Graph",
        type: "action-group",
        actions: [
          { action: "export-graph", label: "Export Graph JSON…" },
          { action: "import-graph", label: "Import Graph JSON…" },
        ],
      },
      {
        key: "",
        label: "Workspace",
        type: "action-group",
        actions: [
          { action: "workspace-export", label: "Export Workspace…" },
          { action: "workspace-import", label: "Import Workspace…" },
          { action: "workspace-reset", label: "Reset Workspace Layout" },
        ],
      },
      {
        key: "",
        label: "Browser storage",
        type: "action-group",
        actions: [
          { action: "save-session", label: "Save Session" },
          { action: "restore-session", label: "Restore Session" },
          { action: "clear-storage", label: "Clear Stored Settings & Session" },
        ],
      },
      {
        key: "",
        label: "Keyboard shortcuts",
        type: "info",
        html:
          "<ul class='settings-shortcuts'>" +
          "<li><b>F</b> / <b>Home</b> — fit view</li>" +
          "<li><b>Ctrl+0</b> — reset view &nbsp; <b>Ctrl+A</b> — select all</li>" +
          "<li><b>Ctrl+C / V / D</b> — copy / paste / duplicate</li>" +
          "<li><b>Delete</b> — delete selection &nbsp; <b>Esc</b> — cancel</li>" +
          "<li><b>Alt+G</b> — toggle grid snap &nbsp; <b>Alt+L</b> — lock/unlock</li>" +
          "<li><b>Alt+←/→/↑/↓</b> — align &nbsp; <b>Alt+H / Alt+V</b> — center</li>" +
          "<li><b>Alt+Shift+H / V</b> — distribute</li>" +
          "<li><b>Ctrl+Shift+L</b> — auto arrange</li>" +
          "<li><b>Ctrl+B</b> — primary side bar &nbsp; <b>Ctrl+Alt+B</b> — secondary side bar</li>" +
          "<li><b>Ctrl+J</b> — panel &nbsp; <b>Ctrl+`</b> — terminal</li>" +
          "</ul>",
      },
    ],
  },
];

function buildDefaultSettings() {
  const out = {};
  for (const tab of SETTINGS_DEFS) {
    for (const field of tab.fields) {
      if (!field.key) continue;
      out[field.key] =
        field.type === "colorMap" || field.type === "theme-overrides"
          ? { ...field.default }
          : field.default;
    }
  }
  return out;
}

function loadStoredSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

const DEFAULT_SETTINGS = buildDefaultSettings();
const STORED_SETTINGS = loadStoredSettings();
const SETTINGS = Object.assign({}, DEFAULT_SETTINGS, STORED_SETTINGS);

// Normalise anything restored from older/partial stored settings.
for (const key of Object.keys(DEFAULT_SETTINGS)) {
  if (SETTINGS[key] === undefined) continue;
  const def = findSettingField(key);
  if (def) SETTINGS[key] = coerceSettingValue(def, SETTINGS[key]);
}

// Migrate the pre-settings theme preference (localStorage "theme").
if (!STORED_SETTINGS.theme) {
  try {
    const legacyTheme = localStorage.getItem("theme");
    if (legacyTheme === "light" || legacyTheme === "dark")
      SETTINGS.theme = legacyTheme;
  } catch (e) {
    /* ignore */
  }
}

function getSetting(key) {
  return SETTINGS[key];
}

function saveSettingsToStorage() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(SETTINGS));
  } catch (e) {
    /* storage may be unavailable (private mode) */
  }
}

function emitSettingsChanged(key, value) {
  try {
    window.dispatchEvent(
      new CustomEvent("nodegroid:settings-changed", {
        detail: { key: key, value: value, settings: SETTINGS },
      }),
    );
  } catch (e) {
    /* CustomEvent unavailable only in exotic test harnesses */
  }
}

function applyThemeSetting() {
  const id = getSetting("theme");
  // Imported themes inherit from the last built-in base, which also decides
  // whether the light stylesheet should stay enabled.
  const baseId =
    typeof getThemeBaseId === "function" ? getThemeBaseId(id) : id;
  const light = document.getElementById("theme-light");
  if (light) light.disabled = baseId !== "light";
  // applyTheme() owns the data-theme attribute, the CSS custom properties and
  // the nodegroid:theme-changed event.
  if (typeof applyTheme === "function") {
    applyTheme(id);
    return;
  }
  const root = document.documentElement;
  if (root) root.setAttribute("data-theme", id);
}

function applySpeedSetting() {
  const slider = document.getElementById("speed-slider");
  const number = document.getElementById("speed-number");
  const readout = document.getElementById("speed-readout");
  const speed = Math.max(0, Math.min(800, Number(getSetting("playSpeed")) || 0));
  if (typeof window !== "undefined" && typeof window.applySpeedUi === "function") {
    window.applySpeedUi(speed, false);
    return;
  }
  if (slider) slider.value = String(speed);
  if (number) number.value = String(speed);
  if (readout) readout.textContent = speed + "ms";
  if (typeof rtSetSpeed === "function") rtSetSpeed(speed);
}

function applyAllSettings() {
  applyThemeSetting();
  applySpeedSetting();

  const hint = document.getElementById("hint");
  if (hint) hint.classList.toggle("hidden", !getSetting("showHints"));

  if (typeof syncGraphConfigFromSettings === "function")
    syncGraphConfigFromSettings();

  emitSettingsChanged("*", null);
}

function setSetting(key, value) {
  if (key === "themeOverrides" && typeof sanitizeThemeOverrides === "function")
    value = sanitizeThemeOverrides(value);
  SETTINGS[key] = value;
  saveSettingsToStorage();
  if (key === "theme" || key === "themeOverrides") applyThemeSetting();
  if (key === "playSpeed") applySpeedSetting();
  if (key === "showHints") {
    const hint = document.getElementById("hint");
    if (hint) hint.classList.toggle("hidden", !value);
  }
  emitSettingsChanged(key, value);
}

function resetAllSettings() {
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    SETTINGS[key] =
      DEFAULT_SETTINGS[key] && typeof DEFAULT_SETTINGS[key] === "object"
        ? { ...DEFAULT_SETTINGS[key] }
        : DEFAULT_SETTINGS[key];
  }
  saveSettingsToStorage();
  applyAllSettings();
  if (settingsModalIsOpen()) renderSettingsBody(currentSettingsTab());
  toast("Settings reset to defaults");
}

// ============================================================
// IMPORT / EXPORT
// ============================================================

function exportSettingsData() {
  const settings = {};
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    settings[key] = SETTINGS[key];
  }
  return { version: SETTINGS_FILE_VERSION, app: "nodegroid", settings };
}

function downloadSettingsJSON() {
  const data = exportSettingsData();
  downloadJSONFile(
    data,
    "nodegroid-settings-" + timestampSlug() + ".json",
  );
  toast("Settings exported");
}

function importSettingsData(data, options) {
  if (!data || typeof data !== "object")
    throw new Error("Settings file is not a JSON object.");
  if (data.version !== undefined && data.version !== SETTINGS_FILE_VERSION)
    throw new Error("Unsupported settings version: " + data.version);
  const incoming = data.settings || data;
  let applied = 0;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (incoming[key] === undefined) continue;
    const def = findSettingField(key);
    SETTINGS[key] = coerceSettingValue(def, incoming[key]);
    applied++;
  }
  saveSettingsToStorage();
  applyAllSettings();
  if (settingsModalIsOpen()) renderSettingsBody(currentSettingsTab());
  if (!(options && options.silent)) toast("Imported " + applied + " settings");
}

function openSettingsImportPicker() {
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
        importSettingsData(JSON.parse(evt.target.result));
      } catch (err) {
        alert(
          "Failed to import settings: " +
            (err && err.message ? err.message : err),
        );
      }
    };
    reader.onerror = function () {
      alert("Failed to read settings file.");
    };
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
  setTimeout(function () {
    input.remove();
  }, 0);
}

function coerceSettingValue(def, value) {
  if (!def) return value;
  if (def.type === "boolean") return !!value;
  if (def.type === "number" || def.type === "range") {
    let n = Number(value);
    if (!Number.isFinite(n)) n = Number(def.default) || 0;
    if (def.min !== undefined) n = Math.max(def.min, n);
    if (def.max !== undefined) n = Math.min(def.max, n);
    return n;
  }
  if (def.type === "color") {
    if (value === "" && def.themeToken) return "";
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)
      ? value
      : def.default;
  }
  if (def.type === "theme-overrides") {
    return typeof sanitizeThemeOverrides === "function"
      ? sanitizeThemeOverrides(value)
      : {};
  }
  if (def.type === "colorMap") {
    const out = { ...def.default };
    if (value && typeof value === "object") {
      for (const cat of def.categories) {
        if (
          typeof value[cat] === "string" &&
          /^#[0-9a-fA-F]{6}$/.test(value[cat])
        )
          out[cat] = value[cat];
      }
    }
    return out;
  }
  if (def.type === "select") {
    const ok = getSettingFieldOptions(def).some(function (o) {
      return (o.value !== undefined ? o.value : o) === value;
    });
    return ok ? value : def.default;
  }
  return value;
}

// Select options may be a static array or a function (for example the theme
// list, which changes whenever a user theme is imported or deleted).
function getSettingFieldOptions(def) {
  if (!def) return [];
  if (typeof def.options === "function") {
    try {
      return def.options() || [];
    } catch (e) {
      return [];
    }
  }
  return def.options || [];
}

function findSettingField(key) {
  for (const tab of SETTINGS_DEFS) {
    for (const field of tab.fields) if (field.key === key) return field;
  }
  return null;
}

// ============================================================
// SETTINGS MODAL (built dynamically from SETTINGS_DEFS)
// ============================================================

let settingsModalEl = null;
let activeSettingsTab = "general";
// Live sync callbacks for the colour editor rows, refreshed when the selected
// theme changes without rebuilding the settings modal.
let themeEditorSyncers = [];

function settingsModalIsOpen() {
  const modal = document.getElementById("settings-modal");
  return !!modal && !modal.classList.contains("hidden");
}

function currentSettingsTab() {
  return activeSettingsTab;
}

function openSettingsModal(tabId) {
  const modal = ensureSettingsModal();
  if (tabId) activeSettingsTab = tabId;
  modal.classList.remove("hidden");
  renderSettingsTabs();
  renderSettingsBody(activeSettingsTab);
  const first = modal.querySelector(".settings-tab.active");
  if (first) first.focus();
}

function closeSettingsModal() {
  const modal = document.getElementById("settings-modal");
  if (modal) modal.classList.add("hidden");
}

function ensureSettingsModal() {
  if (settingsModalEl && document.body.contains(settingsModalEl))
    return settingsModalEl;

  const modal = document.createElement("div");
  modal.id = "settings-modal";
  modal.className = "modal-overlay hidden";
  modal.innerHTML =
    '<div class="settings-dialog" role="dialog" aria-modal="true" aria-label="Settings">' +
    '<div class="settings-header">' +
    '<span class="settings-title">Settings</span>' +
    '<button class="mini-btn settings-close" title="Close">×</button>' +
    "</div>" +
    '<div class="settings-tabs" role="tablist"></div>' +
    '<div class="settings-body" role="tabpanel"></div>' +
    '<div class="settings-footer">' +
    '<button class="mini-btn" data-settings-action="reset">Reset Defaults</button>' +
    '<span class="settings-footer-hint">Changes apply immediately and are saved in this browser.</span>' +
    '<button class="mini-btn settings-done">Done</button>' +
    "</div>" +
    "</div>";

  modal.addEventListener("mousedown", function (e) {
    if (e.target === modal) closeSettingsModal();
  });
  modal
    .querySelector(".settings-close")
    .addEventListener("click", closeSettingsModal);
  modal
    .querySelector(".settings-done")
    .addEventListener("click", closeSettingsModal);
  modal
    .querySelector('[data-settings-action="reset"]')
    .addEventListener("click", function () {
      if (
        !getSetting("confirmDestructive") ||
        confirm("Reset every setting to its default value?")
      )
        resetAllSettings();
    });

  document.body.appendChild(modal);
  settingsModalEl = modal;
  return modal;
}

function renderSettingsTabs() {
  const modal = ensureSettingsModal();
  const host = modal.querySelector(".settings-tabs");
  host.innerHTML = "";
  for (const tab of SETTINGS_TABS) {
    const btn = document.createElement("button");
    btn.className =
      "settings-tab" + (tab.id === activeSettingsTab ? " active" : "");
    btn.type = "button";
    btn.dataset.tab = tab.id;
    btn.innerHTML =
      '<span class="settings-tab-icon">' +
      tab.icon +
      '</span><span class="settings-tab-label">' +
      tab.label +
      "</span>";
    btn.addEventListener("click", function () {
      activeSettingsTab = tab.id;
      renderSettingsTabs();
      renderSettingsBody(tab.id);
    });
    host.appendChild(btn);
  }
}

function renderSettingsBody(tabId) {
  const modal = ensureSettingsModal();
  const host = modal.querySelector(".settings-body");
  host.innerHTML = "";
  themeEditorSyncers = [];

  const tab = SETTINGS_DEFS.find(function (t) {
    return t.id === tabId;
  });
  if (!tab) return;

  const heading = document.createElement("div");
  heading.className = "settings-section-heading";
  heading.innerHTML =
    "<h3>" + tab.title + "</h3><p>" + (tab.description || "") + "</p>";
  host.appendChild(heading);

  for (const field of tab.fields) {
    host.appendChild(renderSettingsField(field));
  }
}

function renderSettingsField(field) {
  if (field.type === "action-group")
    return renderSettingsActionGroup(field);
  if (field.type === "theme-overrides")
    return renderSettingsThemeOverrides(field);
  if (field.type === "theme-manager")
    return renderSettingsThemeManager(field);
  if (field.type === "info") {
    const box = document.createElement("div");
    box.className = "settings-info";
    box.innerHTML =
      "<div class='settings-field-label'>" +
      field.label +
      "</div>" +
      (field.html || "");
    return box;
  }
  if (field.type === "colorMap") return renderSettingsColorMap(field);

  const row = document.createElement("label");
  row.className = "settings-field";
  row.title = field.hint || "";

  const text = document.createElement("span");
  text.className = "settings-field-text";
  text.innerHTML =
    "<span class='settings-field-label'>" +
    field.label +
    "</span>" +
    (field.hint
      ? "<span class='settings-field-hint'>" + field.hint + "</span>"
      : "");
  row.appendChild(text);

  const controlWrap = document.createElement("span");
  controlWrap.className = "settings-field-control";

  const value = getSetting(field.key);
  if (field.type === "boolean") {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = !!value;
    input.addEventListener("change", function () {
      setSetting(field.key, input.checked);
    });
    controlWrap.appendChild(input);
  } else if (field.type === "select") {
    const sel = document.createElement("select");
    for (const opt of getSettingFieldOptions(field)) {
      const ov = opt.value !== undefined ? opt.value : opt;
      const ol = opt.label !== undefined ? opt.label : opt;
      const option = document.createElement("option");
      option.value = String(ov);
      option.textContent = String(ol);
      if (ov === value) option.selected = true;
      sel.appendChild(option);
    }
    sel.addEventListener("change", function () {
      setSetting(field.key, sel.value);
      if (field.key === "theme") refreshThemeEditorRows();
    });
    controlWrap.appendChild(sel);
  } else if (field.type === "color") {
    const input = document.createElement("input");
    input.type = "color";
    input.value =
      value ||
      (field.themeToken && typeof getThemeColor === "function"
        ? getThemeColor(field.themeToken)
        : "#000000");
    let reset = null;
    const syncReset = function () {
      // The reset is only useful when an explicit colour overrides the theme.
      if (reset) reset.hidden = !getSetting(field.key);
    };
    input.addEventListener("input", function () {
      setSetting(field.key, input.value);
      syncReset();
    });
    controlWrap.appendChild(input);
    if (field.themeToken) {
      reset = document.createElement("button");
      reset.type = "button";
      reset.className = "mini-btn";
      reset.textContent = "↺";
      reset.title = "Follow the active theme";
      reset.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        setSetting(field.key, "");
        input.value =
          typeof getThemeColor === "function"
            ? getThemeColor(field.themeToken)
            : "#000000";
        syncReset();
      });
      controlWrap.appendChild(reset);
      syncReset();
    }
  } else if (field.type === "range") {
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(field.min);
    input.max = String(field.max);
    input.step = String(field.step || 1);
    input.value = String(value);
    const readout = document.createElement("span");
    readout.className = "settings-range-readout";
    readout.textContent = formatSettingValue(field, value);
    input.addEventListener("input", function () {
      const n = Number(input.value);
      readout.textContent = formatSettingValue(field, n);
      setSetting(field.key, n);
    });
    controlWrap.appendChild(input);
    controlWrap.appendChild(readout);
  } else if (field.type === "number") {
    const input = document.createElement("input");
    input.type = "number";
    if (field.min !== undefined) input.min = String(field.min);
    if (field.max !== undefined) input.max = String(field.max);
    if (field.step !== undefined) input.step = String(field.step);
    input.value = String(value);
    input.addEventListener("change", function () {
      setSetting(field.key, coerceSettingValue(field, input.value));
      input.value = String(getSetting(field.key));
    });
    controlWrap.appendChild(input);
  } else {
    const input = document.createElement("input");
    input.type = "text";
    input.value = value == null ? "" : String(value);
    input.addEventListener("change", function () {
      setSetting(field.key, input.value);
    });
    controlWrap.appendChild(input);
  }

  row.appendChild(controlWrap);
  return row;
}

function formatSettingValue(field, value) {
  if (field.type === "range") {
    const n = Number(value);
    if (field.step && field.step < 1) return n.toFixed(2);
    if (!Number.isInteger(n)) return n.toFixed(1);
    return String(n);
  }
  return String(value);
}

function renderSettingsColorMap(field) {
  const wrap = document.createElement("div");
  wrap.className = "settings-field settings-field-colormap";
  const text = document.createElement("span");
  text.className = "settings-field-text";
  text.innerHTML =
    "<span class='settings-field-label'>" +
    field.label +
    "</span>" +
    (field.hint
      ? "<span class='settings-field-hint'>" + field.hint + "</span>"
      : "");
  wrap.appendChild(text);

  const grid = document.createElement("div");
  grid.className = "settings-colormap-grid";
  const map = getSetting(field.key) || field.default;
  for (const cat of field.categories) {
    const item = document.createElement("label");
    item.className = "settings-colormap-item";
    const input = document.createElement("input");
    input.type = "color";
    input.value = map[cat] || "#888888";
    input.addEventListener("input", function () {
      const next = { ...(getSetting(field.key) || {}) };
      next[cat] = input.value;
      setSetting(field.key, next);
    });
    const name = document.createElement("span");
    name.textContent = cat;
    item.appendChild(input);
    item.appendChild(name);
    grid.appendChild(item);
  }
  wrap.appendChild(grid);
  return wrap;
}

function renderSettingsActionGroup(field) {
  const wrap = document.createElement("div");
  wrap.className = "settings-action-group";
  const title = document.createElement("div");
  title.className = "settings-field-label";
  title.textContent = field.label;
  wrap.appendChild(title);

  const row = document.createElement("div");
  row.className = "settings-action-row";
  for (const action of field.actions || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mini-btn";
    btn.textContent = action.label;
    btn.addEventListener("click", function () {
      runSettingsAction(action.action);
    });
    row.appendChild(btn);
  }
  wrap.appendChild(row);
  return wrap;
}

function refreshThemeEditorRows() {
  for (const sync of themeEditorSyncers) sync();
}

// Phase 5 colour editor: one row per curated token. Writes go through
// setThemeOverride(), which stores only that token and re-applies the theme, so
// rows update in place instead of re-rendering the whole settings modal.
function renderSettingsThemeOverrides(field) {
  const wrap = document.createElement("div");
  wrap.className = "settings-action-group settings-theme-overrides";
  const title = document.createElement("div");
  title.className = "settings-field-label";
  title.textContent = field.label;
  wrap.appendChild(title);
  if (field.hint) {
    const hint = document.createElement("div");
    hint.className = "settings-field-hint";
    hint.textContent = field.hint;
    wrap.appendChild(hint);
  }

  const summary = document.createElement("div");
  summary.className = "settings-theme-overrides-summary";
  wrap.appendChild(summary);

  const resetRow = document.createElement("div");
  resetRow.className = "settings-action-row";
  const resetAll = document.createElement("button");
  resetAll.type = "button";
  resetAll.className = "mini-btn";
  resetAll.textContent = "Reset all overrides";
  resetAll.addEventListener("click", function () {
    runSettingsAction("reset-theme-overrides");
  });

  const updateSummary = function () {
    const count = Object.keys(getSetting(field.key) || {}).length;
    summary.textContent = count
      ? count + (count === 1 ? " token overridden" : " tokens overridden")
      : "No overrides — following the selected theme.";
    resetAll.disabled = count === 0;
  };

  const list = document.createElement("div");
  list.className = "settings-theme-token-list";
  let lastGroup = "";
  for (const entry of THEME_EDITOR_TOKENS) {
    if (entry.group !== lastGroup) {
      lastGroup = entry.group;
      const groupLabel = document.createElement("div");
      groupLabel.className = "settings-theme-token-group";
      groupLabel.textContent = entry.group;
      list.appendChild(groupLabel);
    }
    list.appendChild(renderThemeTokenRow(entry, updateSummary));
  }
  wrap.appendChild(list);

  resetRow.appendChild(resetAll);
  wrap.appendChild(resetRow);
  updateSummary();
  return wrap;
}

function renderThemeTokenRow(entry, onChange) {
  const token = entry.token;
  const row = document.createElement("div");
  row.className = "settings-theme-token";
  row.title = "--" + token;

  const name = document.createElement("span");
  name.className = "settings-theme-token-name";
  name.textContent = entry.label;

  const swatch = document.createElement("input");
  swatch.type = "color";
  swatch.className = "settings-theme-token-swatch";
  swatch.setAttribute("aria-label", entry.label + " colour");

  const value = document.createElement("input");
  value.type = "text";
  value.className = "settings-theme-token-value";
  value.spellcheck = false;
  value.setAttribute("aria-label", entry.label + " CSS colour value");

  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "mini-btn settings-theme-token-reset";
  reset.textContent = "↺";
  reset.title = "Reset this token";

  const isOverridden = function () {
    const overrides = getSetting("themeOverrides");
    return (
      !!overrides &&
      typeof overrides === "object" &&
      Object.prototype.hasOwnProperty.call(overrides, token)
    );
  };

  const sync = function () {
    const effective =
      typeof getThemeColor === "function" ? getThemeColor(token) : "";
    swatch.value =
      typeof themeColorToHex === "function"
        ? themeColorToHex(effective, swatch.value || "#000000")
        : swatch.value || "#000000";
    value.value = effective;
    const overridden = isOverridden();
    row.classList.toggle("is-overridden", overridden);
    reset.hidden = !overridden;
  };
  themeEditorSyncers.push(sync);

  // An empty value deletes the token, which falls back to the active theme.
  const apply = function (next) {
    if (typeof setThemeOverride === "function") setThemeOverride(token, next);
    sync();
    onChange();
  };

  swatch.addEventListener("input", function () {
    apply(swatch.value);
  });

  value.addEventListener("change", function () {
    const next = value.value.trim();
    if (
      next &&
      typeof isValidThemeColor === "function" &&
      !isValidThemeColor(next)
    ) {
      sync();
      return;
    }
    apply(next);
  });

  reset.addEventListener("click", function (e) {
    e.preventDefault();
    e.stopPropagation();
    apply("");
  });

  row.appendChild(name);
  row.appendChild(swatch);
  row.appendChild(value);
  row.appendChild(reset);
  sync();
  return row;
}

function renderSettingsThemeManager(field) {
  const wrap = document.createElement("div");
  wrap.className = "settings-action-group settings-theme-manager";
  const title = document.createElement("div");
  title.className = "settings-field-label";
  title.textContent = field.label;
  wrap.appendChild(title);
  if (field.hint) {
    const hint = document.createElement("div");
    hint.className = "settings-field-hint";
    hint.textContent = field.hint;
    wrap.appendChild(hint);
  }

  const row = document.createElement("div");
  row.className = "settings-action-row";
  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "mini-btn";
  exportBtn.textContent = "Export current theme…";
  exportBtn.addEventListener("click", function () {
    runSettingsAction("export-theme");
  });
  row.appendChild(exportBtn);
  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "mini-btn";
  importBtn.textContent = "Import theme…";
  importBtn.addEventListener("click", function () {
    runSettingsAction("import-theme");
  });
  row.appendChild(importBtn);
  wrap.appendChild(row);

  const themes = typeof getUserThemes === "function" ? getUserThemes() : [];
  const list = document.createElement("div");
  list.className = "settings-theme-list";
  if (!themes.length) {
    const empty = document.createElement("div");
    empty.className = "settings-theme-empty";
    empty.textContent = "No imported themes yet.";
    list.appendChild(empty);
  } else {
    for (const theme of themes) {
      const item = document.createElement("div");
      item.className = "settings-theme-item";
      const name = document.createElement("span");
      name.className = "settings-theme-name";
      name.textContent = theme.name;
      const meta = document.createElement("span");
      meta.className = "settings-theme-meta";
      const parent =
        theme.extends &&
        typeof isThemeIdKnown === "function" &&
        isThemeIdKnown(theme.extends)
          ? theme.extends
          : "";
      meta.textContent =
        Object.keys(theme.colors).length +
        " tokens" +
        (parent ? " · extends " + parent : "");
      const del = document.createElement("button");
      del.type = "button";
      del.className = "mini-btn";
      del.textContent = "Delete";
      del.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (
          getSetting("confirmDestructive") &&
          !confirm('Delete imported theme "' + theme.name + '"?')
        )
          return;
        runSettingsAction("delete-theme", theme.id);
      });
      item.appendChild(name);
      item.appendChild(meta);
      item.appendChild(del);
      list.appendChild(item);
    }
  }
  wrap.appendChild(list);
  return wrap;
}

function runSettingsAction(action, argument) {
  switch (action) {
    case "export-theme":
      if (typeof downloadCurrentThemeJSON === "function")
        downloadCurrentThemeJSON();
      break;
    case "import-theme":
      if (typeof openThemeImportPicker === "function") openThemeImportPicker();
      break;
    case "reset-theme-overrides":
      if (
        Object.keys(getSetting("themeOverrides") || {}).length &&
        getSetting("confirmDestructive") &&
        !confirm("Clear all theme overrides?")
      )
        break;
      if (typeof clearThemeOverrides === "function") clearThemeOverrides();
      else setSetting("themeOverrides", {});
      if (settingsModalIsOpen()) renderSettingsBody(currentSettingsTab());
      toast("Theme overrides cleared");
      break;
    case "delete-theme":
      if (typeof deleteUserTheme === "function" && deleteUserTheme(argument)) {
        if (getSetting("theme") === argument)
          setSetting(
            "theme",
            typeof getActiveBaseThemeId === "function"
              ? getActiveBaseThemeId()
              : "dark",
          );
        if (settingsModalIsOpen()) renderSettingsBody(currentSettingsTab());
        toast("Theme deleted");
      }
      break;
    case "export-settings":
      downloadSettingsJSON();
      break;
    case "import-settings":
      openSettingsImportPicker();
      break;
    case "reset-settings":
      if (
        !getSetting("confirmDestructive") ||
        confirm("Reset every setting to its default value?")
      )
        resetAllSettings();
      break;
    case "export-graph":
      if (typeof downloadGraphJSON === "function") downloadGraphJSON();
      break;
    case "import-graph":
      if (typeof openLoadPicker === "function") openLoadPicker();
      break;
    case "save-session":
      if (typeof saveSessionToBrowser === "function")
        saveSessionToBrowser(true);
      break;
    case "restore-session":
      if (typeof restoreSessionFromBrowser === "function")
        restoreSessionFromBrowser();
      break;
    case "workspace-export":
      if (typeof downloadWorkspaceJSON === "function") downloadWorkspaceJSON();
      break;
    case "workspace-import":
      if (typeof openWorkspacePicker === "function") openWorkspacePicker();
      break;
    case "workspace-reset":
      if (typeof resetWorkspaceLayout === "function") resetWorkspaceLayout();
      break;
    case "clear-storage":
      if (
        !getSetting("confirmDestructive") ||
        confirm("Clear stored settings and session data from this browser?")
      ) {
        resetAllSettings();
        try {
          // Remove the defaults written by resetAllSettings as well.
          localStorage.removeItem(SETTINGS_STORAGE_KEY);
          localStorage.removeItem("nodegroid:session:v1");
          localStorage.removeItem(USER_THEMES_STORAGE_KEY);
          localStorage.removeItem(THEME_BASE_STORAGE_KEY);
        } catch (e) {
          /* ignore */
        }
        toast("Browser storage cleared");
      }
      break;
    default:
      break;
  }
}

// Shared helpers used by settings and main.js.
function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

function downloadJSONFile(data, filename) {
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

function toast(message, kind) {
  if (typeof getSetting === "function" && !getSetting("showToasts")) return;
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.className = "toast show" + (kind ? " " + kind : "");
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(function () {
    el.className = "toast";
  }, 2200);
}

// Escape closes the settings modal before any canvas shortcut handling.
document.addEventListener(
  "keydown",
  function (e) {
    if (e.key === "Escape" && settingsModalIsOpen()) {
      e.preventDefault();
      e.stopPropagation();
      closeSettingsModal();
    }
  },
  true,
);

// Apply persisted settings as soon as the DOM shell exists.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", applyAllSettings);
} else {
  applyAllSettings();
}
