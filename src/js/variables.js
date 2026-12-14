// @anchor(arch) #21 917e3022-1861-457c-befd-fd230195d12d | Variable model & inspector | Typed and container-aware variables plus the Variables panel.
// ============================================================
// VARIABLES — for codegen, each variable becomes a `let` declaration
// ============================================================

const VAR_TYPE_NUMBER = "number";
const VAR_TYPE_STRING = "string";
const VAR_TYPE_BOOLEAN = "boolean";
const VAR_TYPE_OBJECT = "object";
const VAR_TYPE_ANY = "any";

const VAR_TYPES = [
  VAR_TYPE_NUMBER,
  VAR_TYPE_STRING,
  VAR_TYPE_BOOLEAN,
  VAR_TYPE_OBJECT,
  VAR_TYPE_ANY,
];

const VAR_TYPE_PIN = {
  [VAR_TYPE_NUMBER]: "number",
  [VAR_TYPE_STRING]: "string",
  [VAR_TYPE_BOOLEAN]: "boolean",
  [VAR_TYPE_OBJECT]: "object",
  [VAR_TYPE_ANY]: "any",
};

const enumDefinitions = [];
const structDefinitions = [];
let nextEnumId = 1;
let nextStructId = 1;

function dataTypeId(kind, id) {
  return (kind === "enum" ? "enum:" : "struct:") + id;
}

function getDataTypeDefinition(type) {
  const match = /^(enum|struct):(\d+)$/.exec(String(type || ""));
  if (!match) return null;
  const list = match[1] === "enum" ? enumDefinitions : structDefinitions;
  return list.find((item) => item.id === Number(match[2])) || null;
}

function variableTypeOptions() {
  return VAR_TYPES.map((type) => ({ value: type, label: type })).concat(
    enumDefinitions.map((item) => ({
      value: dataTypeId("enum", item.id),
      label: "Enum · " + item.name,
    })),
    structDefinitions.map((item) => ({
      value: dataTypeId("struct", item.id),
      label: "Struct · " + item.name,
    })),
  );
}

function switchTypeOptions() {
  const builtins = ["number", "string", "boolean", "array", "object", "series", "any"];
  return builtins
    .map((type) => ({ value: type, label: type }))
    .concat(
      enumDefinitions.map((item) => ({
        value: dataTypeId("enum", item.id),
        label: "Enum · " + item.name,
      })),
      structDefinitions.map((item) => ({
        value: dataTypeId("struct", item.id),
        label: "Struct · " + item.name,
      })),
    );
}

function variableTypeName(type) {
  const definition = getDataTypeDefinition(type);
  return definition ? definition.name : String(type);
}

function isVariableType(type) {
  return VAR_TYPES.includes(type) || !!getDataTypeDefinition(type);
}

function resolveVariableTypeName(name) {
  const text = String(name || "").trim();
  if (VAR_TYPES.includes(text)) return text;
  for (const kind of ["enum", "struct"]) {
    const list = kind === "enum" ? enumDefinitions : structDefinitions;
    const item = list.find((entry) => entry.name === text);
    if (item) return dataTypeId(kind, item.id);
  }
  return null;
}

function createEnumDefinition(name, values) {
  const safeName = safeIdentifier(name);
  const entries = Array.from(
    new Set((values || []).map((value) => String(value).trim()).filter(Boolean)),
  );
  if (!safeName || !entries.length)
    throw new Error("An enum needs a name and at least one value.");
  if (
    enumDefinitions.concat(structDefinitions).some((item) => item.name === safeName)
  )
    throw new Error("A data type named '" + safeName + "' already exists.");
  const item = { id: nextEnumId++, name: safeName, values: entries };
  enumDefinitions.push(item);
  if (typeof TYPE_COLORS !== "undefined")
    TYPE_COLORS[dataTypeId("enum", item.id)] = "#AB47BC";
  refreshVariablePanel();
  if (typeof libraryRefreshFn === "function") libraryRefreshFn();
  if (typeof saveHistoryState === "function") saveHistoryState();
  return item;
}

