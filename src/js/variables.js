// @anchor(arch) #21 917e3022-1861-457c-befd-fd230195d12d | Variable model & inspector | Typed and container-aware variables plus the Variables panel.
// ============================================================
// VARIABLES — for codegen, each variable becomes a `let` declaration
// ============================================================

const VAR_TYPE_NUMBER = "number";
const VAR_TYPE_STRING = "string";
const VAR_TYPE_BOOLEAN = "boolean";
const VAR_TYPE_ANY = "any";

const VAR_TYPES = [
  VAR_TYPE_NUMBER,
  VAR_TYPE_STRING,
  VAR_TYPE_BOOLEAN,
  VAR_TYPE_ANY,
];

const VAR_TYPE_PIN = {
  [VAR_TYPE_NUMBER]: "number",
  [VAR_TYPE_STRING]: "string",
  [VAR_TYPE_BOOLEAN]: "boolean",
  [VAR_TYPE_ANY]: "any",
};

// Variable scope: globals live in `env.vars`; graph-scoped locals live in the
// executing frame's `env.locals` and never leak into other graphs/functions.
const VAR_SCOPE_GLOBAL = "global";
const VAR_SCOPE_GRAPH = "graph";

let nextVariableId = 1;
function setNextVariableId(n) {
  nextVariableId = Math.max(1, n | 0);
}
// { id, name, type, container, defaultValue, scope, graphId }
const variables = [];

function getVariableById(id) {
  for (const v of variables) if (v.id === id) return v;
  return null;
}

function isLocalVariable(v) {
  return !!v && v.scope === VAR_SCOPE_GRAPH && v.graphId != null;
}

function globalVariables() {
  return variables.filter((v) => !isLocalVariable(v));
}

function localVariablesForGraph(graphOrId) {
  const graphId =
    graphOrId && typeof graphOrId === "object"
      ? graphOrId.id
      : graphOrId;
  if (graphId == null) return [];
  return variables.filter(
    (v) => isLocalVariable(v) && v.graphId === graphId,
  );
}

// Globals for the main graph, locals only for function graphs.
function variablesForGraph(graph) {
  const locals = localVariablesForGraph(graph);
  const isMain =
    typeof mainGraph !== "undefined" && mainGraph && graph === mainGraph;
  return isMain ? globalVariables().concat(locals) : locals;
}

function deleteVariablesForGraph(graphId) {
  const removed = [];
  for (let i = variables.length - 1; i >= 0; i--) {
    const v = variables[i];
    if (isLocalVariable(v) && v.graphId === graphId) {
      removed.push(v.id);
      variables.splice(i, 1);
    }
  }
  // A local can only be referenced from its own graph, but be defensive: drop
  // any node that still points at the deleted record (e.g. hand-edited JSON).
  for (const id of removed) {
    if (typeof removeNodesUsingVariableFromAllGraphs === "function")
      removeNodesUsingVariableFromAllGraphs(id);
  }
}

function defaultScalarForType(type) {
  switch (type) {
    case VAR_TYPE_NUMBER:
      return 0;
    case VAR_TYPE_STRING:
      return "";
    case VAR_TYPE_BOOLEAN:
      return false;
    default:
      return null;
  }
}

function defaultValueFor(type, container) {
  const c =
    typeof normalizeContainer === "function"
      ? normalizeContainer(container)
      : "single";
  if (c === "array") return [];
  if (c === "set") return new Set();
  if (c === "map") return {};
  return defaultScalarForType(type);
}

function cloneVariableValue(value, fallback) {
  if (value instanceof Set) {
    return new Set(Array.from(value, (x) => cloneVariableValue(x, null)));
  }
  if (Array.isArray(value))
    return value.map((x) => cloneVariableValue(x, null));
  if (value && typeof value === "object") {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (e) {
      return value;
    }
  }
  return value === undefined ? fallback : value;
}

function defaultVariableValue(v) {
  return cloneVariableValue(v ? v.defaultValue : null, null);
}

