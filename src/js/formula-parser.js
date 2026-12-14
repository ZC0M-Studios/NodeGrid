// @anchor(arch) #7 9b2e07ba-07e7-4605-a9e2-616afed29201 | Formula to node graph | Parses formulas into an AST and inserts equivalent nodes.
// ============================================================
// FORMULA PARSER — text math → expression AST → node subgraph.
//
// Two entry points:
//   parseFormula(text)  -> { ast, error: { message, index } | null }
//   astToGraph(ast, opts) -> { nodes: [GNode], connections: [GConnection] }
//
// The parser is a hand-written recursive-descent / precedence-climbing
// parser. It reports errors with a character index into the *original*
// text (Unicode operators are tokenized directly so indexes stay exact).
//
// AST shape (parser-local — distinct from mathnotation's rendering AST):
//   { kind:"num",   value, index }
//   { kind:"bool",  value, index }
//   { kind:"const", name:"pi"|"e", index }
//   { kind:"ident", name, index }
//   { kind:"un",    op:"neg"|"not", x, index }
//   { kind:"bin",   op, a, b, index }        op: + - * / % ^ |
//                                            eq ne lt le gt ge |
//                                            and or xor
//   { kind:"cond",  cond, ifTrue, ifFalse, index }
//   { kind:"call",  name, args[], index }
//
// astToGraph lays the resulting nodes out by expression depth:
// x = centerX + depth*220, y = centerY + slot*120 (slots centred on
// the vertical axis). Depth grows from the leaves toward the root so
// data flows left → right like any other graph.
// ============================================================

const FORMULA_TWO_CHAR_OPS = ["**", "==", "!=", "<=", ">=", "&&", "||"];

// Unicode operators → ASCII token values (√ is handled separately).
const FORMULA_UNICODE_OPS = {
  "≤": "<=",
  "≥": ">=",
  "≠": "!=",
  "∧": "&&",
  "∨": "||",
  "¬": "!",
};

const FORMULA_KEYWORDS = new Set(["and", "or", "xor", "not", "mod"]);

// name → { type: NODE_DEFS key, arity }
const FORMULA_FUNCTIONS = {
  sin: { type: "sin", arity: 1 },
  cos: { type: "cos", arity: 1 },
  tan: { type: "tan", arity: 1 },
  asin: { type: "asin", arity: 1 },
  acos: { type: "acos", arity: 1 },
  atan: { type: "atan", arity: 1 },
  ln: { type: "ln", arity: 1 },
  log10: { type: "log10", arity: 1 },
  log: { type: "log10", arity: 1 },
  exp: { type: "exp", arity: 1 },
  sqrt: { type: "sqrt", arity: 1 },
  abs: { type: "abs", arity: 1 },
  floor: { type: "floor", arity: 1 },
  ceil: { type: "ceil", arity: 1 },
  round: { type: "round", arity: 1 },
  sign: { type: "sign", arity: 1 },
  min: { type: "min", arity: 2 },
  max: { type: "max", arity: 2 },
  atan2: { type: "atan2", arity: 2 },
  clamp: { type: "clamp", arity: 3 },
  lerp: { type: "lerp", arity: 3 },
};

// AST binary op → NODE_DEFS key.
const FORMULA_BIN_NODE = {
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
  "%": "modulo",
  "^": "power",
  eq: "equals",
  ne: "not_equals",
  lt: "less",
  le: "less_eq",
  gt: "greater",
  ge: "greater_eq",
  and: "and",
  or: "or",
  xor: "xor",
};

// ---- errors ----

function FormulaParseError(message, index) {
  this.name = "FormulaParseError";
  this.message = message;
  this.index = Math.max(0, index | 0);
}
FormulaParseError.prototype = Object.create(Error.prototype);
FormulaParseError.prototype.constructor = FormulaParseError;

function formulaGraphError(message, index) {
  const e = new Error(message);
  e.index = Number.isInteger(index) && index >= 0 ? index : 0;
  return e;
}

// ---- tokenizer ----

function formulaNormalize(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/\u00A0/g, " ")
    .replace(/[\u2212\u2013\u2014]/g, "-") // − – —
    .replace(/[\u00D7\u22C5\u00B7\u2219]/g, "*") // × ⋅ · ∙
    .replace(/\u00F7/g, "/"); // ÷
}