function createStructDefinition(name, fields) {
  const safeName = safeIdentifier(name);
  const list = (fields || []).map((field) => ({
    name: safeIdentifier(field.name),
    type: field.type,
  }));
  if (!safeName || !list.length || list.some((field) => !field.name))
    throw new Error("A structure needs a name and at least one named field.");
  if (new Set(list.map((field) => field.name)).size !== list.length)
    throw new Error("Structure field names must be unique.");
  if (list.some((field) => !isVariableType(field.type)))
    throw new Error("A structure field uses an unknown data type.");
  if (
    enumDefinitions.concat(structDefinitions).some((item) => item.name === safeName)
  )
    throw new Error("A data type named '" + safeName + "' already exists.");
  const item = { id: nextStructId++, name: safeName, fields: list };
  structDefinitions.push(item);
  if (typeof TYPE_COLORS !== "undefined")
    TYPE_COLORS[dataTypeId("struct", item.id)] = "#607D8B";
  refreshVariablePanel();
  if (typeof libraryRefreshFn === "function") libraryRefreshFn();
  if (typeof saveHistoryState === "function") saveHistoryState();
  return item;
}

function updateEnumDefinition(id, name, values) {
  const definition = enumDefinitions.find((item) => item.id === id);
  if (!definition) return false;
  const safeName = safeIdentifier(name);
  const entries = Array.from(
    new Set((values || []).map((value) => String(value).trim()).filter(Boolean)),
  );
  if (!entries.length) throw new Error("An enum needs at least one value.");
  if (
    enumDefinitions.concat(structDefinitions).some(
      (item) => item !== definition && item.name === safeName,
    )
  )
    throw new Error("A data type named '" + safeName + "' already exists.");
  definition.name = safeName;
  definition.values = entries;
  const type = dataTypeId("enum", id);
  for (const variable of variables)
    if (variable.type === type)
      variable.defaultValue = normalizeVariableDefault(
        variable.defaultValue,
        type,
        variable.container,
      );
  for (const graph of typeof allGraphs === "function" ? allGraphs() : []) {
    for (const node of graph.nodes) {
      if (node.type === "enum_literal" && node.fields.enumId === id) {
        if (!entries.includes(node.fields.value)) node.fields.value = entries[0];
      }
      if (node.type === "switch" && node.fields.switchType === type) {
        const oldCount = Math.max(1, Number(node.fields.count) || 3);
        const nextCount = Math.min(oldCount, entries.length);
        if (nextCount !== oldCount) {
          removeDataTypeNodeConnections(graph, node);
          node.fields.count = nextCount;
        }
        node.fields.caseValues = Array.from(
          { length: nextCount },
          (_, index) =>
            entries.includes((node.fields.caseValues || [])[index])
              ? node.fields.caseValues[index]
              : entries[index],
        );
        if (!entries.includes(node.inputDefaults.value))
          node.inputDefaults.value = entries[0];
        node.layout();
      }
    }
  }
  refreshVariablePanel();
  if (typeof libraryRefreshFn === "function") libraryRefreshFn();
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof saveHistoryState === "function") saveHistoryState();
  return true;
}

function structTypeReaches(type, targetId, visited) {
  if (!String(type).startsWith("struct:")) return false;
  const id = Number(String(type).slice("struct:".length));
  if (id === targetId) return true;
  visited = visited || new Set();
  if (visited.has(id)) return false;
  visited.add(id);
  const definition = structDefinitions.find((item) => item.id === id);
  return !!definition &&
    definition.fields.some((field) =>
      structTypeReaches(field.type, targetId, visited),
    );
}

