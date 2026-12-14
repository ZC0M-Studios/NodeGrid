// @anchor(arch) #31 63f4068f-c37d-43e7-8e4f-8fb49b7ab1a1 | Chart spec | Chart option schema, precedence, presets and preset files.
// ============================================================
// CHART SPEC — every chart option is one flat key described by
// CHART_SCHEMA. The drawer, sanitiser and defaults derive from it.
//
// Precedence (lowest first): defaults → Settings ▸ Plotting →
// preset → Plot node values that differ from their default →
// drawer edits.
// ============================================================

const CHART_TYPE_OPTIONS = [
  { value: "auto", label: "Combo (per series)" },
  { value: "line", label: "Line" },
  { value: "step", label: "Step" },
  { value: "spline", label: "Smooth line" },
  { value: "area", label: "Area" },
  { value: "scatter", label: "Scatter" },
  { value: "bubble", label: "Bubble" },
  { value: "bar", label: "Bar" },
  { value: "hbar", label: "Horizontal bar" },
  { value: "histogram", label: "Histogram" },
  { value: "box", label: "Box plot" },
  { value: "heatmap", label: "Heatmap" },
  { value: "candlestick", label: "Candlestick" },
  { value: "pie", label: "Pie" },
  { value: "donut", label: "Donut" },
  { value: "radar", label: "Radar" },
  { value: "polar", label: "Polar" },
];

// Styles a single series may use inside a combo chart.
const CHART_SERIES_TYPES = ["line", "step", "spline", "area", "scatter", "bubble", "bar"];

// "classic" comes from PLOT_PALETTE (nodes.js); "custom" from paletteColors.
const CHART_PALETTES = {
  accessible: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
  "accessible-light": ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  mono: ["#f2f2f2", "#a8a8a8", "#d0d0d0", "#808080"],
};

function chartField(key, label, type, def, extra) {
  return Object.assign({ key, label, type, default: def }, extra || {});
}

function chartSelect(key, label, def, options, extra) {
  return chartField(key, label, "select", def, Object.assign({ options }, extra));
}

function chartNumber(key, label, def, min, max, step, extra) {
  return chartField(key, label, "number", def, Object.assign({ min, max, step }, extra));
}

function chartAxisFields(p, name, scales) {
  return [
    chartField(p + "Label", name + " label", "string", p === "x" ? "X" : p === "y" ? "Y" : ""),
    chartField(p + "Min", name + " minimum", "optnumber", ""),
    chartField(p + "Max", name + " maximum", "optnumber", ""),
    chartSelect(p + "Scale", name + " scale", "linear", scales),
    chartNumber(p + "Ticks", name + " tick count", 5, 2, 20, 1),
    chartSelect(p + "Format", name + " number format", "auto",
      ["auto", "fixed", "scientific", "integer", "percent", "compact"]),
    chartNumber(p + "Decimals", name + " decimals", 2, 0, 10, 1),
    chartField(p + "Prefix", name + " prefix", "string", ""),
    chartField(p + "Suffix", name + " suffix", "string", ""),
    chartField(p + "Grid", name + " grid lines", "boolean", true),
    chartField(p + "Line", name + " axis line", "boolean", false),
    chartField(p + "Color", name + " tick colour", "color", ""),
    chartField(p + "Invert", name + " inverted", "boolean", false),
  ];
}