function formulaTokenize(src) {
  const tokens = [];
  const isDigit = (c) => c >= "0" && c <= "9";
  const isIdentStart = (c) => /[A-Za-z_]/.test(c);
  const isIdentPart = (c) => /[A-Za-z0-9_]/.test(c);
  let i = 0;

  while (i < src.length) {
    const ch = src.charAt(i);

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // numbers: .5, 12, 12., 1e-3
    if (isDigit(ch) || (ch === "." && isDigit(src.charAt(i + 1)))) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(
        src.slice(i),
      );
      if (!m) throw new FormulaParseError("Invalid number.", i);
      const value = parseFloat(m[0]);
      if (!Number.isFinite(value))
        throw new FormulaParseError("Invalid number '" + m[0] + "'.", i);
      tokens.push({ type: "num", value, text: m[0], index: i });
      i += m[0].length;
      continue;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < src.length && isIdentPart(src.charAt(j))) j++;
      tokens.push({ type: "ident", value: src.slice(i, j), index: i });
      i = j;
      continue;
    }

    if (ch === "π") {
      tokens.push({ type: "ident", value: "pi", index: i });
      i++;
      continue;
    }
    if (ch === "√") {
      tokens.push({ type: "sqrt", value: "√", index: i });
      i++;
      continue;
    }

    if (ch === "(") {
      tokens.push({ type: "lparen", index: i });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", index: i });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", index: i });
      i++;
      continue;
    }
    if (ch === "?") {
      tokens.push({ type: "question", index: i });
      i++;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "colon", index: i });
      i++;
      continue;
    }

    const two = src.substr(i, 2);
    if (FORMULA_TWO_CHAR_OPS.indexOf(two) !== -1) {
      tokens.push({ type: "op", value: two, index: i });
      i += 2;
      continue;
    }

    if ("+-*/%^=<>!".indexOf(ch) !== -1) {
      tokens.push({ type: "op", value: ch, index: i });
      i++;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(FORMULA_UNICODE_OPS, ch)) {
      tokens.push({ type: "op", value: FORMULA_UNICODE_OPS[ch], index: i });
      i++;
      continue;
    }

    throw new FormulaParseError('Unexpected character "' + ch + '".', i);
  }

  tokens.push({ type: "eof", value: "", index: src.length });
  return tokens;
}

// ---- token helpers ----

function fpPeek(p) {
  return p.tokens[p.pos] || { type: "eof", value: "", index: p.src.length };
}

function fpNext(p) {
  const t = fpPeek(p);
  if (t.type !== "eof") p.pos++;
  return t;
}

function fpIsKeyword(t, name) {
  return t.type === "ident" && t.value.toLowerCase() === name;
}

function fpCmpOp(value) {
  switch (value) {
    case "=":
    case "==":
      return "eq";
    case "!=":
      return "ne";
    case "<":
      return "lt";
    case "<=":
      return "le";
    case ">":
      return "gt";
    case ">=":
      return "ge";
  }
  return null;
}

function fpDescribe(t) {
  switch (t.type) {
    case "eof":
      return "end of formula";
    case "num":
      return "number " + (t.text || t.value);
    case "ident":
      return "'" + t.value + "'";
    case "op":
      return "'" + t.value + "'";
    case "lparen":
      return "'('";
    case "rparen":
      return "')'";
    case "comma":
      return "','";
    case "question":
      return "'?'";
    case "colon":
      return "':'";
    case "sqrt":
      return "'√'";
  }
  return "token";
}

// ---- grammar ----

function fpParseExpression(p) {
  return fpParseTernary(p);
}

function fpParseTernary(p) {
  const cond = fpParseOr(p);
  const t = fpPeek(p);
  if (t.type !== "question") return cond;

  fpNext(p);
  const ifTrue = fpParseExpression(p);
  const colon = fpPeek(p);
  if (colon.type !== "colon")
    throw new FormulaParseError("Expected ':' in a ?: expression.", colon.index);
  fpNext(p);
  const ifFalse = fpParseExpression(p);
  return { kind: "cond", cond, ifTrue, ifFalse, index: t.index };
}

function fpParseOr(p) {
  let left = fpParseXor(p);
  for (;;) {
    const t = fpPeek(p);
    if (fpIsKeyword(t, "or") || (t.type === "op" && t.value === "||")) {
      fpNext(p);
      left = { kind: "bin", op: "or", a: left, b: fpParseXor(p), index: t.index };
      continue;
    }
    break;
  }
  return left;
}

function fpParseXor(p) {
  let left = fpParseAnd(p);
  for (;;) {
    const t = fpPeek(p);
    if (fpIsKeyword(t, "xor")) {
      fpNext(p);
      left = { kind: "bin", op: "xor", a: left, b: fpParseAnd(p), index: t.index };
      continue;
    }
    break;
  }
  return left;
}

