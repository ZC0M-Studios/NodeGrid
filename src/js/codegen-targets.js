// @anchor(arch) #3 d795188b-635c-41d8-b3a5-ffd02d446854 | Non-JS code generation | Python, C++ and pseudocode emitters dispatched by generateCode(language).
// ============================================================
// CODEGEN TARGETS — Python / C++ / pseudocode emitters.
//
// `generateCode(language)` in codegen.js dispatches to T.generate().
// This file does NOT touch the JavaScript emitter; it walks the same graph
// with a shared walker and language-specific syntax profiles.
// ============================================================

const CODEGEN_TARGETS = {};

function codegenTargetList() {
  return Object.keys(CODEGEN_TARGETS).map((id) => ({
    id,
    label: (CODEGEN_TARGETS[id] && CODEGEN_TARGETS[id].label) || id,
  }));
}

// ---- shared helpers ----
function cgIndentStr(ctx, extra) {
  return "  ".repeat(ctx.indent + (extra || 0));
}

function cgPush(ctx, line) {
  if (line === null || line === undefined) return;
  ctx.out.lines.push(cgIndentStr(ctx) + line);
}

function cgWarn(ctx, msg) {
  if (!ctx.out.warnings.includes(msg)) ctx.out.warnings.push(msg);
}

function cgSafeName(name) {
  return String(name || "x").replace(/[^A-Za-z0-9_]/g, "_");
}

// Is this For Loop's break input wired?
function cgHasBreak(graph, node) {
  const idx = node.def().in.findIndex((p) => p.name === "break");
  return !!findConnInGraph(graph, node.id, "in", idx);
}

// Variables a graph's flow nodes keep between activations (all generators).
function flowStateVars(graph) {
  const vars = [];
  const add = (name, kind) => vars.push({ name, kind });
  for (const n of graph.nodes) {
    if (n.type === "do_once") add("_once_" + n.id, "bool");
    else if (n.type === "forloop" && cgHasBreak(graph, n))
      add("_brk_" + n.id, "bool");
    else if (n.type === "flip_flop") add("_flip_" + n.id, "bool");
    else if (n.type === "do_n") add("_count_" + n.id, "number");
    else if (n.type === "gate_flow") {
      add("_gateSet_" + n.id, "bool");
      add("_gateOpen_" + n.id, "bool");
    } else if (n.type === "multi_gate") {
      add("_used_" + n.id, "list");
      add("_pick_" + n.id, "number");
    }
  }
  return vars;
}

function cgInputIndex(node, name) {
  const def = node.def();
  return def.in.findIndex((p) => p.name === name && p.type !== PIN_EXEC);
}

function cgIn(ctx, node, name) {
  const idx = cgInputIndex(node, name);
  if (idx === -1) return ctx.profile.lit(0, PIN_NUMBER);
  return cgInByIdx(ctx, node, idx);
}

function cgInByIdx(ctx, node, idx) {
  const def = node.def();
  const pin = def.in[idx];
  if (!pin) return ctx.profile.nil();
  const conn = findConnInGraph(ctx.graph, node.id, "in", idx);
  if (!conn) {
    const value =
      node.inputDefaults[pin.name] !== undefined
        ? node.inputDefaults[pin.name]
        : typeof defaultForPin === "function"
          ? defaultForPin(pin)
          : typeof defaultForPinType === "function"
            ? defaultForPinType(pin.type)
            : 0;
    return ctx.profile.lit(
      value instanceof Set ? Array.from(value) : value,
      pin.type,
    );
  }
  const upstream = ctx.nodesById.get(conn.fromNodeId);
  if (!upstream) return ctx.profile.lit(pin.default, pin.type);
  const sourcePin = upstream.def().out[conn.fromPin];
  return cgCoerce(ctx, cgOut(ctx, upstream, conn.fromPin), sourcePin, pin);
}

// Mirror the runtime's implicit conversions in non-JS targets.
function cgCoerce(ctx, expr, fromPin, toPin) {
  if (!fromPin || !toPin || typeof pinConnectionInfo !== "function") return expr;
  const info = pinConnectionInfo(fromPin, toPin);
  if (!info.ok || !info.conversion) return expr;
  const P = ctx.profile;
  if (info.kind === "array-set") {
    cgWarn(ctx, "Container conversion (array/set) is emitted as-is.");
    return expr;
  }
  switch (info.to.element) {
    case PIN_NUMBER:
      return P.toNum(expr);
    case PIN_STRING:
      return P.toStr(expr);
    case PIN_BOOLEAN:
      return P.toBool(expr);
    default:
      return expr;
  }
}

function cgOut(ctx, node, outIdx) {
  const key = node.id + "#out#" + outIdx;
  if (ctx.cache.has(key)) return ctx.cache.get(key);
  if (ctx.visitingExpr.has(key)) {
    cgWarn(ctx, "Cycle in data flow at node " + node.id + ".");
    return ctx.profile.nil();
  }
  ctx.visitingExpr.add(key);
  let result;
  try {
    result = cgOutInner(ctx, node, outIdx);
  } finally {
    ctx.visitingExpr.delete(key);
  }
  ctx.cache.set(key, result);
  return result;
}

