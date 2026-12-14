// @anchor(arch) #8 dc7ecd37-0400-43ad-af9b-73a8a6cda2c7 | User-defined functions | FunctionRec, collapse-to-function and graph navigation for calls.
// ============================================================
// FUNCTIONS — registry + Collapse-to-Function
// ============================================================
//
// Each function has its own graph (nodes + connections) and a set
// of derived input/output pins. Inside the graph, two synthetic
// boundary nodes (function_input, function_output) represent the
// pins as data sources and sinks.
// ============================================================

const functions = new Map(); // funcId -> FunctionRec
let nextFunctionId = 1;
function setNextFunctionId(n) {
  nextFunctionId = Math.max(1, n | 0);
}

class FunctionRec {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    this.inputPins = []; // [{ name, type }]
    this.outputPins = []; // [{ name, type }]
    this.graph = { id: "fn_" + id, name, nodes: [], connections: [] };
    this.inputNodeId = null; // id of the function_input node inside this.graph
    this.outputNodeId = null; // id of the function_output node inside this.graph
  }
  callDef() {
    return {
      title: this.name,
      category: "Functions",
      color: "#673AB7",
      in: this.inputPins.map((p) => ({
        name: p.name,
        type: p.type,
        default: defaultForPinType(p.type),
      })),
      out: this.outputPins.map((p) => ({ name: p.name, type: p.type })),
      isFunctionNode: "call",
    };
  }
  inputNodeDef() {
    // The function_input node provides the values of the function's params
    // as outputs to be wired downstream inside the function graph.
    return {
      title: "▸ " + this.name + " (in)",
      category: "Functions",
      color: "#03A9F4",
      in: [],
      out: this.inputPins.map((p) => ({ name: p.name, type: p.type })),
      isFunctionNode: "input",
    };
  }
  outputNodeDef() {
    // The function_output node consumes values to return.
    return {
      title: this.name + " (out) ▸",
      category: "Functions",
      color: "#F44336",
      in: this.outputPins.map((p) => ({
        name: p.name,
        type: p.type,
        default: defaultForPinType(p.type),
      })),
      out: [],
      isFunctionNode: "output",
    };
  }
}

function getFunctionById(id) {
  return functions.get(id) || null;
}

function safeFunctionName(base) {
  let s = String(base || "").replace(/[^A-Za-z0-9_]/g, "_");
  if (!s) s = "fn";
  if (/^[0-9]/.test(s)) s = "_" + s;
  return s;
}

function uniqueFunctionName(base) {
  base = base || "func";
  let candidate = base;
  let n = 2;
  while (Array.from(functions.values()).some((f) => f.name === candidate)) {
    candidate = base + n;
    n++;
  }
  return candidate;
}

function renameFunction(id, newName) {
  const fn = functions.get(id);
  if (!fn) return;
  newName = safeFunctionName(newName);
  if (
    Array.from(functions.values()).some((f) => f !== fn && f.name === newName)
  )
    return;
  fn.name = newName;
  fn.graph.name = newName;
  // Re-layout any function_call/input/output nodes referencing this function
  if (typeof relayoutFunctionNodes === "function") relayoutFunctionNodes(id);
  if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
  if (typeof refreshBreadcrumb === "function") refreshBreadcrumb();
}

function deleteFunction(id) {
  const fn = functions.get(id);
  if (!fn) return;
  // Remove all function_call nodes pointing to this function across all graphs
  if (typeof removeFunctionCallNodes === "function")
    removeFunctionCallNodes(id);
  // Locals are owned by the function graph; deleting it deletes them.
  if (typeof deleteVariablesForGraph === "function")
    deleteVariablesForGraph(fn.graph.id);
  functions.delete(id);
  if (typeof refreshVariablePanel === "function") refreshVariablePanel();
  if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
  if (typeof refreshBreadcrumb === "function") refreshBreadcrumb();
}

// ============================================================
// COLLAPSE TO FUNCTION
// ============================================================
//
// Given a Set of selected node ids in the current graph:
//   1. Compute boundary connections (incoming, outgoing, internal).
//   2. Move selected nodes + internal connections into a new function graph.
//   3. Synthesize FunctionInput / FunctionOutput nodes.
//   4. Replace the selection in the outer graph with a function_call node.
//   5. Re-wire boundary connections through the call node.
//
// Returns { ok: true, funcId } on success, { ok: false, error } on rejection.
// ============================================================