function fpParseAnd(p) {
  let left = fpParseComparison(p);
  for (;;) {
    const t = fpPeek(p);
    if (fpIsKeyword(t, "and") || (t.type === "op" && t.value === "&&")) {
      fpNext(p);
      left = {
        kind: "bin",
        op: "and",
        a: left,
        b: fpParseComparison(p),
        index: t.index,
      };
      continue;
    }
    break;
  }
  return left;
}

function fpParseComparison(p) {
  let left = fpParseAdditive(p);
  for (;;) {
    const t = fpPeek(p);
    const op = t.type === "op" ? fpCmpOp(t.value) : null;
    if (!op) break;
    fpNext(p);
    left = {
      kind: "bin",
      op,
      a: left,
      b: fpParseAdditive(p),
      index: t.index,
    };
  }
  return left;
}

function fpParseAdditive(p) {
  let left = fpParseMultiplicative(p);
  for (;;) {
    const t = fpPeek(p);
    if (t.type !== "op" || (t.value !== "+" && t.value !== "-")) break;
    fpNext(p);
    left = {
      kind: "bin",
      op: t.value,
      a: left,
      b: fpParseMultiplicative(p),
      index: t.index,
    };
  }
  return left;
}

// A token that may begin the right side of an implicit multiplication.
function fpStartsFactor(t) {
  if (!t) return false;
  if (t.type === "lparen" || t.type === "sqrt") return true;
  if (t.type === "ident")
    return !FORMULA_KEYWORDS.has(t.value.toLowerCase());
  return false;
}

function fpParseMultiplicative(p) {
  let left = fpParseUnary(p);
  for (;;) {
    const t = fpPeek(p);
    let op = null;
    if (t.type === "op" && (t.value === "*" || t.value === "/" || t.value === "%"))
      op = t.value;
    else if (fpIsKeyword(t, "mod")) op = "%";

    if (op) {
      fpNext(p);
      left = {
        kind: "bin",
        op,
        a: left,
        b: fpParseUnary(p),
        index: t.index,
      };
      continue;
    }

    // Implicit multiplication: 2x, 3(x+1), (x+1)(x-1), 2√x
    if (fpStartsFactor(t)) {
      left = {
        kind: "bin",
        op: "*",
        a: left,
        b: fpParseUnary(p),
        implicit: true,
        index: t.index,
      };
      continue;
    }
    break;
  }
  return left;
}

function fpParseUnary(p) {
  const t = fpPeek(p);
  if (t.type === "op" && (t.value === "-" || t.value === "+" || t.value === "!")) {
    fpNext(p);
    const x = fpParseUnary(p);
    if (t.value === "+") return x;
    return {
      kind: "un",
      op: t.value === "-" ? "neg" : "not",
      x,
      index: t.index,
    };
  }
  if (fpIsKeyword(t, "not")) {
    fpNext(p);
    return { kind: "un", op: "not", x: fpParseUnary(p), index: t.index };
  }
  return fpParsePower(p);
}

function fpParsePower(p) {
  const base = fpParsePrimary(p);
  const t = fpPeek(p);
  if (t.type === "op" && (t.value === "^" || t.value === "**")) {
    fpNext(p);
    // Right-associative, and unary exponents are allowed: 2^-3.
    const exp = fpParseUnary(p);
    return { kind: "bin", op: "^", a: base, b: exp, index: t.index };
  }
  return base;
}

function fpParseArgs(p) {
  const open = fpPeek(p);
  if (open.type !== "lparen") return [];
  fpNext(p);
  const args = [];
  if (fpPeek(p).type === "rparen") {
    fpNext(p);
    return args;
  }
  for (;;) {
    args.push(fpParseExpression(p));
    const t = fpPeek(p);
    if (t.type === "comma") {
      fpNext(p);
      continue;
    }
    if (t.type === "rparen") {
      fpNext(p);
      break;
    }
    throw new FormulaParseError(
      "Expected ',' or ')' in an argument list.",
      t.index,
    );
  }
  return args;
}