// Normalise a user-entered / imported default value to its container.
function normalizeVariableDefault(value, type, container) {
  const c = normalizeContainer(container);
  if (c === "single") {
    if (type === VAR_TYPE_NUMBER) {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }
    if (type === VAR_TYPE_BOOLEAN) return !!value;
    if (type === VAR_TYPE_STRING)
      return value === null || value === undefined ? "" : String(value);
    return value === undefined ? null : value;
  }
  if (c === "set") {
    const items = Array.isArray(value)
      ? value
      : value instanceof Set
        ? Array.from(value)
        : value === null || value === undefined || value === ""
          ? []
          : [value];
    return new Set(items.map((x) => normalizeVariableDefault(x, type, "single")));
  }
  if (c === "map") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out = {};
    for (const k of Object.keys(value))
      out[k] = normalizeVariableDefault(value[k], type, "single");
    return out;
  }
  // array
  const items = Array.isArray(value)
    ? value
    : value instanceof Set
      ? Array.from(value)
      : value === null || value === undefined || value === ""
        ? []
        : [value];
  return items.map((x) => normalizeVariableDefault(x, type, "single"));
}

function formatVariableDefault(v) {
  const c = normalizeContainer(v.container);
  if (c === "set") return Array.from(v.defaultValue || []).join(", ");
  if (c === "map") return JSON.stringify(v.defaultValue || {});
  if (c === "array")
    return (Array.isArray(v.defaultValue) ? v.defaultValue : []).join(", ");
  return v.defaultValue == null ? "" : String(v.defaultValue);
}

// Parse the compact text editor used by the Variables panel.
function parseVariableDefaultText(text, type, container) {
  const c = normalizeContainer(container);
  if (c === "map") {
    try {
      const parsed = JSON.parse(String(text || "{}"));
      return normalizeVariableDefault(parsed, type, c);
    } catch (e) {
      return {};
    }
  }
  if (c === "array" || c === "set") {
    const parts = String(text || "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return normalizeVariableDefault(parts, type, c);
  }
  return normalizeVariableDefault(String(text), type, c);
}

function variableTypeLabel(v) {
  const container = normalizeContainer(v.container);
  if (container === "single") return v.type;
  if (container === "array") return v.type + "[]";
  if (container === "set") return "set<" + v.type + ">";
  return "map<" + v.type + ">";
}

// Identifier used by codegen. Locals shadow safely by suffixing when they
// collide with a global of the same name in the generated file.
function variableCodegenName(v, graph) {
  const base = safeIdentifier(v.name);
  if (!isLocalVariable(v)) return base;
  const clashes = globalVariables().some(
    (g) => safeIdentifier(g.name) === base,
  );
  return clashes ? safeIdentifier(base + "_local") : base;
}

function variableCodegenType(v) {
  const c = normalizeContainer(v.container);
  if (c === "array" || c === "set") return PIN_ARRAY;
  if (c === "map") return PIN_OBJECT;
  return VAR_TYPE_PIN[v.type] || PIN_ANY;
}

function variableCodegenValue(v) {
  const c = normalizeContainer(v.container);
  if (c === "set") return Array.from(v.defaultValue || []);
  if (c === "map")
    return v.defaultValue && typeof v.defaultValue === "object"
      ? v.defaultValue
      : {};
  if (c === "array") return Array.isArray(v.defaultValue) ? v.defaultValue : [];
  return v.defaultValue;
}

function safeIdentifier(name) {
  // strip non-word, prefix _ if leading digit
  let s = String(name || "").replace(/[^A-Za-z0-9_]/g, "_");
  if (!s) s = "var_" + Math.random().toString(36).slice(2, 6);
  if (/^[0-9]/.test(s)) s = "_" + s;
  return s;
}

function uniqueVariableName(base, scope, graphId) {
  base = base || "var";
  const isLocal = scope === VAR_SCOPE_GRAPH;
  const sameScope = (v) =>
    isLocal
      ? isLocalVariable(v) && v.graphId === graphId
      : !isLocalVariable(v);
  let candidate = base;
  let n = 2;
  while (variables.some((v) => sameScope(v) && v.name === candidate)) {
    candidate = base + n;
    n++;
  }
  return candidate;
}

function createVariable(options) {
  options = options || {};
  const scope = options.scope === VAR_SCOPE_GRAPH ? VAR_SCOPE_GRAPH : VAR_SCOPE_GLOBAL;
  const graphId =
    scope === VAR_SCOPE_GRAPH
      ? options.graphId != null
        ? options.graphId
        : typeof currentGraph !== "undefined" && currentGraph
          ? currentGraph.id
          : "main"
      : null;
  const id = nextVariableId++;
  const v = {
    id,
    name: uniqueVariableName("var" + id, scope, graphId),
    type: VAR_TYPE_NUMBER,
    container: "single",
    defaultValue: 0,
    scope,
    graphId,
  };
  variables.push(v);
  refreshVariablePanel();
  return v;
}

// Create a variable with an explicit type/container (Promote to Variable).
function createVariableOfType(type, baseName, container, scope, graphId) {
  if (scope && typeof scope === "object") {
    const opts = scope;
    scope = opts.scope;
    graphId = opts.graphId;
  }
  const local = scope === VAR_SCOPE_GRAPH;
  const targetGraphId = local
    ? graphId != null
      ? graphId
      : typeof currentGraph !== "undefined" && currentGraph
        ? currentGraph.id
        : "main"
    : null;
  const id = nextVariableId++;
  const resolvedType = VAR_TYPES.includes(type) ? type : VAR_TYPE_ANY;
  const resolvedContainer =
    typeof normalizeContainer === "function"
      ? normalizeContainer(container)
      : "single";
  const v = {
    id,
    name: uniqueVariableName(
      safeIdentifier(baseName || "var" + id),
      local ? VAR_SCOPE_GRAPH : VAR_SCOPE_GLOBAL,
      targetGraphId,
    ),
    type: resolvedType,
    container: resolvedContainer,
    defaultValue: defaultValueFor(resolvedType, resolvedContainer),
    scope: local ? VAR_SCOPE_GRAPH : VAR_SCOPE_GLOBAL,
    graphId: targetGraphId,
  };
  variables.push(v);
  refreshVariablePanel();
  return v;
}

// A value is "valid" when it exists and is not NaN (used by Is Valid /
// Validated Get).
function isValidVariableValue(value) {
  return (
    value !== null &&
    value !== undefined &&
    !(typeof value === "number" && Number.isNaN(value))
  );
}

function deleteVariable(id) {
  const i = variables.findIndex((v) => v.id === id);
  if (i === -1) return;
  variables.splice(i, 1);
  // Remove all variable nodes that referenced it (across all graphs)
  if (typeof removeNodesUsingVariableFromAllGraphs === "function") {
    removeNodesUsingVariableFromAllGraphs(id);
  } else if (typeof removeNodesUsingVariable === "function") {
    removeNodesUsingVariable(id);
  }
  refreshVariablePanel();
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof debouncedSaveHistory === "function") debouncedSaveHistory();
}

