// @anchor(arch) #12 a2205c0d-bc67-401a-b001-799f9695b581 | Node library & type registry | NODE_DEFS, pin/container colors and the GNode/GConnection models.
// ============================================================
// PIN TYPES, CONTAINERS & COLORS — one registry for the whole editor.
// Pins, variable nodes, inspector badges and wires all resolve their
// color/shape through the helpers below so they can never drift apart.
// ============================================================

const PIN_EXEC = "exec";
const PIN_NUMBER = "number";
const PIN_STRING = "string";
const PIN_BOOLEAN = "boolean";
const PIN_ARRAY = "array";
const PIN_OBJECT = "object";
const PIN_SERIES = "series";
const PIN_ANY = "any";

// UE5-style containers. A variable/pin has a `container` plus an element type
// (`type`). Legacy pins with type `array`/`object` map to containers.
const CONTAINER_SINGLE = "single";
const CONTAINER_ARRAY = "array";
const CONTAINER_SET = "set";
const CONTAINER_MAP = "map";

const CONTAINER_TYPES = [
  {
    id: CONTAINER_SINGLE,
    label: "Single",
    symbol: "",
    shape: "circle",
    accent: null,
  },
  {
    id: CONTAINER_ARRAY,
    label: "Array",
    symbol: "[]",
    shape: "square",
    accent: "#FFC107",
  },
  {
    id: CONTAINER_SET,
    label: "Set",
    symbol: "{}",
    shape: "diamond",
    accent: "#E040FB",
  },
  {
    id: CONTAINER_MAP,
    label: "Map",
    symbol: "{:}",
    shape: "hex",
    accent: "#00BFA5",
  },
];

// Accept UE5-ish wording from configs and older docs.
const CONTAINER_ALIASES = {
  scalar: CONTAINER_SINGLE,
  value: CONTAINER_SINGLE,
  list: CONTAINER_ARRAY,
  arraylist: CONTAINER_ARRAY,
  dictionary: CONTAINER_MAP,
  dict: CONTAINER_MAP,
  table: CONTAINER_MAP,
  hashmap: CONTAINER_MAP,
};

// The single source of truth for data-type colors.
const DATA_TYPE_REGISTRY = [
  { type: PIN_EXEC, label: "Exec", color: "#FFFFFF", container: false },
  { type: PIN_NUMBER, label: "Number", color: "#8BC34A" },
  { type: PIN_STRING, label: "String", color: "#FF4081" },
  { type: PIN_BOOLEAN, label: "Boolean", color: "#F44336" },
  { type: PIN_ARRAY, label: "Array", color: "#FFC107", container: true },
  { type: PIN_OBJECT, label: "Object", color: "#03A9F4", container: true },
  { type: PIN_SERIES, label: "Series", color: "#00BCD4" },
  { type: PIN_ANY, label: "Any", color: "#9E9E9E" },
];

const TYPE_COLORS = Object.create(null);
for (const entry of DATA_TYPE_REGISTRY) TYPE_COLORS[entry.type] = entry.color;

// Kept for backwards compatibility: every existing caller indexes by raw type.
const PIN_COLOR = TYPE_COLORS;

function normalizeContainer(container) {
  const key = String(container || "").toLowerCase();
  if (CONTAINER_TYPES.some((c) => c.id === key)) return key;
  if (CONTAINER_ALIASES[key]) return CONTAINER_ALIASES[key];
  return CONTAINER_SINGLE;
}

function containerInfo(container) {
  const id = normalizeContainer(container);
  return (
    CONTAINER_TYPES.find((c) => c.id === id) ||
    CONTAINER_TYPES[CONTAINER_SINGLE]
  );
}

function containerShape(container) {
  return containerInfo(container).shape;
}

function containerSymbol(container) {
  return containerInfo(container).symbol;
}

function containerLabel(container) {
  return containerInfo(container).label;
}

function mixHexColors(a, b, amount) {
  const parse = (hex) => {
    if (typeof hex !== "string" || hex.charAt(0) !== "#") return [0, 0, 0];
    return [
      parseInt(hex.slice(1, 3), 16) || 0,
      parseInt(hex.slice(3, 5), 16) || 0,
      parseInt(hex.slice(5, 7), 16) || 0,
    ];
  };
  const t = Math.max(0, Math.min(1, Number(amount) || 0));
  const ca = parse(a);
  const cb = parse(b);
  const parts = ca.map((v, i) => Math.round(v + (cb[i] - v) * t));
  return (
    "#" +
    parts.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()
  );
}

// Canonical descriptor for a pin definition or a raw (type, container) pair.
// `element` is the value type inside the container (`any` = wildcard).
function canonicalPinDescriptor(pinOrType, containerOverride) {
  let type;
  let container;
  if (pinOrType && typeof pinOrType === "object") {
    type = pinOrType.type;
    container = pinOrType.container;
  } else {
    type = pinOrType;
    container = containerOverride;
  }
  if (type === PIN_EXEC) {
    return {
      type: PIN_EXEC,
      element: PIN_EXEC,
      container: CONTAINER_SINGLE,
      wildcard: false,
    };
  }
  if (container === undefined || container === null) {
    container =
      type === PIN_ARRAY
        ? CONTAINER_ARRAY
        : type === PIN_OBJECT
          ? CONTAINER_MAP
          : CONTAINER_SINGLE;
  }
  container = normalizeContainer(container);
  if (type === PIN_ARRAY) {
    return {
      type,
      element: PIN_ANY,
      container: CONTAINER_ARRAY,
      wildcard: false,
    };
  }
  if (type === PIN_OBJECT) {
    return {
      type,
      element: PIN_ANY,
      container: CONTAINER_MAP,
      wildcard: false,
    };
  }
  return {
    type,
    element: type || PIN_ANY,
    container,
    wildcard: type === PIN_ANY && container === CONTAINER_SINGLE,
  };
}

// Colors that encode both the value type and the container.
function pinColorFor(pinOrType, containerOverride) {
  const desc = canonicalPinDescriptor(pinOrType, containerOverride);
  if (desc.type === PIN_EXEC) return TYPE_COLORS[PIN_EXEC];
  const base = PIN_COLOR[desc.type] || PIN_COLOR[PIN_ANY];
  // Legacy array/object pins already encode their container in their color.
  if (desc.type === PIN_ARRAY || desc.type === PIN_OBJECT) return base;
  const info = containerInfo(desc.container);
  if (!info.accent) return base;
  return mixHexColors(base, info.accent, 0.45);
}

// Shape drawn for a pin: exec triangle, circle = single, square = array,
// diamond = set, hexagon = map.
function pinShapeFor(pinOrType) {
  if (pinOrType && typeof pinOrType === "object" && pinOrType.type === PIN_EXEC)
    return "exec";
  const desc = canonicalPinDescriptor(pinOrType);
  if (desc.type === PIN_EXEC) return "exec";
  if (desc.type === PIN_ARRAY) return "square";
  if (desc.type === PIN_OBJECT) return "hex";
  return containerShape(desc.container);
}

function pinTypeLabel(pinOrType) {
  const desc = canonicalPinDescriptor(pinOrType);
  if (desc.type === PIN_EXEC) return "exec";
  if (desc.type === PIN_ARRAY) return "array";
  if (desc.type === PIN_OBJECT) return "object";
  if (desc.container === CONTAINER_SINGLE) return desc.type;
  return desc.type + containerSymbol(desc.container);
}

// Scalar casts supported implicitly when two compatible pins differ in type.
const SCALAR_CONVERSIONS = {
  [PIN_NUMBER]: { [PIN_STRING]: true, [PIN_BOOLEAN]: true },
  [PIN_STRING]: { [PIN_NUMBER]: true, [PIN_BOOLEAN]: true },
  [PIN_BOOLEAN]: { [PIN_NUMBER]: true, [PIN_STRING]: true },
};

function canCastElement(fromElement, toElement) {
  if (fromElement === toElement) return true;
  if (fromElement === PIN_ANY || toElement === PIN_ANY) return true;
  return !!(SCALAR_CONVERSIONS[fromElement] || {})[toElement];
}