function cgOutInner(ctx, node, outIdx) {
  const P = ctx.profile;
  const inp = (name) => cgIn(ctx, node, name);
  // Every data input in pin order, and a left-to-right fold over them.
  const operands = () => node.def().in.map((_, i) => cgInByIdx(ctx, node, i));
  const chain = (op) => operands().reduce((a, b) => P.bin(op, a, b));

  // Bypassed data node -> first data input.
  if (node.fields && node.fields.disabled) {
    const idx = node.def().in.findIndex((p) => p.type !== PIN_EXEC);
    return idx === -1 ? P.nil() : cgInByIdx(ctx, node, idx);
  }

  switch (node.type) {
    case "number_literal":
      return P.num(Number(node.fields.value) || 0);
    case "string_literal":
      return P.strLit(String(node.fields.value || ""));
    case "bool_literal":
      return P.boolLit(!!node.fields.value);
    case "pi":
      return P.const("PI");
    case "e_const":
      return P.const("E");
    case "time":
      return P.time();
    case "mouse_position":
      cgWarn(ctx, "Mouse position has no portable equivalent; using 0.");
      return P.num(0);
    case "reroute":
      return cgInByIdx(ctx, node, 0);
    case "get_variable": {
      const v = getVariableById(node.varId);
      return typeof variableCodegenName === "function"
        ? variableCodegenName(v, ctx.graph)
        : cgSafeName(v ? v.name : "undefined_var");
    }
    case "get_variable_validated": {
      const v = getVariableById(node.varId);
      if (outIdx === 1) return P.boolLit(true);
      return typeof variableCodegenName === "function"
        ? variableCodegenName(v, ctx.graph)
        : cgSafeName(v ? v.name : "undefined_var");
    }
    case "is_valid":
      return P.isValid(inp("object"));
    case "forloop":
      return ctx.forIndexVars.get(node.id) || "0";
    case "flip_flop":
      return "_flip_" + node.id;
    case "foreach": {
      const itemIdx = outIdxByName(node, "item");
      const indexIdx = outIdxByName(node, "index");
      if (outIdx === itemIdx) return ctx.foreachItemVars.get(node.id) || "item";
      if (outIdx === indexIdx) return ctx.forIndexVars.get(node.id) || "0";
      return P.nil();
    }
    case "function_input": {
      const fn = ctx.fnContext;
      const pin = fn && fn.inputPins ? fn.inputPins[outIdx] : null;
      return pin ? fnParamName(fn, pin.name) : "x";
    }
    case "function_call": {
      const fn = getFunctionById(node.funcId);
      if (!fn) return P.nil();
      const args = fn.inputPins
        .filter((p) => p.type !== PIN_EXEC)
        .map((p) => {
          const idx = fn.inputPins.findIndex((q) => q.name === p.name);
          return cgInByIdx(ctx, node, idx);
        });
      const call = P.call(cgSafeName(fn.name), args);
      const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
      return outs.length > 1
        ? P.get(call, P.strLit(fn.outputPins[outIdx].name))
        : call;
    }

    case "array_create":
      return P.arr(operands());
    case "array_get":
      return P.at(inp("array"), inp("index"));
    case "array_length":
      return P.len(inp("array"));
    case "array_slice":
      return P.slice(inp("array"), inp("start"), inp("end"));
    case "array_join":
      return P.join(inp("array"), inp("separator"));
    case "array_contains":
      return P.contains(inp("array"), inp("item"));
    case "array_index_of":
      return P.indexOf(inp("array"), inp("item"));
    case "array_sum":
      return P.sum(inp("array"));
    case "array_min":
      return P.minOf(inp("array"));
    case "array_max":
      return P.maxOf(inp("array"));
    case "array_reverse":
      return P.reverse(inp("array"));
    case "array_sort":
      return P.sort(inp("array"));
    case "array_concat":
      return P.arrConcat(inp("a"), inp("b"));

    case "object_create":
      return P.obj([]);
    case "object_get":
      return P.get(inp("object"), inp("key"));
    case "object_has":
      return P.has(inp("object"), inp("key"));
    case "object_keys":
      return P.keys(inp("object"));
    case "object_values":
      return P.values(inp("object"));

    case "add":
      return chain("add");
    case "subtract":
      return P.bin("sub", inp("a"), inp("b"));
    case "multiply":
      return chain("mul");
    case "divide":
      return P.bin("div", inp("a"), inp("b"));
    case "modulo":
      return P.bin("mod", inp("a"), inp("b"));
    case "power":
      return P.bin("pow", inp("a"), inp("b"));
    case "negate":
      return P.un("neg", inp("x"));
    case "sqrt":
      return P.fn("sqrt", [inp("x")]);
    case "abs":
      return P.fn("abs", [inp("x")]);
    case "floor":
      return P.fn("floor", [inp("x")]);
    case "ceil":
      return P.fn("ceil", [inp("x")]);
    case "round":
      return P.fn("round", [inp("x")]);
    case "sign":
      return P.fn("sign", [inp("x")]);
    case "exp":
      return P.fn("exp", [inp("x")]);
    case "ln":
      return P.fn("ln", [inp("x")]);
    case "log10":
      return P.fn("log10", [inp("x")]);
    case "sin":
      return P.fn("sin", [inp("x")]);
    case "cos":
      return P.fn("cos", [inp("x")]);
    case "tan":
      return P.fn("tan", [inp("x")]);
    case "asin":
      return P.fn("asin", [inp("x")]);
    case "acos":
      return P.fn("acos", [inp("x")]);
    case "atan":
      return P.fn("atan", [inp("x")]);
    case "min":
      return operands().reduce((a, b) => P.fn("min", [a, b]));
    case "max":
      return operands().reduce((a, b) => P.fn("max", [a, b]));
    case "atan2":
      return P.fn("atan2", [inp("y"), inp("x")]);
    case "deg2rad":
      return P.bin("mul", inp("x"), P.bin("div", P.const("PI"), P.num(180)));
    case "rad2deg":
      return P.bin("mul", inp("x"), P.bin("div", P.num(180), P.const("PI")));
    case "clamp":
      return P.fn("clamp", [inp("value"), inp("min"), inp("max")]);
    case "lerp":
      return P.fn("lerp", [inp("a"), inp("b"), inp("t")]);
    case "map_range":
      return P.fn("map", [
        inp("value"),
        inp("inMin"),
        inp("inMax"),
        inp("outMin"),
        inp("outMax"),
      ]);
    case "random":
      return P.randomRange(inp("min"), inp("max"));
    case "random_int":
      return P.randomInt(inp("min"), inp("max"));

    case "equals":
      return P.bin("eq", inp("a"), inp("b"));
    case "not_equals":
      return P.bin("ne", inp("a"), inp("b"));
    case "greater":
      return P.bin("gt", inp("a"), inp("b"));
    case "less":
      return P.bin("lt", inp("a"), inp("b"));
    case "greater_eq":
      return P.bin("ge", inp("a"), inp("b"));
    case "less_eq":
      return P.bin("le", inp("a"), inp("b"));
    case "and":
      return chain("and");
    case "or":
      return chain("or");
    case "xor":
      return chain("xor");
    case "not":
      return P.un("not", inp("x"));
    case "select":
      return P.ternary(inp("condition"), inp("ifTrue"), inp("ifFalse"));

    case "string_length":
      return P.strLen(inp("value"));
    case "to_upper":
      return P.strUpper(inp("value"));
    case "to_lower":
      return P.strLower(inp("value"));
    case "substring":
      return P.strSub(inp("value"), inp("start"), inp("end"));
    case "split":
      return P.strSplit(inp("value"), inp("separator"));
    case "string_replace":
      return P.strReplace(inp("value"), inp("search"), inp("replacement"));
    case "trim":
      return P.strTrim(inp("value"));
    case "index_of_str":
      return P.strIndexOf(inp("value"), inp("search"));
    case "char_at":
      return P.strCharAt(inp("value"), inp("index"));

    case "to_number":
      return P.toNum(inp("value"));
    case "to_boolean":
      return P.toBool(inp("value"));
    case "to_string":
      return P.toStr(inp("value"));
    case "concat":
      return operands()
        .map((x) => P.toStr(x))
        .reduce((a, b) => P.bin("add", a, b));

    case "plot_series":
      cgWarn(ctx, "plot_series has no code equivalent.");
      return P.num(0);
    default:
      cgWarn(ctx, "Unsupported node type '" + node.type + "' in expression.");
      return P.nil();
  }
}

function cgEnsureBody(ctx, before) {
  if (ctx.out.lines.length === before) cgPush(ctx, ctx.profile.emptyBody());
}