function updateStructDefinition(id, name, fields) {
  const definition = structDefinitions.find((item) => item.id === id);
  if (!definition) return false;
  const safeName = safeIdentifier(name);
  const list = (fields || []).map((field) => ({
    name: safeIdentifier(field.name),
    type: field.type,
  }));
  if (!list.length || list.some((field) => !field.name))
    throw new Error("A structure needs at least one named field.");
  if (new Set(list.map((field) => field.name)).size !== list.length)
    throw new Error("Structure field names must be unique.");
  if (list.some((field) => !isVariableType(field.type)))
    throw new Error("A structure field uses an unknown data type.");
  if (list.some((field) => structTypeReaches(field.type, id)))
    throw new Error("Structures cannot contain themselves, directly or indirectly.");
  if (
    enumDefinitions.concat(structDefinitions).some(
      (item) => item !== definition && item.name === safeName,
    )
  )
    throw new Error("A data type named '" + safeName + "' already exists.");

  definition.name = safeName;
  definition.fields = list;
  const type = dataTypeId("struct", id);
  for (const variable of variables)
    if (variable.type === type)
      variable.defaultValue = normalizeVariableDefault(
        variable.defaultValue,
        type,
        variable.container,
      );
  for (const graph of typeof allGraphs === "function" ? allGraphs() : []) {
    for (const node of graph.nodes) {
      if (
        (node.type === "make_struct" || node.type === "break_struct") &&
        node.fields.structId === id
      ) {
        removeDataTypeNodeConnections(graph, node);
        if (node.type === "make_struct") {
          const names = new Set(node.def().in.map((pin) => pin.name));
          for (const key of Object.keys(node.inputDefaults))
            if (!names.has(key)) delete node.inputDefaults[key];
          for (const pin of node.def().in)
            if (!Object.prototype.hasOwnProperty.call(node.inputDefaults, pin.name))
              node.inputDefaults[pin.name] = defaultForPin(pin);
        }
        node.layout();
      }
    }
    for (const node of graph.nodes) {
      if (node.type !== "make_struct") continue;
      for (const pin of node.def().in) {
        if (
          graph.connections.some(
            (connection) =>
              connection.toNodeId === node.id &&
              connection.toPin === node.def().in.indexOf(pin),
          )
        )
          continue;
        const old = node.inputDefaults[pin.name];
        node.inputDefaults[pin.name] = normalizeVariableDefault(
          old === undefined ? defaultForPin(pin) : old,
          pin.type,
          pin.container || "single",
        );
      }
      node.layout();
    }
  }
  refreshVariablePanel();
  if (typeof libraryRefreshFn === "function") libraryRefreshFn();
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof saveHistoryState === "function") saveHistoryState();
  return true;
}

function removeDataTypeNodeConnections(graph, node) {
  for (let i = graph.connections.length - 1; i >= 0; i--) {
    const connection = graph.connections[i];
    if (
      connection.fromNodeId === node.id ||
      connection.toNodeId === node.id
    )
      graph.connections.splice(i, 1);
  }
}

function deleteDataType(kind, id) {
  const type = dataTypeId(kind, id);
  const usedByVariable = variables.some((variable) => variable.type === type);
  const usedByStruct = structDefinitions.some((definition) =>
    definition.fields.some((field) => field.type === type),
  );
  const usedByNode = typeof allGraphs === "function" && allGraphs().some((graph) =>
    graph.nodes.some((node) =>
      node.fields &&
      (node.fields.type === type ||
        node.fields.valueType === type ||
        node.fields.switchType === type ||
        node.fields.enumId === id ||
        node.fields.structId === id),
    ),
  );
  if (usedByVariable || usedByStruct || usedByNode) {
    const message = "Cannot delete a data type that is used by a variable or node.";
    if (typeof toast === "function") toast(message);
    else if (typeof rtLog === "function") rtLog(message, "warn");
    return false;
  }
  const list = kind === "enum" ? enumDefinitions : structDefinitions;
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) return false;
  list.splice(index, 1);
  refreshVariablePanel();
  if (typeof libraryRefreshFn === "function") libraryRefreshFn();
  if (typeof saveHistoryState === "function") saveHistoryState();
  return true;
}

function parseStructFieldLines(text) {
  const fields = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const entry = line.trim();
    if (!entry) continue;
    const split = entry.lastIndexOf(":");
    if (split < 1) throw new Error("Use one field per line as name:type.");
    const name = entry.slice(0, split).trim();
    const type = resolveVariableTypeName(entry.slice(split + 1));
    if (!type) throw new Error("Unknown field type in '" + entry + "'.");
    fields.push({ name, type });
  }
  return fields;
}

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
    case VAR_TYPE_OBJECT:
      return {};
    default:
      if (String(type).startsWith("enum:")) {
        const definition = getDataTypeDefinition(type);
        return definition ? definition.values[0] : "";
      }
      if (String(type).startsWith("struct:"))
        return defaultStructValue(getDataTypeDefinition(type));
      return null;
  }
}