const CHART_SCHEMA = [
  {
    id: "chart",
    title: "Chart type",
    fields: [chartSelect("type", "Type", "auto", CHART_TYPE_OPTIONS)],
  },
  {
    id: "titles",
    title: "Titles and text",
    fields: [
      chartField("title", "Title", "string", ""),
      chartField("subtitle", "Subtitle", "string", ""),
      chartSelect("titleAlign", "Title alignment", "center", ["left", "center", "right"]),
      chartNumber("titleSize", "Title size", 13, 8, 40, 1),
      chartNumber("subtitleSize", "Subtitle size", 11, 8, 32, 1),
      chartField("titleColor", "Title colour", "color", ""),
      chartSelect("fontFamily", "Font", "monospace", ["monospace", "sans-serif", "serif", "system-ui"]),
      chartNumber("fontSize", "Label size", 10, 7, 24, 1),
      chartField("textColor", "Label colour", "color", ""),
    ],
  },
  {
    id: "frame",
    title: "Frame",
    fields: [
      chartField("background", "Background", "color", ""),
      chartField("plotBackground", "Plot area background", "color", ""),
      chartNumber("padding", "Padding", 6, 0, 80, 1),
      chartNumber("borderWidth", "Border width", 0, 0, 10, 0.5),
      chartField("borderColor", "Border colour", "color", ""),
    ],
  },
  { id: "xaxis", title: "X axis", fields: chartAxisFields("x", "X", ["linear", "log", "category"]) },
  { id: "yaxis", title: "Y axis", fields: chartAxisFields("y", "Y", ["linear", "log"]) },
  { id: "y2axis", title: "Right Y axis", fields: chartAxisFields("y2", "Right Y", ["linear", "log"]) },
  {
    id: "grid",
    title: "Grid and axes",
    fields: [
      chartField("showAxes", "Show zero lines", "boolean", true),
      chartField("showLabels", "Show labels", "boolean", true),
      chartNumber("xLabelRotate", "X label rotation", 0, -90, 90, 15),
      chartField("gridShow", "Show grid", "boolean", true),
      chartSelect("gridMode", "Grid follows", "pixel", [
        { value: "pixel", label: "Fixed spacing" },
        { value: "ticks", label: "Axis ticks" },
      ]),
      chartNumber("gridScale", "Fixed spacing (px)", 40, 5, 200, 5),
      chartField("gridColor", "Grid colour", "color", ""),
      chartNumber("gridWidth", "Grid width", 1, 0.5, 4, 0.5),
      chartSelect("gridDash", "Grid pattern", "solid", ["solid", "dash", "dot"]),
    ],
  },
  {
    id: "legend",
    title: "Legend",
    fields: [
      chartField("showLegend", "Show legend", "boolean", true),
      chartSelect("legendPos", "Position", "top-right",
        ["top-right", "top-left", "bottom-right", "bottom-left", "top", "bottom", "right"]),
      chartNumber("legendSize", "Text size", 11, 8, 24, 1),
      chartField("legendColor", "Text colour", "color", ""),
      chartField("legendBackground", "Background", "color", ""),
    ],
  },
  {
    id: "seriesDefaults",
    title: "Series defaults",
    fields: [
      chartSelect("palette", "Palette", "classic", [
        { value: "classic", label: "Classic" },
        { value: "accessible", label: "Colour-blind safe (dark)" },
        { value: "accessible-light", label: "Colour-blind safe (light)" },
        { value: "mono", label: "Monochrome" },
        { value: "custom", label: "Custom" },
      ]),
      chartField("paletteColors", "Custom colours (#rrggbb, …)", "string", ""),
      chartField("seriesColor", "First series colour", "color", ""),
      chartNumber("lineWidth", "Line width", 1.5, 0.5, 12, 0.5),
      chartSelect("lineDash", "Line pattern", "solid", ["solid", "dash", "dot"]),
      chartSelect("marker", "Marker", "circle", ["none", "circle", "square", "triangle", "diamond"]),
      chartNumber("pointSize", "Point size", 2, 1, 20, 0.5),
      chartNumber("opacity", "Opacity", 0.8, 0.05, 1, 0.05),
      chartNumber("smoothing", "Moving average (points)", 1, 1, 200, 1),
      chartNumber("tension", "Curve tension", 0.5, 0, 1, 0.1),
      chartNumber("barWidth", "Bar width (px, 0 = auto)", 0, 0, 200, 1),
      chartNumber("barOpacity", "Bar opacity", 0.45, 0.05, 1, 0.05),
      chartNumber("areaOpacity", "Area opacity", 0.25, 0.05, 1, 0.05),
      chartField("stack", "Stack bars and areas", "boolean", false),
      chartField("valueLabels", "Value labels", "boolean", false),
    ],
  },
  {
    id: "behaviour",
    title: "Behaviour",
    fields: [
      chartSelect("tooltip", "Tooltip", "x", [
        { value: "x", label: "All series at x" },
        { value: "nearest", label: "Nearest point" },
        { value: "off", label: "Off" },
      ]),
      chartField("crosshair", "Crosshair", "boolean", true),
      chartNumber("tooltipDecimals", "Tooltip decimals", 3, 0, 10, 1),
      chartSelect("zoom", "Wheel zoom", "both", ["both", "x", "y", "none"]),
      chartSelect("pan", "Drag pan", "both", ["both", "x", "y", "none"]),
      chartNumber("window", "Rolling window (0 = all)", 0, 0, 100000, 10),
      chartNumber("maxPoints", "Max points per series", 5000, 10, 100000, 100),
      chartSelect("onRun", "On each run", "keep", [
        { value: "keep", label: "Append to data" },
        { value: "clear", label: "Clear data" },
      ]),
      chartField("sortX", "Sort points by x", "boolean", false),
      chartField("liveRedraw", "Redraw while running", "boolean", true),
    ],
  },
  {
    id: "annotations",
    title: "Reference lines and bands",
    fields: [
      chartField("refLines", "x=2; y=10:Limit:#ff0000:dot; y=1..5:Band", "string", ""),
      chartField("refColor", "Default colour", "color", ""),
      chartSelect("refDash", "Default pattern", "dash", ["solid", "dash", "dot"]),
    ],
  },
  {
    id: "typeOptions",
    title: "Type options",
    fields: [
      chartNumber("bins", "Histogram bins", 10, 1, 200, 1, { types: ["histogram"] }),
      chartField("boxOutliers", "Show outliers", "boolean", true, { types: ["box"] }),
      chartNumber("donutHole", "Donut hole", 0.55, 0.1, 0.9, 0.05, { types: ["donut"] }),
      chartSelect("sliceLabels", "Slice labels", "percent",
        ["none", "percent", "value", "label"], { types: ["pie", "donut"] }),
      chartNumber("startAngle", "Start angle", -90, -180, 180, 15, { types: ["pie", "donut", "radar", "polar"] }),
      chartNumber("radarFill", "Fill opacity", 0.25, 0, 1, 0.05, { types: ["radar", "polar"] }),
      chartField("heatLow", "Low colour", "color", "#0e3d7e", { types: ["heatmap"] }),
      chartField("heatHigh", "High colour", "color", "#cce3fd", { types: ["heatmap"] }),
      chartField("heatLabels", "Cell values", "boolean", false, { types: ["heatmap"] }),
      chartField("candleUp", "Rising colour", "color", "#0aac23", { types: ["candlestick"] }),
      chartField("candleDown", "Falling colour", "color", "#eb6263", { types: ["candlestick"] }),
    ],
  },
];