// ---- statements ----
function cgNode(ctx, node, toPin) {
  const P = ctx.profile;
  const inp = (name) => cgIn(ctx, node, name);
  const inDef = node.def().in;
  const entered = inDef[toPin] ? inDef[toPin].name : "";
  const primary = inDef.findIndex((p) => p.type === PIN_EXEC);

  // A muted node passes its primary input through; Reset, Break etc. stop.
  if (node.fields && node.fields.disabled) return toPin !== primary;

  const flag = (name) => name + node.id;
  const set = (name, value) => cgPush(ctx, P.assign(name, value));
  const isTrue = (value) => P.raw(P.boolLit(value));
  // An indented block holding one exec output's chain.
  const body = (outIdx) => {
    ctx.indent++;
    const before = ctx.out.lines.length;
    cgChain(ctx, node, outIdx);
    cgEnsureBody(ctx, before);
    ctx.indent--;
  };
  const when = (cond, run) => {
    cgPush(ctx, P.ifOpen(cond));
    run();
    cgPush(ctx, P.blockClose("if"));
  };

  switch (node.type) {
    case "do_n": {
      const count = flag("_count_");
      if (entered === "reset") {
        set(count, P.num(0));
        return true;
      }
      when(P.bin("lt", P.raw(count), inp("n")), () => {
        ctx.indent++;
        set(count, P.bin("add", P.raw(count), P.num(1)));
        cgChain(ctx, node, outIdxByName(node, "exit"));
        ctx.indent--;
      });
      return true;
    }
    case "flip_flop": {
      const isA = flag("_flip_");
      set(isA, P.un("not", P.raw(isA)));
      when(P.raw(isA), () => {
        body(outIdxByName(node, "A"));
        cgPush(ctx, P.elseOpen());
        body(outIdxByName(node, "B"));
      });
      return true;
    }
    case "gate_flow": {
      const init = flag("_gateSet_");
      const open = flag("_gateOpen_");
      when(P.un("not", P.raw(init)), () => {
        ctx.indent++;
        set(init, isTrue(true));
        set(open, P.un("not", P.raw(inp("start closed"))));
        ctx.indent--;
      });
      if (entered === "open") set(open, isTrue(true));
      else if (entered === "close") set(open, isTrue(false));
      else if (entered === "toggle") set(open, P.un("not", P.raw(open)));
      else when(P.raw(open), () => body(outIdxByName(node, "exit")));
      return true;
    }
    case "multi_gate": {
      const used = flag("_used_");
      const picked = flag("_pick_");
      if (entered === "reset") {
        cgPush(ctx, P.clearList(used));
        return true;
      }
      const outs = node.def().out;
      set(
        picked,
        P.pickGate(used, outs.length, inp("random"), inp("loop"), inp("start")),
      );
      let first = true;
      outs.forEach((_, i) => {
        if (!findConnInGraph(ctx.graph, node.id, "out", i)) return;
        const cond = P.bin("eq", P.raw(picked), P.num(i));
        cgPush(ctx, first ? P.ifOpen(cond) : P.elseIfOpen(cond));
        first = false;
        body(i);
      });
      if (!first) cgPush(ctx, P.blockClose("if"));
      return true;
    }
    case "print":
      cgPush(ctx, P.print(inp("value")));
      return false;
    case "log_warn":
      cgPush(ctx, P.warn(inp("value")));
      return false;
    case "log_error":
      cgPush(ctx, P.errorOut(inp("value")));
      return false;
    case "clear_output":
      cgPush(ctx, P.clear());
      return false;
    case "plot_data":
      cgWarn(ctx, "plot_data has no code equivalent.");
      cgPush(ctx, P.comment("plot_data omitted"));
      return false;
    case "set_variable": {
      const v = getVariableById(node.varId);
      if (!v) return false;
      const name =
        typeof variableCodegenName === "function"
          ? variableCodegenName(v, ctx.graph)
          : cgSafeName(v.name);
      cgPush(ctx, P.assign(name, inp("value")));
      return false;
    }
    case "array_push":
      cgPush(ctx, P.arrayPush(inp("array"), inp("item")));
      return false;
    case "array_set":
      cgPush(ctx, P.arraySet(inp("array"), inp("index"), inp("value")));
      return false;
    case "array_pop":
      cgPush(ctx, P.arrayPop(inp("array")));
      return false;
    case "object_set":
      cgPush(ctx, P.objectSet(inp("object"), inp("key"), inp("value")));
      return false;

    case "branch": {
      const trueIdx = outIdxByName(node, "true");
      const falseIdx = outIdxByName(node, "false");
      const hasFalse =
        falseIdx !== -1 &&
        !!findConnInGraph(ctx.graph, node.id, "out", falseIdx);
      cgPush(ctx, P.ifOpen(inp("condition")));
      ctx.indent++;
      const trueBody = ctx.out.lines.length;
      cgChain(ctx, node, trueIdx);
      cgEnsureBody(ctx, trueBody);
      ctx.indent--;
      if (hasFalse) {
        cgPush(ctx, P.elseOpen());
        ctx.indent++;
        const falseBody = ctx.out.lines.length;
        cgChain(ctx, node, falseIdx);
        cgEnsureBody(ctx, falseBody);
        ctx.indent--;
      }
      cgPush(ctx, P.blockClose("if"));
      return true;
    }
    case "forloop": {
      const broken = flag("_brk_");
      if (entered === "break") {
        set(broken, isTrue(true));
        return true;
      }
      const idxVar = "i_" + node.id;
      const breakable = cgHasBreak(ctx.graph, node);
      ctx.forIndexVars.set(node.id, idxVar);
      if (breakable) set(broken, isTrue(false));
      cgPush(
        ctx,
        P.forOpen(idxVar, inp("first"), inp("last"), !!node.fields.inclusive),
      );
      ctx.indent++;
      const forBody = ctx.out.lines.length;
      cgChain(ctx, node, outIdxByName(node, "body"));
      if (breakable)
        when(P.raw(broken), () => {
          ctx.indent++;
          cgPush(ctx, P.breakLoop());
          ctx.indent--;
        });
      cgEnsureBody(ctx, forBody);
      ctx.indent--;
      cgPush(ctx, P.blockClose("for"));
      cgChain(ctx, node, outIdxByName(node, "completed"));
      return true;
    }
    case "whileloop": {
      cgPush(ctx, P.whileOpen(inp("condition")));
      ctx.indent++;
      const whileBody = ctx.out.lines.length;
      cgChain(ctx, node, outIdxByName(node, "body"));
      cgEnsureBody(ctx, whileBody);
      ctx.indent--;
      cgPush(ctx, P.blockClose("while"));
      cgChain(ctx, node, outIdxByName(node, "completed"));
      return true;
    }
    case "foreach": {
      const arrExpr = inp("array");
      const itemVar = "item_" + node.id;
      const idxVar = "idx_" + node.id;
      ctx.forIndexVars.set(node.id, idxVar);
      ctx.foreachItemVars.set(node.id, itemVar);
      for (const line of P.foreachOpen(arrExpr, itemVar, idxVar, node.id))
        cgPush(ctx, line);
      ctx.indent++;
      const feBody = ctx.out.lines.length;
      cgChain(ctx, node, outIdxByName(node, "body"));
      cgEnsureBody(ctx, feBody);
      for (const line of P.foreachPost(itemVar, idxVar)) cgPush(ctx, line);
      ctx.indent--;
      cgPush(ctx, P.blockClose("foreach"));
      cgChain(ctx, node, outIdxByName(node, "completed"));
      return true;
    }
    case "sequence": {
      const def = node.def();
      for (let i = 0; i < def.out.length; i++) {
        if (def.out[i].type !== PIN_EXEC) continue;
        cgChain(ctx, node, i);
      }
      return true;
    }
    case "switch":
    case "switch_string": {
      const text = node.type === "switch_string";
      const val = inp("value");
      const def = node.def();
      let first = true;
      for (let i = 0; i < def.out.length; i++) {
        const p = def.out[i];
        if (p.type !== PIN_EXEC) continue;
        if (!findConnInGraph(ctx.graph, node.id, "out", i)) continue;
        const cond = p.isDefault
          ? null
          : text
            ? P.bin("eq", P.raw(P.toStr(val)), P.strLit(p.name))
            : P.bin("eq", P.raw(P.fn("floor", [val])), P.num(Number(p.name)));
        let header;
        if (first && cond === null) header = P.ifOpen(P.raw(P.boolLit(true)));
        else if (first) header = P.ifOpen(cond);
        else if (cond === null) header = P.elseOpen();
        else header = P.elseIfOpen(cond);
        cgPush(ctx, header);
        first = false;
        ctx.indent++;
        const caseBody = ctx.out.lines.length;
        cgChain(ctx, node, i);
        cgEnsureBody(ctx, caseBody);
        ctx.indent--;
      }
      if (!first) cgPush(ctx, P.blockClose("switch"));
      return true;
    }
    case "gate": {
      cgPush(ctx, P.ifOpen(inp("open")));
      ctx.indent++;
      const gateBody = ctx.out.lines.length;
      cgChain(ctx, node, node.def().out.findIndex((p) => p.type === PIN_EXEC));
      cgEnsureBody(ctx, gateBody);
      ctx.indent--;
      cgPush(ctx, P.blockClose("if"));
      return true;
    }
    case "do_once": {
      const done = flag("_once_");
      if (entered === "reset") {
        set(done, isTrue(false));
        return true;
      }
      when(P.un("not", P.raw(done)), () => {
        ctx.indent++;
        set(done, isTrue(true));
        cgChain(ctx, node, node.def().out.findIndex((p) => p.type === PIN_EXEC));
        ctx.indent--;
      });
      return true;
    }
    case "function_call": {
      const fn = getFunctionById(node.funcId);
      if (!fn) return false;
      const args = fn.inputPins
        .filter((p) => p.type !== PIN_EXEC)
        .map((p) => {
          const idx = fn.inputPins.findIndex((q) => q.name === p.name);
          return cgInByIdx(ctx, node, idx);
        });
      const call = P.call(cgSafeName(fn.name), args);
      const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
      if (outs.length === 0) {
        cgPush(ctx, P.exprStmt(call));
        return false;
      }
      // Keep the result so reading an output doesn't call the function again.
      const tmp = "_r" + node.id;
      cgPush(
        ctx,
        P.decl(tmp, call, outs.length === 1 ? outs[0].type : PIN_OBJECT),
      );
      fn.outputPins.forEach((p, i) => {
        if (p.type === PIN_EXEC) return;
        ctx.cache.set(
          node.id + "#out#" + i,
          outs.length === 1 ? tmp : P.get(tmp, P.strLit(p.name)),
        );
      });
      return false;
    }
    case "function_output": {
      const expr = returnExprForFunction(ctx, node);
      if (expr !== null) cgPush(ctx, P.ret(expr));
      ctx.returnPlanned = true;
      return true;
    }
    case "return_": {
      cgPush(ctx, P.ret(inp("value")));
      ctx.returnPlanned = true;
      return true;
    }
    case "plot_graph":
      cgWarn(ctx, "plot_graph has no code equivalent.");
      cgPush(ctx, P.comment("plot_graph omitted"));
      return false;
    case "entry":
    case "function_input":
    case "reroute":
      return false;
    default:
      cgWarn(ctx, "Unsupported exec node type '" + node.type + "'.");
      cgPush(ctx, P.comment("unsupported node: " + node.type));
      return false;
  }
}

function returnExprForFunction(ctx, fOut) {
  const fn = ctx.fnContext;
  if (!fn) return ctx.profile.nil();
  const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
  if (outs.length === 0) return null;
  if (outs.length === 1) {
    const idx = fn.outputPins.findIndex((p) => p.name === outs[0].name);
    return cgInByIdx(ctx, fOut, idx);
  }
  cgWarn(ctx, "C++/pseudocode multi-output functions are simplified.");
  return ctx.profile.obj(
    outs.map((p) => {
      const idx = fn.outputPins.findIndex((q) => q.name === p.name);
      return [ctx.profile.strLit(p.name), cgInByIdx(ctx, fOut, idx)];
    }),
  );
}

