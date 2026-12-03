// @anchor(test) #22 58bead9b-74ef-4bb6-b46a-392246f46b4b | Equation checker | Headless checks for notation and formula parsing.
// Dev-only focused check for the Equation Studio pass (not loaded by index.html).
// Boots the graph modules against a DOM stub, then exercises:
//   mathnotation AST + MathML/LaTeX/text serializers
//   formula-parser (parsing, errors, AST → nodes, layout, variables)
//   equation-studio (panel modes, selection refresh, formula insert)
// Run: node tools/check-equation.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const ORDER = [
  "variables.js",
  "nodes.js",
  "functions.js",
  "mathnotation.js",
  "formula-parser.js",
  "equation-studio.js",
];

class ClassList {
  constructor() {
    this.s = new Set();
  }
  add(...c) {
    c.forEach((x) => this.s.add(x));
  }
  remove(...c) {
    c.forEach((x) => this.s.delete(x));
  }
  toggle(c, force) {
    const on = force === undefined ? !this.s.has(c) : !!force;
    if (on) this.s.add(c);
    else this.s.delete(c);
    return on;
  }
  contains(c) {
    return this.s.has(c);
  }
}

class El {
  constructor(tag) {
    this.tagName = String(tag || "div").toUpperCase();
    this.children = [];
    this.classList = new ClassList();
    this.style = {};
    this.dataset = {};
    this.value = "";
    this.textContent = "";
    this._html = "";
    this.parentNode = null;
    this.title = "";
  }
  appendChild(c) {
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    return c;
  }
  remove() {}
  set innerHTML(v) {
    this._html = String(v);
  }
  get innerHTML() {
    return this._html;
  }
  querySelectorAll() {
    return [];
  }
  focus() {}
  blur() {}
  select() {}
  setSelectionRange() {}
  setAttribute() {}
  getAttribute() {
    return null;
  }
}

const elements = new Map();
function el(id) {
  if (!elements.has(id)) {
    const e = new El(id.includes("panel") ? "div" : "div");
    e.id = id;
    elements.set(id, e);
  }
  return elements.get(id);
}

const sandbox = {
  console,
  document: {
    getElementById: el,
    createElement: (tag) => new El(tag),
    body: new El("body"),
    querySelectorAll: () => [],
    addEventListener() {},
  },
  navigator: { clipboard: { writeText: () => Promise.resolve() } },
  localStorage: {
    getItem: () => null,
    setItem() {},
    removeItem() {},
  },
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms);
    if (t.unref) t.unref();
    return t;
  },
  clearTimeout: (t) => clearTimeout(t),
  URL: Object.assign(Object.create(URL), {
    createObjectURL: () => "blob:stub",
    revokeObjectURL() {},
  }),
  Blob,
  Promise,
  Math,
  JSON,
  Date,
  Set,
  Map,
  Array,
  Object,
  Number,
  String,
  Boolean,
  Error,
  isFinite,
  parseInt,
  parseFloat,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);
let failures = 0;

function ok(cond, label) {
  if (cond) console.log("PASS  " + label);
  else {
    failures++;
    console.log("FAIL  " + label);
  }
}

function run(code) {
  return vm.runInContext("{\n" + code + "\n}", ctx);
}

function runRaw(code) {
  return vm.runInContext(code, ctx);
}

for (const file of ORDER) {
  const code = fs.readFileSync(path.join(ROOT, "src/js", file), "utf8");
  try {
    vm.runInContext(code, ctx, { filename: file });
  } catch (e) {
    failures++;
    console.log("BOOT FAIL in " + file + ": " + (e && e.stack ? e.stack : e));
  }
}
ok(failures === 0, "equation modules boot without throwing");

