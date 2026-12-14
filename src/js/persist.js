// @anchor(arch) #14 e31e5174-b5b4-4e43-b2b2-f62946e4ad51 | Editor persistence | Versioned graph and editor-state export/import.
// ============================================================
// PERSISTENCE — export/import the entire editor state as JSON.
// Schema is `{ version: 1, ... }`. The file is human-readable.
// ============================================================

const SAVE_FILE_VERSION = 3;

function serializePersistedValue(value) {
  if (value instanceof Set)
    return Array.from(value, (x) => serializePersistedValue(x));
  if (value instanceof Map) {
    const out = {};
    for (const [k, x] of value) out[String(k)] = serializePersistedValue(x);
    return out;
  }
  if (Array.isArray(value))
    return value.map((x) => serializePersistedValue(x));
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value)) out[k] = serializePersistedValue(value[k]);
    return out;
  }
  return value;
}

function exportGraph() {
  return {
    version: SAVE_FILE_VERSION,
    activeGraphId: currentGraph.id,
    nextNodeId: nextNodeId,
    nextVariableId: nextVariableId,
    nextFunctionId: nextFunctionId,
    nextEnumId: nextEnumId,
    nextStructId: nextStructId,
    enums: enumDefinitions.map((item) => ({
      id: item.id,
      name: item.name,
      values: item.values.slice(),
    })),
    structs: structDefinitions.map((item) => ({
      id: item.id,
      name: item.name,
      fields: item.fields.map((field) => ({
        name: field.name,
        type: field.type,
      })),
    })),
    variables: variables.map((v) => ({
      id: v.id,
      name: v.name,
      type: v.type,
      container: normalizeContainer(v.container),
      defaultValue: serializePersistedValue(v.defaultValue),
      scope: isLocalVariable(v) ? VAR_SCOPE_GRAPH : VAR_SCOPE_GLOBAL,
      graphId: isLocalVariable(v) ? v.graphId : null,
    })),
    functions: Array.from(functions.values()).map((fn) => ({
      id: fn.id,
      name: fn.name,
      inputPins: fn.inputPins.map((p) => ({ name: p.name, type: p.type })),
      outputPins: fn.outputPins.map((p) => ({ name: p.name, type: p.type })),
      inputNodeId: fn.inputNodeId,
      outputNodeId: fn.outputNodeId,
      tests: (fn.tests || []).map((t) => ({
        id: t.id,
        name: t.name,
        enabled: t.enabled !== false,
        inputs: t.inputs || {},
        expected: t.expected || {},
        tolerance: t.tolerance === undefined ? null : t.tolerance,
      })),
      graph: serializeGraph(fn.graph),
    })),
    mainGraph: serializeGraph(mainGraph),
  };
}

function serializeGraph(g) {
  return {
    nodes: g.nodes.map(serializeNode),
    connections: g.connections.map((c) => ({
      fromNodeId: c.fromNodeId,
      fromPin: c.fromPin,
      toNodeId: c.toNodeId,
      toPin: c.toPin,
    })),
  };
}

function serializeNode(n) {
  const obj = {
    id: n.id,
    type: n.type,
    x: Math.round(n.x),
    y: Math.round(n.y),
  };
  if (n.fields && Object.keys(n.fields).length) {
    obj.fields = {};
    for (const k of Object.keys(n.fields))
      obj.fields[k] = serializePersistedValue(n.fields[k]);
  }
  if (n.inputDefaults && Object.keys(n.inputDefaults).length) {
    obj.inputDefaults = {};
    for (const k of Object.keys(n.inputDefaults))
      obj.inputDefaults[k] = serializePersistedValue(n.inputDefaults[k]);
  }
  if (n.varId) obj.varId = n.varId;
  if (n.funcId) obj.funcId = n.funcId;
  if (n.pinType) obj.pinType = n.pinType;
  if (n.pinContainer) obj.pinContainer = n.pinContainer;
  if (n.locked) obj.locked = true;
  return obj;
}

// Normalise a saved variable record (v1 files lack container/scope).
function normalizeImportedVariable(rec) {
  const type = isVariableType(rec.type) ? rec.type : VAR_TYPE_ANY;
  const container = normalizeContainer(rec.container);
  const scope =
    rec.scope === VAR_SCOPE_GRAPH ? VAR_SCOPE_GRAPH : VAR_SCOPE_GLOBAL;
  const graphId =
    scope === VAR_SCOPE_GRAPH
      ? rec.graphId != null
        ? rec.graphId
        : "main"
      : null;
  return {
    id: rec.id,
    name: String(rec.name || "var" + rec.id),
    type: type,
    container: container,
    defaultValue: normalizeVariableDefault(rec.defaultValue, type, container),
    scope: scope,
    graphId: graphId,
  };
}

// ============================================================
// IMPORT
// ============================================================