// Per-series overrides, keyed by the Plot Series / Plot Data node id.
// An empty string means "inherit".
const CHART_SERIES_FIELDS = [
  chartField("label", "Label", "string", ""),
  chartField("color", "Colour", "color", ""),
  chartSelect("style", "Style", "", [""].concat(CHART_SERIES_TYPES)),
  chartNumber("lineWidth", "Line width", 1.5, 0.5, 12, 0.5),
  chartSelect("dash", "Pattern", "solid", ["solid", "dash", "dot"]),
  chartSelect("marker", "Marker", "circle", ["none", "circle", "square", "triangle", "diamond"]),
  chartNumber("pointSize", "Point size", 2, 1, 20, 0.5),
  chartNumber("opacity", "Opacity", 0.8, 0.05, 1, 0.05),
  chartSelect("axis", "Y axis", "left", ["left", "right"]),
  chartField("stack", "Stack", "boolean", false),
  chartNumber("smoothing", "Moving average", 1, 1, 200, 1),
  chartField("valueLabels", "Value labels", "boolean", false),
  chartField("hidden", "Hidden", "boolean", false),
];

const CHART_FIELDS = new Map();
for (const section of CHART_SCHEMA)
  for (const field of section.fields) CHART_FIELDS.set(field.key, field);

const CHART_STRING_LIMIT = 500;

function chartDefaultSpec() {
  const spec = { series: {} };
  for (const [key, field] of CHART_FIELDS) spec[key] = field.default;
  return spec;
}

function chartOptionValue(option) {
  return option !== null && typeof option === "object" ? option.value : option;
}

// Returns the cleaned value, or undefined when it is not acceptable.
function sanitizeChartValue(field, value) {
  if (!field) return undefined;
  if (field.type === "boolean") return typeof value === "boolean" ? value : undefined;
  if (field.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    return Math.max(field.min, Math.min(field.max, value));
  }
  if (field.type === "optnumber") {
    if (value === "") return "";
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  }
  if (field.type === "select")
    return field.options.some((o) => chartOptionValue(o) === value) ? value : undefined;
  if (field.type === "color") {
    if (value === "") return "";
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  }
  return typeof value === "string" ? value.slice(0, CHART_STRING_LIMIT) : undefined;
}