// Full compatibility/conversion info for a source (out) pin and target (in) pin.
// Returns { ok, conversion, kind, from, to } where kind is
// "none" | "cast" | "array-set".
function pinConnectionInfo(fromPin, toPin) {
  const from = canonicalPinDescriptor(fromPin);
  const to = canonicalPinDescriptor(toPin);
  const result = { ok: false, conversion: false, kind: "none", from, to };

  if (from.type === PIN_EXEC || to.type === PIN_EXEC) {
    result.ok = from.type === PIN_EXEC && to.type === PIN_EXEC;
    return result;
  }

  // `any` (single) is a full wildcard and keeps its existing graph semantics.
  if (from.wildcard || to.wildcard) {
    result.ok = true;
    return result;
  }

  const sameContainer = from.container === to.container;
  const containerPair =
    (from.container === CONTAINER_ARRAY && to.container === CONTAINER_SET) ||
    (from.container === CONTAINER_SET && to.container === CONTAINER_ARRAY);

  if (!sameContainer && !containerPair) return result;
  if (!canCastElement(from.element, to.element)) return result;

  result.ok = true;
  if (!sameContainer) {
    result.conversion = true;
    result.kind = "array-set";
    return result;
  }
  if (from.element !== to.element &&
      from.element !== PIN_ANY &&
      to.element !== PIN_ANY) {
    result.conversion = true;
    result.kind = "cast";
  }
  return result;
}

// pin compatibility: exec only connects to exec; data pins connect to the same
// type, to `any`, or to a type that has an implicit conversion (number/string/
// boolean, array<->set). Accepts pin objects or raw type strings.
function pinTypesCompatible(a, b, aContainer, bContainer) {
  const pinA =
    a && typeof a === "object" ? a : { type: a, container: aContainer };
  const pinB =
    b && typeof b === "object" ? b : { type: b, container: bContainer };
  return pinConnectionInfo(pinA, pinB).ok;
}
// Coerce a runtime value flowing from `fromPin` into `toPin`.
function convertPinValue(value, fromPin, toPin) {
  const info = pinConnectionInfo(fromPin, toPin);
  if (!info.ok || !info.conversion) return value;
  if (info.kind === "array-set") {
    if (value === null || value === undefined) return value;
    const iterable =
      typeof value === "object" &&
      typeof value[Symbol.iterator] === "function";
    if (!iterable) return value;
    return info.to.container === CONTAINER_SET
      ? new Set(Array.from(value))
      : Array.from(value);
  }
  switch (info.to.element) {
    case PIN_NUMBER:
      return Number(value);
    case PIN_STRING:
      return String(value);
    case PIN_BOOLEAN:
      return Boolean(value);
    default:
      return value;
  }
}

// Derive the variable spec (type + container) implied by a promoted pin.
function variableSpecFromPin(pin) {
  const desc = canonicalPinDescriptor(pin);
  if (desc.type === PIN_EXEC) return null;
  if (desc.container === CONTAINER_ARRAY)
    return {
      type:
        desc.type === PIN_ANY || desc.element === PIN_ANY
          ? "any"
          : pinVariableType(desc.element),
      container: CONTAINER_ARRAY,
    };
  if (desc.container === CONTAINER_SET)
    return {
      type:
        desc.element === PIN_ANY ? "any" : pinVariableType(desc.element),
      container: CONTAINER_SET,
    };
  if (desc.container === CONTAINER_MAP)
    return {
      type: "any",
      container: CONTAINER_MAP,
    };
  return {
    type: pinVariableType(desc.element),
    container: CONTAINER_SINGLE,
  };
}

function pinVariableType(pinType) {
  if (pinType === PIN_NUMBER) return "number";
  if (pinType === PIN_STRING) return "string";
  if (pinType === PIN_BOOLEAN) return "boolean";
  return "any";
}

// Icons offered by comment boxes. `value` is stored in node.fields.icon and
// rendered on the canvas; `label` is only used by the inspector dropdown.
const COMMENT_ICON_OPTIONS = [
  { value: "none", label: "None" },
  { value: "📌", label: "📌 Pin" },
  { value: "⚙", label: "⚙ Gear" },
  { value: "✔", label: "✔ Check" },
  { value: "⚠", label: "⚠ Warning" },
  { value: "★", label: "★ Star" },
  { value: "⚡", label: "⚡ Bolt" },
  { value: "▶", label: "▶ Play" },
  { value: "●", label: "● Dot" },
  { value: "◆", label: "◆ Diamond" },
  { value: "🔧", label: "🔧 Wrench" },
  { value: "📄", label: "📄 Doc" },
  { value: "🔍", label: "🔍 Search" },
];

// ============================================================
// NODE DEFINITIONS — the "node library"
// ============================================================
//
// shape:
//   { title, category, color, in: [{name, type, default?}], out: [{name, type}],
//     fields?: [{key, label, kind: "number"|"string"|"boolean", default}] }
//
// Each node has an exec pin in `in` if it should appear in the exec chain,
// and an exec pin in `out` if it has follow-up. Pure expression nodes have neither.
// ============================================================

