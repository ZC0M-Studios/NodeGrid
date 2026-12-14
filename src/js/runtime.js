// @anchor(arch) #16 74cc5834-0e44-44af-8dfc-bc50a6836049 | Graph interpreter | execNode/evalOutput power Play, Test Bench and Complexity scans.
// ============================================================
// RUNTIME — graph interpreter for Play mode + animation + console
// ============================================================
//
// Walks the same exec/data graph as codegen, but evaluates real
// values. Highlights the currently-firing node and the wire it's
// traversing. Console output is captured into the output panel.
// ============================================================

const RUNTIME = {
  running: false,
  abortRequested: false,
  stepDelayMs: 200,
  // animation state — read by the renderer in main.js
  activeNodeId: null, // currently-executing exec node
  pulseUntil: new Map(), // nodeId -> timestamp (ms) when glow ends
  wirePulseUntil: new Map(), // "fromId#fromPin" -> timestamp (the exec wire just travelled)
  callStackDepth: 0, // for nested function calls
  runId: 0, // counts visible runs; charts use it to apply per-run behaviour
  maxCallDepth: 64,
  maxIterations: 100000,
  iterations: 0,
  // Trace / headless execution state (see trace.js)
  silent: false,
  animate: false,
  paused: false,
  pauseMode: null,
  pauseDepth: 0,
  loopStack: [],
  seedCache: new Map(),
  runFiles: new Map(), // files written during the current run: name -> text
  lastError: null,
  env: null, // env of the most recent run (used by the hover tooltip)
};

function rtIsRunning() {
  return RUNTIME.running;
}

function rtSetSpeed(ms) {
  RUNTIME.stepDelayMs = Math.max(0, Math.min(2000, ms | 0));
}

function rtNodePulseRemaining(nodeId, now) {
  const t = RUNTIME.pulseUntil.get(nodeId);
  if (!t) return 0;
  if (now > t) {
    RUNTIME.pulseUntil.delete(nodeId);
    return 0;
  }
  return t - now;
}