function collapseToFunction(graph, selectedIds, suggestedName) {
  if (selectedIds.size < 1) {
    return { ok: false, error: "Select at least one node to collapse." };
  }

  const selected = graph.nodes.filter((n) => selectedIds.has(n.id));
  // Disallow collapsing meta nodes
  for (const n of selected) {
    if (
      n.type === "entry" ||
      n.type === "function_input" ||
      n.type === "function_output"
    ) {
      return {
        ok: false,
        error: "Cannot collapse Entry or Function Input/Output nodes.",
      };
    }
  }

  const internal = [];
  const incoming = [];
  const outgoing = [];
  for (const c of graph.connections) {
    const fromIn = selectedIds.has(c.fromNodeId);
    const toIn = selectedIds.has(c.toNodeId);
    if (fromIn && toIn) internal.push(c);
    else if (!fromIn && toIn) incoming.push(c);
    else if (fromIn && !toIn) outgoing.push(c);
  }

  // Boundary wires share a function pin when they share a key. Data wires are
  // grouped by source. Exec wires are grouped by destination: several may merge
  // into one target.
  const sourcePin = (c) => {
    const src = graph.nodes.find((n) => n.id === c.fromNodeId);
    return src && src.def().out[c.fromPin];
  };
  const isExecWire = (c) => {
    const pin = sourcePin(c);
    return !!pin && pin.type === PIN_EXEC;
  };
  const boundaryKey = (c) =>
    isExecWire(c)
      ? "exec>" + c.toNodeId + "#" + c.toPin
      : c.fromNodeId + "#" + c.fromPin;
  const keys = new Map(); // connection -> key, computed before nodes move
  for (const c of incoming.concat(outgoing)) keys.set(c, boundaryKey(c));

  // A function has at most one exec way in and one way out.
  const execCount = (wires) =>
    new Set(wires.filter(isExecWire).map((c) => keys.get(c))).size;
  const entries = execCount(incoming);
  const exits = execCount(outgoing);
  if (entries > 1 || exits > 1) {
    return {
      ok: false,
      error:
        "Cannot collapse: the selection has " +
        entries +
        " exec entries and " +
        exits +
        " exec exits. A function has at most one of each.",
    };
  }
  const impure = entries + exits > 0;

  // One pin per key; the exec pin, wired or not, always comes first.
  const derivePins = (wires, dataName) => {
    const pins = impure ? [{ name: "exec", type: PIN_EXEC }] : [];
    const indexByKey = new Map();
    for (const c of wires) {
      const key = keys.get(c);
      if (indexByKey.has(key)) continue;
      const pin = sourcePin(c);
      if (!pin) continue;
      if (pin.type === PIN_EXEC) {
        indexByKey.set(key, 0);
        continue;
      }
      const name = uniqueName(
        signatureName(pin.name || dataName),
        pins.map((p) => p.name),
      );
      pins.push({ name, type: pin.type });
      indexByKey.set(key, pins.length - 1);
    }
    return { pins, indexByKey };
  };
  const inputs = derivePins(incoming, "in");
  const outputs = derivePins(outgoing, "out");
  const incomingPinIdx = inputs.indexByKey;
  const outgoingPinIdx = outputs.indexByKey;

  // Create function record
  const id = nextFunctionId++;
  const fname = uniqueFunctionName(
    safeFunctionName(suggestedName) || "func" + id,
  );
  const fn = new FunctionRec(id, fname);
  fn.inputPins = inputs.pins;
  fn.outputPins = outputs.pins;
  functions.set(id, fn);

  // Compute centroid of selection for placement
  let cx = 0,
    cy = 0;
  for (const n of selected) {
    cx += n.x + n.w / 2;
    cy += n.y + n.h / 2;
  }
  cx /= selected.length;
  cy /= selected.length;

  // Move selected nodes into the function graph
  for (const n of selected) {
    const i = graph.nodes.indexOf(n);
    if (i !== -1) graph.nodes.splice(i, 1);
    fn.graph.nodes.push(n);
  }
  // Translate inside coordinates so they start near origin (visual cleanup)
  let minX = Infinity,
    minY = Infinity;
  for (const n of fn.graph.nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
  }
  const dx = 320 - minX,
    dy = 200 - minY;
  for (const n of fn.graph.nodes) {
    n.x += dx;
    n.y += dy;
  }

  // Compute insider bounding box for boundary node placement
  let bMinX = Infinity,
    bMinY = Infinity,
    bMaxX = -Infinity,
    bMaxY = -Infinity;
  for (const n of fn.graph.nodes) {
    if (n.x < bMinX) bMinX = n.x;
    if (n.y < bMinY) bMinY = n.y;
    if (n.x + n.w > bMaxX) bMaxX = n.x + n.w;
    if (n.y + n.h > bMaxY) bMaxY = n.y + n.h;
  }
  if (!isFinite(bMinX)) {
    bMinX = 200;
    bMinY = 200;
    bMaxX = 400;
    bMaxY = 300;
  }

  // Create boundary nodes (FunctionInput / FunctionOutput) inside the function graph
  const fInputNode = new GNode(
    "function_input",
    bMinX - 280,
    (bMinY + bMaxY) / 2 - 40,
    { funcId: id },
  );
  const fOutputNode = new GNode(
    "function_output",
    bMaxX + 80,
    (bMinY + bMaxY) / 2 - 40,
    { funcId: id },
  );
  fn.inputNodeId = fInputNode.id;
  fn.outputNodeId = fOutputNode.id;
  fn.graph.nodes.push(fInputNode, fOutputNode);

  // Move internal connections into function graph
  for (const c of internal) {
    const i = graph.connections.indexOf(c);
    if (i !== -1) graph.connections.splice(i, 1);
    fn.graph.connections.push(c);
  }

  // Inside graph: wire FunctionInput.outputPin -> original inside destination
  // (multiple inside destinations may share the same outer source — fan out)
  for (const c of incoming) {
    const key = keys.get(c);
    const pinIdx = incomingPinIdx.get(key);
    if (pinIdx == null) continue;
    const wired = fn.graph.connections.some(
      (x) =>
        x.fromNodeId === fInputNode.id &&
        x.fromPin === pinIdx &&
        x.toNodeId === c.toNodeId &&
        x.toPin === c.toPin,
    );
    if (wired) continue;
    fn.graph.connections.push(
      new GConnection(fInputNode.id, pinIdx, c.toNodeId, c.toPin),
    );
  }

  // Inside graph: wire inside source -> FunctionOutput.inputPin
  for (const c of outgoing) {
    const key = keys.get(c);
    const pinIdx = outgoingPinIdx.get(key);
    if (pinIdx == null) continue;
    fn.graph.connections.push(
      new GConnection(c.fromNodeId, c.fromPin, fOutputNode.id, pinIdx),
    );
  }

  // Outer graph: place a function_call node at centroid
  const callNode = new GNode("function_call", cx - 90, cy - 30, { funcId: id });
  graph.nodes.push(callNode);

  // Outer graph: re-wire boundary connections through the call node
  // For incoming: original c (outerSrc -> originalInsideTarget) becomes outerSrc -> callNode.input[pinIdx]
  for (const c of incoming) {
    const key = keys.get(c);
    const pinIdx = incomingPinIdx.get(key);
    if (pinIdx == null) continue;
    // Avoid duplicate outer connections when multiple incomings share the same outer source
    const exists = graph.connections.some(
      (x) =>
        x.fromNodeId === c.fromNodeId &&
        x.fromPin === c.fromPin &&
        x.toNodeId === callNode.id &&
        x.toPin === pinIdx,
    );
    if (!exists) {
      graph.connections.push(
        new GConnection(c.fromNodeId, c.fromPin, callNode.id, pinIdx),
      );
    }
    // Remove the original cross-graph connection
    const i = graph.connections.indexOf(c);
    if (i !== -1) graph.connections.splice(i, 1);
  }
  // For outgoing: original c (insideSrc -> outerTarget) becomes callNode.output[pinIdx] -> outerTarget
  for (const c of outgoing) {
    const key = keys.get(c);
    const pinIdx = outgoingPinIdx.get(key);
    if (pinIdx == null) continue;
    const wired = graph.connections.some(
      (x) =>
        x.fromNodeId === callNode.id &&
        x.fromPin === pinIdx &&
        x.toNodeId === c.toNodeId &&
        x.toPin === c.toPin,
    );
    if (!wired) {
      graph.connections.push(
        new GConnection(callNode.id, pinIdx, c.toNodeId, c.toPin),
      );
    }
    const i = graph.connections.indexOf(c);
    if (i !== -1) graph.connections.splice(i, 1);
  }

  return { ok: true, funcId: id, callNodeId: callNode.id };
}

