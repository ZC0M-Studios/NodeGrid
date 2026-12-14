// @anchor(arch) #11 28e5b01f-0382-45da-a685-cc16d92a8eb9 | AI node reference | Generates the schema, JSON and Markdown catalogue from NODE_DEFS.
// ============================================================
// NODE REFERENCE — a machine- and human-readable description of the
// node library, generated from NODE_DEFS so it cannot drift from
// the editor. Intended as context for an AI generating importable
// graph JSON (Help ▸ Export Node Reference).
// ============================================================

const NODE_REFERENCE_VERSION = 1;

const NODE_REFERENCE_PIN_TYPES = [
  PIN_EXEC,
  PIN_NUMBER,
  PIN_STRING,
  PIN_BOOLEAN,
  PIN_ARRAY,
  PIN_OBJECT,
  PIN_SERIES,
  PIN_ANY,
];

const NODE_REFERENCE_CONTAINER_TYPES = [
  CONTAINER_SINGLE,
  CONTAINER_ARRAY,
  CONTAINER_SET,
  CONTAINER_MAP,
];

// One example node per requested type, plus the array-average fallback.
const NODE_REFERENCE_EXAMPLE_NODES = [
  { id: 1, type: "entry", x: 80, y: 100 },
  { id: 2, type: "time", x: 80, y: 200 },
  { id: 3, type: "mouse_position", x: 80, y: 280 },
  {
    id: 4,
    type: "whileloop",
    x: 420,
    y: 100,
    inputDefaults: { condition: true },
  },
  { id: 5, type: "sequence", x: 640, y: 100, fields: { count: 8 } },
  { id: 6, type: "do_once", x: 860, y: 100 },
  {
    id: 7,
    type: "branch",
    x: 1060,
    y: 100,
    inputDefaults: { condition: false },
  },
  { id: 8, type: "array_push", x: 1060, y: 260 },
  {
    id: 9,
    type: "array_slice",
    x: 1260,
    y: 380,
    inputDefaults: { start: 0, end: 0 },
  },
  { id: 10, type: "array_length", x: 1460, y: 380 },
  { id: 11, type: "array_sum", x: 1460, y: 460 },
  {
    id: 12,
    type: "plot_series",
    x: 1660,
    y: 300,
    fields: { label: "Series", color: "#00dc82", style: "line" },
    inputDefaults: { y: 0 },
  },
  {
    id: 13,
    type: "plot_graph",
    x: 1860,
    y: 200,
    fields: { seriesCount: 3 },
    inputDefaults: { x: 0 },
  },
  {
    id: 14,
    type: "set_variable",
    x: 1260,
    y: 100,
    inputDefaults: { value: 0 },
    varId: 1,
  },
  { id: 15, type: "get_variable", x: 860, y: 380, varId: 1 },
  {
    id: 16,
    type: "divide",
    x: 1660,
    y: 460,
    inputDefaults: { a: 0, b: 0 },
  },
  { id: 17, type: "number_literal", x: 1660, y: 540, fields: { value: 2 } },
];

