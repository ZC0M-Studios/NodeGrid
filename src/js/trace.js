// @anchor(arch) #19 9e649a10-0d72-45c0-9382-3861939f7ca5 | Trace recorder & replay | Records steps, timeline scrubbing, breakpoints and trace-table export.
// ============================================================
// TRACE — record every executed node, replay it, and show a trace table.
//
// runtime.js calls the trace* hooks. A TraceRun is a flat list of steps; the
// timeline UI scrubs it without re-executing anything (values are captured).
// ============================================================

const TRACE = {
  active: false,
  run: null,
  step: null,
  index: -1,
  maxSteps: 10000,
  valueCap: 200,
  cursor: -1,
  breakpoints: new Set(),
  resumeResolver: null,
  frameStack: [],
  stepStack: [],
  lastVars: null,
  replayTimer: null,
};

function traceNow() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function traceLimits() {
  if (typeof getSetting === "function") {
    const s = Number(getSetting("maxTraceSteps"));
    if (Number.isFinite(s) && s > 0) TRACE.maxSteps = s;
    const c = Number(getSetting("traceValueCap"));
    if (Number.isFinite(c) && c > 0) TRACE.valueCap = c;
  }
}

// ---- value capture ----
function traceValue(v) {
  const cap = TRACE.valueCap;
  if (v === undefined) return { k: "undefined" };
  if (v === null) return { k: "null" };
  const t = typeof v;
  if (t === "number")
    return { k: "num", v: Number.isFinite(v) ? v : String(v) };
  if (t === "string")
    return { k: "str", v: v.length > cap ? v.slice(0, cap) : v };
  if (t === "boolean") return { k: "bool", v };
  if (Array.isArray(v)) {
    return {
      k: "arr",
      len: v.length,
      sample: v.slice(0, Math.min(cap, 20)).map(traceValue),
    };
  }
  if (t === "object") {
    const keys = Object.keys(v);
    const sample = {};
    for (const k of keys.slice(0, Math.min(cap, 20)))
      sample[k] = traceValue(v[k]);
    return { k: "obj", len: keys.length, sample };
  }
  return { k: "other", v: String(v) };
}

function traceValueText(tv) {
  if (!tv) return "—";
  if (tv.k === "undefined") return "undefined";
  if (tv.k === "null") return "null";
  if (tv.k === "bool") return tv.v ? "true" : "false";
  if (tv.k === "arr") {
    const inner = tv.sample.map(traceValueText).join(", ");
    return "[" + inner + (tv.len > tv.sample.length ? ", …" : "") + "]";
  }
  if (tv.k === "obj") {
    const ks = Object.keys(tv.sample);
    const inner = ks.map((k) => k + ": " + traceValueText(tv.sample[k])).join(", ");
    return "{" + inner + (tv.len > ks.length ? ", …" : "") + "}";
  }
  return String(tv.v);
}