// Re-layout bound nodes, reset stale input defaults and sever connections that
// the new type/container made incompatible. Keeps the graph synchronised with
// the variable definition without manual rewiring.
function propagateVariableChange(v) {
  if (!v) return;
  if (typeof syncVariableNodesForVariable === "function") {
    const report = syncVariableNodesForVariable(v.id);
    if (report && report.severed > 0) {
      // Never silently drop wires: surface the automatic cleanup without
      // stealing focus (toast is non-modal; the terminal stays put).
      const msg =
        "⚠ " +
        report.severed +
        " incompatible connection(s) removed after changing variable '" +
        v.name +
        "'.";
      if (typeof toast === "function") toast(msg);
      else if (typeof rtLog === "function") rtLog(msg, "warn");
    }
  } else if (typeof relayoutVariableNodesInAllGraphs === "function") {
    relayoutVariableNodesInAllGraphs(v.id);
  }
  refreshVariablePanel();
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof debouncedSaveHistory === "function") debouncedSaveHistory();
}

function setVariableType(id, newType) {
  const v = getVariableById(id);
  if (!v) return;
  if (!VAR_TYPES.includes(newType)) return;
  if (v.type === newType) return;
  v.type = newType;
  v.defaultValue = defaultValueFor(newType, v.container);
  propagateVariableChange(v);
}

