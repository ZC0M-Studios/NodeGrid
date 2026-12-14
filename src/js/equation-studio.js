// @anchor(arch) #6 222d5e02-e9ae-4276-ac98-4792b8a13c0c | Equation Studio | Renders notation and inserts parsed formulas from the panel.
// ============================================================
// EQUATION STUDIO — selection/graph equation panel + formula → nodes.
//
// The panel (initialized here, wired from main.js) renders the
// selected part of the graph — or the whole graph when nothing is
// selected — as MathML, LaTeX or plain Unicode text. It also hosts a
// "formula → nodes" box: a typed expression is parsed by
// formula-parser.js and inserted into the current graph, laid out by
// expression depth and left selected.
// ============================================================

const EQUATION_FORMATS = ["mathml", "latex", "text"];
let equationPanelFormat = "mathml";

function eqEl(id) {
  return document.getElementById(id) || null;
}

function eqEscape(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function equationToast(message, kind) {
  if (typeof toast !== "function") return;
  try {
    toast(message, kind);
  } catch (e) {
    /* never let a toast break the UI handler */
  }
}

function equationIsVisible() {
  const panel = eqEl("equationpanel");
  if (!panel || !panel.classList) return false;
  return !panel.classList.contains("hidden");
}

// Nodes currently selected in the current graph (may be empty → whole graph).
function equationSelectedNodes() {
  const out = [];
  if (typeof selectedNodeIds === "undefined" || !selectedNodeIds) return out;
  for (const id of selectedNodeIds) {
    const n = typeof getNodeById === "function" ? getNodeById(id) : null;
    if (n) out.push(n);
  }
  return out;
}

function equationComputeText(fmt) {
  if (typeof mathEquationForSelection !== "function") return null;
  const graph = typeof currentGraph !== "undefined" ? currentGraph : null;
  return mathEquationForSelection(
    equationSelectedNodes(),
    graph,
    fmt || equationPanelFormat,
  );
}

// Text currently shown/exported for the active format. Computed fresh from
// the selection so copy/export stay correct even if the panel was hidden
// while the selection changed; falls back to a manually edited textarea.
function equationCurrentText() {
  let text = null;
  try {
    text = equationComputeText(equationPanelFormat);
  } catch (e) {
    text = null;
  }
  if (text !== null && text !== undefined && text !== "") return text;
  if (equationPanelFormat !== "mathml") {
    const source = eqEl("equation-source");
    if (source && typeof source.value === "string" && source.value !== "")
      return source.value;
  }
  return text;
}

// The workbench moves these buttons into the panel title bar, outside the view.
function equationFormatButtons() {
  const scope = typeof document.querySelectorAll === "function" ? document : eqEl("equationpanel");
  if (!scope || typeof scope.querySelectorAll !== "function") return [];
  try {
    return scope.querySelectorAll("[data-eqfmt]") || [];
  } catch (e) {
    return [];
  }
}

function equationUpdateFormatButtons() {
  const buttons = equationFormatButtons();
  if (!buttons.length) return;
  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons[i];
    if (!btn) continue;
    const fmt = btn.dataset ? btn.dataset.eqfmt : null;
    const active = fmt === equationPanelFormat;
    if (btn.classList) btn.classList.toggle("active", active);
    if (typeof btn.setAttribute === "function")
      btn.setAttribute("aria-pressed", active ? "true" : "false");
  }
}

function equationSetFormat(fmt) {
  const f = String(fmt || "").toLowerCase();
  if (EQUATION_FORMATS.indexOf(f) === -1) return;
  equationPanelFormat = f;
  equationUpdateFormatButtons();
  refreshEquationPanel();
}