function importGraph(data) {
  if (!data || typeof data !== "object")
    throw new Error("Invalid file (not an object).");
  if (data.version !== 1 && data.version !== 2 && data.version !== SAVE_FILE_VERSION) {
    throw new Error(
      "Unsupported file version: " +
        data.version +
        " (expected 1, 2 or " +
        SAVE_FILE_VERSION +
        ").",
    );
  }
  if (!data.mainGraph) throw new Error("Missing mainGraph.");

  if (typeof rtIsRunning === "function" && rtIsRunning()) rtStop();

  // Picked files belong to the open document; undo/redo must keep them.
  if (typeof isUndoRedoAction === "undefined" || !isUndoRedoAction) {
    if (typeof clearPickedFiles === "function") clearPickedFiles();
  }
  const migrate = (g) =>
    typeof migrateFileNodes === "function" ? migrateFileNodes(g) : g;

  // ---- Clear existing state (mutate in place so external refs stay valid) ----
  variables.length = 0;
  enumDefinitions.length = 0;
  structDefinitions.length = 0;
  functions.clear();
  mainGraph.nodes.length = 0;
  mainGraph.connections.length = 0;
  mainGraph.name = "main";

  graphStack.length = 0;
  graphStack.push(mainGraph);
  selectedNodeIds.clear();
  primarySelectedNodeId = null;

  // ---- Restore variables ----
  for (const item of data.enums || []) {
    if (
      Number.isInteger(item.id) &&
      item.id > 0 &&
      typeof item.name === "string" &&
      Array.isArray(item.values) &&
      item.values.length
    ) {
      enumDefinitions.push({
        id: item.id,
        name: safeIdentifier(item.name),
        values: Array.from(new Set(item.values.map(String))),
      });
      if (typeof TYPE_COLORS !== "undefined")
        TYPE_COLORS[dataTypeId("enum", item.id)] = "#AB47BC";
    }
  }
  for (const item of data.structs || []) {
    if (
      Number.isInteger(item.id) &&
      item.id > 0 &&
      typeof item.name === "string" &&
      Array.isArray(item.fields)
    ) {
      const fields = item.fields
        .filter((field) => field && typeof field.name === "string")
        .map((field) => ({
          name: safeIdentifier(field.name),
          type: String(field.type || ""),
        }))
        .filter((field) => field.name && isVariableType(field.type));
      structDefinitions.push({
        id: item.id,
        name: safeIdentifier(item.name),
        fields,
      });
      if (typeof TYPE_COLORS !== "undefined")
        TYPE_COLORS[dataTypeId("struct", item.id)] = "#607D8B";
    }
  }
  nextEnumId = Math.max(
    Number(data.nextEnumId) || 1,
    ...enumDefinitions.map((item) => item.id + 1),
  );
  nextStructId = Math.max(
    Number(data.nextStructId) || 1,
    ...structDefinitions.map((item) => item.id + 1),
  );
  for (const v of data.variables || []) {
    variables.push(
      normalizeImportedVariable(v),
    );
  }

  // ---- Restore functions ----
  for (const fdata of data.functions || []) {
    const rec = new FunctionRec(fdata.id, fdata.name);
    rec.inputPins = (fdata.inputPins || []).map((p) => ({
      name: p.name,
      type: p.type,
    }));
    rec.outputPins = (fdata.outputPins || []).map((p) => ({
      name: p.name,
      type: p.type,
    }));
    rec.inputNodeId = fdata.inputNodeId || null;
    rec.outputNodeId = fdata.outputNodeId || null;
    rec.tests = Array.isArray(fdata.tests)
      ? fdata.tests.map((t, i) => ({
          id: t.id || i + 1,
          name: t.name || "case " + (i + 1),
          enabled: t.enabled !== false,
          inputs: t.inputs || {},
          expected: t.expected || {},
          tolerance:
            t.tolerance === undefined || t.tolerance === null
              ? null
              : Number(t.tolerance),
        }))
      : [];
    rec.graph.nodes.length = 0;
    rec.graph.connections.length = 0;
    if (fdata.graph) {
      const graphData = migrate(fdata.graph);
      for (const ndata of graphData.nodes || [])
        rec.graph.nodes.push(deserializeNode(ndata));
      for (const cdata of graphData.connections || []) {
        rec.graph.connections.push(
          new GConnection(
            cdata.fromNodeId,
            cdata.fromPin,
            cdata.toNodeId,
            cdata.toPin,
          ),
        );
      }
    }
    functions.set(rec.id, rec);
  }

  // ---- Restore main graph ----
  const mainData = migrate(data.mainGraph);
  for (const ndata of mainData.nodes || [])
    mainGraph.nodes.push(deserializeNode(ndata));
  for (const cdata of mainData.connections || []) {
    mainGraph.connections.push(
      new GConnection(
        cdata.fromNodeId,
        cdata.fromPin,
        cdata.toNodeId,
        cdata.toPin,
      ),
    );
  }

  // Function nodes were deserialized before their FunctionRec was registered,
  // so their dynamic defs (and sizes) may be stale. Re-layout everything now.
  for (const n of mainGraph.nodes) n.layout();
  for (const fn of functions.values())
    for (const n of fn.graph.nodes) n.layout();

  // Type/container rules may have tightened since the file was written: drop
  // wires that can no longer type-check instead of leaving broken edges.
  if (typeof revalidateGraphConnections === "function") {
    revalidateGraphConnections(mainGraph);
    for (const fn of functions.values())
      revalidateGraphConnections(fn.graph);
  }

  // ---- Restore ID counters (clamp to max existing id + 1 to avoid collisions) ----
  let maxNodeId = 0,
    maxVarId = 0,
    maxFuncId = 0;
  const visit = (g) => {
    for (const n of g.nodes) if (n.id > maxNodeId) maxNodeId = n.id;
  };
  visit(mainGraph);
  for (const fn of functions.values()) {
    visit(fn.graph);
    if (fn.id > maxFuncId) maxFuncId = fn.id;
  }
  for (const v of variables) if (v.id > maxVarId) maxVarId = v.id;

  setNextNodeId(Math.max(data.nextNodeId | 0, maxNodeId + 1));
  setNextVariableId(Math.max(data.nextVariableId | 0, maxVarId + 1));
  setNextFunctionId(Math.max(data.nextFunctionId | 0, maxFuncId + 1));

  // ---- Refresh UI ----
  if (data.activeGraphId && data.activeGraphId !== "main") {
    const fn = functions.get(data.activeGraphId);
    if (fn) {
      graphStack.push(fn.graph);
      setCurrentGraph(fn.graph);
    } else {
      setCurrentGraph(mainGraph);
    }
  } else {
    setCurrentGraph(mainGraph);
  }
  refreshVariablePanel();
  refreshFunctionPanel();
  if (typeof fitToContent === "function") fitToContent();
}

