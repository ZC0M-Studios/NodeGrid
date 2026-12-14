// @anchor(arch) #10 085a0f2c-88c5-4ef8-9a20-608eb9e0ef89 | Notation serialization | Expression AST to MathML, LaTeX and plain text.
// ============================================================
// MATH NOTATION — the "third mirror" of the graph semantics.
//
// runtime.js  : interprets a data subgraph  → a value
// codegen.js  : emits a data subgraph        → JavaScript text
// mathnotation: emits a data subgraph        → an expression AST
//               which is then serialized to MathML (rendered by
//               the browser as real fraction/radical/power
//               notation), LaTeX, or Unicode text.
//
// Scope: PURE data expressions only. This walks the same data pins
// as codegen's exprForOutput() but produces notation instead of
// code. Exec/control-flow nodes have no clean single expression, so
// selecting one falls back to rendering the expression feeding its
// primary data input (e.g. what a `print` prints, what a `return`
// returns).
//
// AST shape (every node carries `prec` from the MP_* ladder and an
// `impure` flag — true for time/mouse/random sources and anything
// built from them):
//   { k:"num",  value }
//   { k:"str",  value }
//   { k:"bool", value }
//   { k:"ident", name }
//   { k:"text", text }
//   { k:"bin",  op, a, b, rightMin }
//   { k:"un",   op, x, childMin }
//   { k:"frac", num, den }
//   { k:"sup",  base, exp }
//   { k:"sub",  base, sub }
//   { k:"sqrt" | "abs" | "floor" | "ceil", x }
//   { k:"call", callee, args[] }
//   { k:"table", rows[[ast...]] }
//   { k:"row",  parts[] }      (horizontal concatenation, e.g. "if c")
//   { k:"unknown", text }
//
// Serializers wrap a child in parentheses only when its precedence is
// lower than the surrounding context requires — so fractions,
// radicals and powers shed the redundant parens the JS codegen keeps.
//
// Reuses codegen/util globals: getVariableById, getFunctionById,
// PIN_EXEC, currentGraph. The data walk is self-contained (see
// mathFindConn) so the module also works in isolation.
// ============================================================

const MATHML_NS = "http://www.w3.org/1998/Math/MathML";

// Precedence ladder (higher binds tighter). Anything self-grouping
// visually (fraction, radical, function call, parens) is P_ATOM.
const MP_ATOM = 100;
const MP_POW = 90;
const MP_UNARY = 85;
const MP_MUL = 70;
const MP_ADD = 60;
const MP_CMP = 50;
const MP_NOT = 45;
const MP_AND = 40;
const MP_OR = 35;
const MP_TERN = 20;

// Operations that make an expression non-deterministic / time-varying.
const MATH_IMPURE_NODE_TYPES = new Set([
  "random",
  "random_int",
  "time",
  "mouse_position",
]);

// ---- tiny MathML string helpers ----
function mEsc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function mNum(nStr) {
  return "<mn>" + mEsc(nStr) + "</mn>";
}
function mIdent(name) {
  return "<mi>" + mEsc(name) + "</mi>";
}
function mOp(sym) {
  return "<mo>" + sym + "</mo>";
}
function mRow(inner) {
  return "<mrow>" + inner + "</mrow>";
}
// Named function/label in upright text (e.g. clamp, mod, rand).
function mText(s) {
  return "<mtext>" + mEsc(s) + "</mtext>";
}

// ---- LaTeX helpers ----
const LATEX_CHAR_ESCAPES = {
  "\\": "\\backslash ",
  "{": "\\{",
  "}": "\\}",
  _: "\\_",
  "^": "\\^{}",
  "&": "\\&",
  "%": "\\%",
  "#": "\\#",
  $: "\\$",
  "~": "\\~{}",
};
function lEsc(s) {
  return String(s).replace(
    /[\\{}_^&%#$~]/g,
    (c) => LATEX_CHAR_ESCAPES[c] || c,
  );
}
const LATEX_IDENT_MAP = {
  "π": "\\pi",
  "∞": "\\infty",
  sin: "\\sin",
  cos: "\\cos",
  tan: "\\tan",
  ln: "\\ln",
  log: "\\log",
  exp: "\\exp",
  min: "\\min",
  max: "\\max",
};

// ---- number formatting (no float noise: 0.30000000000000004 → 0.3) ----
function mathNumberText(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) {
    if (typeof value === "number") return String(value);
    return "0";
  }
  if (Object.is(n, -0)) return "0";
  const raw = String(n);
  if (raw.length <= 15 || /e/i.test(raw)) return raw;
  return String(Number(n.toPrecision(12)));
}