// Renders the selection (or whole graph) into the panel.
function refreshEquationPanel() {
  const panel = eqEl("equationpanel");
  if (!panel) return;

  const fmt = equationPanelFormat;
  let text = null;
  let error = null;
  try {
    text = equationComputeText(fmt);
  } catch (e) {
    error = e && e.message ? e.message : String(e);
  }

  const render = eqEl("equation-render");
  const source = eqEl("equation-source");

  if (fmt === "mathml") {
    if (render) {
      if (text) {
        render.innerHTML = text;
      } else {
        const msg = error
          ? "Equation error: " + error
          : "No equation for this selection.";
        render.innerHTML = '<span class="empty-msg">' + eqEscape(msg) + "</span>";
      }
      if (render.classList) render.classList.remove("hidden");
    }
    if (source && source.classList) source.classList.add("hidden");
  } else {
    if (render && render.classList) render.classList.add("hidden");
    if (source) {
      source.value =
        text !== null && text !== undefined
          ? String(text)
          : error
            ? "Equation error: " + error
            : "";
      if (source.classList) source.classList.remove("hidden");
    }
  }

  equationUpdateFormatButtons();
}

// ---- copy / export ----

function equationFallbackCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.opacity = "0";
    if (document.body && typeof document.body.appendChild === "function")
      document.body.appendChild(ta);
    if (typeof ta.select === "function") ta.select();
    if (typeof document.execCommand === "function") document.execCommand("copy");
    if (typeof ta.remove === "function") ta.remove();
    else if (ta.parentNode && typeof ta.parentNode.removeChild === "function")
      ta.parentNode.removeChild(ta);
  } catch (e) {
    /* clipboard fallback is best-effort */
  }
}

function equationCopyText(text) {
  let usedClipboard = false;
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      const p = navigator.clipboard.writeText(text);
      usedClipboard = true;
      if (p && typeof p.catch === "function")
        p.catch(() => equationFallbackCopy(text));
    }
  } catch (e) {
    usedClipboard = false;
  }
  if (!usedClipboard) equationFallbackCopy(text);
}

function copyEquation() {
  try {
    const text = equationCurrentText();
    if (text === null || text === undefined || text === "") {
      equationToast("Nothing to copy", "warn");
      return;
    }
    equationCopyText(String(text));
    equationToast("Equation copied", "ok");
  } catch (e) {
    equationToast("Copy failed: " + (e && e.message ? e.message : e), "error");
  }
}

function exportEquationFile(fmt) {
  try {
    const format = EQUATION_FORMATS.indexOf(fmt) !== -1 ? fmt : equationPanelFormat;
    let text;
    if (format === equationPanelFormat) text = equationCurrentText();
    else {
      try {
        text = equationComputeText(format);
      } catch (e) {
        text = null;
      }
    }
    if (text === null || text === undefined || text === "") {
      equationToast("Nothing to export", "warn");
      return;
    }

    let filename = "equation.mml";
    let mime = "application/mathml+xml";
    if (format === "latex") {
      filename = "equation.tex";
      mime = "application/x-tex";
    } else if (format === "text") {
      filename = "equation.txt";
      mime = "text/plain";
    }

    if (typeof downloadTextFile === "function")
      downloadTextFile(filename, String(text), mime);
    else equationToast("Export unavailable", "warn");
  } catch (e) {
    equationToast("Export failed: " + (e && e.message ? e.message : e), "error");
  }
}

// Back-compat hook (the stub exported this name).
function downloadEquation() {
  exportEquationFile();
}

// ---- panel lifecycle ----

