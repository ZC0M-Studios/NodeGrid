// @anchor(arch) #29 e75dc1cf-d31e-404c-bd03-76a44c0d32fc | Chart panel | Chart tabs, plot data, interactions, drawer and exports.
// ============================================================
// CHART PANEL — owns the named charts shown in the Plot panel.
// A chart is { name, presetId, overrides, nodePresetId, nodeSpec,
// series: Map<seriesId, {id, index, label, node, points}>, view }.
// presetId/overrides come from the user and are saved with the
// graph; nodePresetId/nodeSpec come from the last run.
// ============================================================

const CHART_MAIN = "Main";
const CHART_LIMIT = 32;
// Overrides that describe content; they survive switching presets.
const CHART_CONTENT_KEYS = ["title", "subtitle", "xLabel", "yLabel", "y2Label", "refLines", "series"];
const CHART_STYLE_KEYS = ["color", "style", "lineWidth", "dash", "marker", "opacity", "axis", "stack"];

const chartStore = new Map();
let activeChartName = CHART_MAIN;
let chartDrawerOpen = false;
const chartOpenSections = new Set(["chart"]);
let graphAnimationFrame = null;
let graphRedrawTimer = null;
let graphMouse = null; // {px, py} in canvas CSS pixels
let graphLastRender = null;
let chartDrawerSignature = "";
let chartChromeSignature = "";

function chartEmptyView() {
  return { xMin: null, xMax: null, yMin: null, yMax: null, y2Min: null, y2Max: null };
}

function getChart(name) {
  const key = String(name || "").trim().slice(0, 40) || CHART_MAIN;
  let chart = chartStore.get(key);
  if (!chart) {
    if (chartStore.size >= CHART_LIMIT) return chartStore.get(CHART_MAIN);
    chart = {
      name: key, presetId: "", overrides: {}, nodePresetId: "", nodeSpec: {},
      series: new Map(), view: chartEmptyView(), hiddenSlices: new Set(),
      runId: null, limit: 5000, live: true, nextIndex: 0,
    };
    chartStore.set(key, chart);
  }
  return chart;
}
getChart(CHART_MAIN);

function activeChart() {
  return chartStore.get(activeChartName) || getChart(CHART_MAIN);
}

function chartClearData(chart) {
  chart.series.clear();
  chart.hiddenSlices.clear();
  chart.nextIndex = 0;
  chart.view = chartEmptyView();
}

function clearAllChartData() {
  for (const chart of chartStore.values()) chartClearData(chart);
}

// ---- data intake ----

function chartStorePoint(chart, s, x) {
  if (s.y === null || s.y === undefined) return;
  let series = chart.series.get(s.seriesId);
  if (!series) {
    series = { id: s.seriesId, index: chart.nextIndex++, label: s.label, node: {}, points: [] };
    chart.series.set(s.seriesId, series);
  }
  if (s.label) series.label = s.label;
  series.node = {};
  for (const key of CHART_STYLE_KEYS) if (s[key] !== undefined) series.node[key] = s[key];
  const point = { x: Number.isFinite(Number(s.x)) ? Number(s.x) : x, y: s.y };
  for (const key of ["cat", "r", "o", "h", "l", "c"]) if (s[key] !== undefined) point[key] = s[key];
  series.points.push(point);
  while (series.points.length > chart.limit) series.points.shift();
}

function chartApplyTarget(chart, target) {
  if (!target) return;
  if (target.preset) chart.nodePresetId = target.preset;
  Object.assign(chart.nodeSpec, target.spec);
}

function rtShowGraphPanel() {
  if (typeof RUNTIME !== "undefined" && RUNTIME.silent) return;
  const panel = document.getElementById("graphpanel");
  if (!panel) return;
  if (typeof getSetting === "function" && getSetting("autoOpenPlot") === false) return;

  const hidden = panel.classList.contains("hidden");
  const needsReveal = typeof panelNeedsReveal === "function" ? panelNeedsReveal("graphpanel") : hidden;
  if (!needsReveal) return;

  if (hidden) clearAllChartData();
  if (typeof panelShow !== "function" || !panelShow("graphpanel")) panel.classList.remove("hidden");
  renderGraph();
}