function cgChain(ctx, fromNode, fromOutIdx) {
  let conn = findConnInGraph(ctx.graph, fromNode.id, "out", fromOutIdx);
  // Nodes on the current path. They stay marked until the chain unwinds, so a
  // wire looping back to any of them is caught (merges between branches aren't).
  const path = [];
  while (conn) {
    const node = ctx.nodesById.get(conn.toNodeId);
    if (!node) break;
    // Keyed by input pin: a Reset or Break wired from downstream is no loop.
    const key = node.id + "#" + conn.toPin;
    if (ctx.visitingExec.has(key)) {
      cgWarn(ctx, "Cycle in exec flow at node " + node.id + ".");
      break;
    }
    ctx.visitingExec.add(key);
    path.push(key);
    const stop = cgNode(ctx, node, conn.toPin);
    if (stop) break;

    const def = node.def();
    const nextIdx = def.out.findIndex((p) => p.type === PIN_EXEC);
    if (nextIdx === -1) break;
    conn = findConnInGraph(ctx.graph, node.id, "out", nextIdx);
  }
  for (const key of path) ctx.visitingExec.delete(key);
}

function cgMakeCtx(out, graph, indent, profile, fnContext) {
  const nodesById = new Map();
  for (const n of graph.nodes) nodesById.set(n.id, n);
  return {
    out,
    graph,
    nodesById,
    indent,
    profile,
    fnContext: fnContext || null,
    cache: new Map(),
    forIndexVars: new Map(),
    foreachItemVars: new Map(),
    visitingExec: new Set(),
    visitingExpr: new Set(),
    flowVars: flowStateVars(graph),
    returnPlanned: false,
  };
}

// ---- program assembly ----
function cgEmitFunction(out, fn, profile) {
  const params = fn.inputPins
    .filter((p) => p.type !== PIN_EXEC)
    .map((p) => ({ name: fnParamName(fn, p.name), type: p.type }));
  const ctx = cgMakeCtx(out, fn.graph, 0, profile, fn);
  const fInput = fn.graph.nodes.find((n) => n.id === fn.inputNodeId);

  cgPush(ctx, profile.fnOpen(cgSafeName(fn.name), params, fn));
  ctx.indent = 1;

  for (const line of profile.localDecls(ctx)) cgPush(ctx, line);
  // Graph-scoped local variables live inside the function.
  if (typeof variablesForGraph === "function") {
    for (const v of variablesForGraph(fn.graph)) {
      cgPush(
        ctx,
        profile.decl(
          typeof variableCodegenName === "function"
            ? variableCodegenName(v, fn.graph)
            : cgSafeName(v.name),
          profile.lit(
            typeof variableCodegenValue === "function"
              ? variableCodegenValue(v)
              : v.defaultValue,
            typeof variableCodegenType === "function"
              ? variableCodegenType(v)
              : VAR_TYPE_PIN[v.type] || PIN_ANY,
          ),
          typeof variableCodegenType === "function"
            ? variableCodegenType(v)
            : VAR_TYPE_PIN[v.type] || PIN_ANY,
        ),
      );
    }
  }
  const bodyStart = out.lines.length;

  const execOutIdx = fInput
    ? fInput.def().out.findIndex((p) => p.type === PIN_EXEC)
    : -1;
  if (execOutIdx !== -1 && fInput) {
    cgChain(ctx, fInput, execOutIdx);
  }

  const fOut = fn.graph.nodes.find((n) => n.id === fn.outputNodeId);
  const dataOuts = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
  if (fOut && dataOuts.length && !ctx.returnPlanned) {
    const expr = returnExprForFunction(ctx, fOut);
    if (expr !== null) cgPush(ctx, profile.ret(expr));
  } else if (!fOut || dataOuts.length === 0) {
    if (!ctx.returnPlanned) cgPush(ctx, profile.fnNoReturn());
  }
  if (out.lines.length === bodyStart) cgPush(ctx, profile.emptyBody());

  ctx.indent = 0;
  cgPush(ctx, profile.fnClose());
}

function cgEmitProgram(profile) {
  const out = { lines: [], warnings: [] };
  const used = new Set();

  // Module-level globals so generated functions can read/write them too.
  const globals =
    typeof globalVariables === "function" ? globalVariables() : variables;
  for (const v of globals) {
    const pinType =
      typeof variableCodegenType === "function"
        ? variableCodegenType(v)
        : VAR_TYPE_PIN[v.type] || PIN_ANY;
    out.lines.push(
      profile.decl(
        typeof variableCodegenName === "function"
          ? variableCodegenName(v, mainGraph)
          : cgSafeName(v.name),
        profile.lit(
          typeof variableCodegenValue === "function"
            ? variableCodegenValue(v)
            : v.defaultValue,
          pinType,
        ),
        pinType,
      ),
    );
  }
  if (globals.length) out.lines.push("");

  for (const fn of functions.values()) cgEmitFunction(out, fn, profile);

  const entry = mainGraph.nodes.find((n) => n.type === "entry");
  if (!entry) {
    out.lines.push(profile.comment("No Entry node found in main graph."));
  } else {
    const ctx = cgMakeCtx(out, mainGraph, 0, profile, null);
    cgPush(ctx, profile.mainOpen());
    ctx.indent = 1;
    for (const v of typeof localVariablesForGraph === "function"
      ? localVariablesForGraph(mainGraph)
      : []) {
      const pinType =
        typeof variableCodegenType === "function"
          ? variableCodegenType(v)
          : VAR_TYPE_PIN[v.type] || PIN_ANY;
      cgPush(
        ctx,
        profile.decl(
          typeof variableCodegenName === "function"
            ? variableCodegenName(v, mainGraph)
            : cgSafeName(v.name),
          profile.lit(
            typeof variableCodegenValue === "function"
              ? variableCodegenValue(v)
              : v.defaultValue,
            pinType,
          ),
          pinType,
        ),
      );
    }
    for (const line of profile.localDecls(ctx)) cgPush(ctx, line);
    const bodyStart = out.lines.length;
    cgChain(ctx, entry, 0);
    if (out.lines.length === bodyStart) cgPush(ctx, profile.emptyBody());
    ctx.indent = 0;
    cgPush(ctx, profile.mainClose());
  }

  const header = profile.header(out.warnings);
  return header.concat(out.lines).join("\n");
}

function cgGenerateFor(profile) {
  profile.__name = profile.id;
  return cgEmitProgram(profile);
}

// ============================================================
// PYTHON
// ============================================================
function cgPythonHeader(warnings) {
  const lines = [
    "# Generated by Nodegroid",
    "import math, random, time, sys",
    "",
    "def _ngfmt(v):",
    '    if isinstance(v, bool): return "true" if v else "false"',
    "    if isinstance(v, float): return str(int(v)) if v.is_integer() else str(v)",
    '    if v is None: return "null"',
    '    if isinstance(v, list): return "[" + ", ".join(_ngfmt(x) for x in v) + "]"',
    '    if isinstance(v, dict): return "{" + ", ".join(str(k) + ": " + _ngfmt(val) for k, val in v.items()) + "}"',
    "    return str(v)",
    "",
    "def _ngdiv(a, b):",
    "    if b == 0:",
    "        return math.inf if a > 0 else (-math.inf if a < 0 else math.nan)",
    "    return a / b",
    "def _ngmod(a, b):",
    "    try: return math.fmod(a, b)",
    "    except (ValueError, ZeroDivisionError): return math.nan",
    "",
    "def _nground(x): return math.floor(x + 0.5)",
    "def _ngsign(x): return 0 if x == 0 else (1 if x > 0 else -1)",
    "def _ngclamp(v, lo, hi): return lo if v < lo else (hi if v > hi else v)",
    "def _nglerp(a, b, t): return a + (b - a) * t",
    "def _ngmap(v, imin, imax, omin, omax): return omin + (omax - omin) * ((v - imin) / (imax - imin))",
    "def _ngstr(x): return _ngfmt(x)",
    "def _ngtonum(v):",
    "    try: return float(v)",
    "    except (TypeError, ValueError): return 0.0",
    "def _ngbool(v):",
    "    if isinstance(v, str): return len(v) > 0",
    "    if isinstance(v, (list, dict)): return len(v) > 0",
    "    if isinstance(v, float) and math.isnan(v): return False",
    "    return bool(v)",
    "def _ngat(v, i):",
    "    i = int(i)",
    "    return v[i] if 0 <= i < len(v) else 0",
    "def _ngslice(v, a, b):",
    "    a = int(a)",
    "    return v[a:int(b)] if b > 0 else v[a:]",
    'def _ngjoin(v, sep): return _ngfmt(sep).join(_ngfmt(x) for x in v)',
    "def _ngindex(v, x):",
    "    try: return v.index(x)",
    "    except (ValueError, AttributeError): return -1",
    "def _ngget(o, k):",
    "    try: return o[k]",
    "    except (KeyError, TypeError, IndexError): return 0",
    "def _nghas(o, k): return isinstance(o, dict) and k in o",
    "def _ngkeys(o): return list(o.keys()) if isinstance(o, dict) else []",
    "def _ngvalues(o): return list(o.values()) if isinstance(o, dict) else []",
    "def _ngsplit(s, sep): return _ngfmt(s).split(_ngfmt(sep))",
    "def _ngreplace(s, a, b): return _ngfmt(s).replace(_ngfmt(a), _ngfmt(b))",
    "def _ngindexstr(s, n): return _ngfmt(s).find(_ngfmt(n))",
    "def _ngchar(s, i):",
    "    s = _ngfmt(s); i = int(i)",
    '    return s[i] if 0 <= i < len(s) else ""',
    "def _ngpick(used, count, is_random, loop, start):",
    "    if len(used) >= count:",
    "        if not loop: return -1",
    "        used.clear()",
    "    pick = math.floor(start)",
    "    if not 0 <= pick < count or pick in used:",
    "        free = [i for i in range(count) if i not in used]",
    "        pick = random.choice(free) if is_random else free[0]",
    "    used.append(pick)",
    "    return pick",
    "",
  ];
  if (warnings.length) {
    lines.push("# WARNINGS:");
    for (const w of warnings) lines.push("# - " + w);
    lines.push("");
  }
  return lines;
}