function fpParsePrimary(p) {
  const t = fpPeek(p);

  if (t.type === "num") {
    fpNext(p);
    return { kind: "num", value: t.value, index: t.index };
  }

  if (t.type === "sqrt") {
    fpNext(p);
    const x = fpParsePower(p);
    return { kind: "call", name: "sqrt", args: [x], index: t.index };
  }

  if (t.type === "lparen") {
    fpNext(p);
    const inner = fpParseExpression(p);
    const close = fpPeek(p);
    if (close.type !== "rparen")
      throw new FormulaParseError("Missing closing parenthesis.", close.index);
    fpNext(p);
    return inner;
  }

  if (t.type === "ident") {
    const name = t.value;
    const lower = name.toLowerCase();
    if (FORMULA_KEYWORDS.has(lower))
      throw new FormulaParseError("Unexpected keyword '" + name + "'.", t.index);
    fpNext(p);

    if (lower === "pi" || name === "π")
      return { kind: "const", name: "pi", index: t.index };
    if (lower === "e") return { kind: "const", name: "e", index: t.index };
    if (lower === "true" || lower === "false")
      return { kind: "bool", value: lower === "true", index: t.index };

    const fn = FORMULA_FUNCTIONS[lower];
    if (fn && fpPeek(p).type === "lparen") {
      const args = fpParseArgs(p);
      if (args.length !== fn.arity) {
        throw new FormulaParseError(
          "'" +
            name +
            "' expects " +
            fn.arity +
            " argument" +
            (fn.arity === 1 ? "" : "s") +
            ", got " +
            args.length +
            ".",
          t.index,
        );
      }
      return { kind: "call", name: lower, args, index: t.index };
    }

    return { kind: "ident", name, index: t.index };
  }

  if (t.type === "eof")
    throw new FormulaParseError("Formula ended unexpectedly.", t.index);
  throw new FormulaParseError("Unexpected " + fpDescribe(t) + ".", t.index);
}

// ---- public: parse ----

function parseFormula(text) {
  let src;
  try {
    src = formulaNormalize(text);
  } catch (e) {
    return {
      ast: null,
      error: { message: "Could not read the formula.", index: 0 },
    };
  }

  if (!src.trim()) {
    return {
      ast: null,
      error: { message: "Formula is empty.", index: 0 },
    };
  }

  let tokens;
  try {
    tokens = formulaTokenize(src);
  } catch (e) {
    if (e instanceof FormulaParseError)
      return { ast: null, error: { message: e.message, index: e.index } };
    return {
      ast: null,
      error: { message: e && e.message ? e.message : String(e), index: 0 },
    };
  }

  const p = { tokens, pos: 0, src };
  try {
    const ast = fpParseExpression(p);
    const t = fpPeek(p);
    if (t.type !== "eof")
      throw new FormulaParseError("Unexpected " + fpDescribe(t) + ".", t.index);
    return { ast, error: null };
  } catch (e) {
    if (e instanceof FormulaParseError)
      return { ast: null, error: { message: e.message, index: e.index } };
    return {
      ast: null,
      error: { message: e && e.message ? e.message : String(e), index: 0 },
    };
  }
}

// ============================================================
// AST → GRAPH
// ============================================================