function rtWirePulseRemaining(fromNodeId, fromPin, now) {
  const k = fromNodeId + "#" + fromPin;
  const t = RUNTIME.wirePulseUntil.get(k);
  if (!t) return 0;
  if (now > t) {
    RUNTIME.wirePulseUntil.delete(k);
    return 0;
  }
  return t - now;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================
// OUTPUT PANEL
// ============================================================

function rtClearOutput() {
  if (RUNTIME.silent) return;
  const el = document.getElementById("output-log");
  if (el) el.innerHTML = "";
}

function rtLog(text, kind) {
  if (typeof traceLog === "function") traceLog(text, kind);
  if (RUNTIME.silent) return;
  const panel = document.getElementById("outputpanel");
  const log = document.getElementById("output-log");
  if (!panel || !log) return;
  const autoOpenOutput =
    typeof getSetting !== "function" || getSetting("autoOpenOutput") !== false;
  // Auto-open means "make sure it's open": system chatter ("▶ Running…",
  // "✔ Done.") must not steal the bottom tab from a panel the run just
  // revealed (e.g. the Plot), while print/log nodes still come to the front.
  const needsOpen =
    typeof panelNeedsOpen === "function"
      ? panelNeedsOpen("outputpanel")
      : panel.classList.contains("hidden");
  const needsReveal =
    typeof panelNeedsReveal === "function"
      ? panelNeedsReveal("outputpanel")
      : needsOpen;
  if (autoOpenOutput && needsReveal && (needsOpen || kind !== "sys")) {
    if (typeof panelShow === "function") panelShow("outputpanel");
    else panel.classList.remove("hidden");
  }
  const line = document.createElement("div");
  line.className = "log-line" + (kind ? " " + kind : "");
  line.textContent = text;
  log.appendChild(line);
  const maxLines = Math.max(
    100,
    Number(typeof getSetting === "function" ? getSetting("terminalMaxLines") : 2000) || 2000,
  );
  while (log.children.length > maxLines) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}

// ============================================================
// PUBLIC ENTRY
// ============================================================

async function rtExecute(opts) {
  opts = opts || {};
  const graph = opts.graph || mainGraph;
  const animate = opts.animate === true;
  const silent = !!opts.silent;
  const captureTrace =
    opts.captureTrace !== undefined
      ? !!opts.captureTrace
      : typeof getSetting === "function"
        ? getSetting("recordTrace") !== false
        : true;

  RUNTIME.running = !silent;
  RUNTIME.abortRequested = false;
  RUNTIME.iterations = 0;
  RUNTIME.callStackDepth = 0;
  RUNTIME.activeNodeId = null;
  RUNTIME.silent = silent;
  if (!silent) RUNTIME.runId++;
  RUNTIME.animate = animate;
  RUNTIME.paused = false;
  RUNTIME.pauseMode = null;
  RUNTIME.loopStack.length = 0;
  RUNTIME.seedCache.clear();
  RUNTIME.runFiles = new Map();
  RUNTIME.pulseUntil.clear();
  RUNTIME.wirePulseUntil.clear();
  RUNTIME.lastError = null;

  if (typeof getSetting === "function") {
    RUNTIME.maxIterations = getSetting("maxIterations") || 100000;
    RUNTIME.maxCallDepth = getSetting("maxCallDepth") || 64;
  }

  const env = {
    vars: Object.create(null),
    // Locals belong to the executing graph's frame; they never reach callers.
    locals:
      typeof rtMakeLocalScope === "function" ? rtMakeLocalScope(graph) : Object.create(null),
    scopeGraphId: graph.id,
    forIndex: Object.create(null),
    returnValue: undefined,
  };
  for (const v of variables) {
    if (typeof isLocalVariable === "function" && isLocalVariable(v)) continue;
    env.vars[v.name] = deepCloneValue(v.defaultValue);
  }
  if (opts.vars) {
    for (const k of Object.keys(opts.vars))
      env.vars[k] = deepCloneValue(opts.vars[k]);
  }
  RUNTIME.env = env;

  const seed =
    opts.seed !== undefined && opts.seed !== null
      ? Number(opts.seed) || 0
      : typeof getSetting === "function"
        ? Number(getSetting("deterministicSeed")) || 0
        : 0;

  if (captureTrace && typeof traceBegin === "function")
    traceBegin({ seed, graph });

  const entry = graph.nodes.find((n) => n.type === "entry");
  let status = "done";
  let error = null;

  try {
    if (!entry) {
      status = "error";
      error = new Error("No Entry node found in graph.");
      if (!silent) rtLog("No Entry node found in main graph.", "err");
    } else {
      await execChain(graph, entry, 0, env);
      if (RUNTIME.abortRequested) status = "stopped";
    }
  } catch (err) {
    status = "error";
    error = err;
    if (!silent)
      rtLog("✖ " + (err && err.message ? err.message : String(err)), "err");
    if (err && err.stack) console.error(err);
  } finally {
    RUNTIME.running = false;
    RUNTIME.silent = false;
    RUNTIME.activeNodeId = null;
    if (typeof traceEnd === "function") traceEnd(status, error);
  }

  return {
    status,
    env,
    error,
    trace: typeof traceGetRun === "function" ? traceGetRun() : null,
  };
}

async function rtPlay() {
  if (RUNTIME.running) return;

  const playBtn = document.getElementById("btn-play");
  const stopBtn = document.getElementById("btn-stop");
  if (playBtn) playBtn.classList.add("hidden");
  if (stopBtn) stopBtn.classList.remove("hidden");

  if (
    typeof getSetting === "function" &&
    getSetting("autoFitOnPlay") &&
    typeof fitToContent === "function"
  )
    fitToContent();

  rtClearOutput();
  rtLog("▶ Running graph…", "sys");

  const res = await rtExecute({ graph: mainGraph, animate: true, silent: false });

  if (res.status === "stopped") {
    rtLog("■ Stopped.", "sys");
  } else if (res.status === "done") {
    rtLog("✔ Done." + rtRunSummary(res.trace), "sys");
  } // errors are already reported by rtExecute

  if (playBtn) playBtn.classList.remove("hidden");
  if (stopBtn) stopBtn.classList.add("hidden");

  if (typeof traceShowTimeline === "function") traceShowTimeline(res.trace);
}

// One-line execution summary appended to "Done." (computed from the trace).
function rtRunSummary(trace) {
  if (!trace || !trace.steps) return "";
  let loops = 0;
  let maxIter = 0;
  let calls = 0;
  for (const l of trace.loops || []) {
    loops++;
    if (l.iterations > maxIter) maxIter = l.iterations;
  }
  for (const s of trace.steps) if (s.type === "function_call") calls++;
  let out = " " + trace.steps.length + " steps";
  if (loops) out += ", " + loops + " loop(s), max " + maxIter + " iterations";
  if (calls) out += ", " + calls + " call(s)";
  return out + ".";
}

function rtStop() {
  if (typeof traceResume === "function") traceResume("continue");
  if (!RUNTIME.running && !RUNTIME.paused) return;
  RUNTIME.abortRequested = true;
}

// ============================================================
// EXEC CHAIN
// ============================================================

async function execChain(graph, fromNode, fromOutPinIdx, env) {
  let conn = findConnInGraph(graph, fromNode.id, "out", fromOutPinIdx);
  while (conn) {
    if (RUNTIME.abortRequested) return;
    if (++RUNTIME.iterations > RUNTIME.maxIterations) {
      throw new Error("Max iterations exceeded — likely an infinite loop.");
    }
    if (!RUNTIME.silent) {
      // Light up the wire being traversed
      RUNTIME.wirePulseUntil.set(
        conn.fromNodeId + "#" + conn.fromPin,
        performance.now() + Math.max(120, RUNTIME.stepDelayMs),
      );
    }

    const node = graph.nodes.find((n) => n.id === conn.toNodeId);
    if (!node) break;

    const def = node.def();

    // Bypassed/muted nodes are skipped; flow follows the primary exec output.
    if (node.fields && node.fields.disabled) {
      // Only the primary input passes through; Reset, Break and the like stop.
      const primary = def.in.findIndex((p) => p.type === PIN_EXEC);
      const skipIdx = def.out.findIndex((p) => p.type === PIN_EXEC);
      if (skipIdx === -1 || conn.toPin !== primary) break;
      conn = findConnInGraph(graph, node.id, "out", skipIdx);
      continue;
    }

    if (typeof traceEnterNode === "function") traceEnterNode(graph, node, env);
    if (typeof traceMaybePause === "function")
      await traceMaybePause(graph, node, env);

    await pulseAndYield(node);
    let result;
    try {
      result = await execNode(graph, node, env, conn.toPin);
      node.__lastError = null;
    } catch (err) {
      node.__lastError = err && err.message ? err.message : String(err);
      RUNTIME.lastError = node.__lastError;
      if (typeof traceNodeError === "function")
        traceNodeError(graph, node, err);
      if (typeof traceExitNode === "function") traceExitNode(graph, node, env);
      throw err;
    }
    if (typeof traceExitNode === "function") traceExitNode(graph, node, env);

    if (env.returnValue !== undefined && env.__returned) return;
    if (RUNTIME.abortRequested) return;
    if (result === "branched" || result === "stop") return;

    const nextOutIdx = def.out.findIndex((p) => p.type === PIN_EXEC);
    if (nextOutIdx === -1) break;
    conn = findConnInGraph(graph, node.id, "out", nextOutIdx);
  }
}

async function pulseAndYield(node) {
  if (RUNTIME.silent) {
    // Keep long headless runs responsive without animation overhead.
    if ((RUNTIME.iterations & 1023) === 0) await sleep(0);
    return;
  }
  RUNTIME.activeNodeId = node.id;
  if (!RUNTIME.animate) return;
  const dur = Math.max(160, RUNTIME.stepDelayMs);
  RUNTIME.pulseUntil.set(node.id, performance.now() + dur);
  await sleep(RUNTIME.stepDelayMs > 0 ? RUNTIME.stepDelayMs : 0);
}

function rtPushLoop(node, type) {
  const frame = {
    nodeId: node.id,
    type,
    depth: RUNTIME.loopStack.length,
    iterations: 0,
  };
  RUNTIME.loopStack.push(frame);
  return frame;
}

function rtPopLoop(frame) {
  const i = RUNTIME.loopStack.lastIndexOf(frame);
  if (i !== -1) RUNTIME.loopStack.splice(i, 1);
  if (typeof traceLoopDone === "function") traceLoopDone(frame);
}

// State a flow node keeps for the rest of this run or function call.
function rtFlowState(env, node, init) {
  env.flow = env.flow || Object.create(null);
  return env.flow[node.id] || (env.flow[node.id] = init());
}

async function execNode(graph, node, env, toPin) {
  // Name of the exec input that was entered.
  const pin = node.def().in[toPin];
  const entered = pin ? pin.name : "";
  switch (node.type) {
    case "return_": {
      const val = evalInput(graph, node, "value", env);
      env.returnValue = val;
      env.__returned = true;
      rtLog("(returned " + formatVal(val) + ")", "sys");
      return "stop";
    }
    case "print": {
      const val = evalInput(graph, node, "value", env);
      rtLog(formatVal(val));
      return null;
    }
    case "log_warn": {
      const val = evalInput(graph, node, "value", env);
      rtLog("⚠ " + formatVal(val), "warn");
      return null;
    }
    case "log_error": {
      const val = evalInput(graph, node, "value", env);
      rtLog("✖ " + formatVal(val), "err");
      return null;
    }
    case "clear_output": {
      rtClearOutput();
      return null;
    }
    case "plot_data": {
      const points = chartNormalizeData(evalInput(graph, node, "data", env));
      const target = chartNodeTarget(node);
      const series = Object.assign(chartNodeSeriesStyle(node), {
        seriesId: node.id,
        label: node.fields.label || "Data",
      });
      for (const point of points)
        rtPlotPoint(point.x, [Object.assign({}, series, point)], target);
      return null;
    }
    case "plot_graph": {
      const x = Number(evalInput(graph, node, "x", env)) || 0;
      const count = getPlotSeriesCount(node);
      const def = node.def();
      const seriesData = [];
      for (let i = 1; i <= count; i++) {
        const pinIdx = def.in.findIndex((p) => p.name === "series" + i);
        if (pinIdx < 0) continue;
        const conn = findConnInGraph(graph, node.id, "in", pinIdx);
        if (!conn) continue;
        const upstream = graph.nodes.find((n) => n.id === conn.fromNodeId);
        const seriesNode = resolveSeriesSource(graph, upstream);
        if (!seriesNode) continue;
        if (seriesNode.type === "plot_data") continue;
        const y = Number(evalInput(graph, seriesNode, "y", env));
        if (!Number.isFinite(y)) continue;
        const xConn = findConnInGraph(graph, seriesNode.id, "in", 1);
        const seriesX = xConn ? Number(evalInput(graph, seriesNode, "x", env)) : x;
        if (!Number.isFinite(seriesX)) continue;
        const label = seriesNode.fields.label;
        seriesData.push(Object.assign(chartNodeSeriesStyle(seriesNode), {
          seriesId: seriesNode.id,
          x: seriesX,
          y,
          label: label && label !== "Series" ? label : "Series " + i,
        }));
      }
      rtPlotPoint(x, seriesData, chartNodeTarget(node));
      return null;
    }
    case "branch": {
      const cond = !!evalInput(graph, node, "condition", env);
      const idx = outIdxByName(node, cond ? "true" : "false");
      await execChain(graph, node, idx, env);
      return "branched";
    }
    case "forloop": {
      const state = rtFlowState(env, node, () => ({ broken: false }));
      if (entered === "break") {
        state.broken = true;
        return "stop";
      }
      const first = Number(evalInput(graph, node, "first", env)) || 0;
      const last = Number(evalInput(graph, node, "last", env)) || 0;
      const inclusive = !!node.fields.inclusive;
      env.forIndex = env.forIndex || Object.create(null);
      const bodyIdx = outIdxByName(node, "body");
      const frame = rtPushLoop(node, "for");
      state.broken = false;
      try {
        for (let i = first; inclusive ? i <= last : i < last; i++) {
          if (RUNTIME.abortRequested) return "stop";
          env.forIndex[node.id] = i;
          frame.iterations++;
          await execChain(graph, node, bodyIdx, env);
          if (env.__returned) return "stop";
          if (state.broken) break;
        }
      } finally {
        rtPopLoop(frame);
      }
      const completedIdx = outIdxByName(node, "completed");
      await execChain(graph, node, completedIdx, env);
      return "branched";
    }
    case "whileloop": {
      const bodyIdx = outIdxByName(node, "body");
      let safety = 0;
      const frame = rtPushLoop(node, "while");
      try {
        while (true) {
          if (RUNTIME.abortRequested) return "stop";
          const cond = !!evalInput(graph, node, "condition", env);
          if (!cond) break;
          frame.iterations++;
          await execChain(graph, node, bodyIdx, env);
          if (env.__returned) return "stop";
          const whileLimit =
            typeof getSetting === "function"
              ? getSetting("whileLoopLimit") || 10000
              : 10000;
          if (++safety > whileLimit)
            throw new Error(
              "While loop ran " + whileLimit + "+ iterations — aborting.",
            );
        }
      } finally {
        rtPopLoop(frame);
      }
      const completedIdx = outIdxByName(node, "completed");
      await execChain(graph, node, completedIdx, env);
      return "branched";
    }
    case "foreach": {
      const arr = evalInput(graph, node, "array", env);
      env.forIndex = env.forIndex || Object.create(null);
      env.__foreachItem = env.__foreachItem || Object.create(null);
      const bodyIdx = outIdxByName(node, "body");
      const frame = rtPushLoop(node, "foreach");
      try {
        if (Array.isArray(arr)) {
          for (let i = 0; i < arr.length; i++) {
            if (RUNTIME.abortRequested) return "stop";
            env.forIndex[node.id] = i;
            env.__foreachItem[node.id] = arr[i];
            frame.iterations++;
            await execChain(graph, node, bodyIdx, env);
            if (env.__returned) return "stop";
          }
        }
      } finally {
        rtPopLoop(frame);
      }
      const completedIdx = outIdxByName(node, "completed");
      await execChain(graph, node, completedIdx, env);
      return "branched";
    }
    case "sequence": {
      const def = node.def();
      for (let i = 0; i < def.out.length; i++) {
        if (def.out[i].type !== PIN_EXEC) continue;
        if (RUNTIME.abortRequested) return "stop";
        await execChain(graph, node, i, env);
        if (env.__returned) return "stop";
      }
      return "branched";
    }
    case "switch":
    case "switch_string": {
      const raw = evalInput(graph, node, "value", env);
      const val =
        node.type === "switch" ? String(Math.floor(Number(raw))) : String(raw);
      const def = node.def();
      let idx = def.out.findIndex(
        (p) => p.type === PIN_EXEC && !p.isDefault && p.name === val,
      );
      if (idx === -1) idx = def.out.findIndex((p) => p.isDefault);
      if (idx !== -1) await execChain(graph, node, idx, env);
      return "branched";
    }
    case "gate": {
      // Open → let the default exec continuation proceed; closed → stop.
      return evalInput(graph, node, "open", env) ? null : "stop";
    }
    case "do_once": {
      const state = rtFlowState(env, node, () => ({ done: false }));
      if (entered === "reset") {
        state.done = false;
        return "stop";
      }
      if (state.done) return "stop";
      state.done = true;
      return null;
    }
    case "do_n": {
      const state = rtFlowState(env, node, () => ({ count: 0 }));
      if (entered === "reset") {
        state.count = 0;
        return "stop";
      }
      const n = Number(evalInput(graph, node, "n", env)) || 0;
      if (!(state.count < n)) return "stop";
      state.count++;
      return null;
    }
    case "flip_flop": {
      const state = rtFlowState(env, node, () => ({ isA: false }));
      state.isA = !state.isA;
      await execChain(graph, node, outIdxByName(node, state.isA ? "A" : "B"), env);
      return "branched";
    }
    case "gate_flow": {
      const state = rtFlowState(env, node, () => ({
        open: !evalInput(graph, node, "start closed", env),
      }));
      if (entered === "open") state.open = true;
      else if (entered === "close") state.open = false;
      else if (entered === "toggle") state.open = !state.open;
      else return state.open ? null : "stop";
      return "stop";
    }
    case "multi_gate": {
      const state = rtFlowState(env, node, () => ({ used: [] }));
      if (entered === "reset") {
        state.used.length = 0;
        return "stop";
      }
      const picked = ngPickGate(
        state.used,
        node.def().out.length,
        !!evalInput(graph, node, "random", env),
        !!evalInput(graph, node, "loop", env),
        Number(evalInput(graph, node, "start", env)),
        () => rtRandomUnit(node),
      );
      if (picked < 0) return "stop";
      await execChain(graph, node, picked, env);
      return "branched";
    }
    case "array_push": {
      const arr = evalInput(graph, node, "array", env);
      const item = evalInput(graph, node, "item", env);
      if (Array.isArray(arr)) arr.push(item);
      return null;
    }
    case "array_set": {
      const arr = evalInput(graph, node, "array", env);
      const index = Number(evalInput(graph, node, "index", env));
      const value = evalInput(graph, node, "value", env);
      if (Array.isArray(arr) && Number.isFinite(index)) arr[index] = value;
      return null;
    }
    case "array_pop": {
      const arr = evalInput(graph, node, "array", env);
      if (Array.isArray(arr)) arr.pop();
      return null;
    }
    case "object_set": {
      const obj = evalInput(graph, node, "object", env);
      const key = evalInput(graph, node, "key", env);
      const val = evalInput(graph, node, "value", env);
      if (obj && typeof obj === "object") obj[key] = val;
      return null;
    }
    case "set_variable": {
      const v = getVariableById(node.varId);
      if (!v) return null;
      const value = evalInput(graph, node, "value", env);
      rtWriteVariable(env, v, value);
      return null;
    }
    case "function_call": {
      const fn = getFunctionById(node.funcId);
      if (!fn) return null;
      const args = {};
      for (const p of fn.inputPins) {
        if (p.type === PIN_EXEC) continue;
        const idx = fn.inputPins.findIndex((q) => q.name === p.name);
        args[p.name] = evalInputByIdx(graph, node, idx, env);
      }
      const { value } = await rtInvokeFunction(fn, args, env);
      // Cache for output-pin reads in the caller
      env.__callResults = env.__callResults || new Map();
      env.__callResults.set(node.id, { value, fn });
      return null;
    }
    case "function_output": {
      // Reaching FunctionOutput in exec mode means "return now".
      env.__returned = true;
      return "stop";
    }
    case "entry":
    case "function_input":
      return null;
    case "open_file": {
      let file = FILE_STORE.get(node.id);
      let error = "No file loaded.";
      if (!file && !RUNTIME.silent) {
        const picked = await pickTextFile();
        file = picked.file;
        error = picked.error;
        if (file) FILE_STORE.set(node.id, file);
      }
      rtSetFileResult(
        env,
        node,
        file ? ngTextResult(file.name, file.text, file.size) : ngFileError("", error),
      );
      return null;
    }
    case "read_text_file":
      rtSetFileResult(env, node, rtReadTextFile(graph, node, env));
      return null;
    case "write_text_file":
    case "export_json":
    case "export_csv": {
      const spec = FILE_WRITE_NODES[node.type];
      const args = rtFileArgs(graph, node, env, spec);
      rtSetFileResult(env, node, globalThis[spec.fn](rtSaveFile, ...args));
      return null;
    }
    case "load_file": {
      if (RUNTIME.silent) {
        env.__fileData = env.__fileData || Object.create(null);
        env.__fileData[node.id] = { data: null, text: "", success: false, error: "headless" };
        return null;
      }
      const picked = await pickTextFile();
      const fileText = picked.file ? picked.file.text : null;
      if (fileText === null) {
        env.__fileData = env.__fileData || Object.create(null);
        env.__fileData[node.id] = { data: null, text: "", success: false, error: picked.error };
        return null;
      }
      const fmt = (node.fields && node.fields.format) || "auto";
      const hasHeader = node.fields ? node.fields.hasHeader !== false : true;
      let parsed = null;
      let parseError = "";
      try {
        const trimmed = fileText.trimStart();
        const looksJson = trimmed[0] === "{" || trimmed[0] === "[";
        if (fmt === "json" || (fmt === "auto" && looksJson)) {
          parsed = JSON.parse(fileText);
        } else if (fmt === "csv" || fmt === "auto") {
          parsed = rtParseCsv(fileText, hasHeader);
        } else {
          parsed = fileText;
        }
      } catch (e) {
        parseError = e.message || String(e);
      }
      env.__fileData = env.__fileData || Object.create(null);
      env.__fileData[node.id] = { data: parsed, text: fileText, success: !parseError, error: parseError };
      return null;
    }
    case "http_fetch": {
      const url = String(evalInput(graph, node, "url", env) || "");
      const method = String(evalInput(graph, node, "method", env) || "GET").toUpperCase();
      const bodyVal = evalInput(graph, node, "body", env);
      env.__fetchData = env.__fetchData || Object.create(null);
      if (!url) {
        env.__fetchData[node.id] = { data: null, status: 0, ok: false, error: "No URL" };
        return null;
      }
      try {
        const opts = { method };
        if (method !== "GET" && method !== "HEAD" && bodyVal !== null && bodyVal !== undefined) {
          opts.body = typeof bodyVal === "string" ? bodyVal : JSON.stringify(bodyVal);
          if (typeof bodyVal !== "string")
            opts.headers = { "Content-Type": "application/json" };
        }
        const resp = await fetch(url, opts);
        const text = await resp.text();
        let data;
        try { data = JSON.parse(text); } catch (_) { data = text; }
        env.__fetchData[node.id] = { data, status: resp.status, ok: resp.ok, error: resp.ok ? "" : resp.statusText };
      } catch (e) {
        env.__fetchData[node.id] = { data: null, status: 0, ok: false, error: e.message || String(e) };
      }
      return null;
    }
    case "download_file": {
      if (RUNTIME.silent) return null;
      const content = evalInput(graph, node, "content", env);
      const filename = String(evalInput(graph, node, "filename", env) || "download.txt");
      const mime = String(evalInput(graph, node, "mime", env) || "text/plain");
      const str = typeof content === "string" ? content : JSON.stringify(content, null, 2);
      const blob = new Blob([str], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return null;
    }
    default:
      return null;
  }
}

// Invoke a user-defined function with already-evaluated arguments.
// Shared by the interpreter and the Test Bench so tests exercise the same path.
async function rtInvokeFunction(fn, args, parentEnv, opts) {
  opts = opts || {};
  if (RUNTIME.callStackDepth >= RUNTIME.maxCallDepth) {
    throw new Error(
      "Call stack too deep (recursion limit " + RUNTIME.maxCallDepth + ").",
    );
  }
  RUNTIME.callStackDepth++;
  const childEnv = {
    vars: parentEnv && parentEnv.vars ? parentEnv.vars : Object.create(null),
    locals:
      typeof rtMakeLocalScope === "function"
        ? rtMakeLocalScope(fn.graph)
        : Object.create(null),
    scopeGraphId: fn.graph.id,
    forIndex: Object.create(null),
    functionParams: args || {},
    returnValue: undefined,
  };
  try {
    const fInput = fn.graph.nodes.find((n) => n.id === fn.inputNodeId);
    if (fInput) {
      const animate = opts.animate !== false && !RUNTIME.silent;
      if (animate) await pulseAndYield(fInput);
      const inDef = fInput.def();
      const execOutIdx = inDef.out.findIndex((p) => p.type === PIN_EXEC);
      if (execOutIdx !== -1)
        await execChain(fn.graph, fInput, execOutIdx, childEnv);
    }
  } finally {
    RUNTIME.callStackDepth--;
  }

  const fOut = fn.graph.nodes.find((n) => n.id === fn.outputNodeId);
  let value;
  if (fOut) {
    const dataOut = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
    if (dataOut.length === 0) {
      value = undefined;
    } else if (dataOut.length === 1) {
      const idx = fn.outputPins.findIndex((p) => p.name === dataOut[0].name);
      value = evalInputByIdx(fn.graph, fOut, idx, childEnv);
    } else {
      value = {};
      for (const p of dataOut) {
        const idx = fn.outputPins.findIndex((q) => q.name === p.name);
        value[p.name] = evalInputByIdx(fn.graph, fOut, idx, childEnv);
      }
    }
  }
  return { value, childEnv };
}

// Walk back through reroutes to the originating plot_series node, or null
// if the chain doesn't terminate at one. Used by plot_graph to discover its
// connected series nodes.
function resolveSeriesSource(graph, fromNode) {
  let cur = fromNode;
  // Guard against pathological cycles.
  for (let i = 0; i < 64 && cur; i++) {
    if (cur.type === "plot_series" || cur.type === "plot_data") return cur;
    if (cur.type !== "reroute") return null;
    const upConn = findConnInGraph(graph, cur.id, "in", 0);
    if (!upConn) return null;
    cur = graph.nodes.find((n) => n.id === upConn.fromNodeId);
  }
  return null;
}

// ============================================================
// EXPRESSION EVALUATION
// ============================================================

function evalInput(graph, node, pinName, env) {
  const def = node.def();
  const idx = def.in.findIndex(
    (p) => p.name === pinName && p.type !== PIN_EXEC,
  );
  if (idx === -1) return undefined;
  return evalInputByIdx(graph, node, idx, env);
}

function evalInputByIdx(graph, node, idx, env) {
  const def = node.def();
  const pin = def.in[idx];
  if (!pin) return undefined;
  const conn = findConnInGraph(graph, node.id, "in", idx);
  let v;
  let sourcePin = null;
  if (!conn) {
    v =
      node.inputDefaults[pin.name] !== undefined
        ? node.inputDefaults[pin.name]
        : defaultForPin(pin);
  } else {
    const upstream = graph.nodes.find((n) => n.id === conn.fromNodeId);
    sourcePin = upstream ? upstream.def().out[conn.fromPin] : null;
    v = upstream ? evalOutput(graph, upstream, conn.fromPin, env) : defaultForPin(pin);
  }
  // Apply the same implicit conversions the connection editor/preview shows.
  if (sourcePin && typeof convertPinValue === "function")
    v = convertPinValue(v, sourcePin, pin);
  if (typeof traceCaptureInput === "function")
    traceCaptureInput(graph, node, pin, v);
  return v;
}

// Bypassed (muted) data nodes pass their first data input through unchanged.
function evalOutput(graph, node, outPinIdx, env) {
  let v;
  if (node.fields && node.fields.disabled) {
    const def = node.def();
    const idx = def.in.findIndex((p) => p.type !== PIN_EXEC);
    v = idx === -1 ? undefined : evalInputByIdx(graph, node, idx, env);
  } else {
    v = evalOutputActive(graph, node, outPinIdx, env);
  }
  if (typeof traceCaptureOutput === "function")
    traceCaptureOutput(graph, node, outPinIdx, v);
  // Data nodes are not exec steps, but their evaluation frequency feeds the
  // profiling heatmap and complexity estimate.
  if (
    typeof TRACE !== "undefined" &&
    TRACE.active &&
    TRACE.run
  ) {
    TRACE.run.counts[node.id] = (TRACE.run.counts[node.id] || 0) + 1;
  }
  return v;
}

// Every data input in pin order, for nodes with any number of operands.
function rtOperands(graph, node, env) {
  return node.def().in.map((_, i) => evalInputByIdx(graph, node, i, env));
}

function evalOutputActive(graph, node, outPinIdx, env) {
  switch (node.type) {
    case "number_literal":
      return Number(node.fields.value) || 0;
    case "string_literal":
      return String(node.fields.value || "");
    case "bool_literal":
      return !!node.fields.value;
    case "time":
      return performance.now() / 1000;
    case "reroute":
      return evalInputByIdx(graph, node, 0, env);
    case "forloop":
      return env.forIndex && env.forIndex[node.id] !== undefined
        ? env.forIndex[node.id]
        : 0;

    case "array_create":
      return rtOperands(graph, node, env);
    case "array_get": {
      const arr = evalInput(graph, node, "array", env);
      const idx = Number(evalInput(graph, node, "index", env));
      return Array.isArray(arr) ? arr[idx] : undefined;
    }
    case "array_length": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr) ? arr.length : 0;
    }

    case "object_create":
      return {};
    case "object_get": {
      const obj = evalInput(graph, node, "object", env);
      const key = evalInput(graph, node, "key", env);
      return obj && typeof obj === "object" ? obj[key] : undefined;
    }

    case "add":
      return rtOperands(graph, node, env)
        .map(Number)
        .reduce((a, b) => a + b);
    case "subtract":
      return (
        Number(evalInput(graph, node, "a", env)) -
        Number(evalInput(graph, node, "b", env))
      );
    case "multiply":
      return rtOperands(graph, node, env)
        .map(Number)
        .reduce((a, b) => a * b);
    case "divide": {
      const b = Number(evalInput(graph, node, "b", env));
      return Number(evalInput(graph, node, "a", env)) / b;
    }
    case "modulo":
      return (
        Number(evalInput(graph, node, "a", env)) %
        Number(evalInput(graph, node, "b", env))
      );
    case "power":
      return Math.pow(
        Number(evalInput(graph, node, "a", env)),
        Number(evalInput(graph, node, "b", env)),
      );
    case "sin":
      return Math.sin(Number(evalInput(graph, node, "x", env)));
    case "cos":
      return Math.cos(Number(evalInput(graph, node, "x", env)));
    case "tan":
      return Math.tan(Number(evalInput(graph, node, "x", env)));
    case "asin":
      return Math.asin(Number(evalInput(graph, node, "x", env)));
    case "acos":
      return Math.acos(Number(evalInput(graph, node, "x", env)));
    case "atan":
      return Math.atan(Number(evalInput(graph, node, "x", env)));
    case "random": {
      const min = Number(evalInput(graph, node, "min", env));
      const max = Number(evalInput(graph, node, "max", env));
      return min + rtRandomUnit(node) * (max - min);
    }
    case "negate":
      return -Number(evalInput(graph, node, "x", env));
    case "sqrt":
      return Math.sqrt(Number(evalInput(graph, node, "x", env)));
    case "abs":
      return Math.abs(Number(evalInput(graph, node, "x", env)));
    case "floor":
      return Math.floor(Number(evalInput(graph, node, "x", env)));
    case "ceil":
      return Math.ceil(Number(evalInput(graph, node, "x", env)));
    case "round":
      return Math.round(Number(evalInput(graph, node, "x", env)));
    case "sign":
      return Math.sign(Number(evalInput(graph, node, "x", env)));
    case "exp":
      return Math.exp(Number(evalInput(graph, node, "x", env)));
    case "ln":
      return Math.log(Number(evalInput(graph, node, "x", env)));
    case "log10":
      return Math.log10(Number(evalInput(graph, node, "x", env)));
    case "deg2rad":
      return (Number(evalInput(graph, node, "x", env)) * Math.PI) / 180;
    case "rad2deg":
      return (Number(evalInput(graph, node, "x", env)) * 180) / Math.PI;
    case "min":
      return Math.min(...rtOperands(graph, node, env).map(Number));
    case "max":
      return Math.max(...rtOperands(graph, node, env).map(Number));
    case "atan2":
      return Math.atan2(
        Number(evalInput(graph, node, "y", env)),
        Number(evalInput(graph, node, "x", env)),
      );
    case "clamp": {
      const v = Number(evalInput(graph, node, "value", env));
      const lo = Number(evalInput(graph, node, "min", env));
      const hi = Number(evalInput(graph, node, "max", env));
      return v < lo ? lo : v > hi ? hi : v;
    }
    case "lerp": {
      const a = Number(evalInput(graph, node, "a", env));
      const b = Number(evalInput(graph, node, "b", env));
      const t = Number(evalInput(graph, node, "t", env));
      return a + (b - a) * t;
    }
    case "map_range": {
      const v = Number(evalInput(graph, node, "value", env));
      const iMin = Number(evalInput(graph, node, "inMin", env));
      const iMax = Number(evalInput(graph, node, "inMax", env));
      const oMin = Number(evalInput(graph, node, "outMin", env));
      const oMax = Number(evalInput(graph, node, "outMax", env));
      return oMin + (oMax - oMin) * ((v - iMin) / (iMax - iMin));
    }
    case "random_int": {
      const lo = Math.ceil(Number(evalInput(graph, node, "min", env)));
      const hi = Math.floor(Number(evalInput(graph, node, "max", env)));
      return Math.floor(lo + rtRandomUnit(node) * (hi - lo + 1));
    }
    case "pi":
      return Math.PI;
    case "e_const":
      return Math.E;

    case "mouse_position": {
      const m = typeof mouse !== "undefined" ? mouse : { x: 0, y: 0 };
      return outPinIdx === 0 ? m.x : m.y;
    }

    case "xor":
      // True for an odd number of true inputs, matching chained XOR.
      return rtOperands(graph, node, env).reduce((acc, v) => acc !== !!v, false);
    case "select":
      return evalInput(graph, node, "condition", env)
        ? evalInput(graph, node, "ifTrue", env)
        : evalInput(graph, node, "ifFalse", env);

    case "string_length":
      return String(evalInput(graph, node, "value", env)).length;
    case "to_upper":
      return String(evalInput(graph, node, "value", env)).toUpperCase();
    case "to_lower":
      return String(evalInput(graph, node, "value", env)).toLowerCase();
    case "substring": {
      const s = String(evalInput(graph, node, "value", env));
      const start = Number(evalInput(graph, node, "start", env)) || 0;
      const end = Number(evalInput(graph, node, "end", env)) || 0;
      return end > 0 ? s.substring(start, end) : s.substring(start);
    }
    case "split":
      return String(evalInput(graph, node, "value", env)).split(
        String(evalInput(graph, node, "separator", env)),
      );
    case "string_replace": {
      const s = String(evalInput(graph, node, "value", env));
      const search = String(evalInput(graph, node, "search", env));
      const repl = String(evalInput(graph, node, "replacement", env));
      return search === "" ? s : s.split(search).join(repl);
    }
    case "trim":
      return String(evalInput(graph, node, "value", env)).trim();
    case "index_of_str":
      return String(evalInput(graph, node, "value", env)).indexOf(
        String(evalInput(graph, node, "search", env)),
      );
    case "char_at":
      return String(evalInput(graph, node, "value", env)).charAt(
        Number(evalInput(graph, node, "index", env)) || 0,
      );

    case "to_number":
      return Number(evalInput(graph, node, "value", env));
    case "to_boolean":
      return !!evalInput(graph, node, "value", env);

    case "array_slice": {
      const arr = evalInput(graph, node, "array", env);
      if (!Array.isArray(arr)) return [];
      const start = Number(evalInput(graph, node, "start", env)) || 0;
      const end = Number(evalInput(graph, node, "end", env)) || 0;
      return end > 0 ? arr.slice(start, end) : arr.slice(start);
    }
    case "array_join":
      return (
        Array.isArray(evalInput(graph, node, "array", env))
          ? evalInput(graph, node, "array", env)
          : []
      ).join(String(evalInput(graph, node, "separator", env)));
    case "array_contains": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr)
        ? arr.includes(evalInput(graph, node, "item", env))
        : false;
    }
    case "array_index_of": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr)
        ? arr.indexOf(evalInput(graph, node, "item", env))
        : -1;
    }
    case "array_sum": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr)
        ? arr.reduce((s, x) => s + Number(x), 0)
        : 0;
    }
    case "array_min": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr) && arr.length
        ? Math.min(...arr.map(Number))
        : 0;
    }
    case "array_max": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr) && arr.length
        ? Math.max(...arr.map(Number))
        : 0;
    }
    case "array_reverse": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr) ? arr.slice().reverse() : [];
    }
    case "array_sort": {
      const arr = evalInput(graph, node, "array", env);
      return Array.isArray(arr)
        ? arr.slice().sort((a, b) => {
            if (typeof a === "number" && typeof b === "number") return a - b;
            return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
          })
        : [];
    }
    case "array_concat": {
      const a = evalInput(graph, node, "a", env);
      const b = evalInput(graph, node, "b", env);
      return (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []);
    }

    case "object_keys": {
      const obj = evalInput(graph, node, "object", env);
      return obj && typeof obj === "object" ? Object.keys(obj) : [];
    }
    case "object_values": {
      const obj = evalInput(graph, node, "object", env);
      return obj && typeof obj === "object" ? Object.values(obj) : [];
    }
    case "object_has": {
      const obj = evalInput(graph, node, "object", env);
      const key = evalInput(graph, node, "key", env);
      return obj && typeof obj === "object"
        ? Object.prototype.hasOwnProperty.call(obj, key)
        : false;
    }

    case "foreach": {
      const itemIdx = outIdxByName(node, "item");
      const indexIdx = outIdxByName(node, "index");
      if (outPinIdx === itemIdx)
        return env.__foreachItem ? env.__foreachItem[node.id] : undefined;
      if (outPinIdx === indexIdx)
        return env.forIndex ? env.forIndex[node.id] : 0;
      return undefined;
    }

    case "equals":
      return (
        evalInput(graph, node, "a", env) === evalInput(graph, node, "b", env)
      );
    case "not_equals":
      return (
        evalInput(graph, node, "a", env) !== evalInput(graph, node, "b", env)
      );
    case "greater":
      return (
        Number(evalInput(graph, node, "a", env)) >
        Number(evalInput(graph, node, "b", env))
      );
    case "less":
      return (
        Number(evalInput(graph, node, "a", env)) <
        Number(evalInput(graph, node, "b", env))
      );
    case "greater_eq":
      return (
        Number(evalInput(graph, node, "a", env)) >=
        Number(evalInput(graph, node, "b", env))
      );
    case "less_eq":
      return (
        Number(evalInput(graph, node, "a", env)) <=
        Number(evalInput(graph, node, "b", env))
      );
    case "and":
      return node
        .def()
        .in.every((_, i) => !!evalInputByIdx(graph, node, i, env));
    case "or":
      return node
        .def()
        .in.some((_, i) => !!evalInputByIdx(graph, node, i, env));
    case "not":
      return !evalInput(graph, node, "x", env);

    case "concat":
      return rtOperands(graph, node, env).map(String).join("");
    case "to_string":
      return String(evalInput(graph, node, "value", env));

    case "get_variable": {
      const v = getVariableById(node.varId);
      return v ? rtReadVariable(env, v) : undefined;
    }
    case "get_variable_validated": {
      const v = getVariableById(node.varId);
      if (!v) return undefined;
      const raw = rtReadVariable(env, v);
      const valid =
        typeof isValidVariableValue === "function"
          ? isValidVariableValue(raw)
          : raw !== null &&
            raw !== undefined &&
            !(typeof raw === "number" && Number.isNaN(raw));
      const outPin = node.def().out[outPinIdx];
      if (outPin && outPin.name === "is valid") return valid;
      return valid ? raw : defaultVariableValue(v);
    }
    case "is_valid": {
      const value = evalInput(graph, node, "object", env);
      return typeof isValidVariableValue === "function"
        ? isValidVariableValue(value)
        : value !== null && value !== undefined;
    }
    case "flip_flop":
      return !!(env.flow && env.flow[node.id] && env.flow[node.id].isA);
    case "forloop": {
      const indexOutIdx = outIdxByName(node, "index");
      if (outPinIdx === indexOutIdx) {
        return env.forIndex && env.forIndex[node.id];
      }
      return undefined;
    }
    case "function_input": {
      // Inside a function body, this returns the parameter value.
      const fn = getFunctionById(node.funcId);
      if (!fn || !env.functionParams) return undefined;
      const pin = fn.inputPins[outPinIdx];
      return pin ? env.functionParams[pin.name] : undefined;
    }
    case "function_call": {
      // Read a cached return value from a previously-executed call.
      const fn = getFunctionById(node.funcId);
      if (!fn) return undefined;
      const dataOut = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
      const cached = env.__callResults && env.__callResults.get(node.id);
      if (cached) {
        if (dataOut.length <= 1) return cached.value;
        const pin = fn.outputPins[outPinIdx];
        return cached.value && pin ? cached.value[pin.name] : undefined;
      }
      // Pure-function form (no exec, never executed yet) — call inline now
      const args = {};
      for (const p of fn.inputPins) {
        if (p.type === PIN_EXEC) continue;
        const i = fn.inputPins.findIndex((q) => q.name === p.name);
        args[p.name] = evalInputByIdx(graph, node, i, env);
      }
      // Recursive interpret without animation pulses (synchronous fallback)
      const childEnv = {
        vars: env.vars,
        locals:
          typeof rtMakeLocalScope === "function"
            ? rtMakeLocalScope(fn.graph)
            : Object.create(null),
        scopeGraphId: fn.graph.id,
        forIndex: Object.create(null),
        functionParams: args,
      };
      const fOut = fn.graph.nodes.find((n) => n.id === fn.outputNodeId);
      if (!fOut) return undefined;
      if (dataOut.length === 0) return undefined;
      if (dataOut.length === 1) {
        const idx = fn.outputPins.findIndex((p) => p.name === dataOut[0].name);
        return evalInputByIdx(fn.graph, fOut, idx, childEnv);
      } else {
        const result = {};
        for (const p of dataOut) {
          const idx = fn.outputPins.findIndex((q) => q.name === p.name);
          result[p.name] = evalInputByIdx(fn.graph, fOut, idx, childEnv);
        }
        const pin = fn.outputPins[outPinIdx];
        return pin ? result[pin.name] : undefined;
      }
    }
    case "load_file": {
      const fd = env.__fileData && env.__fileData[node.id];
      if (!fd) return outPinIdx === 3 ? false : outPinIdx === 4 ? "" : null;
      const names = ["", "data", "text", "success", "error"];
      const key = names[outPinIdx];
      return key ? fd[key] : undefined;
    }
    case "http_fetch": {
      const hd = env.__fetchData && env.__fetchData[node.id];
      if (!hd) return outPinIdx === 3 ? false : outPinIdx === 4 ? "" : null;
      const names = ["", "data", "status", "ok", "error"];
      const key = names[outPinIdx];
      return key ? hd[key] : undefined;
    }
    case "parse_json":
    case "parse_csv":
    case "file_info":
    case "format_path": {
      const spec = FILE_PURE_NODES[node.type];
      const result = globalThis[spec.fn](...rtFileArgs(graph, node, env, spec));
      return result[FILE_OUTPUT_KEYS[node.type][outPinIdx]];
    }
    case "open_file":
    case "read_text_file":
    case "write_text_file":
    case "export_json":
    case "export_csv": {
      const key = FILE_OUTPUT_KEYS[node.type][outPinIdx];
      let result = env.__fileOut && env.__fileOut[node.id];
      // With no exec wire, a reader behaves like a pure node.
      if (!result && FILE_READ_NODES[node.type] && !findConnInGraph(graph, node.id, "in", 0))
        result = rtReadNode(graph, node, env);
      return result ? result[key] : deepCloneValue(FILE_OUTPUT_DEFAULTS[key]);
    }
    case "data_stream": {
      env.__streamStep = env.__streamStep || Object.create(null);
      const step = (env.__streamStep[node.id] || 0);
      env.__streamStep[node.id] = step + 1;
      const src = (node.fields && node.fields.source) || "sine";
      const freq = Number((node.fields && node.fields.frequency) || 1);
      const amp = Number((node.fields && node.fields.amplitude) || 1);
      const t = step * freq;
      if (src === "sine") return amp * Math.sin(2 * Math.PI * t);
      if (src === "counter") return step;
      if (src === "constant") return Number((node.fields && node.fields.constant) || 0);
      if (src === "random walk") {
        const prev = env.__streamPrev ? (env.__streamPrev[node.id] || 0) : 0;
        env.__streamPrev = env.__streamPrev || Object.create(null);
        const next = prev + (Math.random() * 2 - 1) * amp;
        env.__streamPrev[node.id] = next;
        return next;
      }
      // noise
      return (Math.random() * 2 - 1) * amp;
    }
    default:
      return undefined;
  }
}