// seriesData = [{ seriesId, x, y, label, ...style, ...pointExtras }, ...]
// target = { chart, preset, spec } from the plotting node.
function rtPlotPoint(x, seriesData, target) {
  if (typeof tracePlotPoint === "function") tracePlotPoint(x, seriesData, target);
  if (typeof RUNTIME !== "undefined" && RUNTIME.silent) return;
  rtShowGraphPanel();

  const chart = getChart(target && target.chart);
  const runId = typeof RUNTIME !== "undefined" ? RUNTIME.runId : null;
  const newRun = chart.runId !== runId;
  if (newRun) {
    chart.runId = runId;
    chart.nodeSpec = {};
    chart.nodePresetId = "";
  }
  chartApplyTarget(chart, target);
  if (newRun) {
    const spec = resolveChartSpec(chart);
    chart.limit = spec.maxPoints;
    chart.live = spec.liveRedraw;
    if (spec.onRun === "clear") chartClearData(chart);
  }
  for (const s of seriesData) chartStorePoint(chart, s, x);
  if (!activeChart().series.size && chart.series.size) activeChartName = chart.name;
  scheduleGraphRender(chart.live);
}

function scheduleGraphRender(live) {
  if (live) {
    if (!graphAnimationFrame)
      graphAnimationFrame = requestAnimationFrame(() => {
        graphAnimationFrame = null;
        renderGraph();
      });
    return;
  }
  // Redraw once the data stops arriving.
  if (graphRedrawTimer) clearTimeout(graphRedrawTimer);
  graphRedrawTimer = setTimeout(renderGraph, 250);
}

// Rebuild every chart from recorded trace points (see trace.js).
function chartReplay(plotPoints, cursor) {
  clearAllChartData();
  for (const p of plotPoints) {
    if (p.i > cursor) break;
    const chart = getChart(p.target && p.target.chart);
    chartApplyTarget(chart, p.target);
    for (const s of p.series) chartStorePoint(chart, s, p.x);
  }
  renderGraph();
}

// ---- rendering ----

function renderGraph() {
  graphLastRender = null;
  const canvas = document.getElementById("graph-canvas");
  if (!canvas || !canvas.parentElement) return;
  const width = canvas.parentElement.clientWidth;
  const height = canvas.parentElement.clientHeight;
  // A background tab has no size; it redraws when the ResizeObserver sees it.
  if (width < 2 || height < 2) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const chart = activeChart();
  const spec = resolveChartSpec(chart);
  chart.limit = spec.maxPoints;
  graphLastRender = renderChart(ctx, width, height, chart, spec);

  if (Object.values(chart.view).some((v) => v !== null)) {
    ctx.fillStyle = chartColors(spec).ref;
    ctx.font = "10px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("zoomed — double-click to reset", 8, 2);
  }
  if (graphMouse) drawChartHover(ctx, width, height, graphLastRender, graphMouse.px, graphMouse.py);
  refreshChartChrome();
}

function resetGraphView() {
  activeChart().view = chartEmptyView();
  renderGraph();
}

// Which scales the chart's zoom/pan setting allows to move.
function chartMovableAxes(mode) {
  const { scales, spec } = graphLastRender;
  const setting = spec[mode];
  const axes = [];
  if (setting === "none") return axes;
  if (setting !== "y" && scales.x) axes.push(["x", scales.x, "px"]);
  // Horizontal bars run values along x, so "y only" never moves them.
  if (setting !== "x" && scales.y) axes.push(["y", scales.y, "py"]);
  if (setting !== "x" && scales.y2) axes.push(["y2", scales.y2, "py"]);
  return axes;
}

// Shift both ends of an axis in scale space, so log axes behave.
function chartSetView(view, key, scale, map) {
  const t = (v) => (scale.log ? Math.log10(v) : v);
  const back = (v) => (scale.log ? Math.pow(10, v) : v);
  view[key + "Min"] = back(map(t(scale.min)));
  view[key + "Max"] = back(map(t(scale.max)));
}