function uniqueName(base, existing) {
  if (!existing.includes(base)) return base;
  let n = 2;
  while (existing.includes(base + n)) n++;
  return base + n;
}

// ============================================================
// SIGNATURE EDITING
// ============================================================
//
// A function is "pure" when it has no exec pins; otherwise it has one exec
// input and one exec output. Editing covers data pins only.
// ============================================================

// Reserved (or shadowing) in at least one export target.
const CODE_RESERVED_WORDS = new Set(
  "abs and arguments as assert async auto await bool break case catch char class const continue debugger def default del delete do double elif else enum eval except export extends extern false False final finally float for from function global goto if implements import in instanceof int interface is lambda len let long main math max min namespace new None nonlocal not null operator or pass private protected public raise range register return short signed sizeof static std str struct super switch template this throw True true try typedef typeof typename undefined union unsigned using var virtual void volatile while with yield".split(
    " ",
  ),
);

const SIGNATURE_SIDES = {
  in: { pins: "inputPins", tests: "inputs", base: "value" },
  out: { pins: "outputPins", tests: "expected", base: "result" },
};

function signatureName(base) {
  return safeFunctionName(base || "value");
}

// Parameter name in generated code: never a keyword, variable or function name.
function fnParamName(fn, pinName) {
  let name = signatureName(pinName);
  const taken = (n) =>
    CODE_RESERVED_WORDS.has(n) ||
    (n !== pinName && fn.inputPins.some((p) => p.name === n)) ||
    Array.from(functions.values()).some((f) => f.name === n) ||
    (typeof variables !== "undefined" &&
      variables.some((v) => variableCodegenName(v) === n));
  while (taken(name)) name += "_";
  return name;
}