const NODE_REFERENCE_EXAMPLE_CONNECTIONS = [
  { fromNodeId: 1, fromPin: 0, toNodeId: 4, toPin: 0 },
  { fromNodeId: 4, fromPin: 0, toNodeId: 5, toPin: 0 },
  { fromNodeId: 5, fromPin: 0, toNodeId: 6, toPin: 0 },
  { fromNodeId: 6, fromPin: 0, toNodeId: 7, toPin: 0 },
  { fromNodeId: 5, fromPin: 1, toNodeId: 14, toPin: 0 },
  { fromNodeId: 2, fromPin: 0, toNodeId: 14, toPin: 1 },
  { fromNodeId: 15, fromPin: 0, toNodeId: 8, toPin: 1 },
  { fromNodeId: 2, fromPin: 0, toNodeId: 8, toPin: 2 },
  { fromNodeId: 15, fromPin: 0, toNodeId: 9, toPin: 0 },
  { fromNodeId: 2, fromPin: 0, toNodeId: 9, toPin: 1 },
  { fromNodeId: 3, fromPin: 0, toNodeId: 9, toPin: 2 },
  { fromNodeId: 9, fromPin: 0, toNodeId: 10, toPin: 0 },
  { fromNodeId: 15, fromPin: 0, toNodeId: 11, toPin: 0 },
  { fromNodeId: 11, fromPin: 0, toNodeId: 16, toPin: 0 },
  { fromNodeId: 10, fromPin: 0, toNodeId: 16, toPin: 1 },
  { fromNodeId: 16, fromPin: 0, toNodeId: 12, toPin: 0 },
  { fromNodeId: 12, fromPin: 0, toNodeId: 13, toPin: 2 },
  { fromNodeId: 2, fromPin: 0, toNodeId: 13, toPin: 1 },
  { fromNodeId: 5, fromPin: 2, toNodeId: 13, toPin: 0 },
];

function nodeRefPinList(pins) {
  return (pins || []).map((p, index) => {
    const entry = { index: index, name: p.name, type: p.type };
    if (
      p.type !== PIN_EXEC &&
      p.container &&
      normalizeContainer(p.container) !== CONTAINER_SINGLE
    )
      entry.container = normalizeContainer(p.container);
    if (p.type !== PIN_EXEC && Object.prototype.hasOwnProperty.call(p, "default"))
      entry.default = p.default;
    return entry;
  });
}

function nodeRefFieldList(def) {
  return (def.fields || [])
    .filter((f) => !f.hidden)
    .map((f) => {
      const entry = { key: f.key, kind: f.kind, default: f.default };
      if (f.options)
        entry.options = f.options.map((o) =>
          typeof o === "string" ? o : o.value,
        );
      if (f.min !== undefined) entry.min = f.min;
      if (f.max !== undefined) entry.max = f.max;
      if (f.step !== undefined) entry.step = f.step;
      return entry;
    });
}

function nodeRefVariableDef(kind) {
  if (kind === "get") {
    return { in: [], out: [{ name: "", type: PIN_ANY }] };
  }
  if (kind === "get_validated") {
    return {
      in: [],
      out: [
        { name: "value", type: PIN_ANY },
        { name: "is valid", type: PIN_BOOLEAN },
      ],
    };
  }
  return {
    in: [
      { name: "", type: PIN_EXEC },
      { name: "value", type: PIN_ANY, default: 0 },
    ],
    out: [{ name: "", type: PIN_EXEC }],
  };
}