// ============================================================
// HELPERS
// ============================================================

// Used by the Load File node: every value stays a string.
function rtParseCsv(text, hasHeader) {
  const result = ngParseCsv(text, ",", hasHeader, false, "text");
  if (!result.ok) throw new Error(result.error);
  return result.rows;
}

// Arguments for a Files-category helper: data pins, then inspector fields.
function rtFileArgs(graph, node, env, spec) {
  return spec.inputs
    .map((name) => evalInput(graph, node, name, env))
    .concat(spec.fields.map((key) => fileFieldValue(node, key)));
}

function rtSetFileResult(env, node, result) {
  env.__fileOut = env.__fileOut || Object.create(null);
  env.__fileOut[node.id] = result;
}

// A name resolves to a file written this run, then to a picked file.
// A blank name means the file bound to this node in the inspector.
function rtReadTextFile(graph, node, env) {
  const raw = evalInput(graph, node, "fileName", env);
  const name = String(raw === null || raw === undefined ? "" : raw);
  if (name && RUNTIME.runFiles.has(name)) {
    const text = RUNTIME.runFiles.get(name);
    return ngTextResult(name, text, text.length);
  }
  const file = name ? pickedFileByName(name) : FILE_STORE.get(node.id);
  if (file) return ngTextResult(file.name, file.text, file.size);
  return ngFileError(
    name,
    name
      ? 'No file named "' + name + '" is loaded. Choose it in the node inspector.'
      : "No file chosen. Use the node inspector or set fileName.",
  );
}