const NODE_DEFS = {
  // ---- Flow ----
  entry: {
    title: "Entry",
    category: "Flow",
    color: "#4CAF50",
    in: [],
    out: [{ name: "", type: PIN_EXEC }],
  },
  return_: {
    title: "Return",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_ANY, default: null },
    ],
    out: [],
  },
  branch: {
    title: "Branch (if)",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "condition", type: PIN_BOOLEAN, default: false },
    ],
    out: [
      { name: "true", type: PIN_EXEC },
      { name: "false", type: PIN_EXEC },
    ],
  },
  forloop: {
    title: "For Loop",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "first", type: PIN_NUMBER, default: 0 },
      { name: "last", type: PIN_NUMBER, default: 10 },
      { name: "break", type: PIN_EXEC },
    ],
    out: [
      { name: "body", type: PIN_EXEC },
      { name: "index", type: PIN_NUMBER },
      { name: "completed", type: PIN_EXEC },
    ],
    fields: [
      { key: "inclusive", label: "Inclusive", kind: "boolean", default: false },
    ],
  },
  whileloop: {
    title: "While Loop",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "condition", type: PIN_BOOLEAN, default: true },
    ],
    out: [
      { name: "body", type: PIN_EXEC },
      { name: "completed", type: PIN_EXEC },
    ],
  },
  reroute: {
    title: "Reroute",
    category: "Flow",
    color: "#9E9E9E",
    in: [{ name: "", type: PIN_ANY }],
    out: [{ name: "", type: PIN_ANY }],
    isReroute: true,
  },
  sequence: {
    title: "Sequence",
    category: "Flow",
    color: "#4CAF50",
    in: [{ name: "", type: PIN_EXEC }],
    out: [],
    variadic: {
      side: "out",
      field: "count",
      label: "Outputs",
      min: 2,
      max: 10,
      default: 2,
      pin: (i) => ({ name: String(i), type: PIN_EXEC }),
      effect:
        "Outputs one exec pin per count, named \"0\"..\"count-1\"; there are no data outputs.",
    },
  },
  foreach: {
    title: "For Each",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "array", type: PIN_ARRAY },
    ],
    out: [
      { name: "body", type: PIN_EXEC },
      { name: "item", type: PIN_ANY },
      { name: "index", type: PIN_NUMBER },
      { name: "completed", type: PIN_EXEC },
    ],
  },
  gate: {
    title: "Gate (bool)",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "open", type: PIN_BOOLEAN, default: true },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  gate_flow: {
    title: "Gate",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "enter", type: PIN_EXEC },
      { name: "open", type: PIN_EXEC },
      { name: "close", type: PIN_EXEC },
      { name: "toggle", type: PIN_EXEC },
      { name: "start closed", type: PIN_BOOLEAN, default: false },
    ],
    out: [{ name: "exit", type: PIN_EXEC }],
  },
  do_once: {
    title: "Do Once",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "reset", type: PIN_EXEC },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  do_n: {
    title: "Do N",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "enter", type: PIN_EXEC },
      { name: "n", type: PIN_NUMBER, default: 1 },
      { name: "reset", type: PIN_EXEC },
    ],
    out: [{ name: "exit", type: PIN_EXEC }],
  },
  flip_flop: {
    title: "Flip Flop",
    category: "Flow",
    color: "#4CAF50",
    in: [{ name: "", type: PIN_EXEC }],
    out: [
      { name: "A", type: PIN_EXEC },
      { name: "B", type: PIN_EXEC },
      { name: "is A", type: PIN_BOOLEAN },
    ],
  },
  multi_gate: {
    title: "MultiGate",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "reset", type: PIN_EXEC },
      { name: "random", type: PIN_BOOLEAN, default: false },
      { name: "loop", type: PIN_BOOLEAN, default: false },
      { name: "start", type: PIN_NUMBER, default: -1 },
    ],
    out: [],
    variadic: {
      side: "out",
      field: "count",
      label: "Outputs",
      min: 2,
      max: 16,
      default: 2,
      pin: (i) => ({ name: "out " + i, type: PIN_EXEC }),
      effect:
        "Outputs one exec pin per count, named \"out 0\"..; each activation fires the next unused one.",
    },
  },
  switch: {
    title: "Switch on Int",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_NUMBER, default: 0 },
    ],
    out: [],
    variadic: {
      side: "out",
      field: "count",
      label: "Cases",
      min: 1,
      max: 32,
      default: 3,
      pin: (i, node) => ({
        name: String(switchStartIndex(node) + i),
        type: PIN_EXEC,
      }),
      tail: switchDefaultTail,
      effect:
        "Outputs count case exec pins numbered from fields.startIndex, then a \"default\" exec pin unless fields.hasDefault is false.",
    },
    fields: [
      {
        key: "startIndex",
        label: "Start index",
        kind: "number",
        default: 0,
        step: 1,
        affectsPins: true,
      },
      {
        key: "hasDefault",
        label: "Default pin",
        kind: "boolean",
        default: true,
        affectsPins: true,
      },
    ],
  },
  switch_string: {
    title: "Switch on String",
    category: "Flow",
    color: "#4CAF50",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_STRING, default: "" },
    ],
    out: [],
    variadic: {
      side: "out",
      field: "cases",
      list: true,
      label: "Cases",
      min: 1,
      max: 32,
      default: ["case 1", "case 2"],
      newItem: nextCaseName,
      pin: (i, node, item) => ({ name: String(item), type: PIN_EXEC }),
      tail: switchDefaultTail,
      effect:
        "Outputs one exec pin per string in fields.cases (exact, case-sensitive match), then a \"default\" exec pin unless fields.hasDefault is false.",
    },
    fields: [
      {
        key: "hasDefault",
        label: "Default pin",
        kind: "boolean",
        default: true,
        affectsPins: true,
      },
    ],
  },

  // ---- Layout / annotation ----
  comment: {
    title: "Comment",
    category: "Layout",
    color: "#3a3f4b",
    isComment: true,
    in: [],
    out: [],
    fields: [
      { key: "text", label: "Text", kind: "string", default: "Comment" },
      {
        key: "icon",
        label: "Icon",
        kind: "select",
        options: COMMENT_ICON_OPTIONS,
        default: "none",
      },
      {
        key: "fontSize",
        label: "Font size",
        kind: "number",
        default: 12,
        min: 8,
        max: 48,
      },
      { key: "color", label: "Accent", kind: "color", default: "#00dc82" },
      {
        key: "bgColor",
        label: "Background",
        kind: "color",
        default: "#00dc82",
      },
      {
        key: "bgStyle",
        label: "BG style",
        kind: "select",
        options: ["translucent", "solid", "none"],
        default: "translucent",
      },
      {
        key: "borderColor",
        label: "Border",
        kind: "color",
        default: "#00dc82",
      },
      {
        key: "borderStyle",
        label: "Border style",
        kind: "select",
        options: ["dashed", "solid", "dotted", "none"],
        default: "dashed",
      },
      {
        key: "borderWidth",
        label: "Border width",
        kind: "number",
        default: 1.5,
        min: 0,
        max: 8,
        step: 0.5,
      },
      { key: "w", label: "", kind: "number", default: 260, hidden: true },
      { key: "h", label: "", kind: "number", default: 150, hidden: true },
    ],
  },

  // ---- Output ----
  print: {
    title: "Print",
    category: "Output",
    color: "#009688",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_ANY, default: "" },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  log_warn: {
    title: "Log Warning",
    category: "Output",
    color: "#FF9800",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_ANY, default: "" },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  log_error: {
    title: "Log Error",
    category: "Output",
    color: "#F44336",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_ANY, default: "" },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  clear_output: {
    title: "Clear Output",
    category: "Output",
    color: "#607D8B",
    in: [{ name: "", type: PIN_EXEC }],
    out: [{ name: "", type: PIN_EXEC }],
  },
  plot_graph: {
    title: "Plot Graph",
    category: "Output",
    color: "#00BCD4",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "x", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_EXEC }],
    variadic: {
      side: "in",
      field: "seriesCount",
      label: "Series",
      min: 1,
      max: 16,
      default: 3,
      pin: (i) => ({ name: "series" + (i + 1), type: PIN_SERIES }),
      effect:
        "Inputs are exec (index 0), x (index 1), then series1..seriesCount. Wire a Plot Series output to the matching series input index (series1 starts at index 2).",
    },
    fields: [
      { key: "chart", label: "Chart tab", kind: "string", default: "" },
      { key: "preset", label: "Chart preset", kind: "select", options: plotPresetOptions, default: "" },
      { key: "title", label: "Title", kind: "string", default: "" },
      { key: "xLabel", label: "X axis", kind: "string", default: "X" },
      { key: "yLabel", label: "Y axis", kind: "string", default: "Y" },
      { key: "y2Label", label: "Right Y axis", kind: "string", default: "" },
      {
        key: "legendPos", label: "Legend", kind: "select",
        options: ["top-right", "top-left", "bottom-right", "bottom-left"], default: "top-right",
      },
      { key: "showLegend", label: "Show legend", kind: "boolean", default: true },
      {
        key: "tickFormat", label: "Tick format", kind: "select",
        options: ["auto", "fixed", "scientific"], default: "auto",
      },
      { key: "logX", label: "Log X", kind: "boolean", default: false },
      { key: "logY", label: "Log Y", kind: "boolean", default: false },
      { key: "refLines", label: "Reference lines", kind: "string", default: "" },
    ],
  },
  plot_series: {
    title: "Plot Series",
    category: "Output",
    color: "#00BCD4",
    in: [
      { name: "y", type: PIN_NUMBER, default: 0 },
      { name: "x", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "series", type: PIN_SERIES }],
    isPlotSeries: true,
    fields: [
      { key: "label", label: "Label", kind: "string", default: "Series" },
      { key: "color", label: "Color", kind: "color",  default: "#00dc82" },
      {
        key: "style", label: "Style", kind: "select",
        options: ["line", "step", "scatter", "bar", "area"], default: "line",
      },
      { key: "lineWidth", label: "Line width", kind: "number", default: 1.5 },
      {
        key: "dash", label: "Line pattern", kind: "select",
        options: ["solid", "dash", "dot"], default: "solid",
      },
      {
        key: "marker", label: "Marker", kind: "select",
        options: ["none", "circle", "square", "triangle"], default: "circle",
      },
      { key: "opacity", label: "Opacity", kind: "number", default: 0.8 },
      {
        key: "axis", label: "Y axis", kind: "select",
        options: ["left", "right"], default: "left",
      },
      { key: "stack", label: "Stack", kind: "boolean", default: false },
    ],
  },
  plot_data: {
    title: "Plot Data",
    category: "Output",
    color: "#00BCD4",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "data", type: PIN_ANY, default: [] },
    ],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "series", type: PIN_SERIES },
    ],
    fields: [
      { key: "chart", label: "Chart tab", kind: "string", default: "" },
      { key: "preset", label: "Chart preset", kind: "select", options: plotPresetOptions, default: "" },
      { key: "label", label: "Label", kind: "string", default: "Data" },
      { key: "color", label: "Color", kind: "color", default: "#00dc82" },
      {
        key: "style", label: "Style", kind: "select",
        options: ["line", "step", "scatter", "bar", "area"], default: "line",
      },
      { key: "lineWidth", label: "Line width", kind: "number", default: 1.5 },
      {
        key: "dash", label: "Line pattern", kind: "select",
        options: ["solid", "dash", "dot"], default: "solid",
      },
      { key: "opacity", label: "Opacity", kind: "number", default: 0.8 },
    ],
  },

  // ---- Input ----
  time: {
    title: "Time",
    category: "Input",
    color: "#8BC34A",
    in: [],
    out: [{ name: "seconds", type: PIN_NUMBER }],
  },
  mouse_position: {
    title: "Mouse Position",
    category: "Input",
    color: "#8BC34A",
    in: [],
    out: [
      { name: "x", type: PIN_NUMBER },
      { name: "y", type: PIN_NUMBER },
    ],
  },
  http_fetch: {
    title: "HTTP Fetch",
    category: "Input",
    color: "#9C27B0",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "url", type: PIN_STRING, default: "" },
      { name: "method", type: PIN_STRING, default: "GET" },
      { name: "body", type: PIN_ANY },
    ],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "data", type: PIN_ANY },
      { name: "status", type: PIN_NUMBER },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
  },
  data_stream: {
    title: "Data Stream",
    category: "Input",
    color: "#00BCD4",
    in: [],
    out: [{ name: "value", type: PIN_NUMBER }],
    fields: [
      { key: "source", label: "Source", kind: "select", options: ["sine", "random walk", "noise", "counter", "constant"], default: "sine" },
      { key: "frequency", label: "Frequency", kind: "number", default: 0.1 },
      { key: "amplitude", label: "Amplitude", kind: "number", default: 1 },
      { key: "constant", label: "Value", kind: "number", default: 0 },
    ],
  },

  // ---- Constants ----
  number_literal: {
    title: "Number",
    category: "Constants",
    color: "#2196F3",
    in: [],
    out: [{ name: "", type: PIN_NUMBER }],
    fields: [{ key: "value", label: "Value", kind: "number", default: 0 }],
  },
  string_literal: {
    title: "String",
    category: "Constants",
    color: "#2196F3",
    in: [],
    out: [{ name: "", type: PIN_STRING }],
    fields: [{ key: "value", label: "Value", kind: "string", default: "" }],
  },
  bool_literal: {
    title: "Boolean",
    category: "Constants",
    color: "#2196F3",
    in: [],
    out: [{ name: "", type: PIN_BOOLEAN }],
    fields: [{ key: "value", label: "Value", kind: "boolean", default: false }],
  },

  // ---- Math ----
  add: variadicInputs(mathBin("+", "Add")),
  subtract: mathBin("-", "Subtract"),
  multiply: variadicInputs(mathBin("*", "Multiply")),
  divide: mathBin("/", "Divide"),
  modulo: mathBin("%", "Modulo"),
  power: mathBin("^", "Power"),
  sin: mathUnary("Sin"),
  cos: mathUnary("Cos"),
  tan: mathUnary("Tan"),
  asin: mathUnary("ASin"),
  acos: mathUnary("ACos"),
  atan: mathUnary("ATan"),
  random: {
    title: "Random",
    category: "Math",
    color: "#3F51B5",
    in: [
      { name: "min", type: PIN_NUMBER, default: 0 },
      { name: "max", type: PIN_NUMBER, default: 1 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
    fields: [{ key: "seed", label: "seed (0=off)", kind: "number", default: 0 }],
  },
  negate: mathUnary("Negate"),
  sqrt: mathUnary("Sqrt"),
  abs: mathUnary("Abs"),
  floor: mathUnary("Floor"),
  ceil: mathUnary("Ceil"),
  round: mathUnary("Round"),
  sign: mathUnary("Sign"),
  exp: mathUnary("Exp"),
  ln: mathUnary("Ln"),
  log10: mathUnary("Log10"),
  deg2rad: mathUnary("DegToRad"),
  rad2deg: mathUnary("RadToDeg"),
  min: variadicInputs(numBin("Min")),
  max: variadicInputs(numBin("Max")),
  atan2: {
    title: "Atan2",
    category: "Math",
    color: "#3a4a5a",
    in: [
      { name: "y", type: PIN_NUMBER, default: 0 },
      { name: "x", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  clamp: {
    title: "Clamp",
    category: "Math",
    color: "#3a4a5a",
    in: [
      { name: "value", type: PIN_NUMBER, default: 0 },
      { name: "min", type: PIN_NUMBER, default: 0 },
      { name: "max", type: PIN_NUMBER, default: 1 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  lerp: {
    title: "Lerp",
    category: "Math",
    color: "#3a4a5a",
    in: [
      { name: "a", type: PIN_NUMBER, default: 0 },
      { name: "b", type: PIN_NUMBER, default: 1 },
      { name: "t", type: PIN_NUMBER, default: 0.5 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  map_range: {
    title: "Map Range",
    category: "Math",
    color: "#3a4a5a",
    in: [
      { name: "value", type: PIN_NUMBER, default: 0 },
      { name: "inMin", type: PIN_NUMBER, default: 0 },
      { name: "inMax", type: PIN_NUMBER, default: 1 },
      { name: "outMin", type: PIN_NUMBER, default: 0 },
      { name: "outMax", type: PIN_NUMBER, default: 100 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  random_int: {
    title: "Random Int",
    category: "Math",
    color: "#3F51B5",
    in: [
      { name: "min", type: PIN_NUMBER, default: 0 },
      { name: "max", type: PIN_NUMBER, default: 10 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
    fields: [{ key: "seed", label: "seed (0=off)", kind: "number", default: 0 }],
  },
  pi: {
    title: "Pi",
    category: "Math",
    color: "#2196F3",
    in: [],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  e_const: {
    title: "E",
    category: "Math",
    color: "#2196F3",
    in: [],
    out: [{ name: "", type: PIN_NUMBER }],
  },

  // ---- Logic ----
  equals: cmp("==", "Equal"),
  not_equals: cmp("!=", "Not Equal"),
  greater: cmp(">", "Greater"),
  less: cmp("<", "Less"),
  greater_eq: cmp(">=", "Greater or Equal"),
  less_eq: cmp("<=", "Less or Equal"),
  and: variadicInputs({
    title: "AND",
    category: "Logic",
    color: "#E91E63",
    in: [
      { name: "a", type: PIN_BOOLEAN, default: false },
      { name: "b", type: PIN_BOOLEAN, default: false },
    ],
    out: [{ name: "", type: PIN_BOOLEAN }],
  }),
  or: variadicInputs({
    title: "OR",
    category: "Logic",
    color: "#E91E63",
    in: [
      { name: "a", type: PIN_BOOLEAN, default: false },
      { name: "b", type: PIN_BOOLEAN, default: false },
    ],
    out: [{ name: "", type: PIN_BOOLEAN }],
  }),
  not: {
    title: "NOT",
    category: "Logic",
    color: "#E91E63",
    in: [{ name: "x", type: PIN_BOOLEAN, default: false }],
    out: [{ name: "", type: PIN_BOOLEAN }],
  },
  xor: variadicInputs({
    title: "XOR",
    category: "Logic",
    color: "#E91E63",
    in: [
      { name: "a", type: PIN_BOOLEAN, default: false },
      { name: "b", type: PIN_BOOLEAN, default: false },
    ],
    out: [{ name: "", type: PIN_BOOLEAN }],
  }),
  select: {
    title: "Select",
    category: "Logic",
    color: "#E91E63",
    in: [
      { name: "condition", type: PIN_BOOLEAN, default: true },
      { name: "ifTrue", type: PIN_ANY, default: 0 },
      { name: "ifFalse", type: PIN_ANY, default: 0 },
    ],
    out: [{ name: "", type: PIN_ANY }],
  },

  // ---- String ----
  concat: variadicInputs({
    title: "Concat",
    category: "String",
    color: "#9C27B0",
    in: [
      { name: "a", type: PIN_ANY, default: "" },
      { name: "b", type: PIN_ANY, default: "" },
    ],
    out: [{ name: "", type: PIN_STRING }],
  }),
  to_string: {
    title: "To String",
    category: "String",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_ANY, default: 0 }],
    out: [{ name: "", type: PIN_STRING }],
  },
  string_length: {
    title: "String Length",
    category: "String",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_STRING, default: "" }],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  to_upper: {
    title: "To Upper",
    category: "String",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_STRING, default: "" }],
    out: [{ name: "", type: PIN_STRING }],
  },
  to_lower: {
    title: "To Lower",
    category: "String",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_STRING, default: "" }],
    out: [{ name: "", type: PIN_STRING }],
  },
  substring: {
    title: "Substring",
    category: "String",
    color: "#9C27B0",
    in: [
      { name: "value", type: PIN_STRING, default: "" },
      { name: "start", type: PIN_NUMBER, default: 0 },
      { name: "end", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_STRING }],
  },
  split: {
    title: "Split",
    category: "String",
    color: "#9C27B0",
    in: [
      { name: "value", type: PIN_STRING, default: "" },
      { name: "separator", type: PIN_STRING, default: "," },
    ],
    out: [{ name: "", type: PIN_ARRAY }],
  },
  string_replace: {
    title: "Replace",
    category: "String",
    color: "#9C27B0",
    in: [
      { name: "value", type: PIN_STRING, default: "" },
      { name: "search", type: PIN_STRING, default: "" },
      { name: "replacement", type: PIN_STRING, default: "" },
    ],
    out: [{ name: "", type: PIN_STRING }],
  },
  trim: {
    title: "Trim",
    category: "String",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_STRING, default: "" }],
    out: [{ name: "", type: PIN_STRING }],
  },
  index_of_str: {
    title: "Index Of",
    category: "String",
    color: "#9C27B0",
    in: [
      { name: "value", type: PIN_STRING, default: "" },
      { name: "search", type: PIN_STRING, default: "" },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  char_at: {
    title: "Char At",
    category: "String",
    color: "#9C27B0",
    in: [
      { name: "value", type: PIN_STRING, default: "" },
      { name: "index", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_STRING }],
  },

  // ---- Convert ----
  to_number: {
    title: "To Number",
    category: "Convert",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_ANY, default: "" }],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  to_boolean: {
    title: "To Boolean",
    category: "Convert",
    color: "#9C27B0",
    in: [{ name: "value", type: PIN_ANY, default: false }],
    out: [{ name: "", type: PIN_BOOLEAN }],
  },

  // ---- Arrays ----
  array_create: {
    title: "Make Array",
    category: "Data",
    color: "#FF9800",
    in: [],
    out: [{ name: "array", type: PIN_ARRAY }],
    variadic: {
      side: "in",
      field: "count",
      label: "Items",
      min: 0,
      max: 32,
      default: 0,
      pin: (i) => ({ name: String(i), type: PIN_ANY, default: 0 }),
      effect:
        "Inputs are named \"0\"..\"count-1\" and become the array elements in order; count 0 makes an empty array.",
    },
  },
  array_push: {
    title: "Array Push",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "array", type: PIN_ARRAY },
      { name: "item", type: PIN_ANY },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  array_get: {
    title: "Array Get",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "array", type: PIN_ARRAY },
      { name: "index", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "item", type: PIN_ANY }],
  },
  array_length: {
    title: "Array Length",
    category: "Data",
    color: "#FF9800",
    in: [{ name: "array", type: PIN_ARRAY }],
    out: [{ name: "length", type: PIN_NUMBER }],
  },
  array_set: {
    title: "Array Set",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "array", type: PIN_ARRAY },
      { name: "index", type: PIN_NUMBER, default: 0 },
      { name: "value", type: PIN_ANY },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  array_pop: {
    title: "Array Pop",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "array", type: PIN_ARRAY },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  array_slice: {
    title: "Array Slice",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "array", type: PIN_ARRAY },
      { name: "start", type: PIN_NUMBER, default: 0 },
      { name: "end", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "array", type: PIN_ARRAY }],
  },
  array_join: {
    title: "Array Join",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "array", type: PIN_ARRAY },
      { name: "separator", type: PIN_STRING, default: "," },
    ],
    out: [{ name: "", type: PIN_STRING }],
  },
  array_contains: {
    title: "Array Contains",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "array", type: PIN_ARRAY },
      { name: "item", type: PIN_ANY },
    ],
    out: [{ name: "", type: PIN_BOOLEAN }],
  },
  array_index_of: {
    title: "Array Index Of",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "array", type: PIN_ARRAY },
      { name: "item", type: PIN_ANY },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  array_sum: {
    title: "Array Sum",
    category: "Data",
    color: "#FF9800",
    in: [{ name: "array", type: PIN_ARRAY }],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  array_min: {
    title: "Array Min",
    category: "Data",
    color: "#FF9800",
    in: [{ name: "array", type: PIN_ARRAY }],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  array_max: {
    title: "Array Max",
    category: "Data",
    color: "#FF9800",
    in: [{ name: "array", type: PIN_ARRAY }],
    out: [{ name: "", type: PIN_NUMBER }],
  },
  array_reverse: {
    title: "Array Reverse",
    category: "Data",
    color: "#FF9800",
    in: [{ name: "array", type: PIN_ARRAY }],
    out: [{ name: "array", type: PIN_ARRAY }],
  },
  array_sort: {
    title: "Array Sort",
    category: "Data",
    color: "#FF9800",
    in: [{ name: "array", type: PIN_ARRAY }],
    out: [{ name: "array", type: PIN_ARRAY }],
  },
  array_concat: {
    title: "Array Concat",
    category: "Data",
    color: "#FF9800",
    in: [
      { name: "a", type: PIN_ARRAY },
      { name: "b", type: PIN_ARRAY },
    ],
    out: [{ name: "array", type: PIN_ARRAY }],
  },

  // ---- Objects ----
  object_create: {
    title: "Create Object",
    category: "Data",
    color: "#607D8B",
    in: [],
    out: [{ name: "object", type: PIN_OBJECT }],
  },
  object_set: {
    title: "Object Set",
    category: "Data",
    color: "#607D8B",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "object", type: PIN_OBJECT },
      { name: "key", type: PIN_STRING, default: "key" },
      { name: "value", type: PIN_ANY },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  object_get: {
    title: "Object Get",
    category: "Data",
    color: "#607D8B",
    in: [
      { name: "object", type: PIN_OBJECT },
      { name: "key", type: PIN_STRING, default: "key" },
    ],
    out: [{ name: "value", type: PIN_ANY }],
  },
  object_keys: {
    title: "Object Keys",
    category: "Data",
    color: "#607D8B",
    in: [{ name: "object", type: PIN_OBJECT }],
    out: [{ name: "keys", type: PIN_ARRAY }],
  },
  object_values: {
    title: "Object Values",
    category: "Data",
    color: "#607D8B",
    in: [{ name: "object", type: PIN_OBJECT }],
    out: [{ name: "values", type: PIN_ARRAY }],
  },
  object_has: {
    title: "Object Has",
    category: "Data",
    color: "#607D8B",
    in: [
      { name: "object", type: PIN_OBJECT },
      { name: "key", type: PIN_STRING, default: "key" },
    ],
    out: [{ name: "", type: PIN_BOOLEAN }],
  },

  // ---- Files ----
  // Helpers and node tables live in files.js.
  open_file: {
    title: "Open File",
    category: "Files",
    color: "#827717",
    in: [{ name: "", type: PIN_EXEC }],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "text", type: PIN_STRING },
      { name: "fileName", type: PIN_STRING },
      { name: "size", type: PIN_NUMBER },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
  },
  read_text_file: {
    title: "Read Text File",
    category: "Files",
    color: "#827717",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "fileName", type: PIN_STRING, default: "" },
    ],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "text", type: PIN_STRING },
      { name: "lines", type: PIN_ARRAY },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
  },
  load_file: {
    title: "Load File",
    category: "Files",
    color: "#2196F3",
    in: [{ name: "", type: PIN_EXEC }],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "data", type: PIN_ANY },
      { name: "text", type: PIN_STRING },
      { name: "success", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
    fields: [
      { key: "format", label: "Format", kind: "select", options: ["auto", "json", "csv", "text"], default: "auto" },
      { key: "hasHeader", label: "CSV has header", kind: "boolean", default: true },
    ],
  },
  parse_json: {
    title: "Parse JSON",
    category: "Files",
    color: "#827717",
    in: [{ name: "jsonText", type: PIN_STRING, default: "" }],
    // data/ok stay first so wires saved by the older node still line up.
    out: [
      { name: "data", type: PIN_ANY },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "isArray", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
  },
  parse_csv: {
    title: "Parse CSV",
    category: "Files",
    color: "#827717",
    in: [
      { name: "csvText", type: PIN_STRING, default: "" },
      { name: "delimiter", type: PIN_STRING, default: "," },
    ],
    out: [
      { name: "rows", type: PIN_ARRAY },
      { name: "headers", type: PIN_ARRAY },
      { name: "rowCount", type: PIN_NUMBER },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
    fields: [
      { key: "hasHeader", label: "Has header", kind: "boolean", default: true },
      { key: "autoNumber", label: "Auto number", kind: "boolean", default: true },
      {
        key: "emptyCell",
        label: "Empty cell",
        kind: "select",
        options: [
          { value: "text", label: 'empty text ""' },
          { value: "null", label: "null" },
          { value: "zero", label: "0" },
        ],
        default: "text",
      },
    ],
  },
  write_text_file: {
    title: "Write Text File",
    category: "Files",
    color: "#827717",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "text", type: PIN_STRING, default: "" },
      { name: "fileName", type: PIN_STRING, default: "output.txt" },
    ],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
  },
  export_json: {
    title: "Export JSON",
    category: "Files",
    color: "#827717",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "data", type: PIN_ANY, default: null },
      { name: "fileName", type: PIN_STRING, default: "data.json" },
    ],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "jsonText", type: PIN_STRING },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
    fields: [
      { key: "prettyPrint", label: "Pretty print", kind: "boolean", default: true },
    ],
  },
  export_csv: {
    title: "Export CSV",
    category: "Files",
    color: "#827717",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "rows", type: PIN_ARRAY },
      { name: "fileName", type: PIN_STRING, default: "data.csv" },
      { name: "delimiter", type: PIN_STRING, default: "," },
    ],
    out: [
      { name: "", type: PIN_EXEC },
      { name: "csvText", type: PIN_STRING },
      { name: "ok", type: PIN_BOOLEAN },
      { name: "error", type: PIN_STRING },
    ],
  },
  download_file: {
    title: "Download File",
    category: "Files",
    color: "#2196F3",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "content", type: PIN_ANY },
      { name: "filename", type: PIN_STRING, default: "download.txt" },
      { name: "mime", type: PIN_STRING, default: "text/plain" },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  },
  file_info: {
    title: "File Info",
    category: "Files",
    color: "#827717",
    in: [{ name: "fileName", type: PIN_STRING, default: "" }],
    out: [
      { name: "baseName", type: PIN_STRING },
      { name: "extension", type: PIN_STRING },
      { name: "mimeType", type: PIN_STRING },
    ],
  },
  format_path: {
    title: "Format Path",
    category: "Files",
    color: "#827717",
    in: [
      { name: "folder", type: PIN_STRING, default: "" },
      { name: "name", type: PIN_STRING, default: "file" },
      { name: "extension", type: PIN_STRING, default: ".txt" },
    ],
    out: [{ name: "path", type: PIN_STRING }],
  },

  // ---- Variables (specialized — varId set on instance) ----
  get_variable: {
    title: "Get Variable",
    category: "Variables",
    color: "#795548",
    in: [],
    out: [{ name: "", type: PIN_ANY }], // type tightened by variable
    isVariableNode: "get",
  },
  get_variable_validated: {
    title: "Validated Get",
    category: "Variables",
    color: "#795548",
    in: [],
    out: [
      { name: "value", type: PIN_ANY },
      { name: "is valid", type: PIN_BOOLEAN },
    ], // value type tightened by variable
    isVariableNode: "get_validated",
  },
  set_variable: {
    title: "Set Variable",
    category: "Variables",
    color: "#795548",
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_ANY, default: 0 },
    ],
    out: [{ name: "", type: PIN_EXEC }],
    isVariableNode: "set",
  },

  // ---- Validation ----
  is_valid: {
    title: "Is Valid",
    category: "Validation",
    color: "#26A69A",
    in: [{ name: "object", type: PIN_ANY, default: null }],
    out: [{ name: "is valid", type: PIN_BOOLEAN }],
  },

  // ---- Function nodes (defs resolved dynamically per function) ----
  function_call: {
    isFunctionNode: "call",
    title: "Function",
    category: "Functions",
    color: "#673AB7",
    in: [],
    out: [],
  },
  function_input: {
    isFunctionNode: "input",
    title: "Input",
    category: "Functions",
    color: "#03A9F4",
    in: [],
    out: [],
  },
  function_output: {
    isFunctionNode: "output",
    title: "Output",
    category: "Functions",
    color: "#F44336",
    in: [],
    out: [],
  },
};