function buildNodeReferenceEntry(type) {
  const base = NODE_DEFS[type];
  const entry = {
    type: type,
    title: base.title,
    category: base.category,
  };

  if (base.isSequence) {
    entry.dynamic = {
      field: "count",
      min: 2,
      max: 10,
      default: 2,
      effect:
        "Outputs one exec pin per count, named \"0\"..\"count-1\"; there are no data outputs.",
    };
    const def = getNodeDef({ type: type, fields: { count: 2 } });
    entry.inputs = nodeRefPinList(def.in);
    entry.outputs = nodeRefPinList(def.out);
    return entry;
  }

  if (base.isSwitch) {
    entry.dynamic = {
      fields: ["count", "switchType", "caseValues"],
      min: 1,
      max: 10,
      default: 3,
      effect:
        "Switches on a number, string, boolean, array, object, series, any, enum or structure. Outputs case exec pins labelled by caseValues, then a default exec pin; number inputs are floored.",
    };
    const def = getNodeDef({
      type: type,
      fields: { count: 3, switchType: PIN_NUMBER, caseValues: [0, 1, 2] },
    });
    entry.inputs = nodeRefPinList(def.in);
    entry.outputs = nodeRefPinList(def.out);
    return entry;
  }

  if (base.isEnumLiteral) {
    entry.dynamic = {
      field: "enumId",
      effect: "The output pin type and value selector come from the selected top-level enum definition.",
    };
    entry.requires = ["enumId"];
    entry.inputs = [];
    entry.outputs = [{ index: 0, name: "", type: "custom enum" }];
    return entry;
  }

  if (base.isMakeStruct || base.isBreakStruct) {
    entry.dynamic = {
      field: "structId",
      effect: "Make Struct inputs / Break Struct outputs come from the selected top-level structure definition.",
    };
    entry.requires = ["structId"];
    entry.inputs = [];
    entry.outputs = [];
    return entry;
  }

  if (base.isPlotGraph) {
    entry.dynamic = {
      field: "seriesCount",
      min: 1,
      max: 16,
      default: 3,
      effect:
        "Inputs are exec (index 0), x (index 1), then series1..seriesCount. Wire a Plot Series output to the matching series input index (series1 starts at index 2).",
    };
    const def = getNodeDef({ type: type, fields: { seriesCount: 3 } });
    entry.inputs = nodeRefPinList(def.in);
    entry.outputs = nodeRefPinList(def.out);
    return entry;
  }

  if (base.isVariableNode) {
    const def = nodeRefVariableDef(base.isVariableNode);
    entry.requires = ["varId"];
    entry.inputs = nodeRefPinList(def.in);
    entry.outputs = nodeRefPinList(def.out);
    entry.notes = [
      "varId must match an id in the top-level variables array.",
      "The value pin adopts the variable's declared type (number, string, boolean, object, any, enum:<id> or struct:<id>) and container (single, array, set, map).",
      "A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.",
      "An `any` variable accepts every type, so use it when a data pin is typed array, object or series.",
    ];
    if (base.isVariableNode === "get")
      entry.notes.push("Output index 0 is the variable value.");
    if (base.isVariableNode === "get_validated")
      entry.notes.push(
        "Output index 0 is the variable value; output index 1 is `is valid` (boolean).",
      );
    if (base.isVariableNode === "set")
      entry.notes.push(
        "Input index 0 is the exec pin; input index 1 is the value. Reference the variable by id in `varId`; the node title comes from the variable name.",
      );
    return entry;
  }

  if (base.isFunctionNode) {
    entry.requires = ["funcId"];
    entry.inputs = [];
    entry.outputs = [];
    entry.notes = [
      "funcId must match a function id in the top-level functions array.",
      "Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.",
    ];
    return entry;
  }

  entry.inputs = nodeRefPinList(base.in);
  entry.outputs = nodeRefPinList(base.out);
  const fields = nodeRefFieldList(base);
  if (fields.length) entry.fields = fields;

  if (base.isReroute)
    entry.notes = [
      "Optional pass-through. Its pin type is taken from the wire; avoid unless the graph really needs a joint.",
    ];
  if (base.isComment)
    entry.notes = [
      "Layout-only node; it does not execute. `fields.w` and `fields.h` store its size.",
    ];
  return entry;
}