// Binary operators, per serializer. MathML strings are already escaped.
const MATH_BIN_OPS = {
  "+": { mml: "+", latex: " + ", text: "+", op: " + " },
  "−": { mml: "−", latex: " - ", text: "-", op: " - " },
  "⋅": { mml: "⋅", latex: " \\cdot ", text: "·", op: " · " },
  mod: { mml: " mod ", latex: " \\bmod ", text: "mod", op: " mod " },
  "=": { mml: "=", latex: " = ", text: "=", op: " = " },
  "≠": { mml: "≠", latex: " \\neq ", text: "≠", op: " ≠ " },
  ">": { mml: "&gt;", latex: " > ", text: ">", op: " > " },
  "<": { mml: "&lt;", latex: " < ", text: "<", op: " < " },
  "≥": { mml: "≥", latex: " \\geq ", text: "≥", op: " ≥ " },
  "≤": { mml: "≤", latex: " \\leq ", text: "≤", op: " ≤ " },
  "∧": { mml: "∧", latex: " \\wedge ", text: "and", op: " and " },
  "∨": { mml: "∨", latex: " \\vee ", text: "or", op: " or " },
  "⊕": { mml: "⊕", latex: " \\oplus ", text: "xor", op: " xor " },
};

// Unary operators, per serializer.
const MATH_UN_OPS = {
  "−": { mml: "−", latex: "-", text: "-", op: "-" },
  "¬": { mml: "¬", latex: "\\neg ", text: "not ", op: "¬" },
};

// ============================================================
// AST CONSTRUCTORS
// ============================================================

function mkNum(value) {
  const n = typeof value === "number" ? value : Number(value);
  return {
    k: "num",
    value: Number.isNaN(n) ? 0 : n,
    prec: n < 0 ? MP_UNARY : MP_ATOM,
    impure: false,
  };
}
function mkStr(value) {
  return {
    k: "str",
    value: value === null || value === undefined ? "" : String(value),
    prec: MP_ATOM,
    impure: false,
  };
}
function mkBool(value) {
  return { k: "bool", value: !!value, prec: MP_ATOM, impure: false };
}
function mkIdent(name) {
  return {
    k: "ident",
    name: String(name === null || name === undefined ? "?" : name),
    prec: MP_ATOM,
    impure: false,
  };
}
function mkText(text) {
  return {
    k: "text",
    text: String(text === null || text === undefined ? "" : text),
    prec: MP_ATOM,
    impure: false,
  };
}
function mkBin(op, a, b, prec, rightMin) {
  const p = prec === undefined ? MP_ATOM : prec;
  return {
    k: "bin",
    op,
    a,
    b,
    prec: p,
    rightMin: rightMin === undefined ? p : rightMin,
    impure: !!(a && a.impure) || !!(b && b.impure),
  };
}
function mkUn(op, x, prec, childMin) {
  const p = prec === undefined ? MP_UNARY : prec;
  return {
    k: "un",
    op,
    x,
    prec: p,
    childMin: childMin === undefined ? p : childMin,
    impure: !!(x && x.impure),
  };
}
function mkFrac(num, den) {
  return {
    k: "frac",
    num,
    den,
    prec: MP_ATOM,
    impure: !!(num && num.impure) || !!(den && den.impure),
  };
}
function mkSup(base, exp) {
  return {
    k: "sup",
    base,
    exp,
    prec: MP_POW,
    impure: !!(base && base.impure) || !!(exp && exp.impure),
  };
}
function mkSub(base, sub) {
  return {
    k: "sub",
    base,
    sub,
    prec: MP_ATOM,
    impure: !!(base && base.impure) || !!(sub && sub.impure),
  };
}
function mkSqrt(x) {
  return { k: "sqrt", x, prec: MP_ATOM, impure: !!(x && x.impure) };
}
function mkAbs(x) {
  return { k: "abs", x, prec: MP_ATOM, impure: !!(x && x.impure) };
}
function mkFloor(x) {
  return { k: "floor", x, prec: MP_ATOM, impure: !!(x && x.impure) };
}
function mkCeil(x) {
  return { k: "ceil", x, prec: MP_ATOM, impure: !!(x && x.impure) };
}
function mkCall(callee, args) {
  const list = (args || []).filter(Boolean);
  return {
    k: "call",
    callee,
    args: list,
    prec: MP_ATOM,
    impure:
      !!(callee && callee.impure) || list.some((a) => !!(a && a.impure)),
  };
}
function mkTable(rows) {
  const list = (rows || []).map((r) => (r || []).filter(Boolean));
  return {
    k: "table",
    rows: list,
    prec: MP_ATOM,
    impure: list.some((r) => r.some((c) => !!(c && c.impure))),
  };
}
function mkRow(parts) {
  const list = (parts || []).filter(Boolean);
  return {
    k: "row",
    parts: list,
    prec: MP_ATOM,
    impure: list.some((p) => !!(p && p.impure)),
  };
}
function mkUnknown(text) {
  return {
    k: "unknown",
    text: text === undefined ? "…" : String(text),
    prec: MP_ATOM,
    impure: false,
  };
}