// Keeps only known keys with valid values. Safe for untrusted input.
function sanitizeChartSpec(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, field] of CHART_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const value = sanitizeChartValue(field, raw[key]);
    if (value !== undefined) out[key] = value;
  }
  if (raw.series && typeof raw.series === "object" && !Array.isArray(raw.series)) {
    const series = {};
    for (const id of Object.keys(raw.series).slice(0, 64)) {
      if (!/^[\w-]{1,32}$/.test(id) || id === "__proto__" || id === "constructor" || id === "prototype")
        continue;
      const source = raw.series[id];
      if (!source || typeof source !== "object") continue;
      const entry = {};
      for (const field of CHART_SERIES_FIELDS) {
        if (!Object.prototype.hasOwnProperty.call(source, field.key)) continue;
        const value = sanitizeChartValue(field, source[field.key]);
        if (value !== undefined && value !== "") entry[field.key] = value;
      }
      if (Object.keys(entry).length) series[id] = entry;
    }
    if (Object.keys(series).length) out.series = series;
  }
  return out;
}

// ---- Settings ▸ Plotting layer ----

function chartSettingsSpec() {
  if (typeof getSetting !== "function") return {};
  const text = (key) => getSetting(key) || "";
  const number = (key, fallback) => Number(getSetting(key)) || fallback;
  const format = getSetting("plotTickFormat") || "auto";
  const spec = {
    type: getSetting("plotType") || "auto",
    showAxes: getSetting("plotShowAxes") !== false,
    showLabels: getSetting("plotShowLabels") !== false,
    title: text("plotTitle"),
    xLabel: text("plotXLabel") || "X",
    yLabel: text("plotYLabel") || "Y",
    y2Label: text("plotY2Label"),
    showLegend: getSetting("plotShowLegend") !== false,
    legendPos: getSetting("plotLegendPosition") || "top-right",
    xFormat: format,
    yFormat: format,
    y2Format: format,
    xScale: getSetting("plotLogX") === true ? "log" : "linear",
    yScale: getSetting("plotLogY") === true ? "log" : "linear",
    y2Scale: getSetting("plotLogY") === true ? "log" : "linear",
    refLines: text("plotRefLines"),
    barOpacity: number("plotBarOpacity", 0.45),
    areaOpacity: number("plotAreaOpacity", 0.25),
    gridScale: number("plotGridScale", 40),
    lineWidth: number("plotLineWidth", 1.5),
    pointSize: number("plotPointSize", 2),
  };
  // Colours follow the theme until the user picks something else.
  const color = (key, setting, fallback) => {
    const value = getSetting(setting);
    if (value && value !== fallback) spec[key] = value;
  };
  color("background", "plotBackground", "#10131a");
  color("gridColor", "plotGridColor", "#1f4a38");
  color("seriesColor", "plotSeriesColor", "#00dc82");
  return spec;
}

// ---- Plot node layer: only values that differ from the field default ----

function chartChangedFields(node) {
  const fields = node.fields || {};
  const defs = node.def().fields || [];
  const changed = {};
  for (const def of defs) {
    const value = fields[def.key];
    if (value !== undefined && value !== def.default) changed[def.key] = value;
  }
  return changed;
}

function chartNodeSpec(node) {
  const changed = chartChangedFields(node);
  const spec = {};
  for (const key of ["title", "xLabel", "yLabel", "y2Label", "legendPos", "showLegend", "refLines"])
    if (changed[key] !== undefined) spec[key] = changed[key];
  if (changed.tickFormat !== undefined)
    spec.xFormat = spec.yFormat = spec.y2Format = changed.tickFormat;
  if (changed.logX !== undefined) spec.xScale = changed.logX ? "log" : "linear";
  if (changed.logY !== undefined) spec.yScale = spec.y2Scale = changed.logY ? "log" : "linear";
  return sanitizeChartSpec(spec);
}

function chartNodeSeriesStyle(node) {
  const changed = chartChangedFields(node);
  const style = {};
  for (const key of ["color", "style", "lineWidth", "dash", "marker", "opacity", "axis", "stack"]) {
    if (changed[key] === undefined) continue;
    style[key] = key === "lineWidth" || key === "opacity" ? Number(changed[key]) : changed[key];
  }
  return style;
}

function chartNodeTarget(node) {
  return {
    chart: String((node.fields && node.fields.chart) || "").trim().slice(0, 40),
    preset: String((node.fields && node.fields.preset) || ""),
    spec: node.type === "plot_graph" ? chartNodeSpec(node) : {},
  };
}