function buildNodeReference() {
  const nodeTypes = Object.keys(NODE_DEFS).map(buildNodeReferenceEntry);
  return {
    format: "nodegroid-node-reference",
    version: NODE_REFERENCE_VERSION,
    saveFileVersion:
      typeof SAVE_FILE_VERSION !== "undefined" ? SAVE_FILE_VERSION : 3,
    generatedAt: new Date().toISOString(),
    instructions: [
      "Return exactly one JSON object that the Nodegroid web app can import via File ▸ Open Graph….",
      "Use only the node `type` strings listed in nodeTypes.",
      "Exec inputs accept several connections (merges, loop-backs); exec outputs and data inputs accept one. Play runs loop-backs, code export does not.",
      "fromPin is a zero-based index into the source node's `out` array; toPin is a zero-based index into the target node's `in` array. Exec pins are included in those arrays.",
      "Exec pins must connect only to exec pins. Data pins connect to the same type, to `any`, or across an implicit conversion (number/string/boolean, array<->set).",
      "Connections that bridge different data types render as a gradient and are coerced automatically by the runtime and codegen.",
      "For unconnected data inputs, put values in `inputDefaults` keyed by the pin name (not by index).",
      "Literal nodes keep their value in `fields.value`.",
      "Dynamic nodes take their settings from `fields`: Sequence uses `fields.count`; Switch uses `fields.count`, `fields.switchType` and `fields.caseValues`; Plot Graph uses `fields.seriesCount`.",
      "Variable nodes must set `varId` to an id in the top-level `variables` array.",
      "Make every node id unique, and set nextNodeId/nextVariableId/nextFunctionId/nextEnumId/nextStructId above the largest id used.",
    ],
    pinTypes: NODE_REFERENCE_PIN_TYPES,
    pinContainers: NODE_REFERENCE_CONTAINER_TYPES,
    graphFormat: {
      topLevel: {
        version: "save-file version; currently 3 (versions 1 and 2 also import)",
        activeGraphId: "\"main\" unless you are editing a function graph",
        nextNodeId: "integer greater than every node id",
        nextVariableId: "integer greater than every variable id",
        nextFunctionId: "integer greater than every function id",
        nextEnumId: "integer greater than every enum id",
        nextStructId: "integer greater than every structure id",
        enums: "array of { id, name, values } enum definitions",
        structs: "array of { id, name, fields } structure definitions",
        variables: "array of { id, name, type, container, defaultValue, scope, graphId }",
        functions: "array of function records; use [] when there are none",
        mainGraph: "{ nodes: [...], connections: [...] }",
      },
      variable: {
        id: "unique integer",
        name: "unique identifier used by codegen",
        type: "number | string | boolean | object | any | enum:<id> | struct:<id>",
        container: "single | array | set | map (default single)",
        defaultValue:
          "value used before the first Set; arrays are lists, sets are unique lists, maps are JSON objects",
        scope: "global (default) or graph for function/event-local variables",
        graphId:
          "owning graph id for scope=graph (function graph id or \"main\"); null for globals",
      },
      node: {
        id: "unique integer within its graph",
        type: "one of the nodeTypes[].type strings",
        x: "integer canvas position",
        y: "integer canvas position",
        fields: "literal values and dynamic settings, keyed by field name",
        inputDefaults:
          "values for unconnected data pins, keyed by pin name",
        varId: "variable id (variable nodes only)",
        funcId: "function id (function nodes only)",
        locked: "optional boolean; blocks editing",
      },
      connection: {
        fromNodeId: "source node id",
        fromPin: "zero-based index into source.out",
        toNodeId: "target node id",
        toPin: "zero-based index into target.in",
      },
      rules: [
        "Exactly one `entry` node drives each graph's exec chain.",
        "Every exec chain must start at an exec output and end where no further exec pin is wired.",
        "Data flows backwards from a target input pin to the source output pin; cycles in data pins are not allowed.",
        "Do not wire output pins to output pins or input pins to input pins.",
        "`return_` (note the trailing underscore) ends a user function; `entry` starts the main graph.",
      ],
    },
    nodeTypes: nodeTypes,
    examples: {
      variables: [{ id: 1, name: "values", type: "any", defaultValue: null }],
      nodes: NODE_REFERENCE_EXAMPLE_NODES,
      connections: NODE_REFERENCE_EXAMPLE_CONNECTIONS,
      notes: [
        "get_variable out[0] is typed `any` here because variable 1 is `any`; `any` connects to array pins.",
        "array_slice unwired start/end use inputDefaults.start/inputDefaults.end. Wiring them uses toPin 1 and toPin 2.",
        "There is no average node: wire array_sum (out 0) → divide.in[0] and array_length (out 0) → divide.in[1].",
        "plot_series.in[0] is y; plot_series.out[0] is series. Wire it to plot_graph.in[2] for series1.",
        "sequence.fields.count is 8 here, so its exec outputs are indices 0 through 7.",
        "do_once runs its output chain once per Play run.",
        "time.out[0] is seconds; mouse_position.out[0] is x and out[1] is y.",
      ],
    },
    notes: [
      "There is no `array_average` node type. Use array_sum ÷ array_length, or define a user function.",
      "Variable types include number, string, boolean, object and any, plus graph-persisted enum:<id> and struct:<id> types. Structures have typed fields; generic objects are key/value maps.",
      "Variables with scope=\"graph\" are local to that graph/function and cannot be referenced from other graphs.",
      "Use `is_valid` to test a nullable value; it returns a boolean and never throws on null/undefined.",
      "Sequence, Switch, and Plot Graph pin counts are driven by fields, so pin indices depend on those counts.",
      "The titles shown in the editor are not type strings; always use the `type` value from nodeTypes.",
    ],
  };
}