function initGraphInteractions(canvas) {
  if (!canvas) return;
  const getMouse = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { px: e.clientX - rect.left, py: e.clientY - rect.top };
  };

  canvas.addEventListener("mousemove", (e) => {
    graphMouse = getMouse(e);
    renderGraph();
  });
  canvas.addEventListener("mouseleave", () => {
    graphMouse = null;
    renderGraph();
  });

  canvas.addEventListener("wheel", (e) => {
    if (!graphLastRender) return;
    const axes = chartMovableAxes("zoom");
    if (!axes.length) return;
    e.preventDefault();
    const m = getMouse(e);
    const factor = e.deltaY < 0 ? 1 / 1.15 : 1.15;
    const view = activeChart().view;
    for (const [key, scale, at] of axes) {
      const value = scale.from(m[at]);
      const pivot = scale.log ? Math.log10(value) : value;
      chartSetView(view, key, scale, (v) => pivot + (v - pivot) * factor);
    }
    renderGraph();
  }, { passive: false });

  let pan = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("mousedown", (e) => {
    const panButton = e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey);
    if (!panButton || !graphLastRender) return;
    const axes = chartMovableAxes("pan");
    if (!axes.length) return;
    e.preventDefault();
    pan = { start: getMouse(e), axes, view: activeChart().view };
  });
  window.addEventListener("mousemove", (e) => {
    if (!pan) return;
    const m = getMouse(e);
    for (const [key, scale, at] of pan.axes) {
      const lo = scale.log ? Math.log10(scale.min) : scale.min;
      const hi = scale.log ? Math.log10(scale.max) : scale.max;
      const delta = ((m[at] - pan.start[at]) / (scale.p1 - scale.p0)) * (hi - lo);
      chartSetView(pan.view, key, scale, (v) => v - delta);
    }
    renderGraph();
  });
  window.addEventListener("mouseup", () => { pan = null; });

  canvas.addEventListener("dblclick", (e) => {
    e.preventDefault();
    resetGraphView();
  });

  // Clicking a legend entry shows or hides it.
  canvas.addEventListener("click", (e) => {
    if (e.shiftKey || !graphLastRender) return;
    const m = getMouse(e);
    const hit = graphLastRender.legendHits.find(
      (h) => m.px >= h.x && m.px <= h.x + h.w && m.py >= h.y && m.py <= h.y + h.h);
    if (!hit) return;
    if (hit.item.kind === "slice") {
      const hidden = activeChart().hiddenSlices;
      if (!hidden.delete(hit.item.id)) hidden.add(hit.item.id);
      renderGraph();
    } else {
      chartDrawerSignature = "";
      chartSetSeriesOverride(hit.item.id, "hidden", hit.item.hidden ? undefined : true);
    }
  });
}

// ---- user edits ----

function chartCommit() {
  if (typeof debouncedSaveHistory === "function") debouncedSaveHistory();
  if (typeof scheduleWorkspaceSave === "function") scheduleWorkspaceSave();
}

// value undefined = back to the inherited value.
function chartSetOverride(key, value) {
  const chart = activeChart();
  if (value === undefined) delete chart.overrides[key];
  else {
    const clean = sanitizeChartValue(CHART_FIELDS.get(key), value);
    if (clean === undefined) return;
    chart.overrides[key] = clean;
  }
  chart.limit = resolveChartSpec(chart).maxPoints;
  chartCommit();
  renderGraph();
}

function chartSetSeriesOverride(seriesId, key, value) {
  const chart = activeChart();
  const all = Object.assign({}, chart.overrides.series);
  const entry = Object.assign({}, all[String(seriesId)]);
  if (value === undefined || value === "") delete entry[key];
  else entry[key] = value;
  if (Object.keys(entry).length) all[String(seriesId)] = entry;
  else delete all[String(seriesId)];
  const clean = sanitizeChartSpec({ series: all }).series;
  if (clean) chart.overrides.series = clean;
  else delete chart.overrides.series;
  chartCommit();
  renderGraph();
}