function defaultForPinType(t) {
  if (t === PIN_NUMBER) return 0;
  if (t === PIN_STRING) return "";
  if (t === PIN_BOOLEAN) return false;
  if (t === PIN_ARRAY) return [];
  if (t === PIN_OBJECT) return {};
  return null;
}

function defaultForPin(pinOrType, containerOverride) {
  let type;
  let container;
  if (pinOrType && typeof pinOrType === "object") {
    type = pinOrType.type;
    container = pinOrType.container;
  } else {
    type = pinOrType;
    container = containerOverride;
  }
  const desc = canonicalPinDescriptor(type, container);
  if (desc.type === PIN_EXEC) return undefined;
  if (desc.container === CONTAINER_ARRAY) return [];
  if (desc.container === CONTAINER_SET) return new Set();
  if (desc.container === CONTAINER_MAP) return {};
  return defaultForPinType(type);
}

// MultiGate's choice of output, or -1 when all have fired and it doesn't loop.
// Self-contained: its source is copied into generated JavaScript.
function ngPickGate(used, count, isRandom, loop, start, random) {
  if (used.length >= count) {
    if (!loop) return -1;
    used.length = 0;
  }
  let pick = Math.floor(start);
  if (!(pick >= 0 && pick < count) || used.includes(pick)) {
    const free = [];
    for (let i = 0; i < count; i++) if (!used.includes(i)) free.push(i);
    pick = free[isRandom ? Math.floor(random() * free.length) : 0];
  }
  used.push(pick);
  return pick;
}