function isPureFunction(fn) {
  return !fn.inputPins.some((p) => p.type === PIN_EXEC);
}

// Every graph that can hold a node of some function.
function functionNodeGraphs() {
  const graphs = Array.from(functions.values(), (f) => f.graph);
  if (typeof mainGraph !== "undefined") graphs.unshift(mainGraph);
  return graphs;
}

// Replace a function's pins, carrying wires and input defaults along.
// maps.in / maps.out take an old pin index to its new one (-1 drops it).
function setFunctionSignature(fn, inputPins, outputPins, maps) {
  maps = maps || {};
  const before = { in: fn.inputPins, out: fn.outputPins };
  const graphs = functionNodeGraphs();
  for (const graph of graphs) {
    for (const node of graph.nodes) {
      const base = NODE_DEFS[node.type];
      const kind = base && base.isFunctionNode;
      if (!kind || node.funcId !== fn.id) continue;
      // setNodePins reads the old layout first, so restore it per node.
      fn.inputPins = before.in;
      fn.outputPins = before.out;
      setNodePins(
        graph,
        node,
        () => {
          fn.inputPins = inputPins;
          fn.outputPins = outputPins;
        },
        kind === "call"
          ? maps
          : kind === "input"
            ? { out: maps.in }
            : { in: maps.out },
      );
    }
  }
  fn.inputPins = inputPins;
  fn.outputPins = outputPins;
  // A retype can leave wires that no longer fit.
  if (typeof revalidateGraphConnections === "function")
    graphs.forEach(revalidateGraphConnections);
  if (typeof TEST_BENCH !== "undefined")
    TEST_BENCH.results = TEST_BENCH.results.filter((r) => r.fnId !== fn.id);
}

function setSidePins(fn, side, pins, map) {
  setFunctionSignature(
    fn,
    side === "in" ? pins : fn.inputPins,
    side === "out" ? pins : fn.outputPins,
    { [side]: map },
  );
}

// Apply `update` to the pin-keyed values of every golden test on one side.
function updateTestValues(fn, side, update) {
  const field = SIGNATURE_SIDES[side].tests;
  const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
  for (const test of fn.tests || []) {
    let values = test[field];
    // A lone output may store its expected value unwrapped.
    const isMap =
      values &&
      typeof values === "object" &&
      outs.some((p) => Object.prototype.hasOwnProperty.call(values, p.name));
    const empty =
      values === undefined ||
      (!!values &&
        typeof values === "object" &&
        !Array.isArray(values) &&
        !Object.keys(values).length);
    if (side === "out" && !isMap && !empty && outs.length === 1)
      values = { [outs[0].name]: values };
    test[field] = values && typeof values === "object" ? values : {};
    update(test[field]);
  }
}

function addSignaturePin(fn, side) {
  const s = SIGNATURE_SIDES[side];
  const pins = fn[s.pins];
  const name = uniqueName(
    s.base,
    pins.map((p) => p.name),
  );
  // Existing tests get a value for a new input, but no expectation for a new output.
  updateTestValues(fn, side, (values) => {
    if (side === "in") values[name] = defaultForPinType(PIN_NUMBER);
  });
  setSidePins(fn, side, pins.concat({ name, type: PIN_NUMBER }));
  return name;
}

function removeSignaturePin(fn, side, index) {
  const pins = fn[SIGNATURE_SIDES[side].pins];
  const pin = pins[index];
  if (!pin || pin.type === PIN_EXEC) return false;
  updateTestValues(fn, side, (values) => delete values[pin.name]);
  setSidePins(
    fn,
    side,
    pins.filter((_, i) => i !== index),
    (i) => (i < index ? i : i === index ? -1 : i - 1),
  );
  return true;
}

// Swap with the previous (delta -1) or next (delta 1) data pin.
function moveSignaturePin(fn, side, index, delta) {
  const pins = fn[SIGNATURE_SIDES[side].pins];
  const other = index + delta;
  if (!pins[index] || pins[index].type === PIN_EXEC) return false;
  if (!pins[other] || pins[other].type === PIN_EXEC) return false;
  const next = pins.slice();
  next[index] = pins[other];
  next[other] = pins[index];
  setSidePins(fn, side, next, (i) =>
    i === index ? other : i === other ? index : i,
  );
  return true;
}

function renameSignaturePin(fn, side, index, newName) {
  const pins = fn[SIGNATURE_SIDES[side].pins];
  const pin = pins[index];
  if (!pin || pin.type === PIN_EXEC) return false;
  const name = uniqueName(
    signatureName(newName),
    pins.filter((_, i) => i !== index).map((p) => p.name),
  );
  if (name === pin.name) return true;
  updateTestValues(fn, side, (values) => {
    if (!Object.prototype.hasOwnProperty.call(values, pin.name)) return;
    values[name] = values[pin.name];
    delete values[pin.name];
  });
  setSidePins(
    fn,
    side,
    pins.map((p, i) => (i === index ? { name, type: p.type } : p)),
  );
  return true;
}