// Picking a preset drops style overrides but keeps titles, labels and series edits.
function chartSelectPreset(id) {
  const chart = activeChart();
  chart.presetId = id && getChartPresetById(id) ? id : "";
  const kept = {};
  for (const key of CHART_CONTENT_KEYS)
    if (chart.overrides[key] !== undefined) kept[key] = chart.overrides[key];
  chart.overrides = kept;
  chart.view = chartEmptyView();
  chartDrawerSignature = "";
  chartCommit();
  renderGraph();
}

// What the user has configured on this chart, ready to store as a preset.
function chartCurrentPresetSpec(chart) {
  const preset = getChartPresetById(chart.presetId || chart.nodePresetId);
  const spec = Object.assign({}, preset && preset.spec, chart.nodeSpec, chart.overrides);
  delete spec.series; // series keys are node ids, meaningless in another graph
  return spec;
}

// ---- saving with the graph ----

function chartExportState() {
  const charts = [];
  const used = new Map();
  for (const chart of chartStore.values()) {
    if (!chart.presetId && !Object.keys(chart.overrides).length) continue;
    charts.push({
      name: chart.name,
      presetId: chart.presetId,
      overrides: JSON.parse(JSON.stringify(chart.overrides)),
    });
    const preset = chart.presetId && getChartPresetById(chart.presetId);
    if (preset && !preset.builtin) used.set(preset.id, preset);
  }
  if (!charts.length) return {};
  const out = { charts };
  if (used.size)
    out.chartPresets = Array.from(used.values(), (p) => ({ id: p.id, name: p.name, spec: p.spec }));
  return out;
}

// keepData is set for undo/redo, which must not wipe plotted points.
function chartImportState(data, keepData) {
  if (!keepData) {
    clearAllChartData();
    for (const name of Array.from(chartStore.keys()))
      if (name !== CHART_MAIN) chartStore.delete(name);
    CHART_EMBEDDED_PRESETS.clear();
    activeChartName = CHART_MAIN;
  }
  for (const item of Array.isArray(data && data.chartPresets) ? data.chartPresets : []) {
    const preset = normalizeChartPreset(item);
    if (preset && preset.id) CHART_EMBEDDED_PRESETS.set(preset.id, preset);
  }
  for (const chart of chartStore.values()) {
    chart.presetId = "";
    chart.overrides = {};
    if (!keepData) {
      chart.nodeSpec = {};
      chart.nodePresetId = "";
      chart.runId = null;
    }
  }
  for (const item of Array.isArray(data && data.charts) ? data.charts.slice(0, CHART_LIMIT) : []) {
    if (!item || typeof item.name !== "string") continue;
    const chart = getChart(item.name);
    chart.presetId = typeof item.presetId === "string" ? item.presetId.slice(0, 64) : "";
    chart.overrides = sanitizeChartSpec(item.overrides);
  }
  chartDrawerSignature = "";
  renderGraph();
}

function chartWorkspaceState() {
  return { drawerOpen: chartDrawerOpen, view: Object.assign({}, activeChart().view) };
}

function chartApplyWorkspace(data) {
  if (!data || typeof data !== "object") return;
  if (typeof data.drawerOpen === "boolean") setChartDrawer(data.drawerOpen);
  if (data.view && typeof data.view === "object") {
    const view = activeChart().view;
    for (const key of Object.keys(view)) {
      const value = data.view[key];
      view[key] = typeof value === "number" && Number.isFinite(value) ? value : null;
    }
  }
  renderGraph();
}

// ---- panel chrome: preset dropdown and tabs ----

function refreshChartChrome() {
  const chart = activeChart();
  const presets = getAllChartPresets();
  const names = Array.from(chartStore.values())
    .filter((c) => c.name === CHART_MAIN || c.series.size || c.presetId || Object.keys(c.overrides).length)
    .map((c) => c.name);
  const signature = JSON.stringify([chart.name, chart.presetId, presets.map((p) => [p.id, p.name]), names]);
  if (signature !== chartChromeSignature) {
    chartChromeSignature = signature;
    buildPresetSelect(chart, presets);
    buildChartTabs(names);
  }
  if (chartDrawerOpen) {
    const drawer = JSON.stringify([chart.name, chart.presetId, resolveChartSpec(chart).type,
      Array.from(chart.series.keys())]);
    if (drawer !== chartDrawerSignature) {
      chartDrawerSignature = drawer;
      buildChartDrawer();
    }
  }
}

function chartElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function chartButton(label, title, onClick) {
  const button = chartElement("button", "mini-btn", label);
  button.title = title;
  button.onclick = onClick;
  return button;
}

function buildPresetSelect(chart, presets) {
  const select = document.getElementById("graph-preset");
  if (!select) return;
  select.innerHTML = "";
  const none = chartElement("option", "", "Preset: default");
  none.value = "";
  select.appendChild(none);
  const groups = new Map();
  for (const preset of presets) {
    if (!groups.has(preset.group)) {
      const group = chartElement("optgroup");
      group.label = preset.group;
      groups.set(preset.group, group);
      select.appendChild(group);
    }
    const option = chartElement("option", "", preset.name);
    option.value = preset.id;
    groups.get(preset.group).appendChild(option);
  }
  select.value = chart.presetId;
  select.onchange = () => chartSelectPreset(select.value);
}

function buildChartTabs(names) {
  const host = document.getElementById("graph-tabs");
  if (!host) return;
  host.innerHTML = "";
  host.classList.toggle("hidden", names.length < 2);
  for (const name of names) {
    const tab = chartButton(name, "Show chart " + name, () => {
      activeChartName = name;
      graphMouse = null;
      renderGraph();
    });
    if (name === activeChart().name) tab.classList.add("active");
    host.appendChild(tab);
  }
}

// ---- drawer ----

function setChartDrawer(open) {
  chartDrawerOpen = !!open;
  chartDrawerSignature = "";
  const drawer = document.getElementById("graph-drawer");
  if (drawer) drawer.classList.toggle("hidden", !chartDrawerOpen);
  const button = document.getElementById("btn-graph-options");
  if (button) button.classList.toggle("active", chartDrawerOpen);
}

// onSet(value | undefined) applies or clears one override.
function chartDrawerRow(field, value, overridden, onSet) {
  const row = chartElement("label", "chart-row");
  row.appendChild(chartElement("span", "chart-row-label", field.label));
  const reset = chartButton("↺", "Reset to inherited value", (event) => {
    if (event) event.preventDefault();
    chartDrawerSignature = "";
    onSet(undefined);
  });
  reset.className = "mini-btn chart-reset" + (overridden ? "" : " chart-reset-idle");
  const apply = (next) => {
    reset.classList.remove("chart-reset-idle");
    onSet(next);
  };
  let input;
  if (field.type === "select") {
    input = chartElement("select", "field-input");
    for (const option of field.options) {
      const optionValue = chartOptionValue(option);
      const label = typeof option === "object" ? option.label : optionValue || "(inherit)";
      const item = chartElement("option", "", label);
      item.value = optionValue;
      input.appendChild(item);
    }
    input.value = value;
    input.onchange = () => apply(input.value);
  } else if (field.type === "boolean") {
    input = chartElement("input", "field-input");
    input.type = "checkbox";
    input.checked = !!value;
    input.onchange = () => apply(input.checked);
  } else {
    input = chartElement("input", "field-input");
    input.type = field.type === "number" ? "number" : field.type === "color" ? "color" : "text";
    if (field.type === "number") {
      input.min = field.min;
      input.max = field.max;
      input.step = field.step;
    }
    if (field.type === "optnumber") input.placeholder = "auto";
    input.value = value;
    input.onchange = () => {
      const text = String(input.value).trim();
      if (field.type === "number") {
        if (text !== "") apply(Number(text));
      } else if (field.type === "optnumber") {
        if (text === "") onSet(undefined);
        else if (Number.isFinite(Number(text))) apply(Number(text));
      } else apply(input.value);
    };
  }
  row.appendChild(input);
  row.appendChild(reset);
  return row;
}

