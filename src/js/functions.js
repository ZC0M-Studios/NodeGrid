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
  // into one target, and a call node only follows one exec pin.
  const boundaryKey = (c) => {
    const src = graph.nodes.find((n) => n.id === c.fromNodeId);
    const pin = src && src.def().out[c.fromPin];
    return pin && pin.type === PIN_EXEC
      ? "exec>" + c.toNodeId + "#" + c.toPin
      : c.fromNodeId + "#" + c.fromPin;
  };

  // Derive input pin definitions:
  // dedupe incoming wires by (outerSourceNodeId, outerSourcePin) so that
  // multiple inside destinations from the same outer source share one pin.
  const inputPinList = []; // [{ name, type, outerSrcNodeId, outerSrcPin }]
  const incomingPinIdx = new Map(); // key -> pinIdx
  const keys = new Map(); // connection -> key, computed before nodes move
  for (const c of incoming.concat(outgoing)) keys.set(c, boundaryKey(c));
  for (const c of incoming) {
    const key = keys.get(c);
    if (incomingPinIdx.has(key)) continue;
    const fromNode = graph.nodes.find((n) => n.id === c.fromNodeId);
    if (!fromNode) continue;
    const pin = fromNode.def().out[c.fromPin];
    if (!pin) continue;
    const baseName =
      pin.name && pin.name !== ""
        ? pin.name
        : pin.type === PIN_EXEC
          ? "exec"
          : "in";
    const name = uniqueName(
      baseName,
      inputPinList.map((p) => p.name),
    );
    inputPinList.push({
      name,
      type: pin.type,
      outerSrcNodeId: c.fromNodeId,
      outerSrcPin: c.fromPin,
    });
    incomingPinIdx.set(key, inputPinList.length - 1);
  }

  // Derive output pin definitions:
  // dedupe outgoing wires by (insideSourceNodeId, insideSourcePin).
  const outputPinList = []; // [{ name, type, insideSrcNodeId, insideSrcPin }]
  const outgoingPinIdx = new Map();
  for (const c of outgoing) {
    const key = keys.get(c);
    if (outgoingPinIdx.has(key)) continue;
    const fromNode = graph.nodes.find((n) => n.id === c.fromNodeId);
    if (!fromNode) continue;
    const pin = fromNode.def().out[c.fromPin];
    if (!pin) continue;
    const baseName =
      pin.name && pin.name !== ""
        ? pin.name
        : pin.type === PIN_EXEC
          ? "exec"
          : "out";
    const name = uniqueName(
      baseName,
      outputPinList.map((p) => p.name),
    );
    outputPinList.push({
      name,
      type: pin.type,
      insideSrcNodeId: c.fromNodeId,
      insideSrcPin: c.fromPin,
    });
    outgoingPinIdx.set(key, outputPinList.length - 1);
  }

  // Create function record
  const id = nextFunctionId++;
  const fname = uniqueFunctionName(
    safeFunctionName(suggestedName) || "func" + id,
  );
  const fn = new FunctionRec(id, fname);
  fn.inputPins = inputPinList.map((p) => ({ name: p.name, type: p.type }));
  fn.outputPins = outputPinList.map((p) => ({ name: p.name, type: p.type }));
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

function refreshFunctionPanel() {
  const list = document.getElementById("function-list");
  if (!list) return;
  list.innerHTML = "";
  if (functions.size === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-msg";
    empty.textContent = "No functions yet. Select nodes and click Collapse.";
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
  }
}
