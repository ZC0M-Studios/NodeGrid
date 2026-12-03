// @anchor(arch) #5 e30af935-65ef-4db3-8ba5-ffa4fd9eb144 | Complexity Lab | Execution heatmap and empirical Big-O scanning.
// ============================================================
// COMPLEXITY — execution heatmap + empirical Big-O scan.
//
// Uses TRACE.run.counts (produced by runtime.js/trace.js) for the heatmap and
// runs the graph headlessly at growing input sizes to fit a growth curve.
// ============================================================

const COMPLEXITY = {
  lastResult: null,
  scanning: false,
  _maxRun: null,
  _maxCount: 1,
};

function initComplexityPanel() {
  const run = document.getElementById("btn-complexity-run");
  if (run) run.onclick = () => runComplexityScan();
  const close = document.getElementById("btn-close-complexity");
  if (close)
    close.onclick = () => {
      const panel = document.getElementById("complexitypanel");
      if (panel) panel.classList.add("hidden");
    };
  refreshComplexityPanel();
}

function openComplexityPanel() {
  const panel = document.getElementById("complexitypanel");
  if (panel) panel.classList.remove("hidden");
  refreshComplexityPanel();
}

function refreshComplexityPanel() {
  const sel = document.getElementById("complexity-variable");
  if (sel) {
    const previous = sel.value;
    sel.innerHTML = "";
    const numVars = (typeof variables !== "undefined" ? variables : []).filter(
      (v) =>
        v.type === "number" &&
        !(typeof isLocalVariable === "function" && isLocalVariable(v)),
    );
    for (const v of numVars) {
      const opt = document.createElement("option");
      opt.value = v.name;
      opt.textContent = v.name;
      sel.appendChild(opt);
    }
    if (previous && numVars.some((v) => v.name === previous))
      sel.value = previous;
  }
  if (COMPLEXITY.lastResult) renderComplexityResult(COMPLEXITY.lastResult);
}

// ---- heatmap ----
function computeMaxCount(run) {
  if (!run || !run.counts) return 1;
  if (COMPLEXITY._maxRun === run) return COMPLEXITY._maxCount;
  let max = 1;
  for (const k of Object.keys(run.counts))
    if (run.counts[k] > max) max = run.counts[k];
  COMPLEXITY._maxRun = run;
  COMPLEXITY._maxCount = max;
  return max;
}

function lerpChannel(a, b, t) {
  return Math.round(a + (b - a) * t);
}

// Returns an rgba overlay for a node's execution count, or null.
function nodeHeatColor(nodeId) {
  try {
    if (
      typeof getSetting !== "function" ||
      !getSetting("showHeatmap") ||
      typeof TRACE === "undefined" ||
      !TRACE.run ||
      !TRACE.run.steps.length
    )
      return null;
    const run = TRACE.run;
    const count = run.counts[nodeId] || 0;
    if (!count) return null;
    const max = computeMaxCount(run);
    const ratio = Math.max(0, Math.min(1, count / max));
    let col;
    if (ratio < 0.5) {
      const t = ratio * 2;
      col = [
        lerpChannel(40, 255, t),
        lerpChannel(120, 210, t),
        lerpChannel(255, 60, t),
      ];
    } else {
      const t = (ratio - 0.5) * 2;
      col = [
        lerpChannel(255, 255, t),
        lerpChannel(210, 60, t),
        lerpChannel(60, 40, t),
      ];
    }
    const alpha = 0.12 + 0.33 * ratio;
    return (
      "rgba(" +
      col[0] +
      "," +
      col[1] +
      "," +
      col[2] +
      "," +
      alpha.toFixed(2) +
      ")"
    );
  } catch (e) {
    return null;
  }
}

// ---- least squares / model fitting ----
function linearFit(xs, ys) {
  const n = xs.length;
  if (!n) return { a: 0, b: 0 };
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) * (xs[i] - mx);
  }
  if (Math.abs(den) < 1e-12) return { a: 0, b: my };
  const a = num / den;
  return { a, b: my - a * mx };
}

const COMPLEXITY_MODELS = [
  { name: "O(1)", expr: "1", f: () => 1 },
  { name: "O(log n)", expr: "log2 n", f: (n) => Math.log2(n) },
  { name: "O(n)", expr: "n", f: (n) => n },
  { name: "O(n log n)", expr: "n log2 n", f: (n) => n * Math.log2(n) },
  { name: "O(n^2)", expr: "n^2", f: (n) => n * n },
  { name: "O(n^3)", expr: "n^3", f: (n) => n * n * n },
  { name: "O(2^n)", expr: "2^n", f: (n) => Math.pow(2, n) },
];