function retypeSignaturePin(fn, side, index, type) {
  const pins = fn[SIGNATURE_SIDES[side].pins];
  const pin = pins[index];
  if (!pin || pin.type === PIN_EXEC || type === PIN_EXEC) return false;
  if (pin.type === type) return true;
  updateTestValues(fn, side, (values) => {
    if (Object.prototype.hasOwnProperty.call(values, pin.name))
      values[pin.name] = defaultForPinType(type);
  });
  // Drop stored defaults of the old type so the new type's default is seeded.
  const owner = side === "in" ? "function_call" : "function_output";
  for (const graph of functionNodeGraphs())
    for (const node of graph.nodes)
      if (node.type === owner && node.funcId === fn.id)
        delete node.inputDefaults[pin.name];
  setSidePins(
    fn,
    side,
    pins.map((p, i) => (i === index ? { name: p.name, type } : p)),
  );
  return true;
}

function setFunctionPure(fn, pure) {
  if (pure === isPureFunction(fn)) return;
  const data = (pins) => pins.filter((p) => p.type !== PIN_EXEC);
  if (pure) {
    const dropExec = (pins) => {
      let next = 0;
      const map = pins.map((p) => (p.type === PIN_EXEC ? -1 : next++));
      return (i) => map[i];
    };
    setFunctionSignature(fn, data(fn.inputPins), data(fn.outputPins), {
      in: dropExec(fn.inputPins),
      out: dropExec(fn.outputPins),
    });
    return;
  }
  const addExec = (pins) =>
    [
      {
        name: uniqueName(
          "exec",
          data(pins).map((p) => p.name),
        ),
        type: PIN_EXEC,
      },
    ].concat(data(pins));
  const shift = (i) => i + 1;
  setFunctionSignature(fn, addExec(fn.inputPins), addExec(fn.outputPins), {
    in: shift,
    out: shift,
  });
  const has = (id) => fn.graph.nodes.some((n) => n.id === id);
  if (has(fn.inputNodeId) && has(fn.outputNodeId))
    fn.graph.connections.push(
      new GConnection(fn.inputNodeId, 0, fn.outputNodeId, 0),
    );
}

// A registered function holding its two boundary nodes and no wires.
function newFunctionRec(name, inputPins, outputPins) {
  const id = nextFunctionId++;
  const fn = new FunctionRec(
    id,
    uniqueFunctionName(safeFunctionName(name || "Function" + id)),
  );
  fn.inputPins = inputPins;
  fn.outputPins = outputPins;
  functions.set(id, fn);
  const input = new GNode("function_input", 80, 200, { funcId: id });
  const output = new GNode("function_output", 520, 200, { funcId: id });
  fn.inputNodeId = input.id;
  fn.outputNodeId = output.id;
  fn.graph.nodes.push(input, output);
  return fn;
}

// An empty, impure function: input wired straight to output.
function createFunction(name) {
  const fn = newFunctionRec(
    name,
    [{ name: "exec", type: PIN_EXEC }],
    [{ name: "exec", type: PIN_EXEC }],
  );
  fn.graph.connections.push(
    new GConnection(fn.inputNodeId, 0, fn.outputNodeId, 0),
  );
  return fn;
}

// ============================================================
// EXPAND NODE — replace a call with a copy of the function body
// ============================================================

// Flow nodes whose memory resets on every call, which an inline copy would not.
const PER_CALL_FLOW = new Set([
  "do_once",
  "do_n",
  "flip_flop",
  "multi_gate",
  "gate_flow",
]);

function execWireFrom(graph, nodeId, outIdx) {
  return graph.connections.find(
    (c) => c.fromNodeId === nodeId && c.fromPin === outIdx,
  );
}

// Whether exec can get from one output pin to a node. The starting node is not
// walked through again (a loop's Break leads back to it).
function execCanReach(graph, from, outIdx, targetId) {
  const seen = new Set([from.id]);
  const queue = [execWireFrom(graph, from.id, outIdx)];
  while (queue.length) {
    const wire = queue.pop();
    if (!wire) continue;
    if (wire.toNodeId === targetId) return true;
    if (seen.has(wire.toNodeId)) continue;
    seen.add(wire.toNodeId);
    const node = graph.nodes.find((n) => n.id === wire.toNodeId);
    if (!node) continue;
    node.def().out.forEach((pin, i) => {
      if (pin.type === PIN_EXEC)
        queue.push(execWireFrom(graph, node.id, i));
    });
  }
  return false;
}

// True when every path from this exec output ends at the function's output, so
// whatever followed the call still runs after it is expanded.
function alwaysReturns(fn, from, outIdx, memo) {
  const wire = execWireFrom(fn.graph, from.id, outIdx);
  if (!wire) return false;
  if (wire.toNodeId === fn.outputNodeId) return true;
  const key = wire.toNodeId + "#" + wire.toPin;
  if (memo.has(key)) return memo.get(key);
  memo.set(key, false); // an exec loop-back never gets there
  const node = fn.graph.nodes.find((n) => n.id === wire.toNodeId);
  memo.set(key, !!node && nodeAlwaysReturns(fn, node, wire.toPin, memo));
  return memo.get(key);
}