// ---- Presets ----

function chartPreset(id, group, name, spec) {
  return { id, group, name, description: "", spec, builtin: true };
}

const CHART_PRESETS = [
  chartPreset("line", "Lines", "Line", { type: "line" }),
  chartPreset("smooth", "Lines", "Smooth line", { type: "spline", marker: "none", lineWidth: 2 }),
  chartPreset("step", "Lines", "Step", { type: "step" }),
  chartPreset("area", "Lines", "Area", { type: "area" }),
  chartPreset("area-stacked", "Lines", "Stacked area", { type: "area", stack: true }),
  chartPreset("scatter", "Lines", "Scatter", { type: "scatter", pointSize: 4 }),
  chartPreset("bubble", "Lines", "Bubble", { type: "bubble", pointSize: 3 }),
  chartPreset("monitor", "Lines", "Live monitor", { type: "line", marker: "none", window: 200 }),
  chartPreset("bar", "Bars", "Bar", { type: "bar" }),
  chartPreset("bar-stacked", "Bars", "Stacked bar", { type: "bar", stack: true }),
  chartPreset("bar-horizontal", "Bars", "Horizontal bar", { type: "hbar" }),
  chartPreset("combo", "Bars", "Combo (per series)", { type: "auto" }),
  chartPreset("histogram", "Statistical", "Histogram", { type: "histogram", xLabel: "Value", yLabel: "Count" }),
  chartPreset("box", "Statistical", "Box plot", { type: "box", gridMode: "ticks" }),
  chartPreset("heatmap", "Statistical", "Heatmap", { type: "heatmap", gridShow: false }),
  chartPreset("candlestick", "Financial", "Candlestick", { type: "candlestick", gridMode: "ticks" }),
  chartPreset("pie", "Circular", "Pie", { type: "pie", gridShow: false, legendPos: "right" }),
  chartPreset("donut", "Circular", "Donut", { type: "donut", gridShow: false, legendPos: "right" }),
  chartPreset("radar", "Circular", "Radar", { type: "radar", gridShow: false }),
  chartPreset("polar", "Circular", "Polar", { type: "polar", gridShow: false }),
  chartPreset("minimal", "Styles", "Minimal", { gridShow: false, marker: "none", legendPos: "bottom" }),
  chartPreset("presentation", "Styles", "Presentation", {
    titleSize: 20, fontSize: 14, legendSize: 14, lineWidth: 3, pointSize: 4,
    fontFamily: "sans-serif", palette: "accessible",
  }),
  chartPreset("print", "Styles", "Print (light)", {
    background: "#ffffff", textColor: "#191919", titleColor: "#191919", legendColor: "#191919",
    legendBackground: "#ffffff", gridColor: "#e7e7e7", gridMode: "ticks",
    palette: "accessible-light", fontFamily: "sans-serif",
  }),
  chartPreset("neon", "Styles", "Neon", {
    background: "#05010f", gridColor: "#3a1a6a", textColor: "#d8c8ff", titleColor: "#ffffff",
    palette: "custom", paletteColors: "#00f5ff,#ff2bd6,#f9f871,#39ff14", lineWidth: 2.5,
  }),
];

const CHART_PRESETS_KEY = "nodegroid:chart-presets:v1";
const CHART_PRESET_APP = "nodegroid-chart-presets";
const CHART_PRESET_FILE_LIMIT = 1024 * 1024;
const CHART_PRESET_MAX = 200;

// Presets carried inside an opened graph file; kept for this session only.
const CHART_EMBEDDED_PRESETS = new Map();
let chartPresetCache = { raw: null, list: [] };

function normalizeChartPreset(item) {
  if (!item || typeof item !== "object" || typeof item.name !== "string") return null;
  if (!item.spec || typeof item.spec !== "object") return null;
  return {
    id: String(item.id || "").slice(0, 64),
    group: "Custom",
    name: item.name.trim().slice(0, 80) || "Imported preset",
    description: String(item.description || "").slice(0, CHART_STRING_LIMIT),
    spec: sanitizeChartSpec(item.spec),
  };
}