// Named math function application: sin(x), ln(x), clamp(…)
function mkNamedCall(calleeAst, argAsts) {
  return mkCall(calleeAst, argAsts);
}

// ============================================================
// SERIALIZERS
// ============================================================

function mathToMathML(ast) {
  return ast ? mmlOf(ast) : "";
}

function astWrapMml(child, minPrec) {
  if (!child) return mText("?");
  const inner = mmlOf(child);
  if (child.prec < minPrec) return mRow(mOp("(") + inner + mOp(")"));
  return inner;
}

function mmlOf(ast) {
  if (!ast) return mText("?");
  switch (ast.k) {
    case "num":
      return mNum(mathNumberText(ast.value));
    case "str":
      return mText('"' + ast.value + '"');
    case "bool":
      return mText(ast.value ? "true" : "false");
    case "ident":
      return mIdent(ast.name);
    case "text":
      return mText(ast.text);
    case "row":
      return mRow(ast.parts.map(mmlOf).join(""));
    case "bin": {
      const info = MATH_BIN_OPS[ast.op];
      const opMml = info ? info.mml : mEsc(ast.op);
      return mRow(
        astWrapMml(ast.a, ast.prec) +
          mOp(opMml) +
          astWrapMml(ast.b, ast.rightMin),
      );
    }
    case "un": {
      const info = MATH_UN_OPS[ast.op] || { mml: mEsc(ast.op) };
      return mRow(mOp(info.mml) + astWrapMml(ast.x, ast.childMin));
    }
    case "frac":
      return (
        "<mfrac>" + mRow(mmlOf(ast.num)) + mRow(mmlOf(ast.den)) + "</mfrac>"
      );
    case "sup":
      return (
        "<msup>" +
        mRow(astWrapMml(ast.base, MP_POW + 1)) +
        mRow(mmlOf(ast.exp)) +
        "</msup>"
      );
    case "sub":
      return (
        "<msub>" + astWrapMml(ast.base, MP_ATOM) + mmlOf(ast.sub) + "</msub>"
      );
    case "sqrt":
      return "<msqrt>" + mRow(mmlOf(ast.x)) + "</msqrt>";
    case "abs":
      return mRow(mOp("|") + mmlOf(ast.x) + mOp("|"));
    case "floor":
      return mRow(mOp("⌊") + mmlOf(ast.x) + mOp("⌋"));
    case "ceil":
      return mRow(mOp("⌈") + mmlOf(ast.x) + mOp("⌉"));
    case "call": {
      const args = ast.args.map(mmlOf).join(mOp(","));
      return mRow(
        mmlOf(ast.callee) + mOp("⁡") + mRow(mOp("(") + args + mOp(")")),
      );
    }
    case "table": {
      const rows = ast.rows
        .map(
          (r) =>
            "<mtr>" +
            r.map((c) => "<mtd>" + mmlOf(c) + "</mtd>").join("") +
            "</mtr>",
        )
        .join("");
      const cols = Math.max(
        1,
        ast.rows.reduce((m, r) => Math.max(m, r.length), 1),
      );
      const align = new Array(cols).fill("left").join(" ");
      return mRow(
        mOp("{") +
          '<mtable columnalign="' +
          align +
          '" columnspacing="1.4em">' +
          rows +
          "</mtable>",
      );
    }
    default:
      return mText(ast.text || "…");
  }
}