function setVariableContainer(id, container) {
  const v = getVariableById(id);
  if (!v) return;
  const next =
    typeof normalizeContainer === "function"
      ? normalizeContainer(container)
      : "single";
  if (normalizeContainer(v.container) === next) return;
  v.container = next;
  // Preserve scalar values when wrapping into a container; reset otherwise.
  const old = v.defaultValue;
  if (next === "single") {
    if (Array.isArray(old) || old instanceof Set) v.defaultValue = old[0] ?? defaultValueFor(v.type, next);
    else if (old && typeof old === "object")
      v.defaultValue = Object.values(old)[0] ?? defaultValueFor(v.type, next);
    else v.defaultValue = normalizeVariableDefault(old, v.type, next);
  } else {
    v.defaultValue = normalizeVariableDefault(old, v.type, next);
  }
  propagateVariableChange(v);
}

function setVariableName(id, newName) {
  const v = getVariableById(id);
  if (!v) return;
  const name = safeIdentifier(newName);
  if (name === v.name) return;
  // Uniqueness is per scope: locals may share a name with a global.
  const clash = variables.some((x) => {
    if (x === v) return false;
    if (isLocalVariable(v))
      return isLocalVariable(x) && x.graphId === v.graphId && x.name === name;
    return !isLocalVariable(x) && x.name === name;
  });
  if (clash) {
    refreshVariablePanel();
    return;
  }
  v.name = name;
  refreshVariablePanel();
  // Force re-layout of variable nodes across all graphs (titles change)
  if (typeof relayoutVariableNodesInAllGraphs === "function")
    relayoutVariableNodesInAllGraphs(id);
  else if (typeof relayoutVariableNodes === "function")
    relayoutVariableNodes(id);
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof debouncedSaveHistory === "function") debouncedSaveHistory();
}

function setVariableDefault(id, value) {
  const v = getVariableById(id);
  if (!v) return;
  v.defaultValue = normalizeVariableDefault(value, v.type, v.container);
  if (typeof debouncedSaveHistory === "function") debouncedSaveHistory();
}

// ============================================================
// PANEL RENDERING
// ============================================================

function renderVariableEmpty(list, text) {
  const empty = document.createElement("div");
  empty.className = "empty-msg";
  empty.textContent = text;
  list.appendChild(empty);
}

function refreshVariablePanel() {
  const list = document.getElementById("variable-list");
  if (list) {
    list.innerHTML = "";
    const globals = globalVariables();
    if (globals.length === 0)
      renderVariableEmpty(list, "No variables. Click + to add.");
    else for (const v of globals) list.appendChild(renderVariableRow(v));
  }

  const localList = document.getElementById("local-variable-list");
  if (localList) {
    localList.innerHTML = "";
    const graph =
      typeof currentGraph !== "undefined" && currentGraph ? currentGraph : null;
    const scopeLabel = document.createElement("div");
    scopeLabel.className = "empty-msg";
    scopeLabel.textContent = "scope: " + (graph ? graph.name : "no graph");
    localList.appendChild(scopeLabel);
    const locals = graph ? localVariablesForGraph(graph) : [];
    if (locals.length === 0)
      renderVariableEmpty(
        localList,
        graph
          ? "No locals for this graph. Click + to add one."
          : "No graph context.",
      );
    else for (const v of locals) localList.appendChild(renderVariableRow(v));
  }
}

const VARIABLE_DRAG_TYPE = "application/x-nodegroid-variable";