function getCustomChartPresets() {
  // Headless tools load this file without browser storage.
  if (typeof localStorage === "undefined") return [];
  const raw = localStorage.getItem(CHART_PRESETS_KEY);
  if (raw === chartPresetCache.raw) return chartPresetCache.list.slice();
  let list = [];
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) list = parsed.map(normalizeChartPreset).filter((p) => p && p.id);
  } catch (error) {
    console.warn("Ignoring unreadable chart presets:", error);
  }
  chartPresetCache = { raw, list };
  return list.slice();
}

function storeCustomChartPresets(list) {
  localStorage.setItem(
    CHART_PRESETS_KEY,
    JSON.stringify(list.map((p) => ({ id: p.id, name: p.name, description: p.description, spec: p.spec }))),
  );
}

function newChartPresetId() {
  return "custom-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function getChartPresetById(id) {
  if (!id) return null;
  return CHART_PRESETS.find((p) => p.id === id) ||
    getCustomChartPresets().find((p) => p.id === id) ||
    CHART_EMBEDDED_PRESETS.get(id) || null;
}

function getAllChartPresets() {
  const custom = getCustomChartPresets();
  const known = new Set(custom.map((p) => p.id));
  const embedded = Array.from(CHART_EMBEDDED_PRESETS.values()).filter((p) => !known.has(p.id));
  return CHART_PRESETS.concat(custom, embedded);
}

function chartPresetFieldOptions() {
  return [{ value: "", label: "(keep chart preset)" }].concat(
    getAllChartPresets().map((p) => ({ value: p.id, label: p.group + " / " + p.name })),
  );
}

function saveCustomChartPreset(name, description, spec) {
  if (!String(name || "").trim()) throw new Error("Preset name cannot be empty.");
  const preset = normalizeChartPreset({ id: newChartPresetId(), name: String(name), description, spec });
  const list = getCustomChartPresets();
  if (list.length >= CHART_PRESET_MAX) throw new Error("Too many custom presets.");
  list.push(preset);
  storeCustomChartPresets(list);
  return preset;
}

function renameCustomChartPreset(id, name) {
  const next = String(name || "").trim().slice(0, 80);
  if (!next) throw new Error("Preset name cannot be empty.");
  const list = getCustomChartPresets();
  if (!list.some((p) => p.id === id)) throw new Error("Custom preset not found.");
  storeCustomChartPresets(list.map((p) => (p.id === id ? Object.assign({}, p, { name: next }) : p)));
}

function deleteCustomChartPreset(id) {
  const list = getCustomChartPresets();
  if (!list.some((p) => p.id === id)) throw new Error("Custom preset not found.");
  storeCustomChartPresets(list.filter((p) => p.id !== id));
}

// ids omitted = every custom preset.
function exportChartPresetsData(ids) {
  const list = ids ? ids.map(getChartPresetById).filter(Boolean) : getCustomChartPresets();
  return {
    app: CHART_PRESET_APP,
    version: 1,
    presets: list.map((p) => ({ id: p.id, name: p.name, description: p.description, spec: p.spec })),
  };
}

// Returns the imported presets. Nothing is stored unless the whole file is valid.
function importChartPresetsData(data) {
  if (!data || data.app !== CHART_PRESET_APP || data.version !== 1 || !Array.isArray(data.presets))
    throw new Error("Unsupported chart preset file.");
  const current = getCustomChartPresets();
  if (current.length + data.presets.length > CHART_PRESET_MAX) throw new Error("Too many custom presets.");
  const ids = new Set(current.map((p) => p.id));
  const imported = data.presets.map((item) => {
    const preset = normalizeChartPreset(item);
    if (!preset) throw new Error("Chart preset file contains an invalid entry.");
    if (!/^custom-[\w-]{1,48}$/.test(preset.id) || ids.has(preset.id)) preset.id = newChartPresetId();
    ids.add(preset.id);
    return preset;
  });
  storeCustomChartPresets(current.concat(imported));
  return imported;
}

// ---- Resolution ----

function resolveChartSpec(chart) {
  const preset = chart && getChartPresetById(chart.presetId || chart.nodePresetId);
  const presetSpec = preset ? preset.spec : {};
  const overrides = (chart && chart.overrides) || {};
  const spec = Object.assign(
    chartDefaultSpec(),
    chartSettingsSpec(),
    presetSpec,
    (chart && chart.nodeSpec) || {},
    overrides,
  );
  spec.series = {};
  for (const source of [presetSpec.series, overrides.series])
    for (const id of Object.keys(source || {}))
      spec.series[id] = Object.assign({}, spec.series[id], source[id]);
  return spec;
}