function initEquationPanel() {
  const panel = eqEl("equationpanel");
  if (!panel) return;

  const buttons = equationFormatButtons();
  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons[i];
    const fmt = btn && btn.dataset ? btn.dataset.eqfmt : null;
    if (!fmt) continue;
    btn.onclick = function () {
      equationSetFormat(fmt);
    };
  }

  const wire = function (id, fn) {
    const el = eqEl(id);
    if (el) el.onclick = fn;
  };
  wire("btn-eq-copy", copyEquation);
  wire("btn-eq-export", function () {
    exportEquationFile();
  });
  wire("btn-formula-insert", insertFormulaFromPanel);
  wire("btn-formula-function", insertFormulaAsFunction);

  const input = eqEl("formula-input");
  if (input) {
    input.onkeydown = function (e) {
      if (e && (e.key === "Enter" || e.keyCode === 13)) {
        if (typeof e.preventDefault === "function") e.preventDefault();
        insertFormulaFromPanel();
      }
    };
  }

  const errEl = eqEl("formula-error");
  if (errEl) {
    errEl.style.whiteSpace = "pre";
    errEl.textContent = "";
  }

  equationUpdateFormatButtons();
}

function toggleEquationPanel() {
  try {
    if (typeof panelToggle === "function") {
      panelToggle("equationpanel");
      return;
    }
    const panel = eqEl("equationpanel");
    if (!panel || !panel.classList) return;
    const wasHidden = panel.classList.contains("hidden");
    if (wasHidden) {
      panel.classList.remove("hidden");
      refreshEquationPanel();
    } else {
      panel.classList.add("hidden");
    }
  } catch (e) {
    console.error("Equation panel toggle failed", e);
  }
}

// Called by main.js at the start of refreshNodeDetails().
function onEditorSelectionChanged() {
  try {
    if (!equationIsVisible()) return;
    refreshEquationPanel();
  } catch (e) {
    /* selection refreshes must never break the inspector */
  }
}

// ---- formula → nodes ----

function equationShowFormulaError(error) {
  const errEl = eqEl("formula-error");
  if (!errEl) return;
  if (!error) {
    errEl.textContent = "";
    errEl.title = "";
    return;
  }
  const message = error.message ? String(error.message) : String(error);
  const index =
    Number.isInteger(error.index) && error.index >= 0 ? error.index : 0;
  errEl.textContent = message + "\n" + new Array(index + 1).join(" ") + "^";
  errEl.title = message;
  errEl.style.whiteSpace = "pre";

  const input = eqEl("formula-input");
  if (input) {
    try {
      if (typeof input.focus === "function") input.focus();
      if (typeof input.setSelectionRange === "function")
        input.setSelectionRange(index, index);
    } catch (e) {
      /* focus/selection is best-effort */
    }
  }
}

function equationInsertToast(count) {
  equationToast("Inserted " + count + " node" + (count === 1 ? "" : "s"));
}

// ---- formula → function ----

function equationGlobalVariable(name) {
  return variables.find((v) => v.name === name && !isLocalVariable(v)) || null;
}

// Names in a parsed formula that are not global variables, left to right.
function formulaInputNames(ast) {
  const names = [];
  (function walk(n) {
    if (!n) return;
    if (n.kind === "ident") {
      if (!names.includes(n.name) && !equationGlobalVariable(n.name))
        names.push(n.name);
      return;
    }
    [n.x, n.cond, n.ifTrue, n.ifFalse, n.a, n.b]
      .concat(n.args || [])
      .forEach(walk);
  })(ast);
  return names;
}

// A pure function computing the formula, with one number input per unknown name.
function createExpressionFunction(ast) {
  const params = formulaInputNames(ast);
  const fn = newFunctionRec(
    "Expression",
    params.map((name) => ({ name, type: PIN_NUMBER })),
    [{ name: "result", type: PIN_ANY }],
  );
  try {
    const find = (id) => fn.graph.nodes.find((n) => n.id === id);
    const input = find(fn.inputNodeId);
    const output = find(fn.outputNodeId);
    const globals = new Map();
    const built = astToGraph(ast, {
      centerX: 360,
      centerY: 240,
      identifier(name, newNode) {
        const index = params.indexOf(name);
        if (index !== -1) return { node: input, pin: index };
        if (!globals.has(name))
          globals.set(
            name,
            newNode("get_variable", {
              varId: equationGlobalVariable(name).id,
            }),
          );
        return { node: globals.get(name), pin: 0 };
      },
    });
    const root = built.nodes.find((n) => n.id === built.rootNodeId) || input;
    fn.outputPins[0].type = root.def().out[built.rootPin].type;
    input.x = 100;
    input.y = 200;
    output.x = Math.max(360 - 40, ...built.nodes.map((n) => n.x)) + 260;
    output.y = 200;
    input.layout();
    output.layout();
    fn.graph.nodes.push(...built.nodes);
    fn.graph.connections.push(
      ...built.connections,
      new GConnection(root.id, built.rootPin, output.id, 0),
    );
  } catch (e) {
    functions.delete(fn.id);
    throw e;
  }
  return fn;
}