function nodeAlwaysReturns(fn, node, toPin, memo) {
  const def = node.def();
  const outs = [];
  def.out.forEach((pin, i) => {
    if (pin.type === PIN_EXEC) outs.push(i);
  });
  const next = (i) => alwaysReturns(fn, node, i, memo);
  const reaches = (i) => execCanReach(fn.graph, node, i, fn.outputNodeId);
  if (node.fields && node.fields.disabled) {
    const primary = def.in.findIndex((p) => p.type === PIN_EXEC);
    return toPin === primary && outs.length > 0 && next(outs[0]);
  }
  if (!outs.length || node.type === "gate") return false;
  switch (node.type) {
    case "branch":
    case "switch":
    case "switch_string":
      return outs.every(next);
    case "forloop":
    case "whileloop":
    case "foreach":
      // [body, …, completed]: returning from inside a loop cannot be inlined.
      return !reaches(outs[0]) && next(outs[outs.length - 1]);
    case "sequence": {
      // Returning skips later outputs, so only the last wired one may return.
      const wired = outs.filter((i) => execWireFrom(fn.graph, node.id, i));
      const last = wired.pop();
      return last !== undefined && !wired.some(reaches) && next(last);
    }
    default:
      return next(outs[0]);
  }
}

// Why a call to fn cannot be replaced by its body (null when it can).
function expandBlocker(fn) {
  if (variablesForGraph(fn.graph).length) return "it has local variables";
  if (fn.graph.nodes.some((n) => n.type === "return_"))
    return "it uses Return";
  if (fn.graph.nodes.some((n) => PER_CALL_FLOW.has(n.type)))
    return "it has a flow node that resets on every call";
  if (isPureFunction(fn)) return null;
  const input = fn.graph.nodes.find((n) => n.id === fn.inputNodeId);
  const exec = input
    ? input.def().out.findIndex((p) => p.type === PIN_EXEC)
    : -1;
  return exec !== -1 && alwaysReturns(fn, input, exec, new Map())
    ? null
    : "not every exec path reaches its output";
}