// Dynamic def lookup — function/variable nodes have per-instance pin layouts.
function getNodeDef(node) {
  const base = NODE_DEFS[node.type];
  if (base && base.isFunctionNode && typeof getFunctionById === "function") {
    const fn = getFunctionById(node.funcId);
    if (!fn) return base;
    if (base.isFunctionNode === "call") return fn.callDef();
    if (base.isFunctionNode === "input") return fn.inputNodeDef();
    if (base.isFunctionNode === "output") return fn.outputNodeDef();
  }
  if (base && base.isVariableNode && typeof getVariableById === "function")
    return buildVariableDef(node, base);
  if (base && base.variadic) return buildVariadicDef(node, base);
  return base;
}

// Variable pins adopt the referenced variable's declared type + container.
function buildVariableDef(node, base) {
  const kind = base.isVariableNode;
  const v = getVariableById(node.varId);
  const pinType =
    v && typeof VAR_TYPE_PIN !== "undefined"
      ? VAR_TYPE_PIN[v.type] || PIN_ANY
      : PIN_ANY;
  const container =
    v && typeof normalizeContainer === "function"
      ? normalizeContainer(v.container)
      : CONTAINER_SINGLE;
  const suffix =
    container === CONTAINER_SINGLE ? "" : " " + containerSymbol(container);
  const title = v
    ? (kind === "set"
        ? "Set "
        : kind === "get_validated"
          ? "Validated Get "
          : "Get ") +
      v.name +
      suffix
    : base.title;
  const valuePin = { name: "", type: pinType, container: container };

  if (kind === "get") {
    return {
      title,
      category: "Variables",
      color: base.color,
      in: [],
      out: [valuePin],
      isVariableNode: "get",
    };
  }
  if (kind === "get_validated") {
    return {
      title,
      category: "Variables",
      color: base.color,
      in: [],
      out: [valuePin, { name: "is valid", type: PIN_BOOLEAN }],
      isVariableNode: "get_validated",
    };
  }
  return {
    title,
    category: "Variables",
    color: base.color,
    in: [
      { name: "", type: PIN_EXEC },
      {
        name: "value",
        type: pinType,
        container: container,
        default: defaultForPin({ type: pinType, container: container }),
      },
    ],
    out: [{ name: "", type: PIN_EXEC }],
    isVariableNode: "set",
  };
}