// The parsed formula box, or null after showing why it cannot be used.
function equationParseInput() {
  const input = eqEl("formula-input");
  const text = input ? String(input.value || "") : "";

  equationShowFormulaError(null);

  if (!text.trim()) {
    equationShowFormulaError({ message: "Type a formula first.", index: 0 });
    return null;
  }
  if (typeof parseFormula !== "function" || typeof astToGraph !== "function")
    throw new Error("Formula parser is unavailable.");

  const parsed = parseFormula(text);
  if (!parsed || parsed.error) {
    equationShowFormulaError(
      parsed && parsed.error
        ? parsed.error
        : { message: "Could not parse the formula.", index: 0 },
    );
    return null;
  }
  return parsed.ast;
}

function insertFormulaAsFunction() {
  try {
    const ast = equationParseInput();
    if (!ast) return;
    const fn = createExpressionFunction(ast);
    refreshFunctionPanel();
    placeFunctionCall(fn.id);
    saveHistoryState();
    refreshNodeDetails();
    equationToast("Added function " + fn.name, "ok");
  } catch (e) {
    equationShowFormulaError({
      message: e && e.message ? e.message : String(e),
      index: e && Number.isInteger(e.index) && e.index >= 0 ? e.index : 0,
    });
    equationToast("Insert failed", "error");
  }
}

function insertFormulaFromPanel() {
  try {
    const ast = equationParseInput();
    if (!ast) return;

    const graph = typeof currentGraph !== "undefined" ? currentGraph : null;
    if (!graph || !Array.isArray(graph.nodes))
      throw new Error("No active graph to insert into.");

    const center =
      typeof screenToWorld === "function"
        ? screenToWorld(
            (typeof w !== "undefined" ? w : 800) / 2,
            (typeof h !== "undefined" ? h : 600) / 2,
          )
        : { x: 0, y: 0 };

    const built = astToGraph(ast, {
      centerX: center.x,
      centerY: center.y,
      dx: 220,
      dy: 120,
    });
    if (!built || !built.nodes || !built.nodes.length)
      throw new Error("Formula produced no nodes.");

    for (const node of built.nodes) {
      node.layout();
      graph.nodes.push(node);
    }
    for (const conn of built.connections) graph.connections.push(conn);

    // Leave the freshly inserted nodes selected (root is primary).
    const rootId =
      built.rootNodeId !== undefined
        ? built.rootNodeId
        : built.nodes[built.nodes.length - 1].id;
    if (typeof selectedNodeIds !== "undefined" && selectedNodeIds) {
      selectedNodeIds.clear();
      for (const node of built.nodes) selectedNodeIds.add(node.id);
    }
    if (typeof primarySelectedNodeId !== "undefined")
      primarySelectedNodeId = rootId;

    if (typeof saveHistoryState === "function") saveHistoryState();
    if (typeof refreshNodeDetails === "function") refreshNodeDetails();

    equationShowFormulaError(null);
    equationInsertToast(built.nodes.length);
  } catch (e) {
    equationShowFormulaError({
      message: e && e.message ? e.message : String(e),
      index:
        e && Number.isInteger(e.index) && e.index >= 0 ? e.index : 0,
    });
    equationToast("Insert failed", "error");
  }
}