function traceSnapshotVars(vars) {
  const out = {};
  for (const k of Object.keys(vars)) {
    const v = vars[k];
    try {
      out[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
    } catch {
      out[k] = "?";
    }
  }
  return out;
}

// ---- recorder ----
function traceBegin(opts) {
  opts = opts || {};
  traceLimits();
  traceStopReplay();
  TRACE.active = true;
  TRACE.step = null;
  TRACE.index = -1;
  TRACE.cursor = -1;
  TRACE.frameStack = [];
  TRACE.stepStack = [];
  TRACE.lastVars = null;
  TRACE.run = {
    version: 1,
    startedAt: traceNow(),
    endedAt: 0,
    status: "running",
    seed: opts.seed || 0,
    graphId: opts.graph && opts.graph.id ? opts.graph.id : "main",
    steps: [],
    truncated: false,
    error: null,
    plotPoints: [],
    counts: {},
    loops: [],
  };
}

function traceEnd(status, error) {
  if (!TRACE.run) {
    TRACE.active = false;
    return;
  }
  TRACE.run.endedAt = traceNow();
  TRACE.run.status = status || TRACE.run.status;
  if (error)
    TRACE.run.error = {
      message: error && error.message ? error.message : String(error),
      nodeId: TRACE.run.steps.length
        ? TRACE.run.steps[TRACE.run.steps.length - 1].nodeId
        : null,
    };
  TRACE.active = false;
  TRACE.step = null;
  TRACE.stepStack = [];
  TRACE.frameStack = [];
  TRACE.lastVars = null;
}

function traceEnterNode(graph, node, env) {
  if (!TRACE.active || !TRACE.run) return;
  if (TRACE.run.steps.length >= TRACE.maxSteps) {
    TRACE.run.truncated = true;
    TRACE.active = false;
    return;
  }

  const step = {
    i: TRACE.run.steps.length,
    graphId:
      graph && typeof mainGraph !== "undefined" && graph === mainGraph
        ? "main"
        : graph && graph.id
          ? graph.id
          : "graph",
    nodeId: node.id,
    type: node.type,
    title: typeof node.displayTitle === "function" ? node.displayTitle() : node.type,
    depth:
      typeof RUNTIME !== "undefined" ? RUNTIME.callStackDepth || 0 : 0,
    loopDepth:
      typeof RUNTIME !== "undefined" && RUNTIME.loopStack
        ? RUNTIME.loopStack.length
        : 0,
    t: traceNow(),
    inputs: {},
    outputs: {},
    vars: null,
    log: null,
    status: "ok",
    error: null,
  };

  if (node.type === "function_call" && typeof getFunctionById === "function") {
    const fn = getFunctionById(node.funcId);
    TRACE.frameStack.push({
      nodeId: node.id,
      fnId: node.funcId || null,
      name: fn ? fn.name : "?",
    });
  }
  step.callStack = TRACE.frameStack.slice();

  TRACE.stepStack.push(step);
  TRACE.step = step;
  TRACE.index = step.i;
  TRACE.run.steps.push(step);
  TRACE.run.counts[node.id] = (TRACE.run.counts[node.id] || 0) + 1;
}

function traceExitNode(graph, node, env) {
  if (!TRACE.active || !TRACE.stepStack.length) return;
  const step = TRACE.stepStack.pop();
  TRACE.step = TRACE.stepStack.length
    ? TRACE.stepStack[TRACE.stepStack.length - 1]
    : null;
  if (node.type === "function_call" && TRACE.frameStack.length) {
    TRACE.frameStack.pop();
  }
  // Attribute variable changes to the node that just ran. Locals of the active
  // frame take precedence over same-named globals.
  if (env && (env.vars || env.locals)) {
    const all = Object.assign({}, env.vars || {}, env.locals || {});
    const snap = traceSnapshotVars(all);
    const delta = {};
    for (const k of Object.keys(snap)) {
      const prev = TRACE.lastVars ? TRACE.lastVars[k] : undefined;
      if (prev !== snap[k]) delta[k] = traceValue(all[k]);
    }
    if (Object.keys(delta).length) step.vars = delta;
    TRACE.lastVars = snap;
  }
}

function traceCaptureInput(graph, node, pin, value) {
  if (!TRACE.active || !TRACE.step) return;
  const key = pin && pin.name ? pin.name : "in";
  TRACE.step.inputs[key] = traceValue(value);
}

function traceCaptureOutput(graph, node, outPinIdx, value) {
  if (!TRACE.active || !TRACE.step) return;
  TRACE.step.outputs[String(outPinIdx)] = traceValue(value);
}

function traceLog(text, kind) {
  if (!TRACE.active || !TRACE.step) return;
  TRACE.step.log = { text: String(text), kind: kind || null };
}

function tracePlotPoint(x, seriesData) {
  if (!TRACE.active || !TRACE.run) return;
  TRACE.run.plotPoints.push({
    i: TRACE.step ? TRACE.step.i : TRACE.run.steps.length,
    x,
    series: (seriesData || []).map((s) => ({
      seriesId: s.seriesId,
      y: s.y,
      label: s.label,
      color: s.color,
      style: s.style,
    })),
  });
}

function traceLoopDone(frame) {
  if (!TRACE.run || !frame) return;
  TRACE.run.loops.push({
    nodeId: frame.nodeId,
    type: frame.type,
    depth: frame.depth,
    iterations: frame.iterations,
  });
}

function traceNodeError(graph, node, err) {
  if (!TRACE.step) return;
  TRACE.step.status = "error";
  TRACE.step.error = err && err.message ? err.message : String(err);
}

function traceGetRun() {
  return TRACE.run;
}

// ---- breakpoints / stepping ----
function isBreakpoint(nodeId) {
  return TRACE.breakpoints.has(nodeId);
}

function toggleBreakpoint(nodeId) {
  if (!nodeId) return;
  if (TRACE.breakpoints.has(nodeId)) TRACE.breakpoints.delete(nodeId);
  else TRACE.breakpoints.add(nodeId);
  if (typeof toast === "function")
    toast(
      (TRACE.breakpoints.has(nodeId) ? "Breakpoint added" : "Breakpoint removed") +
        " (node " +
        nodeId +
        ")",
    );
}

function traceShouldPause(node) {
  if (TRACE.breakpoints.has(node.id)) return true;
  if (RUNTIME.pauseMode === "stepInto") return true;
  if (RUNTIME.pauseMode === "stepOver") {
    return (RUNTIME.callStackDepth || 0) <= (RUNTIME.pauseDepth || 0);
  }
  return false;
}

async function traceMaybePause(graph, node, env) {
  if (!TRACE.active) return;
  // Headless runs (tests, complexity scans) must never wait for a UI resume.
  if (typeof RUNTIME !== "undefined" && RUNTIME.silent) return;
  if (!traceShouldPause(node)) return;
  if (typeof RUNTIME !== "undefined") RUNTIME.activeNodeId = node.id;
  traceRefreshUI();
  await new Promise((resolve) => {
    TRACE.resumeResolver = resolve;
    RUNTIME.paused = true;
  });
  RUNTIME.paused = false;
  TRACE.resumeResolver = null;
}

function traceResume(mode) {
  // Ignore step commands when nothing is paused.
  if (!TRACE.resumeResolver && !RUNTIME.paused) {
    RUNTIME.pauseMode = null;
    return;
  }
  if (mode === "stepOver") {
    RUNTIME.pauseMode = "stepOver";
    RUNTIME.pauseDepth = RUNTIME.callStackDepth || 0;
  } else if (mode === "stepInto") {
    RUNTIME.pauseMode = "stepInto";
  } else {
    RUNTIME.pauseMode = null;
  }
  if (TRACE.resumeResolver) {
    const resolve = TRACE.resumeResolver;
    TRACE.resumeResolver = null;
    resolve();
  }
}

function addTraceMenuItems(items, node) {
  if (!items || !node) return;
  items.push({
    label: isBreakpoint(node.id) ? "Remove Breakpoint" : "Add Breakpoint",
    action: () => toggleBreakpoint(node.id),
  });
  const dataOutIdx = node.def().out.findIndex((p) => p.type !== PIN_EXEC);
  if (dataOutIdx !== -1) {
    const watching = TRACE_WATCHED.has(node.id);
    items.push({
      label: watching ? "Stop Watching This Node" : "Watch This Node at Each Step",
      action: () => {
        traceWatchNode(node.id);
        if (typeof toast === "function")
          toast(
            (TRACE_WATCHED.has(node.id) ? "Watching " : "Stopped watching ") +
              node.displayTitle(),
          );
      },
    });
  }
}

// ---- timeline UI ----
function traceCurrentStep() {
  if (!TRACE.run || !TRACE.run.steps.length) return null;
  const i = TRACE.cursor < 0 ? TRACE.run.steps.length - 1 : TRACE.cursor;
  return TRACE.run.steps[Math.max(0, Math.min(i, TRACE.run.steps.length - 1))];
}

function traceRefreshUI() {
  const bar = document.getElementById("tracebar");
  if (!bar) return;
  const n = TRACE.run && TRACE.run.steps ? TRACE.run.steps.length : 0;
  if (!n) {
    bar.classList.add("hidden");
    return;
  }
  const range = document.getElementById("trace-range");
  const label = document.getElementById("trace-label");
  const cursor = TRACE.cursor < 0 ? n - 1 : TRACE.cursor;
  if (range) {
    range.max = String(n - 1);
    range.value = String(cursor);
  }
  const step = traceCurrentStep();
  if (label) {
    let s = "step " + (cursor + 1) + " / " + n;
    if (step) {
      s += " · " + (step.title || step.type);
      if (step.callStack && step.callStack.length)
        s += " · " + step.callStack.map((f) => f.name).join(" › ");
    }
    if (TRACE.run && TRACE.run.truncated) s += " · truncated";
    label.textContent = s;
  }
  const info = document.getElementById("trace-watch-info");
  if (info) {
    info.textContent = step ? traceWatchLine(step, cursor) : "";
  }
}

function traceWatchLine(step, cursor) {
  const parts = [];
  if (step.vars) {
    for (const k of Object.keys(step.vars))
      parts.push(k + " = " + traceValueText(step.vars[k]));
  }
  const ins = Object.keys(step.inputs || {});
  for (const k of ins.slice(0, 3))
    parts.push(k + " = " + traceValueText(step.inputs[k]));
  if (step.log) parts.push("log: " + step.log.text);
  for (const nodeId of TRACE_WATCHED) {
    const s = traceValueAtStep(nodeId, cursor);
    if (s) parts.push("watch " + s.node + " = " + s.text);
  }
  return parts.join("   ");
}

// Find the watched node's most recent output at or before `cursor`.
function traceValueAtStep(nodeId, cursor) {
  if (!TRACE.run) return null;
  for (let i = Math.min(cursor, TRACE.run.steps.length - 1); i >= 0; i--) {
    const s = TRACE.run.steps[i];
    if (s.nodeId !== nodeId) continue;
    const keys = Object.keys(s.outputs || {});
    if (!keys.length) continue;
    const text = keys
      .map((k) => traceValueText(s.outputs[k]))
      .join(", ");
    const graph = graphOwningNode(s.nodeId);
    const node = graph ? graph.nodes.find((n) => n.id === s.nodeId) : null;
    return {
      node: node && node.displayTitle ? node.displayTitle() : s.title,
      text,
    };
  }
  return null;
}

function traceShowTimeline(run) {
  if (run) TRACE.run = run;
  if (!TRACE.run || !TRACE.run.steps || !TRACE.run.steps.length) {
    traceRefreshUI();
    return;
  }
  if (
    typeof getSetting === "function" &&
    getSetting("autoOpenTraceBar") === false
  ) {
    traceRefreshUI();
    return;
  }
  const bar = document.getElementById("tracebar");
  if (bar) bar.classList.remove("hidden");
  TRACE.cursor = -1;
  traceSeek(TRACE.run.steps.length - 1);
}

function traceSeek(i) {
  if (!TRACE.run || !TRACE.run.steps.length) return;
  traceStopReplay();
  const n = TRACE.run.steps.length;
  TRACE.cursor = Math.max(0, Math.min(i | 0, n - 1));
  const step = TRACE.run.steps[TRACE.cursor];

  if (typeof RUNTIME !== "undefined" && step)
    RUNTIME.activeNodeId = step.nodeId;

  traceReplayConsole(TRACE.cursor);
  traceReplayPlot(TRACE.cursor);
  traceRefreshUI();
}

function traceReplayConsole(cursor) {
  const log = document.getElementById("output-log");
  const panel = document.getElementById("outputpanel");
  if (!log || !TRACE.run) return;
  if (panel) panel.classList.remove("hidden");
  log.innerHTML = "";
  for (let i = 0; i <= cursor && i < TRACE.run.steps.length; i++) {
    const logEntry = TRACE.run.steps[i].log;
    if (!logEntry) continue;
    const line = document.createElement("div");
    line.className = "log-line" + (logEntry.kind ? " " + logEntry.kind : "");
    line.textContent = logEntry.text;
    log.appendChild(line);
  }
  if (TRACE.run && cursor >= TRACE.run.steps.length - 1) {
    const line = document.createElement("div");
    line.className = "log-line sys";
    line.textContent =
      TRACE.run.status === "error"
        ? "✖ " + (TRACE.run.error ? TRACE.run.error.message : "error")
        : TRACE.run.status === "stopped"
          ? "■ Stopped."
          : "✔ Done.";
    log.appendChild(line);
  }
  log.scrollTop = log.scrollHeight;
}

function traceReplayPlot(cursor) {
  if (typeof graphSeries === "undefined" || typeof renderGraph !== "function")
    return;
  if (!TRACE.run) return;
  graphSeries.clear();
  for (const p of TRACE.run.plotPoints) {
    if (p.i > cursor) break;
    for (const s of p.series) {
      if (s.y === null || s.y === undefined) continue;
      let series = graphSeries.get(s.seriesId);
      if (!series) {
        series = {
          id: s.seriesId,
          label: s.label,
          color: s.color || "#00dc82",
          style: s.style || "line",
          points: [],
        };
        graphSeries.set(s.seriesId, series);
      }
      series.points.push({ x: p.x, y: s.y });
    }
  }
  renderGraph();
}

function traceStopReplay() {
  if (TRACE.replayTimer) {
    clearInterval(TRACE.replayTimer);
    TRACE.replayTimer = null;
  }
}

function traceToggleReplay() {
  if (TRACE.replayTimer) {
    traceStopReplay();
    return;
  }
  if (!TRACE.run || !TRACE.run.steps.length) return;
  if (TRACE.cursor >= TRACE.run.steps.length - 1) traceSeek(0);
  const delay = Math.max(60, (typeof RUNTIME !== "undefined" ? RUNTIME.stepDelayMs : 200) || 200);
  TRACE.replayTimer = setInterval(() => {
    if (TRACE.cursor >= TRACE.run.steps.length - 1) {
      traceStopReplay();
      return;
    }
    traceSeek(TRACE.cursor + 1);
  }, delay);
}

function traceStep(delta) {
  if (!TRACE.run) return;
  const n = TRACE.run.steps.length;
  const cur = TRACE.cursor < 0 ? n - 1 : TRACE.cursor;
  traceSeek(Math.max(0, Math.min(cur + delta, n - 1)));
}

// ---- watch strip ----
const TRACE_WATCHED = new Set();

function traceWatchNode(nodeId) {
  if (TRACE_WATCHED.has(nodeId)) TRACE_WATCHED.delete(nodeId);
  else TRACE_WATCHED.add(nodeId);
  traceRefreshUI();
}

// ---- trace table ----
function traceTableData(onlyChanges) {
  const run = TRACE.run;
  if (!run || !run.steps.length) return null;
  const varCols = [];
  const seen = new Set();
  for (const s of run.steps) {
    if (!s.vars) continue;
    for (const k of Object.keys(s.vars)) {
      if (!seen.has(k)) {
        seen.add(k);
        varCols.push(k);
      }
    }
  }
  const rows = [];
  for (const s of run.steps) {
    const changed = s.vars && Object.keys(s.vars).length > 0;
    if (onlyChanges && !changed) continue;
    rows.push({
      step: s.i + 1,
      node: s.title || s.type,
      loopDepth: s.loopDepth,
      vars: s.vars || {},
      inputs: s.inputs || {},
      log: s.log ? s.log.text : "",
    });
  }
  return { varCols, rows, steps: run.steps };
}

function traceBuildTable() {
  const wrap = document.getElementById("trace-table-wrap");
  if (!wrap) return;
  const onlyChanges = !!(
    document.getElementById("trace-only-changes") || {}
  ).checked;
  const data = traceTableData(onlyChanges);
  wrap.innerHTML = "";
  if (!data || !data.rows.length) {
    wrap.textContent = "No trace yet — press Play to record one.";
    return;
  }
  const table = document.createElement("table");
  table.className = "trace-table";
  const head = document.createElement("tr");
  for (const h of ["#", "Node", "Depth"].concat(data.varCols)) {
    const th = document.createElement("th");
    th.textContent = h;
    head.appendChild(th);
  }
  table.appendChild(head);

  const MAX_ROWS = 400;
  for (const r of data.rows.slice(0, MAX_ROWS)) {
    const tr = document.createElement("tr");
    const cells = [String(r.step), r.node, String(r.loopDepth)];
    for (const c of data.varCols)
      cells.push(r.vars[c] ? traceValueText(r.vars[c]) : "");
    for (const c of cells) {
      const td = document.createElement("td");
      td.textContent = c;
      tr.appendChild(td);
    }
    table.appendChild(tr);
  }
  wrap.appendChild(table);
  if (data.rows.length > MAX_ROWS) {
    const note = document.createElement("div");
    note.className = "empty-msg";
    note.textContent =
      "Showing first " + MAX_ROWS + " of " + data.rows.length + " rows (export for all).";
    wrap.appendChild(note);
  }
}

function traceExportTable(kind) {
  const data = traceTableData(false);
  if (!data || !data.rows.length) {
    if (typeof toast === "function") toast("No trace to export");
    return;
  }
  const headers = ["#", "Node", "Depth"].concat(data.varCols);
  const lines = [];
  if (kind === "markdown") {
    lines.push("| " + headers.join(" | ") + " |");
    lines.push("|" + headers.map(() => "---").join("|") + "|");
    for (const r of data.rows) {
      const cells = [String(r.step), r.node, String(r.loopDepth)].concat(
        data.varCols.map((c) => (r.vars[c] ? traceValueText(r.vars[c]) : "")),
      );
      lines.push("| " + cells.join(" | ") + " |");
    }
  } else {
    const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
    lines.push(headers.map(esc).join(","));
    for (const r of data.rows) {
      const cells = [String(r.step), r.node, String(r.loopDepth)].concat(
        data.varCols.map((c) => (r.vars[c] ? traceValueText(r.vars[c]) : "")),
      );
      lines.push(cells.map(esc).join(","));
    }
  }
  const text = lines.join("\n");
  if (typeof navigator !== "undefined" && navigator.clipboard)
    navigator.clipboard.writeText(text).catch(() => {});
  if (typeof downloadTextFile === "function") {
    downloadTextFile(
      "nodegroid-trace." + (kind === "markdown" ? "md" : "csv"),
      text,
      kind === "markdown" ? "text/markdown" : "text/csv",
    );
  } else {
    if (typeof toast === "function") toast("Trace copied to clipboard");
  }
}

function initTracePanel() {
  const bar = document.getElementById("tracebar");
  if (bar && !document.getElementById("trace-watch-info")) {
    const info = document.createElement("span");
    info.id = "trace-watch-info";
    bar.appendChild(info);
  }
  const on = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };
  on("btn-trace-first", () => traceSeek(0));
  on("btn-trace-prev", () => traceStep(-1));
  on("btn-trace-next", () => traceStep(1));
  on("btn-trace-last", () => {
    if (TRACE.run) traceSeek(TRACE.run.steps.length - 1);
  });
  on("btn-trace-play", () => traceToggleReplay());
  on("btn-close-trace", () => {
    traceStopReplay();
    TRACE.cursor = -1;
    if (typeof RUNTIME !== "undefined") RUNTIME.activeNodeId = null;
    if (bar) bar.classList.add("hidden");
  });
  on("btn-trace-table", () => {
    const panel = document.getElementById("tracetable-panel");
    if (panel) panel.classList.remove("hidden");
    traceBuildTable();
  });
  on("btn-close-tracetable", () => {
    const panel = document.getElementById("tracetable-panel");
    if (panel) panel.classList.add("hidden");
  });
  on("btn-trace-csv", () => traceExportTable("csv"));
  on("btn-trace-md", () => traceExportTable("markdown"));

  const range = document.getElementById("trace-range");
  if (range)
    range.oninput = () => {
      traceStopReplay();
      traceSeek(Number(range.value));
    };
  const changes = document.getElementById("trace-only-changes");
  if (changes) changes.onchange = () => traceBuildTable();
}