const PYTHON_PROFILE = {
  id: "python",
  label: "Python",
  ext: "py",
  header: (w) => cgPythonHeader(w),
  comment: (s) => "# " + s,
  raw: (s) => String(s),
  nil: () => "0",
  num: (n) => String(n),
  strLit: (s) => JSON.stringify(String(s)),
  boolLit: (b) => (b ? "True" : "False"),
  const: (k) => (k === "PI" ? "math.pi" : "math.e"),
  lit(v, t) {
    if (v === undefined || v === null)
      return t === PIN_STRING
        ? '""'
        : t === PIN_BOOLEAN
          ? "False"
          : t === PIN_ANY
            ? "None"
            : "0";
    if (t === PIN_STRING || typeof v === "string")
      return JSON.stringify(String(v));
    if (t === PIN_BOOLEAN || typeof v === "boolean")
      return v ? "True" : "False";
    if (Array.isArray(v))
      return "[" + v.map((x) => this.lit(x, PIN_NUMBER)).join(", ") + "]";
    if (typeof v === "object")
      return (
        "{" +
        Object.keys(v)
          .map((k) => JSON.stringify(k) + ": " + this.lit(v[k], PIN_NUMBER))
          .join(", ") +
        "}"
      );
    return String(Number(v));
  },
  bin(op, a, b) {
    switch (op) {
      case "add": return "(" + a + " + " + b + ")";
      case "sub": return "(" + a + " - " + b + ")";
      case "mul": return "(" + a + " * " + b + ")";
      case "div": return "_ngdiv(" + a + ", " + b + ")";
      case "mod": return "_ngmod(" + a + ", " + b + ")";
      case "pow": return "(" + a + " ** " + b + ")";
      case "eq": return "(" + a + " == " + b + ")";
      case "ne": return "(" + a + " != " + b + ")";
      case "lt": return "(" + a + " < " + b + ")";
      case "gt": return "(" + a + " > " + b + ")";
      case "le": return "(" + a + " <= " + b + ")";
      case "ge": return "(" + a + " >= " + b + ")";
      case "and": return "(" + a + " and " + b + ")";
      case "or": return "(" + a + " or " + b + ")";
      case "xor": return "(bool(" + a + ") != bool(" + b + "))";
      default: return "(" + a + " + " + b + ")";
    }
  },
  un(op, a) {
    return op === "not" ? "(not " + a + ")" : "(-" + a + ")";
  },
  ternary: (c, a, b) => "(" + a + " if " + c + " else " + b + ")",
  call: (name, args) => name + "(" + args.join(", ") + ")",
  fn(name, args) {
    const map = {
      sqrt: "math.sqrt", abs: "abs", floor: "math.floor", ceil: "math.ceil",
      round: "_nground", sign: "_ngsign", exp: "math.exp", ln: "math.log",
      log10: "math.log10", sin: "math.sin", cos: "math.cos", tan: "math.tan",
      asin: "math.asin", acos: "math.acos", atan: "math.atan", min: "min",
      max: "max", atan2: "math.atan2", clamp: "_ngclamp", lerp: "_nglerp",
      map: "_ngmap",
    };
    return (map[name] || name) + "(" + args.join(", ") + ")";
  },
  toStr: (x) => "_ngstr(" + x + ")",
  toNum: (x) => "_ngtonum(" + x + ")",
  toBool: (x) => "_ngbool(" + x + ")",
  isValid: (x) =>
    "(" +
    x +
    " is not None and not (isinstance(" +
    x +
    ", float) and " +
    x +
    " != " +
    x +
    "))",
  len: (x) => "len(" + x + ")",
  at: (x, i) => "_ngat(" + x + ", " + i + ")",
  slice: (x, a, b) => "_ngslice(" + x + ", " + a + ", " + b + ")",
  join: (x, s) => "_ngjoin(" + x + ", " + s + ")",
  contains: (x, i) => "(" + i + " in " + x + ")",
  indexOf: (x, i) => "_ngindex(" + x + ", " + i + ")",
  sum: (x) => "sum(float(v) for v in " + x + ")",
  minOf: (x) => "(min(" + x + ") if len(" + x + ") else 0)",
  maxOf: (x) => "(max(" + x + ") if len(" + x + ") else 0)",
  reverse: (x) => "list(reversed(" + x + "))",
  sort: (x) => "sorted(" + x + ")",
  arrConcat: (a, b) => "(" + a + " + " + b + ")",
  arr: (items) => "[" + items.join(", ") + "]",
  obj: (pairs) =>
    "{" + pairs.map((p) => p[0] + ": " + p[1]).join(", ") + "}",
  get: (o, k) => "_ngget(" + o + ", " + k + ")",
  has: (o, k) => "_nghas(" + o + ", " + k + ")",
  keys: (o) => "_ngkeys(" + o + ")",
  values: (o) => "_ngvalues(" + o + ")",
  strLen: (x) => "len(_ngfmt(" + x + "))",
  strUpper: (x) => "_ngfmt(" + x + ").upper()",
  strLower: (x) => "_ngfmt(" + x + ").lower()",
  strSub: (x, a, b) => "_ngslice(_ngfmt(" + x + "), " + a + ", " + b + ")",
  strSplit: (x, s) => "_ngsplit(" + x + ", " + s + ")",
  strReplace: (x, a, b) => "_ngreplace(" + x + ", " + a + ", " + b + ")",
  strTrim: (x) => "_ngfmt(" + x + ").strip()",
  strIndexOf: (x, n) => "_ngindexstr(" + x + ", " + n + ")",
  strCharAt: (x, i) => "_ngchar(" + x + ", " + i + ")",
  time: () => "time.time()",
  randomUnit: () => "random.random()",
  randomRange: (a, b) => "(" + a + " + random.random() * (" + b + " - " + a + "))",
  randomInt: (a, b) =>
    "math.floor(" + a + " + random.random() * ((" + b + ") - (" + a + ") + 1))",
  print: (x) => "print(_ngfmt(" + x + "))",
  warn: (x) => 'print("WARN: " + _ngfmt(' + x + "), file=sys.stderr)",
  errorOut: (x) => 'print("ERROR: " + _ngfmt(' + x + "), file=sys.stderr)",
  clear: () => "pass  # clear_output",
  decl: (name, expr) => name + " = " + expr,
  assign: (name, expr) => name + " = " + expr,
  exprStmt: (x) => x,
  ret: (x) => "return " + x,
  ifOpen: (c) => "if " + c + ":",
  elseIfOpen: (c) => "elif " + c + ":",
  elseOpen: () => "else:",
  whileOpen: (c) => "while " + c + ":",
  forOpen: (v, a, b, inclusive) =>
    "for " + v + " in range(int(" + a + "), " +
    (inclusive ? "math.floor(" + b + ") + 1" : "int(" + b + ")") + "):",
  breakLoop: () => "break",
  clearList: (name) => name + ".clear()",
  pickGate: (used, count, random, loop, start) =>
    "_ngpick(" + [used, count, random, loop, start].join(", ") + ")",
  foreachOpen: (arr, item, idx, id) => [
    "_arr" + id + " = " + arr,
    "for " + idx + ", " + item + " in enumerate(_arr" + id + "):",
  ],
  foreachPost: () => [],
  blockClose: () => null,
  fnOpen: (name, params) =>
    "def " + name + "(" + params.map((p) => cgSafeName(p.name)).join(", ") + "):",
  fnClose: () => null,
  fnNoReturn: () => "return",
  mainOpen: () => "def main():",
  mainClose: () => "main()",
  emptyBody: () => "pass",
  localDecls: (ctx) =>
    ctx.flowVars.map(
      (v) => v.name + " = " + { bool: "False", number: "0", list: "[]" }[v.kind],
    ),
  castInt: (x) => "int(" + x + ")",
  arrayPush: (a, x) => a + ".append(" + x + ")",
  arraySet: (a, i, x) => "if 0 <= int(" + i + ") < len(" + a + "): " + a + "[int(" + i + ")] = " + x,
  arrayPop: (a) => "if len(" + a + "): " + a + ".pop()",
  objectSet: (o, k, x) => o + "[" + k + "] = " + x,
  generate: () => cgGenerateFor(PYTHON_PROFILE),
};