function chartDrawerSection(id, title) {
  const section = chartElement("details", "chart-section");
  section.open = chartOpenSections.has(id);
  section.addEventListener("toggle", () => {
    if (section.open) chartOpenSections.add(id);
    else chartOpenSections.delete(id);
  });
  section.appendChild(chartElement("summary", "", title));
  return section;
}

// Colour inputs need a concrete value even while inheriting.
function chartDrawerColor(key, spec) {
  if (spec[key]) return spec[key];
  const colors = chartColors(spec);
  const fallback = {
    background: colors.bg, plotBackground: colors.bg, gridColor: colors.grid, borderColor: colors.grid,
    titleColor: colors.title, legendColor: colors.legendText, legendBackground: colors.legendBg,
    refColor: colors.ref, seriesColor: colors.series,
  }[key] || colors.text;
  return typeof themeColorToHex === "function" ? themeColorToHex(fallback, "#000000") : "#000000";
}

function downloadChartPresetFile(chart) {
  const preset = getChartPresetById(chart.presetId);
  const name = preset ? preset.name : chart.name;
  downloadJSONFile(
    {
      app: CHART_PRESET_APP,
      version: 1,
      presets: [{ id: newChartPresetId(), name, description: "", spec: chartCurrentPresetSpec(chart) }],
    },
    (name.replace(/[^\w-]+/g, "-").toLowerCase() || "chart") + ".nodegroid-chart.json",
  );
}

function buildChartPresetActions(chart) {
  const bar = chartElement("div", "chart-actions");
  const selected = () => {
    const preset = getCustomChartPresets().find((p) => p.id === chart.presetId);
    if (!preset) throw new Error("Select a custom preset first.");
    return preset;
  };
  const action = (label, title, run) =>
    bar.appendChild(chartButton(label, title, () => {
      try {
        run();
      } catch (error) {
        alert(error.message || String(error));
      }
      chartDrawerSignature = "";
      renderGraph();
    }));
  action("Save as…", "Save these settings as a custom preset", () => {
    const name = prompt("Preset name:", "My chart");
    if (name === null) return;
    chartSelectPreset(saveCustomChartPreset(name, "", chartCurrentPresetSpec(chart)).id);
  });
  action("Rename", "Rename the selected custom preset", () => {
    const preset = selected();
    const name = prompt("New preset name:", preset.name);
    if (name !== null) renameCustomChartPreset(preset.id, name);
  });
  action("Delete", "Delete the selected custom preset", () => {
    const preset = selected();
    if (!confirm("Delete preset “" + preset.name + "”?")) return;
    deleteCustomChartPreset(preset.id);
    chartSelectPreset("");
  });
  action("Export", "Save the current settings to a preset file", () => downloadChartPresetFile(chart));
  action("Export all", "Save every custom preset to one file", () => {
    if (!getCustomChartPresets().length) throw new Error("There are no custom presets yet.");
    downloadJSONFile(exportChartPresetsData(), "chart-presets-" + timestampSlug() + ".nodegroid-chart.json");
  });
  action("Import…", "Load presets from a file", openChartPresetPicker);
  action("Reset chart", "Discard every edit on this chart", () => {
    chart.overrides = {};
    chart.view = chartEmptyView();
    chartCommit();
  });
  return bar;
}

function openChartPresetPicker() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.style.display = "none";
  input.onchange = (event) => {
    const file = event.target.files && event.target.files[0];
    input.remove();
    if (!file) return;
    if (file.size > CHART_PRESET_FILE_LIMIT) {
      alert("Preset file is too large.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = importChartPresetsData(JSON.parse(reader.result));
        if (imported.length) chartSelectPreset(imported[0].id);
        if (typeof toast === "function") toast("Imported " + imported.length + " chart preset(s)");
      } catch (error) {
        alert("Could not import presets: " + (error.message || error));
      }
    };
    reader.onerror = () => alert("Could not read the preset file.");
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
}