function astToGraph(ast, opts) {
  opts = opts || {};
  if (!ast) throw formulaGraphError("Nothing to convert.", 0);

  const dx = Number.isFinite(opts.dx) ? Number(opts.dx) : 220;
  const dy = Number.isFinite(opts.dy) ? Number(opts.dy) : 120;
  const cx = Number.isFinite(opts.centerX)
    ? Number(opts.centerX)
    : Number.isFinite(opts.x)
      ? Number(opts.x)
      : 0;
  const cy = Number.isFinite(opts.centerY)
    ? Number(opts.centerY)
    : Number.isFinite(opts.y)
      ? Number(opts.y)
      : 0;

  const nodes = [];
  const connections = [];
  const depths = new Map();
  const varNodes = new Map(); // identifier name → shared get_variable node

  function newNode(type, nodeOpts) {
    const n = new GNode(type, 0, 0, nodeOpts || {});
    nodes.push(n);
    return n;
  }

  function dataInputs(node) {
    return node
      .def()
      .in.map((pin, idx) => ({ pin, idx }))
      .filter((o) => o.pin.type !== PIN_EXEC);
  }

  function inputIdxByName(node, name) {
    const def = node.def();
    const idx = def.in.findIndex(
      (p) => p.name === name && p.type !== PIN_EXEC,
    );
    if (idx === -1)
      throw formulaGraphError(
        "Node " + node.type + " has no data input named '" + name + "'.",
        0,
      );
    return idx;
  }

  function connect(fromNode, fromPin, toNode, toPin) {
    connections.push(new GConnection(fromNode.id, fromPin, toNode.id, toPin));
  }

  function finish(node, depth) {
    const d = Math.max(0, depth);
    depths.set(node.id, d);
    return { node, pin: 0, depth: d };
  }

  function emitIdentifier(n) {
    const name = n.name;
    // Callers may supply the source of every name themselves.
    if (opts.identifier) {
      const hit = opts.identifier(name, newNode);
      return { node: hit.node, pin: hit.pin, depth: 0 };
    }
    const shared = varNodes.get(name);
    if (shared) return { node: shared, pin: 0, depth: 0 };

    let v = null;
    if (typeof variables !== "undefined" && Array.isArray(variables))
      v = variables.find((x) => x && x.name === name) || null;

    if (!v) {
      if (typeof createVariableOfType !== "function")
        throw formulaGraphError(
          "Cannot create variable '" + name + "'.",
          n.index,
        );
      v = createVariableOfType(PIN_NUMBER, name);
    }

    const node = newNode("get_variable", { varId: v.id });
    node.varId = v.id;
    varNodes.set(name, node);
    depths.set(node.id, 0);
    return { node, pin: 0, depth: 0 };
  }

  function emitCall(n) {
    const def = FORMULA_FUNCTIONS[n.name];
    if (!def)
      throw formulaGraphError("Unknown function '" + n.name + "'.", n.index);
    if (n.args.length !== def.arity)
      throw formulaGraphError(
        "'" +
          n.name +
          "' expects " +
          def.arity +
          " argument" +
          (def.arity === 1 ? "" : "s") +
          ", got " +
          n.args.length +
          ".",
        n.index,
      );

    const argResults = n.args.map(emit);
    const node = newNode(def.type);
    const ins = dataInputs(node);
    if (ins.length !== argResults.length)
      throw formulaGraphError(
        "Internal mapping error for '" + n.name + "'.",
        n.index,
      );
    for (let i = 0; i < argResults.length; i++)
      connect(argResults[i].node, argResults[i].pin, node, ins[i].idx);

    const depth = argResults.reduce((m, r) => Math.max(m, r.depth), 0) + 1;
    return finish(node, depth);
  }

  function emit(n) {
    if (!n || typeof n !== "object")
      throw formulaGraphError("Invalid expression node.", 0);

    switch (n.kind) {
      case "num": {
        const node = newNode("number_literal");
        node.fields.value = n.value;
        return finish(node, 0);
      }
      case "bool": {
        const node = newNode("bool_literal");
        node.fields.value = !!n.value;
        return finish(node, 0);
      }
      case "const": {
        const node = newNode(n.name === "e" ? "e_const" : "pi");
        return finish(node, 0);
      }
      case "ident":
        return emitIdentifier(n);

      case "un": {
        const child = emit(n.x);
        const node = newNode(n.op === "not" ? "not" : "negate");
        const ins = dataInputs(node);
        if (!ins.length)
          throw formulaGraphError(
            "Internal mapping error for unary '" + n.op + "'.",
            n.index,
          );
        connect(child.node, child.pin, node, ins[0].idx);
        return finish(node, child.depth + 1);
      }

      case "bin": {
        const type = FORMULA_BIN_NODE[n.op];
        if (!type)
          throw formulaGraphError(
            "Unsupported operator '" + n.op + "'.",
            n.index,
          );
        const a = emit(n.a);
        const b = emit(n.b);
        const node = newNode(type);
        const ins = dataInputs(node);
        if (ins.length < 2)
          throw formulaGraphError(
            "Internal mapping error for operator '" + n.op + "'.",
            n.index,
          );
        connect(a.node, a.pin, node, ins[0].idx);
        connect(b.node, b.pin, node, ins[1].idx);
        return finish(node, Math.max(a.depth, b.depth) + 1);
      }

      case "cond": {
        const c = emit(n.cond);
        const t = emit(n.ifTrue);
        const f = emit(n.ifFalse);
        const node = newNode("select");
        connect(c.node, c.pin, node, inputIdxByName(node, "condition"));
        connect(t.node, t.pin, node, inputIdxByName(node, "ifTrue"));
        connect(f.node, f.pin, node, inputIdxByName(node, "ifFalse"));
        return finish(node, Math.max(c.depth, t.depth, f.depth) + 1);
      }

      case "call":
        return emitCall(n);

      default:
        throw formulaGraphError(
          "Unsupported expression (kind: " + n.kind + ").",
          n.index,
        );
    }
  }

  const root = emit(ast);

  // Lay out by depth; centre each depth column on the vertical axis.
  const byDepth = new Map();
  for (const node of nodes) {
    const d = depths.get(node.id) || 0;
    if (!byDepth.has(d)) byDepth.set(d, []);
    byDepth.get(d).push(node);
  }
  for (const entry of byDepth) {
    const d = entry[0];
    const arr = entry[1];
    const count = arr.length;
    for (let i = 0; i < count; i++) {
      const node = arr[i];
      node.x = cx + d * dx;
      node.y = cy + (i - (count - 1) / 2) * dy;
      node.layout();
    }
  }

  return {
    nodes,
    connections,
    rootNodeId: root.node.id,
    rootPin: root.pin,
  };
}