function renderVariableRow(v) {
  const row = document.createElement("div");
  row.className = "var-row" + (isLocalVariable(v) ? " var-row-local" : "");

  const head = document.createElement("div");
  head.className = "var-row-head";

  // A handle of its own, so the name input still selects text normally.
  const grip = document.createElement("span");
  grip.className = "var-grip";
  grip.textContent = "⠿";
  grip.title = "Drag onto the graph (Ctrl = Get, Alt = Set)";
  grip.draggable = true;
  grip.ondragstart = (e) => {
    e.dataTransfer.setData(VARIABLE_DRAG_TYPE, String(v.id));
    e.dataTransfer.effectAllowed = "all";
  };
  head.appendChild(grip);

  const container = normalizeContainer(v.container);
  const badge = document.createElement("span");
  badge.className = "var-type-badge";
  badge.style.background = pinColorFor({ type: VAR_TYPE_PIN[v.type], container });
  badge.textContent = container === "single" ? "" : containerSymbol(container);
  badge.title = variableTypeLabel(v);
  head.appendChild(badge);

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "var-name-input";
  nameInput.value = v.name;
  nameInput.title = isLocalVariable(v)
    ? "Local variable (" + v.graphId + ")"
    : "Global variable";
  nameInput.onchange = () =>
    setVariableName(v.id, safeIdentifier(nameInput.value));
  head.appendChild(nameInput);

  const delBtn = document.createElement("button");
  delBtn.className = "mini-btn danger";
  delBtn.textContent = "×";
  delBtn.title = "Delete variable";
  delBtn.onclick = () => deleteVariable(v.id);
  head.appendChild(delBtn);

  row.appendChild(head);

  const meta = document.createElement("div");
  meta.className = "var-row-meta";

  const typeSel = document.createElement("select");
  typeSel.className = "var-type-select";
  typeSel.title = "Value type";
  for (const t of VAR_TYPES) {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    if (t === v.type) opt.selected = true;
    typeSel.appendChild(opt);
  }
  typeSel.onchange = () => setVariableType(v.id, typeSel.value);
  meta.appendChild(typeSel);

  const containerSel = document.createElement("select");
  containerSel.className = "var-container-select";
  containerSel.title = "Container type";
  for (const c of CONTAINER_TYPES) {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.label;
    if (c.id === container) opt.selected = true;
    containerSel.appendChild(opt);
  }
  containerSel.onchange = () => setVariableContainer(v.id, containerSel.value);
  meta.appendChild(containerSel);

  const scope = document.createElement("span");
  scope.className = "scope-chip";
  scope.textContent = isLocalVariable(v) ? "local" : "global";
  meta.appendChild(scope);

  row.appendChild(meta);

  const body = document.createElement("div");
  body.className = "var-row-body";

  // Default value editor
  const defLabel = document.createElement("span");
  defLabel.className = "field-label";
  defLabel.textContent = "default";
  body.appendChild(defLabel);

  if (container === "single" && v.type === VAR_TYPE_BOOLEAN) {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "field-input";
    cb.checked = !!v.defaultValue;
    cb.onchange = () => setVariableDefault(v.id, cb.checked);
    body.appendChild(cb);
  } else if (container === "single" && v.type === VAR_TYPE_NUMBER) {
    const inp = document.createElement("input");
    inp.type = "number";
    inp.className = "field-input";
    inp.value = v.defaultValue;
    inp.onchange = () => setVariableDefault(v.id, parseFloat(inp.value) || 0);
    body.appendChild(inp);
  } else {
    const inp = document.createElement("input");
    inp.type = "text";
    inp.className = "field-input";
    inp.value = formatVariableDefault(v);
    if (container === "array" || container === "set")
      inp.placeholder = "comma,separated,values";
    if (container === "map") inp.placeholder = '{"key": value}';
    inp.onchange = () =>
      setVariableDefault(
        v.id,
        parseVariableDefaultText(inp.value, v.type, container),
      );
    body.appendChild(inp);
  }

  // Place Get / Set buttons
  const placeRow = document.createElement("div");
  placeRow.className = "var-place-row";
  const getBtn = document.createElement("button");
  getBtn.className = "mini-btn";
  getBtn.textContent = "Place Get";
  getBtn.onclick = () => placeVariableNode("get", v.id);
  const setBtn = document.createElement("button");
  setBtn.className = "mini-btn";
  setBtn.textContent = "Place Set";
  setBtn.onclick = () => placeVariableNode("set", v.id);
  placeRow.appendChild(getBtn);
  placeRow.appendChild(setBtn);
  body.appendChild(placeRow);

  row.appendChild(body);
  return row;
}

function initVariablesPanel() {
  const addBtn = document.getElementById("variable-add");
  if (addBtn) addBtn.onclick = () => createVariable();
  const addLocalBtn = document.getElementById("variable-add-local");
  if (addLocalBtn)
    addLocalBtn.onclick = () =>
      createVariable({
        scope: VAR_SCOPE_GRAPH,
        graphId:
          typeof currentGraph !== "undefined" && currentGraph
            ? currentGraph.id
            : "main",
      });
  refreshVariablePanel();
}