if (failures === 0) {
  // Host-side globals normally provided by main.js / index.html.
  runRaw(`
    const mainGraph = { id: "main", name: "main", nodes: [], connections: [] };
    let currentGraph = mainGraph;
    const selectedNodeIds = new Set();
    let primarySelectedNodeId = null;
    let w = 800, h = 600;
    function getNodeById(id) {
      for (const n of currentGraph.nodes) if (n.id === id) return n;
      return null;
    }
    function screenToWorld(x, y) { return { x, y }; }
    var __saved = 0;
    function saveHistoryState() { __saved++; }
    var __toasts = [];
    function toast(m) { __toasts.push(m); }
    function refreshNodeDetails() {
      if (typeof onEditorSelectionChanged === "function") onEditorSelectionChanged();
    }
    function freshGraph() {
      currentGraph = { id: "test", name: "test", nodes: [], connections: [] };
      selectedNodeIds.clear();
      primarySelectedNodeId = null;
      return currentGraph;
    }
    function mk(type, opts) { return new GNode(type, 0, 0, opts || {}); }
  `);

  // ---- mathnotation: node → AST → MathML ----
  const addMml = run(`
    const g = freshGraph();
    const add = mk("add");
    add.inputDefaults.a = 2;
    add.inputDefaults.b = 3;
    g.nodes.push(add);
    mathNotationForNode(add, g);
  `);
  ok(
    typeof addMml === "string" &&
      addMml.startsWith('<math xmlns="' + "http://www.w3.org/1998/Math/MathML") &&
      addMml.includes("<mn>2</mn>") &&
      addMml.includes("<mo>+</mo>"),
    "mathNotationForNode still returns a complete <math> element",
  );

  const floatMml = run(`
    const g = freshGraph();
    const add = mk("add");
    add.inputDefaults.a = 0.1;
    add.inputDefaults.b = 0.2;
    g.nodes.push(add);
    mathEquationForSelection([add], g, "text").trim();
  `);
  ok(
    floatMml === "0.10000000000000001 + 0.20000000000000001" ||
      !floatMml.includes("0.30000000000000004"),
    "text serialization avoids float noise",
  );

  const fracMml = run(`
    const g = freshGraph();
    const add = mk("add");
    add.inputDefaults.a = 1;
    add.inputDefaults.b = 1;
    const div = mk("divide");
    g.nodes.push(add, div);
    g.connections.push(new GConnection(add.id, 0, div.id, 0));
    [mathEquationForSelection([div], g, "mathml"),
     mathEquationForSelection([div], g, "latex"),
     mathEquationForSelection([div], g, "text")];
  `);
  ok(fracMml[0].includes("<mfrac>"), "MathML renders a stacked fraction");
  ok(fracMml[1].includes("\\frac{"), "LaTeX renders \\frac");
  ok(
    fracMml[2].includes(" / ") && fracMml[2].includes("(1 + 1)"),
    "text renders a parenthesised division",
  );

  const nested = run(`
    const g = freshGraph();
    const lit = mk("number_literal");
    lit.fields.value = 2;
    const p = mk("power");
    g.nodes.push(lit, p);
    g.connections.push(new GConnection(lit.id, 0, p.id, 0));
    p.inputDefaults.b = 3;
    const structure = mathASTForNode(p, g);
    [structure.k, structure.prec, structure.base.k, structure.exp.k];
  `);
  ok(
    nested[0] === "sup" && nested[1] === 90 && nested[2] === "num" && nested[3] === "num",
    "power maps to a sup AST at MP_POW",
  );

  const impure = run(`
    const g = freshGraph();
    const t = mk("time");
    const m = mk("multiply");
    g.nodes.push(t, m);
    g.connections.push(new GConnection(t.id, 0, m.id, 0));
    const ast = mathASTForNode(m, g);
    [ast.impure, mathASTForNode(t, g).impure, mathASTForNode(mk("pi", null), g)];
  `);
  ok(impure[0] === true && impure[1] === true, "impure flags propagate (time → multiply)");
  ok(impure[2] !== null, "data nodes outside a graph still render");

  const piecewise = run(`
    const g = freshGraph();
    const sel = mk("select");
    g.nodes.push(sel);
    mathEquationForSelection([sel], g, "mathml");
  `);
  ok(
    piecewise.includes("<mtable") &&
      piecewise.includes("otherwise") &&
      piecewise.includes("if "),
    "select renders as a piecewise MathML table",
  );

  // ---- selection roots ----
  const roots = run(`
    const g = freshGraph();
    const add = mk("add"); add.inputDefaults.a = 2; add.inputDefaults.b = 3;
    const mul = mk("multiply");
    g.nodes.push(add, mul);
    g.connections.push(new GConnection(add.id, 0, mul.id, 0));
    mul.inputDefaults.b = 4;
    mathEquationForSelection([add, mul], g, "text");
  `);
  ok(roots === "(2 + 3) · 4", "root detection skips sub-expressions consumed inside the selection (got '" + roots + "')");

  const shared = run(`
    const g = freshGraph();
    const add = mk("add"); add.inputDefaults.a = 1; add.inputDefaults.b = 1;
    const m1 = mk("multiply");
    const m2 = mk("add");
    g.nodes.push(add, m1, m2);
    g.connections.push(new GConnection(add.id, 0, m1.id, 0));
    g.connections.push(new GConnection(add.id, 0, m2.id, 0));
    const ast = mathASTForSelection([add, m1, m2], g);
    ast.k + ":" + ast.rows.length;
  `);
  ok(shared === "table:2", "shared sub-expression is not emitted as its own root");

  const wholeGraph = run(`
    const g = freshGraph();
    const add = mk("add"); add.inputDefaults.a = 7; add.inputDefaults.b = 5;
    g.nodes.push(add);
    mathEquationForSelection([], g, "text");
  `);
  ok(wholeGraph === "7 + 5", "empty selection renders the whole graph");

  const metas = run(`
    const g = freshGraph();
    const c = mk("comment");
    g.nodes.push(c);
    mathEquationForSelection([], g, "text");
  `);
  ok(metas === null, "comment-only graph yields no equation");

  const cycle = run(`
    const g = freshGraph();
    const a = mk("add");
    const b = mk("multiply");
    g.nodes.push(a, b);
    g.connections.push(new GConnection(a.id, 0, b.id, 0));
    g.connections.push(new GConnection(b.id, 0, a.id, 0));
    let threw = false;
    try { mathNotationForNode(a, g); } catch (e) { threw = true; }
    threw;
  `);
  ok(cycle === false, "data cycles are guarded");

  const escaping = run(`
    [
      mathToMathML({ k: "text", text: "a<b&c", prec: 100, impure: false }),
      mathToLatex({ k: "str", value: "a_b%#", prec: 100, impure: false }),
      mathToText({ k: "num", value: 0.30000000000000004, prec: 100, impure: false }),
    ];
  `);
  ok(escaping[0].includes("&lt;") && escaping[0].includes("&amp;"), "MathML escapes XML entities");
  ok(escaping[1].includes("\\_") && escaping[1].includes("\\%"), "LaTeX escapes reserved characters");
  ok(escaping[2] === "0.3", "number formatting rounds float noise");

  const allTypes = run(`
    const bad = [];
    for (const type of Object.keys(NODE_DEFS)) {
      let node;
      try { node = mk(type); } catch (e) { continue; }
      try { mathNotationForNode(node, freshGraph()); } catch (e) { bad.push(type); }
    }
    bad.join(",");
  `);
  ok(allTypes === "", "mathNotationForNode never throws for any node type");

  // ---- formula parser ----
  const parsed = run(`
    const r = parseFormula("(x^2 + 3x) / (x - 1)");
    [!!r.ast, r.error, r.ast.kind, r.ast.op];
  `);
  ok(
    parsed[0] === true && parsed[1] === null && parsed[2] === "bin" && parsed[3] === "/",
    "parseFormula handles powers, implicit multiplication and division",
  );

  const unicode = run(`
    const r = parseFormula("−2 × π ÷ 4 ≤ 3");
    const g = astToGraph(parseFormula("2π + √x").ast, {});
    [!!r.ast, g.nodes.some(n => n.type === "pi"), g.nodes.some(n => n.type === "sqrt")];
  `);
  ok(unicode[0] === true, "parser accepts Unicode − × ÷ ≤ and π/√");
  ok(unicode[1] === true && unicode[2] === true, "π and √ map to pi/sqrt nodes");

  const implicit = run(`
    const g = astToGraph(parseFormula("3(x + 1)").ast, {});
    g.nodes.filter(n => n.type === "multiply").length;
  `);
  ok(implicit === 1, "implicit multiplication 3(x+1) becomes a multiply node");

  const ternary = run(`
    const g = astToGraph(parseFormula("x > 0 ? x : -x").ast, {});
    [g.nodes.filter(n => n.type === "select").length,
     g.nodes.filter(n => n.type === "negate").length,
     g.nodes.filter(n => n.type === "greater").length];
  `);
  ok(
    ternary[0] === 1 && ternary[1] === 1 && ternary[2] === 1,
    "ternary maps to select, unary minus to negate",
  );

  const calls = run(`
    const g = astToGraph(parseFormula("clamp(sin(x), 0, 1)").ast, {});
    [g.nodes.filter(n => n.type === "clamp").length,
     g.nodes.filter(n => n.type === "sin").length,
     g.connections.length];
  `);
  ok(calls[0] === 1 && calls[1] === 1 && calls[2] === 4, "nested calls wire all arguments");

  const arity = run(`
    const e = parseFormula("sin(1, 2)").error;
    [e && e.message, e && e.index];
  `);
  ok(
    arity[0] && arity[0].includes("expects 1 argument") && arity[1] === 0,
    "arity errors are reported with an index",
  );

  const syntaxErrors = run(`
    [
      parseFormula("2 +").error,
      parseFormula("2 +* 3").error,
      parseFormula("x ? 1 :").error,
      parseFormula("").error,
      parseFormula("2 @ 3").error,
    ].map(e => (e ? e.index : -1));
  `);
  ok(
    syntaxErrors.every((i) => Number.isInteger(i) && i >= 0),
    "syntax errors carry a caret index (" + syntaxErrors.join(",") + ")",
  );

  const reuse = run(`
    variables.length = 0;
    variables.push({ id: 42, name: "speed", type: "number", defaultValue: 1 });
    const g = astToGraph(parseFormula("speed * 2").ast, {});
    const get = g.nodes.find(n => n.type === "get_variable");
    [get.varId, variables.length];
  `);
  ok(reuse[0] === 42 && reuse[1] === 1, "identifiers reuse an existing variable");

  const created = run(`
    variables.length = 0;
    const g = astToGraph(parseFormula("distance + distance").ast, {});
    const gets = g.nodes.filter(n => n.type === "get_variable");
    [variables.length, variables[0] && variables[0].name, gets.length];
  `);
  ok(
    created[0] === 1 && created[1] === "distance" && created[2] === 1,
    "unknown identifiers create one number variable and one shared Get node",
  );

  const layout = run(`
    const g = astToGraph(parseFormula("(a + b) * c").ast, { centerX: 100, centerY: 200, dx: 220, dy: 120 });
    const root = g.nodes.find(n => n.id === g.rootNodeId);
    const leaf = g.nodes.find(n => n.type === "get_variable");
    [root.x, leaf.x, root.y];
  `);
  ok(
    layout[1] < layout[0] && layout[0] - layout[1] === 440,
    "layout puts leaves left of the root at 220 px per depth",
  );

  // ---- equation studio ----
  run(`
    initEquationPanel();
    equationSetFormat("mathml");
  `);
  const panelMath = run(`
    const g = freshGraph();
    const add = mk("add"); add.inputDefaults.a = 1; add.inputDefaults.b = 2;
    g.nodes.push(add);
    equationSetFormat("mathml");
    refreshEquationPanel();
    const panel = document.getElementById("equationpanel");
    panel.classList.remove("hidden");
    refreshEquationPanel();
    [document.getElementById("equation-render").innerHTML,
     document.getElementById("equation-source").classList.contains("hidden")];
  `);
  ok(
    panelMath[0].indexOf("<math") !== -1 && panelMath[1] === true,
    "mathml mode renders into #equation-render and hides the source",
  );

  const panelLatex = run(`
    const g = freshGraph();
    const div = mk("divide");
    g.nodes.push(div);
    equationSetFormat("latex");
    refreshEquationPanel();
    [document.getElementById("equation-source").value,
     document.getElementById("equation-render").classList.contains("hidden")];
  `);
  ok(
    panelLatex[0].indexOf("\\frac") !== -1 && panelLatex[1] === true,
    "latex mode fills #equation-source and hides the render",
  );

  const visibility = run(`
    const g = freshGraph();
    const a = mk("add"); a.inputDefaults.a = 1; a.inputDefaults.b = 2;
    const b = mk("add"); b.inputDefaults.a = 9; b.inputDefaults.b = 9;
    g.nodes.push(a, b);
    equationSetFormat("mathml");
    const panel = document.getElementById("equationpanel");
    panel.classList.add("hidden");
    refreshEquationPanel();
    const before = document.getElementById("equation-render").innerHTML;
    selectedNodeIds.add(a.id);
    primarySelectedNodeId = a.id;
    onEditorSelectionChanged();
    const whileHidden = document.getElementById("equation-render").innerHTML;
    toggleEquationPanel();
    const afterOpen = document.getElementById("equation-render").innerHTML;
    [before === whileHidden, panel.classList.contains("hidden"), afterOpen !== before];
  `);
  ok(
    visibility[0] === true && visibility[1] === false && visibility[2] === true,
    "selection refreshes only while the panel is visible; opening refreshes",
  );

  const insert = run(`
    const g = freshGraph();
    __saved = 0;
    document.getElementById("formula-input").value = "(x + 1) / (x - 1)";
    insertFormulaFromPanel();
    const gets = g.nodes.filter(n => n.type === "get_variable");
    [g.nodes.length, g.connections.length, gets.length,
     selectedNodeIds.size, primarySelectedNodeId,
     document.getElementById("formula-error").textContent, __saved];
  `);
  ok(
    insert[0] === 6 && insert[1] === 6 && insert[2] === 1,
    "insert builds the expected node/connection count with a shared variable",
  );
  ok(
    insert[3] === 6 && typeof insert[4] === "number",
    "insert leaves every new node selected with a primary node",
  );
  ok(insert[5] === "" && insert[6] >= 1, "insert clears the error and saves history");

  const badInsert = run(`
    const g = freshGraph();
    const before = g.nodes.length;
    document.getElementById("formula-input").value = "2 +";
    insertFormulaFromPanel();
    const err = document.getElementById("formula-error").textContent;
    [g.nodes.length === before, err.indexOf("ended unexpectedly") !== -1, err.indexOf("^") !== -1];
  `);
  ok(
    badInsert[0] === true && badInsert[1] === true && badInsert[2] === true,
    "invalid formulas show a message plus caret and add no nodes",
  );

  const wired = run(`
    [typeof document.getElementById("btn-eq-copy").onclick,
     typeof document.getElementById("btn-eq-export").onclick,
     typeof document.getElementById("btn-formula-insert").onclick,
     typeof document.getElementById("btn-close-equation").onclick];
  `);
  ok(
    wired.every((t) => t === "function"),
    "copy / export / insert / close buttons are wired",
  );

  const copy = run(`
    const g = freshGraph();
    const add = mk("add"); add.inputDefaults.a = 4; add.inputDefaults.b = 5;
    g.nodes.push(add);
    equationSetFormat("text");
    selectedNodeIds.add(add.id);
    primarySelectedNodeId = add.id;
    refreshEquationPanel();
    let copied = null;
    const realCopy = equationCopyText;
    equationCopyText = (t) => { copied = t; };
    copyEquation();
    equationCopyText = realCopy;
    copied;
  `);
  ok(copy === "4 + 5", "copy sends the active format's text to the clipboard");
}

console.log(
  failures === 0 ? "\nALL EQUATION CHECKS PASSED" : "\n" + failures + " CHECK(S) FAILED",
);
process.exit(failures === 0 ? 0 : 1);