// ============================================================
// C++
// ============================================================
const CPP_PRELUDE = `
#include <algorithm>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

static const double _NG_PI = 3.14159265358979323846;
static const double _NG_E = 2.71828182845904523536;

static double _ngTime() {
  using namespace std::chrono;
  static const auto t0 = steady_clock::now();
  return duration<double>(steady_clock::now() - t0).count();
}
static double _ngRand() { return std::rand() / (double)RAND_MAX; }
static std::string _ngStr(const std::string& s) { return s; }
static std::string _ngStr(double v) { std::ostringstream o; o << v; return o.str(); }
static std::string _ngStr(bool v) { return v ? "true" : "false"; }
static std::string _ngStr(const std::vector<double>& v) {
  std::string r = "[";
  for (size_t i = 0; i < v.size(); ++i) { if (i) r += ", "; r += _ngStr(v[i]); }
  return r + "]";
}
static std::string _ngStr(const std::vector<std::string>& v) {
  std::string r = "[";
  for (size_t i = 0; i < v.size(); ++i) { if (i) r += ", "; r += v[i]; }
  return r + "]";
}
static std::string _ngStr(const std::map<std::string, double>& m) {
  std::string r = "{";
  bool first = true;
  for (const auto& kv : m) { if (!first) r += ", "; first = false; r += kv.first + ": " + _ngStr(kv.second); }
  return r + "}";
}
static double _ngToNum(const std::string& s) { try { return std::stod(s); } catch (...) { return 0; } }
static double _ngToNum(double v) { return v; }
static double _ngToNum(bool v) { return v ? 1 : 0; }
static bool _ngToBool(const std::string& s) { return !s.empty(); }
static bool _ngToBool(double v) { return v != 0.0; }
static bool _ngToBool(bool v) { return v; }
static bool _ngIsValid(double v) { return !std::isnan(v); }
static bool _ngIsValid(const std::string& s) { return true; }
static bool _ngIsValid(bool v) { return true; }
static double _ngAt(const std::vector<double>& v, double i) {
  int k = (int)i; return (k >= 0 && k < (int)v.size()) ? v[(size_t)k] : 0.0;
}
static std::vector<double> _ngSlice(const std::vector<double>& v, double a, double b) {
  int n = (int)v.size(); int i = (int)a; if (i < 0) i = 0; if (i > n) i = n;
  int j = b > 0 ? (int)b : n; if (j < i) j = i; if (j > n) j = n;
  return std::vector<double>(v.begin() + i, v.begin() + j);
}
static std::string _ngJoin(const std::vector<double>& v, const std::string& sep) {
  std::string r; for (size_t i = 0; i < v.size(); ++i) { if (i) r += sep; r += _ngStr(v[i]); } return r;
}
static std::string _ngJoin(const std::vector<std::string>& v, const std::string& sep) {
  std::string r; for (size_t i = 0; i < v.size(); ++i) { if (i) r += sep; r += v[i]; } return r;
}
static bool _ngContains(const std::vector<double>& v, double x) {
  for (double y : v) if (y == x) return true; return false;
}
static bool _ngContains(const std::vector<std::string>& v, const std::string& x) {
  for (const auto& y : v) if (y == x) return true; return false;
}
static double _ngIndexOfVec(const std::vector<double>& v, double x) {
  for (size_t i = 0; i < v.size(); ++i) if (v[i] == x) return (double)i; return -1;
}
static double _ngIndexOfVec(const std::vector<std::string>& v, const std::string& x) {
  for (size_t i = 0; i < v.size(); ++i) if (v[i] == x) return (double)i; return -1;
}
static double _ngSum(const std::vector<double>& v) { double s = 0; for (double x : v) s += x; return s; }
static double _ngMinVec(const std::vector<double>& v) { if (v.empty()) return 0; double m = v[0]; for (double x : v) if (x < m) m = x; return m; }
static double _ngMaxVec(const std::vector<double>& v) { if (v.empty()) return 0; double m = v[0]; for (double x : v) if (x > m) m = x; return m; }
static std::vector<double> _ngReverse(std::vector<double> v) { std::reverse(v.begin(), v.end()); return v; }
static std::vector<double> _ngSort(std::vector<double> v) { std::sort(v.begin(), v.end()); return v; }
static std::vector<double> _ngConcatVec(const std::vector<double>& a, const std::vector<double>& b) {
  std::vector<double> r = a; r.insert(r.end(), b.begin(), b.end()); return r;
}
static std::string _ngUpper(std::string s) { for (auto& c : s) c = (char)std::toupper((unsigned char)c); return s; }
static std::string _ngLower(std::string s) { for (auto& c : s) c = (char)std::tolower((unsigned char)c); return s; }
static std::string _ngTrim(std::string s) {
  size_t a = 0, b = s.size();
  while (a < b && std::isspace((unsigned char)s[a])) ++a;
  while (b > a && std::isspace((unsigned char)s[b - 1])) --b;
  return s.substr(a, b - a);
}
static std::string _ngSub(const std::string& s, double a, double b) {
  int n = (int)s.size(); int i = (int)a; if (i < 0) i = 0; if (i > n) i = n;
  int j = b > 0 ? (int)b : n; if (j < i) j = i; if (j > n) j = n;
  return s.substr((size_t)i, (size_t)(j - i));
}
static std::vector<std::string> _ngSplit(const std::string& s, const std::string& sep) {
  std::vector<std::string> out;
  if (sep.empty()) { out.push_back(s); return out; }
  size_t prev = 0, pos;
  while ((pos = s.find(sep, prev)) != std::string::npos) {
    out.push_back(s.substr(prev, pos - prev)); prev = pos + sep.size();
  }
  out.push_back(s.substr(prev));
  return out;
}
static std::string _ngReplace(std::string s, const std::string& a, const std::string& b) {
  if (a.empty()) return s;
  size_t pos = 0;
  while ((pos = s.find(a, pos)) != std::string::npos) { s.replace(pos, a.size(), b); pos += b.size(); }
  return s;
}
static double _ngIndexOfStr(const std::string& s, const std::string& n) {
  auto p = s.find(n); return p == std::string::npos ? -1 : (double)p;
}
static std::string _ngCharAt(const std::string& s, double i) {
  int k = (int)i; return (k >= 0 && k < (int)s.size()) ? std::string(1, s[(size_t)k]) : std::string();
}
static double _ngGet(const std::map<std::string, double>& m, const std::string& k) {
  auto it = m.find(k); return it == m.end() ? 0 : it->second;
}
static bool _ngHas(const std::map<std::string, double>& m, const std::string& k) { return m.count(k) > 0; }
static std::vector<std::string> _ngKeys(const std::map<std::string, double>& m) {
  std::vector<std::string> r; for (const auto& kv : m) r.push_back(kv.first); return r;
}
static std::vector<double> _ngValues(const std::map<std::string, double>& m) {
  std::vector<double> r; for (const auto& kv : m) r.push_back(kv.second); return r;
}
static double _ngSign(double x) { return x > 0 ? 1 : (x < 0 ? -1 : 0); }
static double _ngRound(double x) { return std::floor(x + 0.5); }
static double _ngClamp(double v, double lo, double hi) { return v < lo ? lo : (v > hi ? hi : v); }
static double _ngLerp(double a, double b, double t) { return a + (b - a) * t; }
static double _ngMap(double v, double imin, double imax, double omin, double omax) {
  return omin + (omax - omin) * ((v - imin) / (imax - imin));
}
static int _ngPick(std::vector<int>& used, int count, bool isRandom, bool loop, double start) {
  if ((int)used.size() >= count) {
    if (!loop) return -1;
    used.clear();
  }
  auto taken = [&](int i) { return std::find(used.begin(), used.end(), i) != used.end(); };
  int pick = (int)std::floor(start);
  if (pick < 0 || pick >= count || taken(pick)) {
    std::vector<int> open;
    for (int i = 0; i < count; i++) if (!taken(i)) open.push_back(i);
    pick = open[isRandom ? (int)(_ngRand() * open.size()) % open.size() : 0];
  }
  used.push_back(pick);
  return pick;
}
`;