// Current contents of a reader node that is not on the exec chain.
function rtReadNode(graph, node, env) {
  if (node.type === "read_text_file") return rtReadTextFile(graph, node, env);
  const file = FILE_STORE.get(node.id);
  return file
    ? ngTextResult(file.name, file.text, file.size)
    : ngFileError("", "No file loaded.");
}

// Headless runs (tests, complexity scans) never trigger downloads.
function rtSaveFile(name, text, mime) {
  const error = RUNTIME.silent ? "" : ngSaveFile(name, text, mime);
  if (!error) RUNTIME.runFiles.set(name, text);
  return error;
}

function deepCloneValue(v) {
  if (v === null || typeof v !== "object") return v;
  if (v instanceof Set)
    return new Set(Array.from(v, (x) => deepCloneValue(x)));
  if (v instanceof Map)
    return new Map(Array.from(v, ([k, x]) => [k, deepCloneValue(x)]));
  if (Array.isArray(v)) return v.map((x) => deepCloneValue(x));
  try {
    return JSON.parse(JSON.stringify(v));
  } catch {
    return v;
  }
}

// Fresh local-variable frame for a graph (graph-scoped variables only).
function rtMakeLocalScope(graph) {
  const locals = Object.create(null);
  if (!graph || typeof localVariablesForGraph !== "function") return locals;
  for (const v of localVariablesForGraph(graph))
    locals[v.name] = deepCloneValue(v.defaultValue);
  return locals;
}