function mathToLatex(ast) {
  return ast ? latexOf(ast) : "";
}

function astWrapLatex(child, minPrec) {
  if (!child) return "?";
  const inner = latexOf(child);
  if (child.prec < minPrec) return "\\left(" + inner + "\\right)";
  return inner;
}

function latexIdent(name) {
  if (LATEX_IDENT_MAP[name]) return LATEX_IDENT_MAP[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  return "\\mathrm{" + lEsc(name) + "}";
}

function latexText(text) {
  return "\\mathrm{" + lEsc(text).replace(/ /g, "\\ ") + "}";
}

function latexOf(ast) {
  if (!ast) return "?";
  switch (ast.k) {
    case "num":
      return mathNumberText(ast.value);
    case "str":
      return latexText('"' + ast.value + '"');
    case "bool":
      return "\\mathrm{" + (ast.value ? "true" : "false") + "}";
    case "ident":
      return latexIdent(ast.name);
    case "text":
      return latexText(ast.text);
    case "row":
      return ast.parts.map(latexOf).join("");
    case "bin": {
      const info = MATH_BIN_OPS[ast.op];
      const opLatex = info ? info.latex : " " + lEsc(ast.op) + " ";
      return (
        astWrapLatex(ast.a, ast.prec) +
        opLatex +
        astWrapLatex(ast.b, ast.rightMin)
      );
    }
    case "un": {
      const info = MATH_UN_OPS[ast.op] || { latex: lEsc(ast.op) + " " };
      return info.latex + astWrapLatex(ast.x, ast.childMin);
    }
    case "frac":
      return "\\frac{" + latexOf(ast.num) + "}{" + latexOf(ast.den) + "}";
    case "sup":
      return (
        "{" +
        astWrapLatex(ast.base, MP_POW + 1) +
        "}^{" +
        latexOf(ast.exp) +
        "}"
      );
    case "sub":
      return (
        "{" + astWrapLatex(ast.base, MP_ATOM) + "}_{" + latexOf(ast.sub) + "}"
      );
    case "sqrt":
      return "\\sqrt{" + latexOf(ast.x) + "}";
    case "abs":
      return "\\left|" + latexOf(ast.x) + "\\right|";
    case "floor":
      return "\\left\\lfloor " + latexOf(ast.x) + " \\right\\rfloor";
    case "ceil":
      return "\\left\\lceil " + latexOf(ast.x) + " \\right\\rceil";
    case "call":
      return (
        latexOf(ast.callee) +
        "\\left(" +
        ast.args.map(latexOf).join(", ") +
        "\\right)"
      );
    case "table":
      return (
        "\\begin{cases}" +
        ast.rows.map((r) => r.map(latexOf).join(" & ")).join(" \\\\ ") +
        "\\end{cases}"
      );
    default:
      return "\\ldots";
  }
}

function mathToText(ast) {
  return ast ? textOf(ast) : "";
}

function astWrapText(child, minPrec) {
  if (!child) return "?";
  const inner = textOf(child);
  if (child.prec < minPrec) return "(" + inner + ")";
  return inner;
}

function textOf(ast) {
  if (!ast) return "?";
  switch (ast.k) {
    case "num":
      return mathNumberText(ast.value);
    case "str":
      return '"' + ast.value + '"';
    case "bool":
      return ast.value ? "true" : "false";
    case "ident":
      return ast.name;
    case "text":
      return ast.text;
    case "row":
      return ast.parts.map(textOf).join("");
    case "bin": {
      const info = MATH_BIN_OPS[ast.op];
      const word = info ? info.op : " " + ast.op + " ";
      return (
        astWrapText(ast.a, ast.prec) + word + astWrapText(ast.b, ast.rightMin)
      );
    }
    case "un": {
      const info = MATH_UN_OPS[ast.op] || { op: ast.op };
      return info.op + astWrapText(ast.x, ast.childMin);
    }
    case "frac":
      return (
        astWrapText(ast.num, MP_MUL) +
        " / " +
        astWrapText(ast.den, MP_MUL + 1)
      );
    case "sup":
      return (
        astWrapText(ast.base, MP_POW + 1) +
        "^" +
        astWrapText(ast.exp, MP_UNARY)
      );
    case "sub": {
      const subText =
        ast.sub && ast.sub.k === "num"
          ? mathNumberText(ast.sub.value)
          : textOf(ast.sub);
      return astWrapText(ast.base, MP_ATOM) + subText;
    }
    case "sqrt": {
      const inner = textOf(ast.x);
      const wrapped =
        ast.x && ast.x.prec < MP_MUL + 1 ? "(" + inner + ")" : inner;
      return "√" + wrapped;
    }
    case "abs":
      return "|" + textOf(ast.x) + "|";
    case "floor":
      return "⌊" + textOf(ast.x) + "⌋";
    case "ceil":
      return "⌈" + textOf(ast.x) + "⌉";
    case "call":
      return (
        textOf(ast.callee) +
        "(" +
        ast.args.map(textOf).join(", ") +
        ")"
      );
    case "table": {
      const single = ast.rows.every((r) => r.length <= 1);
      if (single)
        return ast.rows.map((r) => r.map(textOf).join("")).join("\n");
      return ast.rows.map((r) => r.map(textOf).join("  ")).join(" ; ");
    }
    default:
      return ast.text || "…";
  }
}

// ============================================================
// GRAPH → AST WALK
// ============================================================

function mAstCtx(graph) {
  return {
    graph,
    visiting: new Set(),
    cache: new Map(),
    touched: new Set(),
  };
}

// Local connection lookup so this module can run without codegen.js.
function mathFindConn(graph, nodeId, side, pinIdx) {
  for (const c of graph.connections) {
    if (side === "out" && c.fromNodeId === nodeId && c.fromPin === pinIdx)
      return c;
    if (side === "in" && c.toNodeId === nodeId && c.toPin === pinIdx) return c;
  }
  return null;
}

function mathLiteral(value, pinType) {
  if (value === null || value === undefined) {
    if (pinType === PIN_NUMBER) return mkNum(0);
    if (pinType === PIN_STRING) return mkStr("");
    if (pinType === PIN_BOOLEAN) return mkBool(false);
    return mkText("null");
  }
  if (typeof value === "number") return mkNum(value);
  if (typeof value === "boolean") return mkBool(value);
  if (typeof value === "string") return mkStr(value);
  return mkText(JSON.stringify(value));
}

function astForInput(ctx, node, pinName) {
  const def = node.def();
  const idx = def.in.findIndex(
    (p) => p.name === pinName && p.type !== PIN_EXEC,
  );
  if (idx === -1) return mkUnknown("?");
  return astForInputByIdx(ctx, node, idx);
}

function mathOperands(ctx, node) {
  return node.def().in.map((_, i) => astForInputByIdx(ctx, node, i));
}

function mathFold(ctx, node, op, prec) {
  return mathOperands(ctx, node).reduce((a, b) => mkBin(op, a, b, prec));
}

function astForInputByIdx(ctx, node, idx) {
  const def = node.def();
  const pin = def.in[idx];
  if (!pin) return mkUnknown("?");

  const conn = mathFindConn(ctx.graph, node.id, "in", idx);
  if (!conn) return mathLiteral(node.inputDefaults[pin.name], pin.type);

  const upstream = ctx.graph.nodes.find((n) => n.id === conn.fromNodeId);
  if (!upstream) return mathLiteral(pin.default, pin.type);
  return astForOutput(ctx, upstream, conn.fromPin);
}

// Fallback for pure nodes with no dedicated notation (strings, arrays,
// objects, …): render as name(dataInputs…) so nothing renders blank.
function astGenericFallback(ctx, node) {
  const def = node.def();
  const dataIns = def.in
    .map((p, idx) => ({ p, idx }))
    .filter((o) => o.p.type !== PIN_EXEC);
  const args = dataIns.map((o) => astForInputByIdx(ctx, node, o.idx));
  const label = (def.title || node.type).replace(/\s+/g, " ");
  if (args.length === 0) return mkText(label);
  return mkCall(mkText(label), args);
}

// The heart: node's output pin → AST. Mirrors codegen's exprForOutput.
function astForOutput(ctx, node, outPinIdx) {
  const key = node.id + "#" + outPinIdx;
  if (ctx.cache.has(key)) return ctx.cache.get(key);
  if (ctx.visiting.has(key)) return mkUnknown("…");
  ctx.visiting.add(key);

  let ast;
  try {
    ast = astForOutputInner(ctx, node, outPinIdx);
  } catch (e) {
    ast = mkUnknown("…");
  }
  ctx.visiting.delete(key);
  ctx.touched.add(node.id);

  if (ast && MATH_IMPURE_NODE_TYPES.has(node.type) && !ast.impure)
    ast = Object.assign({}, ast, { impure: true });

  ctx.cache.set(key, ast);
  return ast;
}

function astForOutputInner(ctx, node, outPinIdx) {
  const inp = (name) => astForInput(ctx, node, name);
  const def = node.def();

  // Reroute (and bypassed data nodes) pass their first data input through.
  if (node.type === "reroute" || (node.fields && node.fields.disabled)) {
    const idx = def.in.findIndex((p) => p.type !== PIN_EXEC);
    if (idx === -1) return mkUnknown("…");
    return astForInputByIdx(ctx, node, idx);
  }

  switch (node.type) {
    // ---- constants / sources ----
    case "number_literal":
      return mkNum(node.fields.value);
    case "string_literal":
      return mkStr(node.fields.value || "");
    case "bool_literal":
      return mkBool(node.fields.value);
    case "pi":
      return mkIdent("π");
    case "e_const":
      return mkIdent("e");
    case "time":
      return mkIdent("t");
    case "mouse_position": {
      const outName = def.out[outPinIdx] && def.out[outPinIdx].name;
      return mkIdent(outName === "y" ? "my" : "mx");
    }

    // ---- arithmetic ----
    case "add":
      return mathFold(ctx, node, "+", MP_ADD);
    case "subtract":
      return mkBin("−", inp("a"), inp("b"), MP_ADD, MP_ADD + 1);
    case "multiply":
      return mathFold(ctx, node, "⋅", MP_MUL);
    case "modulo":
      return mkBin("mod", inp("a"), inp("b"), MP_ADD, MP_ADD + 1);
    case "divide":
      return mkFrac(inp("a"), inp("b"));
    case "power":
      return mkSup(inp("a"), inp("b"));
    case "negate":
      return mkUn("−", inp("x"), MP_UNARY, MP_MUL);
    case "sqrt":
      return mkSqrt(inp("x"));
    case "abs":
      return mkAbs(inp("x"));
    case "exp":
      return mkSup(mkIdent("e"), inp("x"));
    case "ln":
      return mkNamedCall(mkIdent("ln"), [inp("x")]);
    case "log10":
      return mkCall(mkSub(mkIdent("log"), mkNum(10)), [inp("x")]);
    case "sin":
      return mkNamedCall(mkIdent("sin"), [inp("x")]);
    case "cos":
      return mkNamedCall(mkIdent("cos"), [inp("x")]);
    case "tan":
      return mkNamedCall(mkIdent("tan"), [inp("x")]);
    case "asin":
      return mkCall(
        mkSup(mkIdent("sin"), mkUn("−", mkNum(1), MP_UNARY, MP_MUL)),
        [inp("x")],
      );
    case "acos":
      return mkCall(
        mkSup(mkIdent("cos"), mkUn("−", mkNum(1), MP_UNARY, MP_MUL)),
        [inp("x")],
      );
    case "atan":
      return mkCall(
        mkSup(mkIdent("tan"), mkUn("−", mkNum(1), MP_UNARY, MP_MUL)),
        [inp("x")],
      );
    case "floor":
      return mkFloor(inp("x"));
    case "ceil":
      return mkCeil(inp("x"));
    case "round":
      return mkCall(mkText("round"), [inp("x")]);
    case "sign":
      return mkCall(mkText("sgn"), [inp("x")]);
    case "min":
      return mkCall(mkText("min"), mathOperands(ctx, node));
    case "max":
      return mkCall(mkText("max"), mathOperands(ctx, node));
    case "atan2":
      return mkCall(mkText("atan2"), [inp("y"), inp("x")]);
    case "deg2rad":
      // x · π / 180
      return mkBin("⋅", inp("x"), mkFrac(mkIdent("π"), mkNum(180)), MP_MUL);
    case "rad2deg":
      // x · 180 / π
      return mkBin("⋅", inp("x"), mkFrac(mkNum(180), mkIdent("π")), MP_MUL);
    case "clamp":
      return mkCall(mkText("clamp"), [inp("value"), inp("min"), inp("max")]);
    case "lerp": {
      // a + (b − a)·t
      const a = inp("a");
      const b = inp("b");
      const diff = mkBin("−", b, a, MP_ADD, MP_ADD + 1);
      const scaled = mkBin("⋅", diff, inp("t"), MP_MUL);
      return mkBin("+", a, scaled, MP_ADD);
    }
    case "map_range":
      return mkCall(mkText("map"), [
        inp("value"),
        inp("inMin"),
        inp("inMax"),
        inp("outMin"),
        inp("outMax"),
      ]);
    case "random":
      return mkCall(mkText("rand"), [inp("min"), inp("max")]);
    case "random_int":
      return mkCall(mkText("randInt"), [inp("min"), inp("max")]);

    // ---- comparisons / logic ----
    case "equals":
      return mkBin("=", inp("a"), inp("b"), MP_CMP);
    case "not_equals":
      return mkBin("≠", inp("a"), inp("b"), MP_CMP);
    case "greater":
      return mkBin(">", inp("a"), inp("b"), MP_CMP);
    case "less":
      return mkBin("<", inp("a"), inp("b"), MP_CMP);
    case "greater_eq":
      return mkBin("≥", inp("a"), inp("b"), MP_CMP);
    case "less_eq":
      return mkBin("≤", inp("a"), inp("b"), MP_CMP);
    case "and":
      return mathFold(ctx, node, "∧", MP_AND);
    case "or":
      return mathFold(ctx, node, "∨", MP_OR);
    case "xor":
      return mathFold(ctx, node, "⊕", MP_OR);
    case "not":
      return mkUn("¬", inp("x"), MP_NOT, MP_NOT);
    case "select": {
      // Piecewise cases:
      //   { ifTrue    if condition
      //   { ifFalse   otherwise
      const t = inp("ifTrue");
      const f = inp("ifFalse");
      const c = inp("condition");
      return mkTable([
        [t, mkRow([mkText("if "), c])],
        [f, mkText("otherwise")],
      ]);
    }

    // ---- variables / loop indices / params ----
    case "get_variable": {
      const v =
        typeof getVariableById === "function"
          ? getVariableById(node.varId)
          : null;
      return mkIdent(v ? v.name : "?");
    }
    case "get_variable_validated": {
      const v =
        typeof getVariableById === "function"
          ? getVariableById(node.varId)
          : null;
      const name = v ? v.name : "?";
      const outName = def.out[outPinIdx] && def.out[outPinIdx].name;
      if (outName === "is valid")
        return mkCall(mkText("valid"), [mkIdent(name)]);
      return mkIdent(name);
    }
    case "forloop":
      return mkIdent("i");
    case "flip_flop":
      return mkIdent("isA");
    case "foreach": {
      const itemIdx = def.out.findIndex((p) => p.name === "item");
      return mkIdent(outPinIdx === itemIdx ? "item" : "i");
    }
    case "function_input": {
      const fn =
        typeof getFunctionById === "function"
          ? getFunctionById(node.funcId)
          : null;
      const pin = fn && fn.inputPins ? fn.inputPins[outPinIdx] : null;
      return mkIdent(pin ? pin.name : "x");
    }
    case "function_call": {
      const fn =
        typeof getFunctionById === "function"
          ? getFunctionById(node.funcId)
          : null;
      if (!fn) return mkText("?");
      const args = fn.inputPins
        .filter((p) => p.type !== PIN_EXEC)
        .map((p) => {
          const idx = fn.inputPins.findIndex((q) => q.name === p.name);
          return astForInputByIdx(ctx, node, idx);
        });
      return mkCall(mkText(fn.name), args);
    }

    // ---- everything else (strings/arrays/objects/convert) ----
    default:
      return astGenericFallback(ctx, node);
  }
}

// ============================================================
// PUBLIC ENTRY
// ============================================================

function mathCurrentGraph(graph) {
  if (graph && graph.nodes) return graph;
  return typeof currentGraph !== "undefined" ? currentGraph : null;
}

// Complete <math> element for one node (the inspector's equation view).
function mathNotationForNode(node, graph) {
  const ast = mathASTForNode(node, graph);
  if (!ast) return null;
  return wrapMathElement(mathToMathML(ast));
}

// AST for one node's most meaningful expression.
function mathASTForNode(node, graph) {
  graph = mathCurrentGraph(graph);
  if (!node || !graph) return null;
  const def = node.def();

  // 1) Node produces data → render that output's expression.
  const dataOutIdx = def.out.findIndex((p) => p.type !== PIN_EXEC);
  if (dataOutIdx !== -1) {
    return astForOutput(mAstCtx(graph), node, dataOutIdx);
  }

  // 2) Pure exec node — render the expression feeding its most
  //    meaningful data input (what it prints / returns / sets / tests).
  const preferred = ["value", "condition", "open", "first", "array", "object"];
  const dataIns = def.in
    .map((p, idx) => ({ p, idx }))
    .filter((o) => o.p.type !== PIN_EXEC);
  if (dataIns.length === 0) return null;

  const pick = dataIns.find((o) => preferred.includes(o.p.name)) || dataIns[0];
  return astForInputByIdx(mAstCtx(graph), node, pick.idx);
}

function mathIsMetaNode(node) {
  return !node || node.type === "comment" || node.type === "reroute";
}

// Accepts an array/Set of GNode instances, ids, or a graph object.
function mathResolveNodes(arg, graph) {
  if (!arg) return [];
  let items;
  if (Array.isArray(arg)) items = arg;
  else if (
    typeof arg.forEach === "function" &&
    typeof arg.has === "function" &&
    typeof arg.add === "function"
  )
    items = Array.from(arg);
  else if (typeof arg === "object" && Array.isArray(arg.nodes))
    items = arg.nodes;
  else items = [arg];

  const out = [];
  const seen = new Set();
  for (const item of items) {
    let n = null;
    if (item && typeof item === "object" && typeof item.def === "function")
      n = item;
    else if (typeof item === "number")
      n = graph.nodes.find((x) => x.id === item) || null;
    else if (item && typeof item === "object" && typeof item.id === "number")
      n = graph.nodes.find((x) => x.id === item.id) || null;
    if (n && !seen.has(n.id)) {
      seen.add(n.id);
      out.push(n);
    }
  }
  return out;
}

function mathNodeLabel(node) {
  try {
    const t = node.displayTitle ? node.displayTitle() : node.type;
    return String(t || node.type);
  } catch (e) {
    return String(node.type || "");
  }
}

// AST for a selection: roots are data outputs inside the selection that
// are not consumed by another node inside the selection. Shared
// sub-expressions already emitted for an earlier root are not repeated.
// An empty selection means "the whole current graph".
function mathASTForSelection(nodesArg, graph) {
  graph = mathCurrentGraph(graph);
  if (!graph || !Array.isArray(graph.nodes)) return null;

  const list = mathResolveNodes(nodesArg, graph);
  const hadSelection = list.length > 0;
  const ids = new Set();
  for (const n of list) if (!mathIsMetaNode(n)) ids.add(n.id);

  if (!ids.size) {
    if (hadSelection) return null;
    for (const n of graph.nodes) if (!mathIsMetaNode(n)) ids.add(n.id);
  }
  if (!ids.size) return null;

  const ctx = mAstCtx(graph);
  const consumed = new Set();
  const roots = [];

  for (const node of graph.nodes) {
    if (!ids.has(node.id) || consumed.has(node.id)) continue;
    const def = node.def();
    for (let oi = 0; oi < def.out.length; oi++) {
      if (def.out[oi].type === PIN_EXEC) continue;
      if (consumed.has(node.id)) break;
      const fedInside = graph.connections.some(
        (c) =>
          c.fromNodeId === node.id && c.fromPin === oi && ids.has(c.toNodeId),
      );
      if (fedInside) continue;

      ctx.touched = new Set();
      const ast = astForOutput(ctx, node, oi);
      for (const id of ctx.touched) consumed.add(id);
      roots.push({ ast, node, outIdx: oi });
      break;
    }
  }

  if (!roots.length) return null;
  if (roots.length === 1) return roots[0].ast;

  return mkTable(roots.map((r) => [r.ast, mkText(mathNodeLabel(r.node))]));
}

// Full equation string for a selection/graph in the requested format.
// fmt: "mathml" (complete <math> element) | "latex" | "text".
function mathEquationForSelection(nodes, graph, fmt) {
  const ast = mathASTForSelection(nodes, graph);
  if (!ast) return null;
  const format = String(fmt || "mathml").toLowerCase();
  if (format === "latex" || format === "tex") return mathToLatex(ast);
  if (format === "text" || format === "txt" || format === "plain")
    return mathToText(ast);
  return wrapMathElement(mathToMathML(ast));
}

function wrapMathElement(bodyMml) {
  return (
    '<math xmlns="' +
    MATHML_NS +
    '" display="block">' +
    bodyMml +
    "</math>"
  );
}