function cgCppType(pinType) {
  if (pinType === PIN_STRING) return "std::string";
  if (pinType === PIN_BOOLEAN) return "bool";
  if (pinType === PIN_ARRAY) return "std::vector<double>";
  if (pinType === PIN_OBJECT) return "std::map<std::string,double>";
  return "double";
}

const CPP_PROFILE = {
  id: "cpp",
  label: "C++",
  ext: "cpp",
  header(warnings) {
    const lines = ["// Generated by Nodegroid"];
    if (warnings.length) {
      lines.push("// WARNINGS:");
      for (const w of warnings) lines.push("// - " + w);
    }
    lines.push("// Note: arrays/objects are typed as double; mixed-type data may not compile.");
    lines.push(CPP_PRELUDE.trim());
    return lines;
  },
  comment: (s) => "// " + s,
  raw: (s) => String(s),
  nil: () => "0",
  num: (n) => String(n),
  strLit: (s) => "std::string(" + JSON.stringify(String(s)) + ")",
  boolLit: (b) => (b ? "true" : "false"),
  const: (k) => (k === "PI" ? "_NG_PI" : "_NG_E"),
  lit(v, t) {
    if (v === undefined || v === null)
      return t === PIN_STRING ? 'std::string("")' : "0";
    if (t === PIN_STRING || typeof v === "string")
      return "std::string(" + JSON.stringify(String(v)) + ")";
    if (t === PIN_BOOLEAN || typeof v === "boolean") return v ? "true" : "false";
    if (Array.isArray(v))
      return (
        "std::vector<double>{" +
        v.map((x) => String(Number(x) || 0)).join(", ") +
        "}"
      );
    if (typeof v === "object")
      return (
        "std::map<std::string,double>{" +
        Object.keys(v)
          .map(
            (k) =>
              "{" + JSON.stringify(k) + ", " + String(Number(v[k]) || 0) + "}",
          )
          .join(", ") +
        "}"
      );
    return String(Number(v));
  },
  bin(op, a, b) {
    switch (op) {
      case "add": return "(" + a + " + " + b + ")";
      case "sub": return "(" + a + " - " + b + ")";
      case "mul": return "(" + a + " * " + b + ")";
      case "div": return "(" + a + " / " + b + ")";
      case "mod": return "std::fmod(" + a + ", " + b + ")";
      case "pow": return "std::pow(" + a + ", " + b + ")";
      case "eq": return "(" + a + " == " + b + ")";
      case "ne": return "(" + a + " != " + b + ")";
      case "lt": return "(" + a + " < " + b + ")";
      case "gt": return "(" + a + " > " + b + ")";
      case "le": return "(" + a + " <= " + b + ")";
      case "ge": return "(" + a + " >= " + b + ")";
      case "and": return "((" + a + ") && (" + b + "))";
      case "or": return "((" + a + ") || (" + b + "))";
      case "xor": return "((bool)(" + a + ") != (bool)(" + b + "))";
      default: return "(" + a + " + " + b + ")";
    }
  },
  un(op, a) {
    return op === "not" ? "(!(" + a + "))" : "(-(" + a + "))";
  },
  ternary: (c, a, b) => "((" + c + ") ? (" + a + ") : (" + b + "))",
  call: (name, args) => name + "(" + args.join(", ") + ")",
  fn(name, args) {
    const map = {
      sqrt: "std::sqrt", abs: "std::fabs", floor: "std::floor",
      ceil: "std::ceil", round: "_ngRound", sign: "_ngSign", exp: "std::exp",
      ln: "std::log", log10: "std::log10", sin: "std::sin", cos: "std::cos",
      tan: "std::tan", asin: "std::asin", acos: "std::acos", atan: "std::atan",
      min: "std::fmin", max: "std::fmax", atan2: "std::atan2",
      clamp: "_ngClamp", lerp: "_ngLerp", map: "_ngMap",
    };
    return (map[name] || name) + "(" + args.join(", ") + ")";
  },
  toStr: (x) => "_ngStr(" + x + ")",
  toNum: (x) => "_ngToNum(" + x + ")",
  toBool: (x) => "_ngToBool(" + x + ")",
  isValid: (x) => "_ngIsValid(" + x + ")",
  len: (x) => "((double)(" + x + ").size())",
  at: (x, i) => "_ngAt(" + x + ", " + i + ")",
  slice: (x, a, b) => "_ngSlice(" + x + ", " + a + ", " + b + ")",
  join: (x, s) => "_ngJoin(" + x + ", " + s + ")",
  contains: (x, i) => "_ngContains(" + x + ", " + i + ")",
  indexOf: (x, i) => "_ngIndexOfVec(" + x + ", " + i + ")",
  sum: (x) => "_ngSum(" + x + ")",
  minOf: (x) => "_ngMinVec(" + x + ")",
  maxOf: (x) => "_ngMaxVec(" + x + ")",
  reverse: (x) => "_ngReverse(" + x + ")",
  sort: (x) => "_ngSort(" + x + ")",
  arrConcat: (a, b) => "_ngConcatVec(" + a + ", " + b + ")",
  arr: (items) => "std::vector<double>{" + items.join(", ") + "}",
  obj: (pairs) =>
    "std::map<std::string,double>{" +
    pairs.map((p) => "{" + p[0] + ", " + p[1] + "}").join(", ") +
    "}",
  get: (o, k) => "_ngGet(" + o + ", " + k + ")",
  has: (o, k) => "_ngHas(" + o + ", " + k + ")",
  keys: (o) => "_ngKeys(" + o + ")",
  values: (o) => "_ngValues(" + o + ")",
  strLen: (x) => "((double)_ngStr(" + x + ").size())",
  strUpper: (x) => "_ngUpper(_ngStr(" + x + "))",
  strLower: (x) => "_ngLower(_ngStr(" + x + "))",
  strSub: (x, a, b) => "_ngSub(_ngStr(" + x + "), " + a + ", " + b + ")",
  strSplit: (x, s) => "_ngSplit(_ngStr(" + x + "), " + s + ")",
  strReplace: (x, a, b) => "_ngReplace(_ngStr(" + x + "), " + a + ", " + b + ")",
  strTrim: (x) => "_ngTrim(_ngStr(" + x + "))",
  strIndexOf: (x, n) => "_ngIndexOfStr(_ngStr(" + x + "), " + n + ")",
  strCharAt: (x, i) => "_ngCharAt(_ngStr(" + x + "), " + i + ")",
  time: () => "_ngTime()",
  randomUnit: () => "_ngRand()",
  randomRange: (a, b) => "(" + a + " + _ngRand() * (" + b + " - " + a + "))",
  randomInt: (a, b) =>
    "std::floor(" + a + " + _ngRand() * ((" + b + ") - (" + a + ") + 1))",
  print: (x) => 'std::cout << _ngStr(' + x + ') << "\\n";',
  warn: (x) => 'std::cerr << "WARN: " << _ngStr(' + x + ') << "\\n";',
  errorOut: (x) => 'std::cerr << "ERROR: " << _ngStr(' + x + ') << "\\n";',
  clear: () => 'std::cout << "\\033[2J\\033[H";',
  decl: (name, expr, type) => cgCppType(type) + " " + name + " = " + expr + ";",
  assign: (name, expr) => name + " = " + expr + ";",
  exprStmt: (x) => x + ";",
  ret: (x) => "return " + x + ";",
  ifOpen: (c) => "if (" + c + ") {",
  elseIfOpen: (c) => "} else if (" + c + ") {",
  elseOpen: () => "} else {",
  whileOpen: (c) => "while (" + c + ") {",
  forOpen: (v, a, b, inclusive) =>
    "for (double " + v + " = " + a + "; " + v + (inclusive ? " <= " : " < ") + b + "; " + v + " += 1) {",
  breakLoop: () => "break;",
  clearList: (name) => name + ".clear();",
  pickGate: (used, count, random, loop, start) =>
    "_ngPick(" + [used, count, random, loop, start].join(", ") + ")",
  foreachOpen: (arr, item, idx, id) => [
    "auto _arr" + id + " = " + arr + ";",
    "for (size_t " + idx + " = 0; " + idx + " < _arr" + id + ".size(); ++" + idx + ") {",
    "double " + item + " = _arr" + id + "[" + idx + "];",
  ],
  foreachPost: () => [],
  blockClose: () => "}",
  fnOpen(name, params, fn) {
    const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
    const retType =
      outs.length === 0
        ? "void"
        : outs.length === 1
          ? cgCppType(outs[0].type)
          : "std::map<std::string,double>";
    const ps = params
      .map((p) => cgCppType(p.type) + " " + cgSafeName(p.name))
      .join(", ");
    return retType + " " + name + "(" + ps + ") {";
  },
  fnClose: () => "}",
  fnNoReturn: () => "return;",
  mainOpen: () => "int main() {",
  mainClose: () => "return 0;\n}",
  emptyBody: () => ";",
  localDecls: (ctx) =>
    ctx.flowVars.map((v) =>
      v.kind === "list"
        ? "std::vector<int> " + v.name + ";"
        : v.kind === "bool"
          ? "bool " + v.name + " = false;"
          : "double " + v.name + " = 0;",
    ),
  castInt: (x) => "((int)(" + x + "))",
  arrayPush: (a, x) => a + ".push_back(" + x + ");",
  arraySet: (a, i, x) =>
    "if (" + i + " >= 0 && " + i + " < (double)" + a + ".size()) " + a + "[(size_t)(" + i + ")] = " + x + ";",
  arrayPop: (a) => "if (!" + a + ".empty()) " + a + ".pop_back();",
  objectSet: (o, k, x) => o + "[" + k + "] = " + x + ";",
  generate: () => cgGenerateFor(CPP_PROFILE),
};