// Resolve the store a variable reads/writes. Locals only resolve inside their
// owning graph's frame, enforcing scope boundaries during execution.
function rtVariableStore(v, env, create) {
  if (!v || !env) return null;
  if (typeof isLocalVariable === "function" && isLocalVariable(v)) {
    if (env.scopeGraphId !== v.graphId) return null;
    if (!env.locals) {
      if (!create) return null;
      env.locals = Object.create(null);
    }
    return env.locals;
  }
  if (!env.vars) {
    if (!create) return null;
    env.vars = Object.create(null);
  }
  return env.vars;
}

function rtReadVariable(env, v) {
  const store = rtVariableStore(v, env, false);
  if (!store) return defaultVariableValue(v);
  if (Object.prototype.hasOwnProperty.call(store, v.name)) return store[v.name];
  return defaultVariableValue(v);
}

function rtWriteVariable(env, v, value) {
  const store = rtVariableStore(v, env, true);
  if (!store) return false;
  store[v.name] = value;
  return true;
}

// ---- deterministic RNG (seeded per node) ----
function rtHash32(a, b) {
  let h = (a ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < 4; i++) {
    h = Math.imul(h ^ ((b >>> (i * 8)) & 0xff), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
  }
  return h >>> 0;
}

function rtMulberry32(a) {
  let state = a >>> 0;
  return function () {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rtRandomUnit(node) {
  const globalSeed =
    typeof getSetting === "function"
      ? Number(getSetting("deterministicSeed")) || 0
      : 0;
  const nodeSeed =
    node.fields && Number(node.fields.seed)
      ? Number(node.fields.seed) | 0
      : 0;
  const seed = nodeSeed || globalSeed;
  if (!seed) return Math.random();
  const key = seed + ":" + node.id;
  let rng = RUNTIME.seedCache.get(key);
  if (!rng) {
    rng = rtMulberry32(rtHash32(seed >>> 0, node.id >>> 0));
    RUNTIME.seedCache.set(key, rng);
  }
  return rng();
}

function formatVal(v) {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