function deserializeNode(data) {
  const node = new GNode(data.type, data.x || 0, data.y || 0, {
    varId: data.varId || null,
    funcId: data.funcId || null,
    locked: !!data.locked,
    pinType: data.pinType || null,
    pinContainer: data.pinContainer || null,
  });
  node.id = data.id;
  if (data.fields) {
    node.fields = {};
    for (const k of Object.keys(data.fields)) node.fields[k] = data.fields[k];
  }
  if (data.inputDefaults) {
    node.inputDefaults = {};
    for (const k of Object.keys(data.inputDefaults))
      node.inputDefaults[k] = data.inputDefaults[k];
  }
  // Restore container semantics for defaults (sets/maps are serialized as
  // arrays/objects because JSON has no Set type).
  const def = node.def();
  for (const pin of def.in || []) {
    if (!pin || pin.type === PIN_EXEC) continue;
    if (!Object.prototype.hasOwnProperty.call(node.inputDefaults, pin.name))
      continue;
    const desc = canonicalPinDescriptor(pin);
    const value = node.inputDefaults[pin.name];
    if (desc.container === CONTAINER_SET)
      node.inputDefaults[pin.name] = new Set(
        Array.isArray(value)
          ? value
          : value === null || value === undefined
            ? []
            : [value],
      );
    else if (desc.container === CONTAINER_MAP)
      node.inputDefaults[pin.name] =
        value && typeof value === "object" && !Array.isArray(value)
          ? value
          : {};
    else if (desc.container === CONTAINER_ARRAY)
      node.inputDefaults[pin.name] = Array.isArray(value)
        ? value
        : value === null || value === undefined
          ? []
          : [value];
  }
  normalizeCommentFields(node);
  node.layout();
  return node;
}

// ============================================================
// SAVE / LOAD UI HELPERS
// ============================================================

function downloadGraphJSON() {
  const data = exportGraph();
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  a.download = "nodegroid-" + stamp + ".json";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Generic text download used by the equation and trace exporters.
function downloadTextFile(filename, text, mime) {
  const blob = new Blob([text], { type: mime || "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openLoadPicker() {  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.style.display = "none";
  input.onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = JSON.parse(evt.target.result);
        if (!confirmReplace()) return;
        importGraph(data);
      } catch (err) {
        alert("Failed to load: " + (err && err.message ? err.message : err));
      }
    };
    reader.onerror = () => alert("Failed to read file.");
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
  setTimeout(() => input.remove(), 0);
}

function confirmReplace() {
  // Respect the user's confirmation preference (Settings → General).
  if (typeof getSetting === "function" && getSetting("confirmDestructive") === false)
    return true;
  // Skip prompt only if the graph is empty-ish
  const isEmpty =
    mainGraph.nodes.length <= 1 &&
    mainGraph.connections.length === 0 &&
    variables.length === 0 &&
    functions.size === 0;
  if (isEmpty) return true;
  return confirm(
    "Replace the current graph (and variables/functions) with the loaded file?",
  );
}