// Returns { ok: true, nodeIds } or { ok: false, error }.
function expandFunctionCall(graph, call) {
  const fn = call && getFunctionById(call.funcId);
  if (!fn) return { ok: false, error: "The function no longer exists." };
  const fail = (why) => ({
    ok: false,
    error: "Cannot expand " + fn.name + ": " + why + ".",
  });
  if (call.locked) return fail("the call is locked");
  if (call.fields && call.fields.disabled) return fail("the call is bypassed");
  const blocker = expandBlocker(fn);
  if (blocker) return fail(blocker);

  const body = fn.graph.nodes.filter(
    (n) => n.id !== fn.inputNodeId && n.id !== fn.outputNodeId,
  );
  const minX = Math.min(...body.map((n) => n.x));
  const minY = Math.min(...body.map((n) => n.y));
  const copies = new Map(); // body node id -> its copy
  for (const node of body) {
    const data = serializeNode(node);
    data.id = nextNodeId++;
    data.x = call.x + node.x - minX;
    data.y = call.y + node.y - minY;
    copies.set(node.id, deserializeNode(data));
  }

  const wires = []; // { from, fromPin, to, toPin } with node objects
  const values = []; // { node, name, value } for pins left unwired
  const outer = (id) => graph.nodes.find((n) => n.id === id);
  const wire = (from, fromPin, to, toPin) =>
    wires.push({ from, fromPin, to, toPin });
  const into = graph.connections.filter(
    (c) => c.toNodeId === call.id && c.fromNodeId !== call.id,
  );
  const outOf = graph.connections.filter(
    (c) => c.fromNodeId === call.id && c.toNodeId !== call.id,
  );
  const isExecIn = (pin) => call.def().in[pin].type === PIN_EXEC;
  const isExecOut = (pin) => call.def().out[pin].type === PIN_EXEC;
  const after = outOf.find((c) => isExecOut(c.fromPin)); // one exec wire at most

  // What feeds a body data wire once the call is gone: a wire or a value.
  const sourceOf = (c) => {
    if (c.fromNodeId !== fn.inputNodeId)
      return { node: copies.get(c.fromNodeId), pin: c.fromPin };
    const given = into.find((x) => x.toPin === c.fromPin);
    if (given) return { node: outer(given.fromNodeId), pin: given.fromPin };
    const pin = call.def().in[c.fromPin];
    const stored = call.inputDefaults[pin.name];
    return { value: stored === undefined ? pin.default : stored };
  };
  const feed = (source, to, toPin) => {
    if (source.node) wire(source.node, source.pin, to, toPin);
    else
      values.push({
        node: to,
        name: to.def().in[toPin].name,
        value: source.value,
      });
  };

  // Exec into the call now enters the first body node, or what followed it.
  const input = fn.graph.nodes.find((n) => n.id === fn.inputNodeId);
  if (!isPureFunction(fn)) {
    const exec = input.def().out.findIndex((p) => p.type === PIN_EXEC);
    const first = execWireFrom(fn.graph, fn.inputNodeId, exec);
    const empty = first && first.toNodeId === fn.outputNodeId;
    const to = empty
      ? after && outer(after.toNodeId)
      : first && copies.get(first.toNodeId);
    const toPin = empty ? after && after.toPin : first && first.toPin;
    if (to)
      for (const c of into)
        if (isExecIn(c.toPin))
          wire(outer(c.fromNodeId), c.fromPin, to, toPin);
  }

  // Wires inside the body, and the body's way back out.
  for (const c of fn.graph.connections) {
    const source = fn.graph.nodes.find((n) => n.id === c.fromNodeId);
    const exec = source.def().out[c.fromPin].type === PIN_EXEC;
    if (c.toNodeId !== fn.outputNodeId) {
      if (!exec) feed(sourceOf(c), copies.get(c.toNodeId), c.toPin);
      else if (c.fromNodeId !== fn.inputNodeId)
        wire(copies.get(c.fromNodeId), c.fromPin, copies.get(c.toNodeId), c.toPin);
    } else if (exec && c.fromNodeId !== fn.inputNodeId && after) {
      wire(copies.get(c.fromNodeId), c.fromPin, outer(after.toNodeId), after.toPin);
    }
  }

  // Readers of the call's data outputs take what fed the output node.
  const output = fn.graph.nodes.find((n) => n.id === fn.outputNodeId);
  for (const c of outOf) {
    if (isExecOut(c.fromPin)) continue;
    const inner = fn.graph.connections.find(
      (x) => x.toNodeId === fn.outputNodeId && x.toPin === c.fromPin,
    );
    let source;
    if (inner) source = sourceOf(inner);
    else {
      const pin = output.def().in[c.fromPin];
      const stored = output.inputDefaults[pin.name];
      source = { value: stored === undefined ? pin.default : stored };
    }
    feed(source, outer(c.toNodeId), c.toPin);
  }

  const unfit = wires.some(
    (x) =>
      !pinTypesCompatible(x.from.def().out[x.fromPin], x.to.def().in[x.toPin]),
  );
  if (unfit) return fail("a wired value does not fit a pin inside it");

  for (let i = graph.connections.length - 1; i >= 0; i--) {
    const c = graph.connections[i];
    if (c.fromNodeId === call.id || c.toNodeId === call.id)
      graph.connections.splice(i, 1);
  }
  graph.nodes.splice(graph.nodes.indexOf(call), 1);
  graph.nodes.push(...copies.values());
  for (const x of wires)
    graph.connections.push(
      new GConnection(x.from.id, x.fromPin, x.to.id, x.toPin),
    );
  for (const v of values)
    v.node.inputDefaults[v.name] =
      v.value instanceof Set
        ? new Set(v.value)
        : v.value && typeof v.value === "object"
          ? JSON.parse(JSON.stringify(v.value))
          : v.value;
  return { ok: true, nodeIds: [...copies.values()].map((n) => n.id) };
}

// Re-layout any nodes referencing a function (called when function name/pins change)
function relayoutFunctionNodes(funcId) {
  const visit = (graph) => {
    for (const n of graph.nodes) {
      if (n.funcId === funcId) n.layout();
    }
  };
  if (typeof mainGraph !== "undefined") visit(mainGraph);
  for (const fn of functions.values()) visit(fn.graph);
}

// Remove all function_call nodes referencing a deleted function (across all graphs)
function removeFunctionCallNodes(funcId) {
  const visit = (graph) => {
    for (let i = graph.nodes.length - 1; i >= 0; i--) {
      const n = graph.nodes[i];
      if (n.type === "function_call" && n.funcId === funcId) {
        // remove connections touching this node
        for (let j = graph.connections.length - 1; j >= 0; j--) {
          if (
            graph.connections[j].fromNodeId === n.id ||
            graph.connections[j].toNodeId === n.id
          ) {
            graph.connections.splice(j, 1);
          }
        }
        graph.nodes.splice(i, 1);
      }
    }
  };
  if (typeof mainGraph !== "undefined") visit(mainGraph);
  for (const fn of functions.values()) visit(fn.graph);
}

// ============================================================
// FUNCTION PANEL UI
// ============================================================

const openSignatures = new Set(); // function ids expanded in the panel