function defaultStructValue(definition) {
  const value = {};
  for (const field of (definition && definition.fields) || [])
    value[field.name] = defaultScalarForType(field.type);
  return value;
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

function switchValuesEqual(a, b, pairs) {
  if (Object.is(a, b)) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  )
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  pairs = pairs || new WeakMap();
  if (pairs.has(a)) return pairs.get(a) === b;
  pairs.set(a, b);
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set && b instanceof Set) || a.size !== b.size)
      return false;
    const remaining = Array.from(b);
    for (const value of a) {
      const index = remaining.findIndex((other) =>
        switchValuesEqual(value, other, pairs),
      );
      if (index < 0) return false;
      remaining.splice(index, 1);
    }
    return true;
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map) || a.size !== b.size)
      return false;
    for (const [key, value] of a) {
      if (!b.has(key) || !switchValuesEqual(value, b.get(key), pairs))
        return false;
    }
    return true;
  }
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    if (
      keysA[i] !== keysB[i] ||
      !switchValuesEqual(a[keysA[i]], b[keysB[i]], pairs)
    )
      return false;
  }
  return true;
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
    if (type === VAR_TYPE_OBJECT || String(type).startsWith("struct:")) {
      const source = value && typeof value === "object" && !Array.isArray(value)
        ? value
        : {};
      if (type === VAR_TYPE_OBJECT) return cloneVariableValue(source, {});
      const definition = getDataTypeDefinition(type);
      const result = {};
      for (const field of (definition && definition.fields) || []) {
        result[field.name] = normalizeVariableDefault(
          source[field.name],
          field.type,
          "single",
        );
      }
      return result;
    }
    if (String(type).startsWith("enum:")) {
      const definition = getDataTypeDefinition(type);
      const selected = String(value == null ? "" : value);
      return definition && definition.values.includes(selected)
        ? selected
        : definition
          ? definition.values[0]
          : "";
    }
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
  if (c === "single" && (v.type === VAR_TYPE_OBJECT || String(v.type).startsWith("struct:")))
    return JSON.stringify(v.defaultValue || {});
  if (c === "single" && String(v.type).startsWith("enum:"))
    return String(v.defaultValue || "");
  if (c === "set") return Array.from(v.defaultValue || []).join(", ");
  if (c === "map") return JSON.stringify(v.defaultValue || {});
  if (c === "array")
    return (Array.isArray(v.defaultValue) ? v.defaultValue : []).join(", ");
  return v.defaultValue == null ? "" : String(v.defaultValue);
}