// Category accent (configurable in Settings → Appearance).
function categoryColorMap() {
  return (
    (typeof getSetting === "function" && getSetting("categoryColors")) ||
    (typeof DEFAULT_CATEGORY_COLORS !== "undefined"
      ? DEFAULT_CATEGORY_COLORS
      : null)
  );
}

function categoryColorForName(category) {
  const map = categoryColorMap();
  return (map && map[category]) || "#00dc82";
}

function categoryColor(node) {
  const def = node.def();
  if (def.isReroute) return def.color;
  const map = categoryColorMap();
  if (!map) return def.color;
  return map[def.category] || def.color;
}

// Resolve which graph owns a node. Function graphs are stored separately from
// mainGraph, so any feature that evaluates a node must not assume mainGraph.
function graphOwningNode(nodeId) {
  if (typeof mainGraph !== "undefined" && mainGraph) {
    if (mainGraph.nodes.some((n) => n.id === nodeId)) return mainGraph;
  }
  if (typeof functions !== "undefined" && functions) {
    for (const fn of functions.values()) {
      if (fn.graph && fn.graph.nodes.some((n) => n.id === nodeId))
        return fn.graph;
    }
  }
  return null;
}

function nodeOwningGraph(nodeId) {
  const graph = graphOwningNode(nodeId);
  if (!graph) return null;
  return { graph, node: graph.nodes.find((n) => n.id === nodeId) || null };
}

// ---- Variadic pins ----
// A def with `variadic` has fixed pins on `side`, then N generated pins, then
// whatever `tail(node)` returns. N is node.fields[field], or the length of that
// array when `list` is set (one entry names each pin).
function variadicList(node, v) {
  const value = node.fields && node.fields[v.field];
  return Array.isArray(value) ? value : v.default;
}