function buildChartDrawer() {
  const host = document.getElementById("graph-drawer");
  if (!host) return;
  const scroll = host.scrollTop;
  const chart = activeChart();
  const spec = resolveChartSpec(chart);
  host.innerHTML = "";
  host.appendChild(buildChartPresetActions(chart));

  for (const group of CHART_SCHEMA) {
    const fields = group.fields.filter((f) => !f.types || f.types.includes(spec.type));
    if (!fields.length) continue;
    const section = chartDrawerSection(group.id, group.title);
    for (const field of fields) {
      const value = field.type === "color" ? chartDrawerColor(field.key, spec) : spec[field.key];
      section.appendChild(chartDrawerRow(field, value, chart.overrides[field.key] !== undefined,
        (next) => chartSetOverride(field.key, next)));
    }
    host.appendChild(section);
  }

  const series = chartSeriesList(chart, spec, chartColors(spec));
  const section = chartDrawerSection("series", "Series (" + series.length + ")");
  if (!series.length) section.appendChild(chartElement("p", "chart-hint", "Run the graph to list its series."));
  for (const s of series) {
    const own = (chart.overrides.series && chart.overrides.series[String(s.id)]) || {};
    const block = chartDrawerSection("series:" + s.id, s.label);
    for (const field of CHART_SERIES_FIELDS) {
      let value = s[field.key];
      if (field.key === "label" || field.key === "style") value = own[field.key] || "";
      if (field.key === "hidden") value = s.hidden;
      block.appendChild(chartDrawerRow(field, value, own[field.key] !== undefined,
        (next) => chartSetSeriesOverride(s.id, field.key, next)));
    }
    section.appendChild(block);
  }
  host.appendChild(section);
  host.scrollTop = scroll;
}

// ---- panel wiring ----

function initGraphPanel() {
  const panel = document.getElementById("graphpanel");
  const header = document.getElementById("graphpanel-header");
  if (!panel || !header) return;
  const bind = (id, handler) => {
    const element = document.getElementById(id);
    if (element) element.onclick = handler;
  };
  bind("btn-clear-graph", () => {
    chartClearData(activeChart());
    renderGraph();
  });
  bind("btn-export-graph-png", exportGraphPNG);
  bind("btn-export-graph-csv", exportGraphCSV);
  bind("btn-reset-graph-view", resetGraphView);
  bind("btn-graph-options", () => {
    setChartDrawer(!chartDrawerOpen);
    chartCommit();
    renderGraph();
  });

  const canvas = document.getElementById("graph-canvas");
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(() => {
      if (!panel.classList.contains("hidden")) renderGraph();
    });
    observer.observe(panel);
    if (canvas && canvas.parentElement) observer.observe(canvas.parentElement);
  }
  initGraphInteractions(canvas);
}

// Settings or theme changed: redraw with the new inherited values.
function syncGraphConfigFromSettings() {
  chartDrawerSignature = "";
  renderGraph();
}

function exportGraphPNG() {
  const source = document.getElementById("graph-canvas");
  if (!source || !source.parentElement) return;
  const chart = activeChart();
  const width = source.parentElement.clientWidth;
  const height = source.parentElement.clientHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  renderChart(ctx, width, height, chart, resolveChartSpec(chart));
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = "nodegroid-plot.png";
  link.click();
}

function chartCSV(chart) {
  const points = Array.from(chart.series.values()).flatMap((s) => s.points);
  const extras = ["cat", "r", "o", "h", "l", "c"].filter((key) => points.some((p) => p[key] !== undefined));
  const names = { cat: "category", r: "size", o: "open", h: "high", l: "low", c: "close" };
  const rows = [["series", "x", "y"].concat(extras.map((key) => names[key]))];
  for (const series of chart.series.values())
    for (const point of series.points)
      rows.push([series.label || "Series", point.x, point.y].concat(extras.map((key) => point[key])));
  return rows.map((row) => row.map((value) => {
    let text = value === undefined || value === null ? "" : String(value);
    // Stop spreadsheets from running a label as a formula.
    if (typeof value === "string" && /^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n");
}

function exportGraphCSV() {
  const blob = new Blob([chartCSV(activeChart())], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "nodegroid-plot.csv";
  link.click();
  URL.revokeObjectURL(url);
}