function nodeReferenceJSONText() {
  return JSON.stringify(buildNodeReference(), null, 2);
}

// ------------------------------------------------------------
// Markdown rendering
// ------------------------------------------------------------

function nodeRefMdCell(value) {
  return String(value).replace(/\|/g, "\\|");
}

function nodeRefMdPinTable(pins) {
  if (!pins.length) return "_none_\n";
  let out = "| Index | Name | Type | Default |\n| --- | --- | --- | --- |\n";
  for (const p of pins) {
    const name =
      p.name === ""
        ? p.type === PIN_EXEC
          ? "(exec)"
          : "(unnamed)"
        : nodeRefMdCell(p.name);
    const def =
      p.default === undefined ? "" : "`" + JSON.stringify(p.default) + "`";
    const typeText = p.container ? p.type + " (" + p.container + ")" : p.type;
    out +=
      "| " + p.index + " | " + name + " | `" + typeText + "` | " + def + " |\n";
  }
  return out;
}

function nodeRefMdFieldTable(fields) {
  if (!fields || !fields.length) return "_none_\n";
  let out = "| Key | Kind | Default | Options |\n| --- | --- | --- | --- |\n";
  for (const f of fields) {
    const def = f.default === undefined ? "" : "`" + JSON.stringify(f.default) + "`";
    const opts = f.options ? f.options.map((o) => "`" + o + "`").join(", ") : "";
    out +=
      "| `" +
      f.key +
      "` | " +
      f.kind +
      " | " +
      def +
      " | " +
      opts +
      " |\n";
  }
  return out;
}