function fitComplexity(points) {
  const usable = points.filter((p) => p.ops > 0 && p.n > 1);
  if (usable.length < 3) return null;
  let best = null;
  for (const m of COMPLEXITY_MODELS) {
    const xs = usable.map((p) => m.f(p.n));
    const ys = usable.map((p) => p.ops);
    const { a, b } = linearFit(xs, ys);
    const mean = ys.reduce((s, y) => s + y, 0) / ys.length;
    let sse = 0;
    for (let i = 0; i < xs.length; i++) {
      const pred = a * xs[i] + b;
      sse += (ys[i] - pred) * (ys[i] - pred);
    }
    const rmse = Math.sqrt(sse / xs.length);
    const norm = rmse / Math.max(1, Math.abs(mean));
    if (!best || norm < best.norm) {
      best = { name: m.name, expr: m.expr, a, b, norm, rmse };
    }
  }
  return best;
}

function formatFit(fit) {
  if (!fit) return "not enough data";
  const a = Number.isFinite(fit.a) ? fit.a : 0;
  const b = Number.isFinite(fit.b) ? fit.b : 0;
  const sign = b < 0 ? " − " : " + ";
  return (
    fit.name +
    "  (fitted " +
    a.toFixed(2) +
    "·" +
    fit.expr +
    sign +
    Math.abs(b).toFixed(2) +
    ")"
  );
}

// Heuristic: does the graph write the chosen size variable itself?
function complexityVariableIsWritten(name) {
  if (typeof variables === "undefined" || typeof mainGraph === "undefined")
    return false;
  const v = variables.find(
    (x) =>
      x.name === name &&
      !(typeof isLocalVariable === "function" && isLocalVariable(x)),
  );
  if (!v) return false;
  return mainGraph.nodes.some(
    (n) => n.type === "set_variable" && n.varId === v.id,
  );
}

async function runComplexityScan() {
  if (COMPLEXITY.scanning) return;
  if (typeof RUNTIME !== "undefined" && RUNTIME.running) {
    if (typeof toast === "function") toast("Stop Play before scanning.");
    return;
  }
  const sel = document.getElementById("complexity-variable");
  const resultEl = document.getElementById("complexity-result");
  const name = sel && sel.value;
  if (!name) {
    if (resultEl)
      resultEl.textContent =
        "Add a number variable to use as the input size, then scan.";
    return;
  }

  const samples = Math.max(
    3,
    Math.min(10, Number(getSetting("complexitySamples")) || 6),
  );
  const ns = [];
  for (let i = 0; i < samples; i++) ns.push(4 * Math.pow(2, i));

  COMPLEXITY.scanning = true;
  if (resultEl) resultEl.textContent = "Scanning " + samples + " sizes…";
  const points = [];
  let error = null;
  try {
    for (const n of ns) {
      const res = await rtExecute({
        graph: mainGraph,
        animate: false,
        silent: true,
        captureTrace: true,
        vars: { [name]: n },
      });
      if (res.status !== "done" || !res.trace) {
        points.push({ n, ops: null, note: res.status });
        continue;
      }
      let ops = 0;
      for (const k of Object.keys(res.trace.counts || {}))
        ops += res.trace.counts[k];
      if (!ops) ops = res.trace.steps.length;
      let maxIter = 0;
      for (const l of res.trace.loops || [])
        if (l.iterations > maxIter) maxIter = l.iterations;
      points.push({ n, ops, maxIter });
    }
  } catch (e) {
    error = e;
  } finally {
    COMPLEXITY.scanning = false;
  }

  if (error && !points.some((p) => p.ops !== null)) {
    if (resultEl)
      resultEl.textContent =
        "Scan failed: " + (error.message ? error.message : String(error));
    return;
  }

  const fit = fitComplexity(points.filter((p) => p.ops !== null));
  COMPLEXITY.lastResult = {
    variable: name,
    points,
    fit,
    written: complexityVariableIsWritten(name),
  };
  renderComplexityResult(COMPLEXITY.lastResult);
}