function variadicCount(node, v) {
  if (v.list) return Math.min(v.max, variadicList(node, v).length);
  const n = Number(node.fields && node.fields[v.field]);
  if (!Number.isFinite(n)) return v.default;
  return Math.max(v.min, Math.min(v.max, n | 0));
}

function buildVariadicDef(node, base) {
  const v = base.variadic;
  const pins = base[v.side].slice();
  const count = variadicCount(node, v);
  const list = v.list ? variadicList(node, v) : null;
  for (let i = 0; i < count; i++)
    pins.push(v.pin(i, node, list ? list[i] : undefined));
  return Object.assign({}, base, {
    [v.side]: v.tail ? pins.concat(v.tail(node)) : pins,
  });
}

// Turns a two-input operator into one that grows: a, b, then c, d, …
function variadicInputs(def) {
  const { type, default: fallback } = def.in[0];
  return Object.assign({}, def, {
    in: [],
    variadic: {
      side: "in",
      field: "count",
      label: "Inputs",
      min: 2,
      max: 26,
      default: 2,
      pin: (i) => ({
        name: String.fromCharCode(97 + i),
        type,
        default: fallback,
      }),
      effect:
        "Inputs are named a, b, c… (fields.count of them) and are combined left to right.",
    },
  });
}

function switchStartIndex(node) {
  const n = Number(node.fields && node.fields.startIndex);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

// `isDefault` marks the fallback pin, so a string case may also be "default".
function switchDefaultTail(node) {
  return node.fields && node.fields.hasDefault === false
    ? []
    : [{ name: "default", type: PIN_EXEC, isDefault: true }];
}

function nextCaseName(list) {
  let i = list.length + 1;
  while (list.includes("case " + i)) i++;
  return "case " + i;
}

function canAddPin(node) {
  const base = NODE_DEFS[node.type];
  const v = base && base.variadic;
  return !!v && variadicCount(node, v) < v.max;
}

function canRemovePin(node, side, pinIndex) {
  const base = NODE_DEFS[node.type];
  const v = base && base.variadic;
  if (!v || v.side !== side) return false;
  const slot = pinIndex - base[side].length;
  const count = variadicCount(node, v);
  return slot >= 0 && slot < count && count > v.min;
}

// Change a node's pin layout without losing unrelated wires. `mutate` edits
// whatever the def derives from; maps.in / maps.out translate an old pin index
// into its new one (-1 = removed). Wires and input defaults follow their pins.
function setNodePins(graph, node, mutate, maps) {
  const before = node.def();
  mutate();
  const after = node.def();
  const move = (side, index) => {
    const map = maps && maps[side];
    const next = map ? map(index) : index;
    return next >= 0 && next < after[side].length ? next : -1;
  };

  for (let i = graph.connections.length - 1; i >= 0; i--) {
    const c = graph.connections[i];
    const from =
      c.fromNodeId === node.id ? move("out", c.fromPin) : c.fromPin;
    const to = c.toNodeId === node.id ? move("in", c.toPin) : c.toPin;
    if (from < 0 || to < 0) {
      graph.connections.splice(i, 1);
      continue;
    }
    c.fromPin = from;
    c.toPin = to;
  }

  const old = node.inputDefaults;
  const next = Object.assign({}, old);
  const dataPins = before.in
    .map((pin, index) => ({ pin, index }))
    .filter((o) => o.pin.type !== PIN_EXEC);
  for (const o of dataPins) delete next[o.pin.name];
  for (const o of dataPins) {
    const index = move("in", o.index);
    if (index >= 0 && Object.prototype.hasOwnProperty.call(old, o.pin.name))
      next[after.in[index].name] = old[o.pin.name];
  }
  for (const pin of after.in) {
    if (pin.type !== PIN_EXEC && "default" in pin && !(pin.name in next))
      next[pin.name] = pin.default;
  }
  node.inputDefaults = next;
  node.layout();
}

// Append a generated pin (before any tail pins, whose wires shift with them).
function addVariadicPin(graph, node) {
  if (!canAddPin(node)) return false;
  const base = NODE_DEFS[node.type];
  const v = base.variadic;
  const count = variadicCount(node, v);
  const at = base[v.side].length + count;
  setNodePins(
    graph,
    node,
    () => {
      const list = v.list ? variadicList(node, v) : null;
      node.fields[v.field] = list ? list.concat(v.newItem(list)) : count + 1;
    },
    { [v.side]: (i) => (i < at ? i : i + 1) },
  );
  return true;
}

function removeVariadicPin(graph, node, pinIndex) {
  const base = NODE_DEFS[node.type];
  const v = base && base.variadic;
  if (!v || !canRemovePin(node, v.side, pinIndex)) return false;
  const count = variadicCount(node, v);
  const slot = pinIndex - base[v.side].length;
  setNodePins(
    graph,
    node,
    () => {
      node.fields[v.field] = v.list
        ? variadicList(node, v).filter((_, i) => i !== slot)
        : count - 1;
    },
    {
      [v.side]: (i) => (i < pinIndex ? i : i === pinIndex ? -1 : i - 1),
    },
  );
  return true;
}

function numBin(title) {
  return {
    title,
    category: "Math",
    color: "#3a4a5a",
    in: [
      { name: "a", type: PIN_NUMBER, default: 0 },
      { name: "b", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
  };
}

const PLOT_PALETTE = [
  "#00dc82", "#ffc107", "#ff4081", "#36a2eb",
  "#9966ff", "#ff9f40", "#4bc0c0", "#ff6384",
  "#c4ff00", "#8d6e63", "#26a69a", "#ec407a",
];
function defaultPlotColor(i) { return PLOT_PALETTE[i % PLOT_PALETTE.length]; }

// Resolved when the inspector opens; chart-spec.js loads after this file.
function plotPresetOptions() {
  return typeof chartPresetFieldOptions === "function" ? chartPresetFieldOptions() : [""];
}

function getPlotSeriesCount(node) {
  return variadicCount(node, NODE_DEFS.plot_graph.variadic);
}

function mathBin(op, title) {
  return {
    title,
    category: "Math",
    color: "#3a4a5a",
    in: [
      { name: "a", type: PIN_NUMBER, default: 0 },
      { name: "b", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_NUMBER }],
    op,
  };
}

function mathUnary(title) {
  return {
    title,
    category: "Math",
    color: "#3a4a5a",
    in: [{ name: "x", type: PIN_NUMBER, default: 0 }],
    out: [{ name: "", type: PIN_NUMBER }],
  };
}

function cmp(op, title) {
  return {
    title,
    category: "Logic",
    color: "#5a3a3a",
    in: [
      { name: "a", type: PIN_NUMBER, default: 0 },
      { name: "b", type: PIN_NUMBER, default: 0 },
    ],
    out: [{ name: "", type: PIN_BOOLEAN }],
    op,
  };
}

// ============================================================
// NODE INSTANCE
// ============================================================

let nextNodeId = 1;
function setNextNodeId(n) {
  nextNodeId = Math.max(1, n | 0);
}

class GNode {
  constructor(type, x, y, opts) {
    opts = opts || {};
    this.id = nextNodeId++;
    this.type = type;
    this.x = x;
    this.y = y;
    this.w = 180;
    this.h = 0; // computed in layout()
    this.fields = {}; // for literal nodes: {value: ...}
    this.inputDefaults = {}; // for unconnected input pins, by pin name
    this.varId = opts.varId || null; // for variable nodes
    this.funcId = opts.funcId || null; // for function_call/input/output nodes
    this.locked = !!opts.locked; // locked nodes cannot be moved or deleted
    if (this.type === "reroute") {
      this.pinType = opts.pinType || PIN_ANY;
      this.pinContainer = opts.pinContainer || CONTAINER_SINGLE;
    }

    const baseDef = NODE_DEFS[type];
    if (!baseDef) throw new Error("Unknown node type: " + type);

    // Seed the dynamic pin count so the def is computable.
    const variadic = baseDef.variadic;
    if (variadic && this.fields[variadic.field] === undefined) {
      this.fields[variadic.field] = variadic.list
        ? variadic.default.slice()
        : variadic.default;
    }

    const def = getNodeDef(this) || baseDef;

    // Initialize field defaults (skip already-set keys, e.g. seriesCount above)
    if (def.fields) {
      for (const f of def.fields) {
        if (this.fields[f.key] === undefined) this.fields[f.key] = f.default;
      }
    }
    // Initialize input pin defaults
    if (def.in) {
      for (const pin of def.in) {
        if (pin.type !== PIN_EXEC && "default" in pin) {
          this.inputDefaults[pin.name] = pin.default;
        }
      }
    }
    this.layout();
  }

  def() {
    if (this.type === "reroute") {
      return {
        title: "",
        category: "Flow",
        color: pinColorFor({
          type: this.pinType,
          container: this.pinContainer,
        }),
        in: [
          { name: "", type: this.pinType, container: this.pinContainer },
        ],
        out: [
          { name: "", type: this.pinType, container: this.pinContainer },
        ],
        isReroute: true,
      };
    }
    return getNodeDef(this);
  }

  // Title shown on the node (specializes for variables / functions)
  displayTitle() {
    const def = this.def();
    if (def.isVariableNode && this.varId) {
      const v = getVariableById(this.varId);
      if (!v) return "Missing Variable";
      return def.title;
    }
    if (
      NODE_DEFS[this.type] &&
      NODE_DEFS[this.type].isFunctionNode &&
      this.funcId
    ) {
      const fn = getFunctionById(this.funcId);
      if (fn) {
        if (NODE_DEFS[this.type].isFunctionNode === "call") return fn.name;
        if (NODE_DEFS[this.type].isFunctionNode === "input")
          return "▸ " + fn.name + " (in)";
        if (NODE_DEFS[this.type].isFunctionNode === "output")
          return fn.name + " (out) ▸";
      }
    }
    return def.title;
  }

  // Compute width and height based on pin counts and field rows
  layout() {
    if (this.type === "reroute") {
      this.w = 16;
      this.h = 16;
      return;
    }
    if (this.type === "comment") {
      this.w = Math.max(120, Number(this.fields.w) || 260);
      this.h = Math.max(70, Number(this.fields.h) || 150);
      return;
    }
    const def = this.def();
    const titleH = 24;
    const pinRowH = 22;
    const fieldRowH = 22;
    const padBottom = 8;

    const pinRows =
      Math.max(def.in.length, def.out.length) + (canAddPin(this) ? 1 : 0);
    const fieldRows = def.fields ? def.fields.length : 0;

    this.h = titleH + pinRows * pinRowH + fieldRows * fieldRowH + padBottom;
    if (this.h < titleH + 16) this.h = titleH + 16;

    // Width: scale to title length (+ room for the data-type chip on variables)
    const titleLen = this.displayTitle().length;
    const chipPad = def.isVariableNode ? 24 : 0;
    this.w = Math.max(160, titleLen * 9 + 40 + chipPad);
    if (def.variadic && def.variadic.list) {
      const longest = Math.max(0, ...def.out.map((p) => p.name.length));
      this.w = Math.max(this.w, longest * 7 + 110);
    }
  }

  // Pin geometry — returns world-space x,y for a pin
  pinPos(side, idx) {
    if (this.type === "reroute") {
      return { x: this.x + this.w / 2, y: this.y + this.h / 2 };
    }
    const def = this.def();
    const titleH = 24;
    const pinRowH = 22;
    const list = side === "in" ? def.in : def.out;
    if (idx < 0 || idx >= list.length) return null;
    const x = side === "in" ? this.x : this.x + this.w;
    const y = this.y + titleH + pinRowH / 2 + idx * pinRowH;
    return { x, y };
  }

  // Field row Y (for hit-testing inline editors, if we add later)
  fieldRowY(fieldIdx) {
    const def = this.def();
    const titleH = 24;
    const pinRowH = 22;
    const fieldRowH = 22;
    const pinRows =
      Math.max(def.in.length, def.out.length) + (canAddPin(this) ? 1 : 0);
    return this.y + titleH + pinRows * pinRowH + fieldIdx * fieldRowH;
  }

  // Top of the "+ Add pin" row, or null when no pin can be added.
  addPinRowY() {
    if (!canAddPin(this)) return null;
    const def = this.def();
    return this.y + 24 + Math.max(def.in.length, def.out.length) * 22;
  }

  // The row's clickable half sits on the side that grows.
  hitAddPin(px, py) {
    const top = this.addPinRowY();
    if (top === null || py < top || py > top + 22) return false;
    const mid = this.x + this.w / 2;
    return NODE_DEFS[this.type].variadic.side === "in"
      ? px >= this.x && px <= mid
      : px >= mid && px <= this.x + this.w;
  }

  hitBody(px, py) {
    return (
      px >= this.x &&
      px <= this.x + this.w &&
      py >= this.y &&
      py <= this.y + this.h
    );
  }

  hitTitleBar(px, py) {
    return (
      px >= this.x && px <= this.x + this.w && py >= this.y && py <= this.y + 24
    );
  }

  // Returns {side: "in"|"out", index} if a pin is hit, else null. Generous radius.
  hitPin(px, py) {
    if (this.type === 'reroute') return null;
    const def = this.def();
    const r = 9; // generous
    for (let i = 0; i < def.in.length; i++) {
      const p = this.pinPos("in", i);
      if (Math.hypot(px - p.x, py - p.y) <= r) return { side: "in", index: i };
    }
    for (let i = 0; i < def.out.length; i++) {
      const p = this.pinPos("out", i);
      if (Math.hypot(px - p.x, py - p.y) <= r) return { side: "out", index: i };
    }
    return null;
  }
}

class GConnection {
  constructor(fromNodeId, fromPin, toNodeId, toPin) {
    this.fromNodeId = fromNodeId;
    this.fromPin = fromPin;
    this.toNodeId = toNodeId;
    this.toPin = toPin;
  }
}

// ============================================================
// COMMENT GEOMETRY / GROUP MEMBERSHIP
// ============================================================
// Membership is derived from geometry rather than stored parent ids, so it
// survives undo/redo, import/export and manual JSON edits without migrations.

function rectContains(inner, outer) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

function nodeFullyInsideComment(node, comment) {
  return node !== comment && rectContains(node, comment);
}

// Returns Map<id, node> for every node fully enclosed by `comment`, including
// nested comments and their contents. The comment itself is always excluded.
function collectNodesInsideComment(nodeList, comment) {
  const result = new Map();
  const seen = new Set([comment.id]);

  const visit = (c) => {
    for (const n of nodeList) {
      if (seen.has(n.id)) continue;
      if (!rectContains(n, c)) continue;
      seen.add(n.id);
      result.set(n.id, n);
      if (n.type === "comment") visit(n);
    }
  };

  visit(comment);
  return result;
}

// Expands a set of root node ids with every node enclosed by any comment in the
// set. Used when dragging a comment so its children travel with it.
function collectDragNodes(nodeList, rootIds) {
  const result = new Set(rootIds);
  const queue = Array.from(rootIds);
  while (queue.length) {
    const id = queue.pop();
    const n = nodeList.find((x) => x.id === id);
    if (!n || n.type !== "comment") continue;
    for (const child of collectNodesInsideComment(nodeList, n).keys()) {
      if (!result.has(child)) {
        result.add(child);
        queue.push(child);
      }
    }
  }
  return result;
}

function commentFontSize(node) {
  const raw = Number(node.fields.fontSize);
  return clamp(Number.isFinite(raw) ? raw : 12, 8, 48);
}

function commentTitleHeight(node) {
  return Math.max(22, Math.round(commentFontSize(node) + 10));
}

// Backfills new comment properties (and legacy `color`) after loading an old
// graph. New nodes already receive these defaults from NODE_DEFS.
function normalizeCommentFields(node) {
  if (!node || node.type !== "comment") return;
  const f = node.fields;
  const accent = f.color || "#00dc82";
  if (f.color === undefined) f.color = accent;
  if (f.bgColor === undefined || f.bgColor === "") f.bgColor = accent;
  if (f.borderColor === undefined || f.borderColor === "")
    f.borderColor = accent;
  if (f.bgStyle === undefined) f.bgStyle = "translucent";
  if (f.borderStyle === undefined) f.borderStyle = "dashed";
  if (f.borderWidth === undefined) f.borderWidth = 1.5;
  if (f.fontSize === undefined) f.fontSize = 12;
  if (f.icon === undefined) f.icon = "none";
  node.layout();
}

// ============================================================
// CATEGORIES (for the library panel)
// ============================================================

function getNodeCategories() {
  const cats = {};
  for (const [type, def] of Object.entries(NODE_DEFS)) {
    if (def.isVariableNode) continue; // variables added per-variable instead
    if (def.isFunctionNode) continue; // functions added per-function instead
    if (def.isReroute) continue;
    if (!cats[def.category]) cats[def.category] = [];
    cats[def.category].push({ type, title: def.title });
  }
  return cats;
}