// Signature editor shared by the Functions panel and the Details panel.
function makeSignatureEditor(fn) {
  const box = document.createElement("div");
  box.className = "signature-editor";
  const commit = () => {
    refreshFunctionPanel();
    if (typeof refreshNodeDetails === "function") refreshNodeDetails();
    if (typeof saveHistoryState === "function") saveHistoryState();
  };
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label, title, action, disabled) => {
    const btn = el("button", "mini-btn", label);
    btn.title = title;
    btn.disabled = !!disabled;
    btn.onclick = () => {
      action();
      commit();
    };
    return btn;
  };

  const pureRow = el("label", "field-row");
  pureRow.title = "No exec pins: evaluated when an output is read";
  const pure = el("input");
  pure.type = "checkbox";
  pure.checked = isPureFunction(fn);
  pure.onchange = () => {
    setFunctionPure(fn, pure.checked);
    commit();
  };
  pureRow.append(pure, el("span", "", "Pure"));
  box.appendChild(pureRow);

  for (const [side, title] of [
    ["in", "Inputs"],
    ["out", "Outputs"],
  ]) {
    const pins = fn[SIGNATURE_SIDES[side].pins];
    const head = el("div", "field-row");
    head.append(
      el("span", "field-label", title),
      button("+", "Add " + title.slice(0, -1).toLowerCase(), () =>
        addSignaturePin(fn, side),
      ),
    );
    box.appendChild(head);

    pins.forEach((pin, index) => {
      if (pin.type === PIN_EXEC) return;
      const row = el("div", "field-row");
      const name = el("input", "field-input");
      name.value = pin.name;
      name.title = "Pin name";
      name.onchange = () => {
        renameSignaturePin(fn, side, index, name.value);
        commit();
      };
      const type = el("select", "field-input");
      type.title = "Pin type";
      for (const entry of DATA_TYPE_REGISTRY) {
        if (entry.type === PIN_EXEC) continue;
        const option = el("option", "", entry.label);
        option.value = entry.type;
        option.selected = entry.type === pin.type;
        type.appendChild(option);
      }
      type.onchange = () => {
        retypeSignaturePin(fn, side, index, type.value);
        commit();
      };
      const isData = (i) => !!pins[i] && pins[i].type !== PIN_EXEC;
      row.append(
        name,
        type,
        button("↑", "Move up", () => moveSignaturePin(fn, side, index, -1), !isData(index - 1)),
        button("↓", "Move down", () => moveSignaturePin(fn, side, index, 1), !isData(index + 1)),
        button("×", "Remove pin", () => removeSignaturePin(fn, side, index)),
      );
      box.appendChild(row);
    });
  }
  return box;
}

function refreshFunctionPanel() {
  const list = document.getElementById("function-list");
  if (!list) return;
  list.innerHTML = "";
  if (functions.size === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-msg";
    empty.textContent =
      "No functions yet. Click New, or select nodes and click Collapse.";
    list.appendChild(empty);
    return;
  }
  for (const fn of functions.values()) {
    const row = document.createElement("div");
    row.className = "func-row";
    const nameInp = document.createElement("input");
    nameInp.className = "func-name";
    nameInp.value = fn.name;
    nameInp.title = "Rename function";
    nameInp.onchange = () => renameFunction(fn.id, nameInp.value);
    row.appendChild(nameInp);

    const editBtn = document.createElement("button");
    editBtn.className = "mini-btn";
    editBtn.textContent = "Edit";
    editBtn.title = "Open function graph";
    editBtn.onclick = () => {
      if (typeof enterFunctionGraph === "function") enterFunctionGraph(fn.id);
    };
    row.appendChild(editBtn);

    const placeBtn = document.createElement("button");
    placeBtn.className = "mini-btn";
    placeBtn.textContent = "Place";
    placeBtn.title = "Add a call to this function";
    placeBtn.onclick = () => {
      if (typeof placeFunctionCall === "function") placeFunctionCall(fn.id);
    };
    row.appendChild(placeBtn);

    const pinsBtn = document.createElement("button");
    pinsBtn.className = "mini-btn";
    pinsBtn.textContent = "Pins";
    pinsBtn.title = "Edit inputs and outputs";
    pinsBtn.onclick = () => {
      if (!openSignatures.delete(fn.id)) openSignatures.add(fn.id);
      refreshFunctionPanel();
    };
    row.appendChild(pinsBtn);

    if (typeof testSummaryFor === "function") {
      const summary = testSummaryFor(fn);
      if (summary) {
        const badge = document.createElement("span");
        badge.className = "test-badge";
        badge.textContent = summary;
        badge.title = "Open the Test Bench for this function";
        badge.onclick = () => {
          if (typeof openTestBenchFor === "function")
            openTestBenchFor(fn.id);
        };
        row.appendChild(badge);
      }
    }

    const delBtn = document.createElement("button");
    delBtn.className = "mini-btn danger";
    delBtn.textContent = "×";
    delBtn.title = "Delete function (removes calls)";
    delBtn.onclick = () => {
      const ask =
        typeof getSetting !== "function" ||
        getSetting("confirmDestructive") !== false;
      if (
        !ask ||
        confirm(
          'Delete function "' + fn.name + '"? All calls to it will be removed.',
        )
      ) {
        deleteFunction(fn.id);
      }
    };
    row.appendChild(delBtn);
    list.appendChild(row);
    if (openSignatures.has(fn.id)) list.appendChild(makeSignatureEditor(fn));
  }
}