function renderComplexityResult(result) {
  const el = document.getElementById("complexity-result");
  if (el) {
    el.innerHTML = "";
    const head = document.createElement("div");
    head.className = "details-heading";
    head.textContent = "Growth estimate";
    el.appendChild(head);

    const fitLine = document.createElement("div");
    fitLine.className = "complexity-fit";
    fitLine.textContent = result.fit
      ? "≈ " + formatFit(result.fit)
      : "Not enough successful runs to fit a growth model.";
    el.appendChild(fitLine);

    if (result.written) {
      const warn = document.createElement("div");
      warn.className = "empty-msg";
      warn.textContent =
        'Note: the graph writes "' +
        result.variable +
        '", so injected sizes may be overwritten.';
      el.appendChild(warn);
    }

    const table = document.createElement("table");
    table.className = "trace-table";
    const hr = document.createElement("tr");
    for (const h of ["N (size)", "Operations", "Loop iterations"]) {
      const th = document.createElement("th");
      th.textContent = h;
      hr.appendChild(th);
    }
    table.appendChild(hr);
    for (const p of result.points) {
      const tr = document.createElement("tr");
      for (const c of [
        String(p.n),
        p.ops === null ? "— (" + (p.note || "error") + ")" : String(p.ops),
        p.maxIter === undefined ? "" : String(p.maxIter),
      ]) {
        const td = document.createElement("td");
        td.textContent = c;
        tr.appendChild(td);
      }
      table.appendChild(tr);
    }
    el.appendChild(table);
  }
  drawComplexityChart(result.points);
}

function drawComplexityChart(points) {
  const canvas = document.getElementById("complexity-canvas");
  if (!canvas || !canvas.parentElement) return;
  const parent = canvas.parentElement;
  const cw = parent.clientWidth || 520;
  const ch = 160;
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, cw, ch);

  const usable = points.filter((p) => p.ops !== null);
  if (usable.length < 2) return;
  const maxOps = Math.max(...usable.map((p) => p.ops), 1);
  const maxN = Math.max(...usable.map((p) => p.n), 1);
  const pad = 28;
  const pw = Math.max(10, cw - pad * 2);
  const ph = Math.max(10, ch - pad * 2);

  ctx.strokeStyle = "rgba(140,180,220,0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, pad);
  ctx.lineTo(pad, ch - pad);
  ctx.lineTo(cw - pad, ch - pad);
  ctx.stroke();

  ctx.strokeStyle = "#00dc82";
  ctx.lineWidth = 2;
  ctx.beginPath();
  usable.forEach((p, i) => {
    const x = pad + (p.n / maxN) * pw;
    const y = ch - pad - (p.ops / maxOps) * ph;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = "#ffb300";
  usable.forEach((p) => {
    const x = pad + (p.n / maxN) * pw;
    const y = ch - pad - (p.ops / maxOps) * ph;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "rgba(200,220,240,0.8)";
  ctx.font = "10px monospace";
  ctx.textAlign = "left";
  ctx.fillText("ops", pad - 4, pad - 6);
  ctx.textAlign = "right";
  ctx.fillText("n=" + maxN, cw - pad, ch - 8);
}

// ---- inspector section ----
function appendAnalysisSections(panel, node) {
  if (typeof TRACE === "undefined" || !TRACE.run || !TRACE.run.counts) return;
  const run = TRACE.run;
  const count = run.counts[node.id] || 0;
  if (!count) return;
  const total = Object.keys(run.counts).reduce(
    (s, k) => s + run.counts[k],
    0,
  );

  const heading = document.createElement("div");
  heading.className = "details-subheading";
  heading.textContent = "Execution profile";
  panel.appendChild(heading);

  const line = document.createElement("div");
  line.className = "empty-msg";
  const pct = total ? ((count / total) * 100).toFixed(1) : "0";
  line.textContent = "Executed " + count + "× (" + pct + "% of operations)";
  panel.appendChild(line);

  const loops = (run.loops || []).filter((l) => l.nodeId === node.id);
  if (loops.length) {
    let iter = 0;
    let max = 0;
    for (const l of loops) {
      iter += l.iterations;
      if (l.iterations > max) max = l.iterations;
    }
    const loopLine = document.createElement("div");
    loopLine.className = "empty-msg";
    loopLine.textContent =
      "Loop iterations: " + iter + " (max " + max + " per entry)";
    panel.appendChild(loopLine);
  }

  const btn = document.createElement("button");
  btn.className = "mini-btn";
  btn.textContent = "Complexity Scan…";
  btn.onclick = () => openComplexityPanel();
  panel.appendChild(btn);
}