// ============================================================
// PSEUDOCODE
// ============================================================
const PSEUDO_PROFILE = {
  id: "pseudocode",
  label: "Pseudocode",
  ext: "txt",
  header(warnings) {
    const lines = ["# Pseudocode generated by Nodegroid"];
    if (warnings.length) {
      lines.push("# WARNINGS:");
      for (const w of warnings) lines.push("# - " + w);
    }
    lines.push("");
    return lines;
  },
  comment: (s) => "# " + s,
  raw: (s) => String(s),
  nil: () => "0",
  num: (n) => String(n),
  strLit: (s) => JSON.stringify(String(s)),
  boolLit: (b) => (b ? "true" : "false"),
  const: (k) => (k === "PI" ? "PI" : "E"),
  lit(v, t) {
    if (v === undefined || v === null) return t === PIN_STRING ? '""' : "0";
    if (t === PIN_STRING || typeof v === "string")
      return JSON.stringify(String(v));
    if (t === PIN_BOOLEAN || typeof v === "boolean") return v ? "true" : "false";
    if (Array.isArray(v)) return "[" + v.join(", ") + "]";
    if (typeof v === "object")
      return (
        "{" +
        Object.keys(v)
          .map((k) => k + ": " + v[k])
          .join(", ") +
        "}"
      );
    return String(Number(v));
  },
  bin(op, a, b) {
    const map = {
      add: "+", sub: "-", mul: "*", div: "/", mod: "MOD", pow: "^",
      eq: "=", ne: "<>", lt: "<", gt: ">", le: "<=", ge: ">=",
      and: "AND", or: "OR", xor: "XOR",
    };
    return "(" + a + " " + (map[op] || "+") + " " + b + ")";
  },
  un(op, a) {
    return op === "not" ? "(NOT " + a + ")" : "(-" + a + ")";
  },
  ternary: (c, a, b) => "(" + a + " IF " + c + " ELSE " + b + ")",
  call: (name, args) => name + "(" + args.join(", ") + ")",
  fn(name, args) {
    const map = {
      sqrt: "SQRT", abs: "ABS", floor: "FLOOR", ceil: "CEIL", round: "ROUND",
      sign: "SIGN", exp: "EXP", ln: "LN", log10: "LOG10", sin: "SIN",
      cos: "COS", tan: "TAN", asin: "ASIN", acos: "ACOS", atan: "ATAN",
      min: "MIN", max: "MAX", atan2: "ATAN2", clamp: "CLAMP", lerp: "LERP",
      map: "MAP",
    };
    return (map[name] || name.toUpperCase()) + "(" + args.join(", ") + ")";
  },
  toStr: (x) => "TEXT(" + x + ")",
  toNum: (x) => "NUMBER(" + x + ")",
  toBool: (x) => "BOOLEAN(" + x + ")",
  isValid: (x) => "IS_VALID(" + x + ")",
  len: (x) => "LENGTH(" + x + ")",
  at: (x, i) => x + "[" + i + "]",
  slice: (x, a, b) => "SLICE(" + x + ", " + a + ", " + b + ")",
  join: (x, s) => "JOIN(" + x + ", " + s + ")",
  contains: (x, i) => "CONTAINS(" + x + ", " + i + ")",
  indexOf: (x, i) => "INDEX_OF(" + x + ", " + i + ")",
  sum: (x) => "SUM(" + x + ")",
  minOf: (x) => "MIN_OF(" + x + ")",
  maxOf: (x) => "MAX_OF(" + x + ")",
  reverse: (x) => "REVERSE(" + x + ")",
  sort: (x) => "SORT(" + x + ")",
  arrConcat: (a, b) => "CONCAT(" + a + ", " + b + ")",
  arr: (items) => "[" + items.join(", ") + "]",
  obj: (pairs) =>
    "{" + pairs.map((p) => p[0] + ": " + p[1]).join(", ") + "}",
  get: (o, k) => "GET(" + o + ", " + k + ")",
  has: (o, k) => "HAS(" + o + ", " + k + ")",
  keys: (o) => "KEYS(" + o + ")",
  values: (o) => "VALUES(" + o + ")",
  strLen: (x) => "LENGTH(TEXT(" + x + "))",
  strUpper: (x) => "UPPER(" + x + ")",
  strLower: (x) => "LOWER(" + x + ")",
  strSub: (x, a, b) => "SUBSTRING(" + x + ", " + a + ", " + b + ")",
  strSplit: (x, s) => "SPLIT(" + x + ", " + s + ")",
  strReplace: (x, a, b) => "REPLACE(" + x + ", " + a + ", " + b + ")",
  strTrim: (x) => "TRIM(" + x + ")",
  strIndexOf: (x, n) => "INDEX_OF(" + x + ", " + n + ")",
  strCharAt: (x, i) => "CHAR_AT(" + x + ", " + i + ")",
  time: () => "TIME()",
  randomUnit: () => "RANDOM()",
  randomRange: (a, b) => "RANDOM(" + a + ", " + b + ")",
  randomInt: (a, b) => "RANDOM_INT(" + a + ", " + b + ")",
  print: (x) => "PRINT " + x,
  warn: (x) => "PRINT_WARNING " + x,
  errorOut: (x) => "PRINT_ERROR " + x,
  clear: () => "CLEAR_OUTPUT",
  decl: (name, expr) => "SET " + name + " = " + expr,
  assign: (name, expr) => "SET " + name + " = " + expr,
  exprStmt: (x) => x,
  ret: (x) => "RETURN " + x,
  ifOpen: (c) => "IF " + c + " THEN",
  elseIfOpen: (c) => "ELSE IF " + c + " THEN",
  elseOpen: () => "ELSE",
  whileOpen: (c) => "WHILE " + c + " DO",
  forOpen: (v, a, b, inclusive) =>
    "FOR " + v + " = " + a + " TO " + (inclusive ? b : "(" + b + ") - 1") + " DO",
  breakLoop: () => "BREAK",
  clearList: (name) => "CLEAR " + name,
  pickGate: (used, count, random, loop, start) =>
    "NEXT_OUTPUT(" + [used, count, random, loop, start].join(", ") + ")",
  foreachOpen: (arr, item, idx) => [
    "SET " + idx + " = 0",
    "FOR EACH " + item + " AT " + idx + " IN " + arr + " DO",
  ],
  foreachPost: (item, idx) => ["SET " + idx + " = " + idx + " + 1"],
  blockClose(kind) {
    const map = { if: "END IF", for: "END FOR", while: "END WHILE", foreach: "END FOR", switch: "END IF" };
    return map[kind] || "END";
  },
  fnOpen: (name, params) =>
    "FUNCTION " + name + "(" + params.map((p) => cgSafeName(p.name)).join(", ") + ")",
  fnClose: () => "END FUNCTION",
  fnNoReturn: () => "RETURN",
  mainOpen: () => "BEGIN",
  mainClose: () => "END",
  emptyBody: () => "# (empty)",
  localDecls: (ctx) =>
    ctx.flowVars.map(
      (v) =>
        "SET " + v.name + " = " + { bool: "false", number: "0", list: "[]" }[v.kind],
    ),
  castInt: (x) => "INT(" + x + ")",
  arrayPush: (a, x) => "PUSH " + a + ", " + x,
  arraySet: (a, i, x) => "SET " + a + "[" + i + "] = " + x,
  arrayPop: (a) => "POP " + a,
  objectSet: (o, k, x) => "SET " + o + "[" + k + "] = " + x,
  generate: () => cgGenerateFor(PSEUDO_PROFILE),
};

CODEGEN_TARGETS.pseudocode = PSEUDO_PROFILE;
CODEGEN_TARGETS.python = PYTHON_PROFILE;
CODEGEN_TARGETS.cpp = CPP_PROFILE;