// Parse the compact text editor used by the Variables panel.
function parseVariableDefaultText(text, type, container) {
  const c = normalizeContainer(container);
  if (c === "map" || type === VAR_TYPE_OBJECT || String(type).startsWith("struct:")) {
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
  const definition = getDataTypeDefinition(v.type);
  const name = definition ? definition.name : v.type;
  if (container === "single") return name;
  if (container === "array") return name + "[]";
  if (container === "set") return "set<" + name + ">";
  return "map<" + name + ">";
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
  if (v.type === VAR_TYPE_OBJECT || String(v.type).startsWith("struct:"))
    return PIN_OBJECT;
  return VAR_TYPE_PIN[v.type] || PIN_ANY;
}

function variablePinType(v) {
  if (!v) return PIN_ANY;
  return String(v.type).startsWith("enum:") || String(v.type).startsWith("struct:")
    ? v.type
    : VAR_TYPE_PIN[v.type] || PIN_ANY;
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
  const resolvedType = isVariableType(type) ? type : VAR_TYPE_ANY;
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
  if (!isVariableType(newType)) return;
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

function renderDataTypeManager() {
  const host = document.getElementById("data-type-list");
  if (!host) return;
  host.innerHTML = "";
  const groups = [
    { kind: "enum", label: "Enums", list: enumDefinitions },
    { kind: "struct", label: "Structures", list: structDefinitions },
  ];
  for (const group of groups) {
    const heading = document.createElement("div");
    heading.className = "empty-msg";
    heading.textContent = group.label;
    host.appendChild(heading);
    if (!group.list.length) {
      renderVariableEmpty(host, "None");
      continue;
    }
    for (const item of group.list) {
      const row = document.createElement("div");
      row.className = "var-row";
      const name = document.createElement("span");
      name.className = "field-label";
      name.textContent = item.name;
      const detail = document.createElement("span");
      detail.className = "data-type-detail";
      detail.textContent =
        group.kind === "enum"
          ? item.values.join(" · ")
          : item.fields.map((field) => field.name + ": " + variableTypeLabel({ type: field.type, container: "single" })).join(", ");
      const remove = document.createElement("button");
      remove.className = "mini-btn danger";
      remove.textContent = "×";
      remove.title = "Delete unused " + group.kind;
      remove.onclick = () => deleteDataType(group.kind, item.id);
      const edit = document.createElement("button");
      edit.className = "mini-btn";
      edit.textContent = "…";
      edit.title = "Edit " + group.kind;
      edit.onclick = () => editDataType(group.kind, item);
      row.appendChild(name);
      row.appendChild(detail);
      row.appendChild(edit);
      row.appendChild(remove);
      host.appendChild(row);
    }
  }
}

function editDataType(kind, definition) {
  const name = prompt(kind === "enum" ? "Enum name:" : "Structure name:", definition.name);
  if (name === null) return;
  const text =
    kind === "enum"
      ? prompt("Enum values (comma-separated):", definition.values.join(", "))
      : prompt(
          "Fields, one per line as name:type.",
          definition.fields
            .map(
              (field) =>
                field.name +
                ":" +
                (getDataTypeDefinition(field.type)
                  ? getDataTypeDefinition(field.type).name
                  : field.type),
            )
            .join("\n"),
        );
  if (text === null) return;
  try {
    if (kind === "enum")
      updateEnumDefinition(definition.id, name, text.split(","));
    else
      updateStructDefinition(
        definition.id,
        name,
        parseStructFieldLines(text),
      );
  } catch (error) {
    if (typeof toast === "function") toast(error.message || String(error));
    else throw error;
  }
}

function refreshVariablePanel() {
  renderDataTypeManager();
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

function renderVariableRow(v) {
  const row = document.createElement("div");
  row.className = "var-row" + (isLocalVariable(v) ? " var-row-local" : "");

  const head = document.createElement("div");
  head.className = "var-row-head";

  const container = normalizeContainer(v.container);
  const badge = document.createElement("span");
  badge.className = "var-type-badge";
  badge.style.background = pinColorFor({
    type: variablePinType(v),
    container:
      v.type === VAR_TYPE_OBJECT && container === CONTAINER_SINGLE
        ? CONTAINER_MAP
        : container,
  });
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
  for (const t of variableTypeOptions()) {
    const opt = document.createElement("option");
    opt.value = t.value;
    opt.textContent = t.label;
    if (t.value === v.type) opt.selected = true;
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

  const enumDefinition = getDataTypeDefinition(v.type);
  if (container === "single" && enumDefinition && v.type.startsWith("enum:")) {
    const sel = document.createElement("select");
    sel.className = "field-input";
    for (const value of enumDefinition.values) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      option.selected = value === v.defaultValue;
      sel.appendChild(option);
    }
    sel.onchange = () => setVariableDefault(v.id, sel.value);
    body.appendChild(sel);
  } else if (container === "single" && v.type === VAR_TYPE_BOOLEAN) {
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
  const enumBtn = document.getElementById("enum-add");
  if (enumBtn)
    enumBtn.onclick = () => {
      const name = prompt("Enum name:");
      if (name === null) return;
      const values = prompt("Enum values (comma-separated):", "NewEnumerator0, NewEnumerator1");
      if (values === null) return;
      try {
        createEnumDefinition(name, values.split(","));
      } catch (error) {
        if (typeof toast === "function") toast(error.message || String(error));
        else throw error;
      }
    };
  const structBtn = document.getElementById("struct-add");
  if (structBtn)
    structBtn.onclick = () => {
      const name = prompt("Structure name:");
      if (name === null) return;
      const fields = prompt(
        "Fields, one per line as name:type. Built-in types: number, string, boolean, object, any.",
        "value:number",
      );
      if (fields === null) return;
      try {
        createStructDefinition(name, parseStructFieldLines(fields));
      } catch (error) {
        if (typeof toast === "function") toast(error.message || String(error));
        else throw error;
      }
    };
  refreshVariablePanel();
}