function buildNodeReferenceMarkdown() {
  const ref = buildNodeReference();
  const lines = [];
  lines.push("# Nodegroid node reference (v" + ref.version + ")");
  lines.push("");
  lines.push(
    "Generated from the editor's own node library, so these are the exact `type` strings and pin indices. Save-file version: " +
      ref.saveFileVersion +
      ".",
  );
  lines.push("");
  lines.push("## Prompt preamble");
  lines.push("");
  lines.push("Copy this together with the reference when asking an AI to build a graph:");
  lines.push("");
  lines.push("```text");
  lines.push(
    "Generate one Nodegroid graph JSON file I can import with File ▸ Open Graph. Use only the node `type` strings, pin names, and pin indices in the attached reference. Return raw JSON only — no markdown fences, no commentary. Respect the connection rules and dynamic pin counts.",
  );
  lines.push("```");
  lines.push("");
  lines.push("## File format");
  lines.push("");
  lines.push("Top level:");
  lines.push("");
  lines.push("```json");
  lines.push(
    JSON.stringify(
      {
        version: ref.saveFileVersion,
        activeGraphId: "main",
        nextNodeId: 20,
        nextVariableId: 2,
        nextFunctionId: 1,
        variables: [{ id: 1, name: "values", type: "any", defaultValue: null }],
        functions: [],
        mainGraph: { nodes: [], connections: [] },
      },
      null,
      2,
    ),
  );
  lines.push("```");
  lines.push("");
  lines.push("Node object keys:");
  lines.push("");
  for (const [k, v] of Object.entries(ref.graphFormat.node))
    lines.push("- `" + k + "` — " + v);
  lines.push("");
  lines.push("Connection object keys:");
  lines.push("");
  for (const [k, v] of Object.entries(ref.graphFormat.connection))
    lines.push("- `" + k + "` — " + v);
  lines.push("");
  lines.push("Rules:");
  lines.push("");
  ref.graphFormat.rules.forEach((r, i) => lines.push(i + 1 + ". " + r));
  lines.push("");
  lines.push("Pin types: " + ref.pinTypes.map((p) => "`" + p + "`").join(", "));
  lines.push("");
  lines.push("## Node types");
  lines.push("");

  let category = null;
  for (const entry of ref.nodeTypes) {
    if (entry.category !== category) {
      category = entry.category;
      lines.push("### " + category);
      lines.push("");
    }
    lines.push("#### `" + entry.type + "` — " + entry.title);
    lines.push("");
    if (entry.requires)
      lines.push("Requires: " + entry.requires.map((r) => "`" + r + "`").join(", "));
    if (entry.dynamic) {
      const d = entry.dynamic;
      lines.push(
        "Dynamic: `fields." +
          d.field +
          "` (min " +
          d.min +
          ", max " +
          d.max +
          ", default " +
          d.default +
          "). " +
          d.effect,
      );
    }
    if (entry.requires || entry.dynamic) lines.push("");
    lines.push("Inputs:");
    lines.push("");
    lines.push(nodeRefMdPinTable(entry.inputs));
    lines.push("Outputs:");
    lines.push("");
    lines.push(nodeRefMdPinTable(entry.outputs));
    if (entry.fields && entry.fields.length) {
      lines.push("Fields:");
      lines.push("");
      lines.push(nodeRefMdFieldTable(entry.fields));
    }
    if (entry.notes && entry.notes.length) {
      lines.push("Notes:");
      lines.push("");
      for (const note of entry.notes) lines.push("- " + note);
      lines.push("");
    }
  }

  lines.push("## Requested-node recipes");
  lines.push("");
  lines.push(
    "Array average (there is no average node): `array_sum` out 0 → `divide` in 0; `array_length` out 0 → `divide` in 1.",
  );
  lines.push("");
  lines.push(
    "Array slice: `array` → in 0, `start` → in 1, `end` → in 2. Leave them unwired and set `inputDefaults: { start: 0, end: 0 }`.",
  );
  lines.push("");
  lines.push(
    "Plot a value over time: `plot_series` in 0 ← the value; `plot_series` out 0 → `plot_graph` in 2 (series1); `time` out 0 → `plot_graph` in 1 (x); exec → `plot_graph` in 0.",
  );
  lines.push("");
  lines.push("## Example nodes");
  lines.push("");
  lines.push(
    "These objects can be pasted into `mainGraph.nodes`. Ids are local to this example.",
  );
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(ref.examples.nodes, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("Example connections (matching node ids above):");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(ref.examples.connections, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("Example variables:");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(ref.examples.variables, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("Wiring notes:");
  lines.push("");
  for (const note of ref.examples.notes) lines.push("- " + note);
  lines.push("");
  lines.push("## Notes");
  lines.push("");
  for (const note of ref.notes) lines.push("- " + note);
  lines.push("");
  return lines.join("\n");
}

function downloadNodeReferenceJSON() {
  if (typeof downloadTextFile !== "function") return;
  downloadTextFile(
    "nodegroid-node-reference.json",
    nodeReferenceJSONText(),
    "application/json",
  );
}

function downloadNodeReferenceMarkdown() {
  if (typeof downloadTextFile !== "function") return;
  downloadTextFile(
    "nodegroid-node-reference.md",
    buildNodeReferenceMarkdown(),
    "text/markdown",
  );
}
