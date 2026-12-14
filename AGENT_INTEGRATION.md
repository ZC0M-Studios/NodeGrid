# Nodegroid — Agent Integration Guide

**Audience:** any LLM / chat agent asked to produce a Nodegroid graph file.
**Goal:** produce a JSON file that imports on the first try, plays correctly, and
generates equivalent code.

Nodegroid is a browser-based visual algorithm editor. A graph is nodes + wires on
an infinite canvas; it is executed by an interpreter (Play) and can be exported as
JavaScript, Python, C++, or pseudocode. This document is the complete authoring
contract for the **graph JSON import/export format** (save-file version 2).

---

## 0. How to use this document

- **Minimum viable context:** sections 1–9. That is enough to emit a valid file for
  simple graphs.
- **Best results:** attach this whole document. Section 10 is the authoritative
  node catalogue (every `type`, pin index, pin type, default, and field).
- **Machine-readable companion:** [`nodegroid-node-reference.json`](./nodegroid-node-reference.json)
  contains the same library data as JSON for tools and agents that prefer structure
  over prose.
- **Never invent a node type or pin index.** If a requested behaviour has no node,
  compose it from existing nodes or define a user function (section 7).

---

## 1. The 60-second contract

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 4,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 80, "y": 160 },
      { "id": 2, "type": "string_literal", "x": 80, "y": 300, "fields": { "value": "Hello" } },
      { "id": 3, "type": "print", "x": 360, "y": 160 }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 3, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 0, "toNodeId": 3, "toPin": 1 }
    ]
  }
}
```

That file is complete and importable. The rules it demonstrates:

1. `version` is `2` (version `1` is also accepted; always emit `2`).
2. `mainGraph` holds `nodes` and `connections`; every id is a positive integer.
3. `nextNodeId`, `nextVariableId`, `nextFunctionId` are greater than every id used.
4. A connection is `{ fromNodeId, fromPin, toNodeId, toPin }`; pin numbers are
   **zero-based indices** into the node's output/input pin arrays.
5. Exec pins (`exec`) represent control flow; data pins carry values. Exec only
   connects to exec; data connects to the same type, to `any`, or across a supported
   implicit conversion (number/string/boolean, array↔set). Conversion wires render as
   a gradient and are coerced identically by Play and codegen.
6. `print` input 1 is the value. Literal values go in `fields.value`; values for an
   **unconnected data input** go in `inputDefaults` keyed by **pin name**.
7. Exactly one `entry` node starts the main graph.

---

## 2. Import & export workflow

| Action | UI path | Notes |
| --- | --- | --- |
| Import | **File ▸ Open Graph…** or **File ▸ Import Graph JSON…** | Both open the same picker; accepts `.json`. |
| Export | **File ▸ Export Graph JSON** or **File ▸ Save As… (JSON)** | Writes the version-2 save file. |
| Play | **Run ▸ Play** | Animated interpreter. |
| Generate code | **Run ▸ Generate Code** | JavaScript plus other targets (`Run` menu language selector). |
| Node schema | **Help ▸ Export Node Reference** | JSON or Markdown, generated from the live library. |

Import **replaces** the current graph, variables, and functions (it asks for
confirmation when the current graph is not empty). There is no merge/append import,
so an agent must return the **entire** file, never a fragment.

The graph JSON format is independent of:

- **Settings** — stored separately in `localStorage`.
- **Workspace layout** — panels/geometry, separate format.
- **Custom presets** — a wrapper `{ version, app: "nodegroid-custom-presets", presets: [...] }`
  whose `presets[].data` is a graph file.

Do not mix those wrappers into a graph file.

---

## 3. Top-level file schema

```jsonc
{
  "version": 2,                 // required; 1 or 2 accepted, emit 2
  "activeGraphId": "main",      // optional; use "main" (see note)
  "nextNodeId": 20,             // recommended; importer clamps upward
  "nextVariableId": 2,          // recommended; importer clamps upward
  "nextFunctionId": 1,          // recommended; importer clamps upward
  "variables": [],              // optional; defaults to []
  "functions": [],              // optional; defaults to []
  "mainGraph": {                // required
    "nodes": [],
    "connections": []
  }
}
```

| Key | Required | Type | Rules |
| --- | --- | --- | --- |
| `version` | yes | integer | `1` or `2`. Anything else is rejected. Emit `2`. |
| `activeGraphId` | no | string | `"main"` opens the main graph. A function graph is stored with id `"fn_<id>"`, which the importer does **not** resolve, so always use `"main"`. |
| `nextNodeId` | recommended | integer | Must be greater than every node id in **all** graphs (main + functions). Importer raises it to `max(id)+1` if too low. |
| `nextVariableId` | recommended | integer | Greater than every variable id. |
| `nextFunctionId` | recommended | integer | Greater than every function id. |
| `variables` | no | array | Variable records (section 6). |
| `functions` | no | array | Function records (section 7). |
| `mainGraph` | **yes** | object | `{ nodes: [...], connections: [...] }`. Both arrays default to empty. |

Missing `mainGraph` throws `Missing mainGraph.` and the import fails. Unknown extra
top-level keys are ignored. Graph objects (`mainGraph` and each function `graph`) are
plain `{ nodes, connections }` containers — do not add `id`/`name` there; they are
not part of the import format.

---

## 4. Node object schema

```json
{
  "id": 7,
  "type": "get_variable",
  "x": 480,
  "y": 260,
  "fields": { "value": 2 },
  "inputDefaults": { "first": 1 },
  "varId": 1,
  "funcId": null,
  "locked": false
}
```

| Key | Required | Type | Rules |
| --- | --- | --- | --- |
| `id` | yes | integer | Unique **within its graph**. Use globally unique ids anyway (simplest, and required for `nextNodeId`). |
| `type` | yes | string | Must be an exact key from section 10. An unknown type throws `Unknown node type: <type>` and aborts the whole import. |
| `x`, `y` | yes | number | Canvas position. Integers recommended; negatives allowed. |
| `fields` | no | object | Literal values and node options, keyed by field name. Missing fields are filled with defaults on import. |
| `inputDefaults` | no | object | Fallback values for **unconnected data inputs**, keyed by **pin name** (not index). |
| `varId` | variable nodes | integer | Must match a variable `id`. |
| `funcId` | function nodes | integer | Must match a function `id` (`function_call`, `function_input`, `function_output`). |
| `locked` | no | boolean | UI lock; blocks editing. Omit unless intended. |

Notes:

- Fields that are not valid for a type are harmless but pointless; keep the file clean.
- `fields.disabled: true` **bypasses** a node (section 8.12).
- Comment boxes store `fields.w` and `fields.h` (size) in addition to their declared
  fields.
- Input names for `inputDefaults` come from section 10's **Name** column. Pins shown
  as `(exec)` or `(unnamed)` are never used as `inputDefaults` keys; unnamed **data
  outputs** are addressed only by index in connections.

### 4.1 Value resolution for an input pin

When the interpreter reads a data input, precedence is:

1. If a connection targets that pin → evaluate the upstream output.
2. Else `node.inputDefaults[pinName]` if present.
3. Else the pin's declared default type value (`0`, `""`, `false`, or `null`).

Import seeds step 2 with the declared defaults, so omitted `inputDefaults` are safe.

---

## 5. Connections and the pin model

### 5.1 Connection object

```json
{ "fromNodeId": 3, "fromPin": 0, "toNodeId": 7, "toPin": 2 }
```

| Key | Rules |
| --- | --- |
| `fromNodeId` | Id of the source node **in the same graph**. |
| `fromPin` | Zero-based index into the source node's **output** pin array (`out`). |
| `toNodeId` | Id of the target node **in the same graph**. |
| `toPin` | Zero-based index into the target node's **input** pin array (`in`). |

Exec pins occupy real indices in those arrays. For example `print` inputs are
`[0] = exec`, `[1] = value`, so wiring a value uses `toPin: 1`.

Additional rules:

- Connections never cross graphs. Function internals live in the function's own
  `graph`; the outer graph uses a `function_call` node.
- **At most one connection per input pin.** A data input can only have one source;
  extra wires are resolved by "first in the array wins", which silently produces
  wrong graphs.
- **Data output pins may fan out** to several inputs (e.g. a loop `index` feeding
  three comparisons). **Exec output pins must have at most one wire**; extra exec
  wires are ignored. Use `sequence`/`branch` to fan out control flow deliberately.
- Pin indices must exist. Out-of-range indices are not validated on import but the
  wire is dead, and generated code will fall back to defaults or `undefined`.
- **Dynamic nodes change their pin count when their `fields` change.** Set
  `fields.count` / `fields.seriesCount` / `fields.cases` / `fields.hasDefault`
  **before** computing pin indices, then re-check every connection after any change.

### 5.2 Pin types

| Type | Meaning | Typical producers |
| --- | --- | --- |
| `exec` | Control flow, no value | `entry`, `branch` outputs, `print` in/out, loop outputs |
| `number` | Numeric | math, literals, `time`, `array_length` |
| `string` | Text | string nodes, literals, `to_string` |
| `boolean` | True/false | comparisons, logic, literals |
| `array` | JSON array | `array_create`, `split`, `array_*` |
| `object` | JSON object | `object_create`, `object_*` |
| `series` | Plot series handle (structural) | `plot_series`, `plot_data` |
| `any` | Anything | variable gets of `any` variables, `select`, `foreach` item |

Compatibility (`pinTypesCompatible`):

- Same type + same container → compatible (solid wire color).
- Either side `any` → compatible (but never for `exec`).
- `exec` + anything else → **incompatible**.
- Scalar casts (either direction) → compatible and auto-converted: `number` ↔
  `string`, `number` ↔ `boolean`, `string` ↔ `boolean`.
- Container conversions: `array` ↔ `set` (unique values). `single` ↔ container is
  **incompatible** (no implicit wrap/unwrap), as is `array`/`set` ↔ `map`.
- Any other pairing (e.g. `number` ↔ `series`) → **incompatible**.

Conversion wires are drawn with a linear gradient from the source type color to the
target type color. The importer does not re-type-check silently; after import the
editor severs wires that violate this matrix.

### 5.3 Containers

Every data pin also has a **container**: `single` (default), `array`, `set`, or
`map`. Legacy `array`/`object` pin types are shorthand for `array<any>` and
`map<any>`. Container variants get their own pin shape (circle/square/diamond/hex)
and color, and container changes propagate to every bound variable node.

---

## 6. Variables

```json
{
  "id": 1,
  "name": "sum",
  "type": "number",
  "container": "single",
  "defaultValue": 0,
  "scope": "global",
  "graphId": null
}
```

| Key | Rules |
| --- | --- |
| `id` | Unique positive integer, referenced by `varId`. |
| `name` | **Valid JavaScript identifier** (`/^[A-Za-z_$][A-Za-z0-9_$]*$/`) and unique within its scope. Codegen emits `let <name> = ...` verbatim (locals collide-free by suffixing `_local` when needed). |
| `type` | Exactly `number`, `string`, `boolean`, or `any`. |
| `container` | `single` (default), `array`, `set`, or `map`. `number` + `array` = `number[]`; a `set` de-duplicates; a `map` is a dictionary keyed by strings. Older files omit it (treated as `single`). |
| `defaultValue` | Initial value each run. Scalars as usual; for containers use an array (array/set) or a JSON object (map). |
| `scope` | `global` (default) or `graph`. Graph-scoped variables are **local** to one function graph (`graphId` is its id, e.g. `"fn_3"`, or `"main"`). |
| `graphId` | Owning graph id for `scope: "graph"`; `null` for globals. |

Local variables resolve only inside their owning graph's execution frame; nodes in
other graphs that reference them are skipped on paste and read/write defaults/no-op
at runtime.

Variable nodes:

| Node type | Pins | Purpose |
| --- | --- | --- |
| `get_variable` | out `[value]` | Reads the variable; pin type adopts the variable's type. |
| `get_variable_validated` | out `[value, is valid]` | `is valid` is false when the value is `null`, `undefined`, or `NaN`. |
| `set_variable` | in `[exec, value]`, out `[exec]` | Writes on the exec chain. |

- `varId` is mandatory on all three. Reference variables that exist.
- A `get_variable` for a container variable exposes `type` + `container` on its
  value pin (e.g. `number`/`array`), so it wires directly into `array_*` nodes.
- `is_valid` (pure) takes `in[0]` `object` (`any`) and returns `out[0] is valid`
  (`boolean`); it is false only for `null`, `undefined`, or `NaN`.
- Choose a typed variable when you only store primitives; it makes pin wiring safer.

---

## 7. User-defined functions

A function has its own graph plus a pin signature. The signature drives the call
node's pins and the two boundary nodes inside the graph.

```json
{
  "id": 1,
  "name": "distance",
  "inputPins": [
    { "name": "exec", "type": "exec" },
    { "name": "x1", "type": "number" },
    { "name": "y1", "type": "number" },
    { "name": "x2", "type": "number" },
    { "name": "y2", "type": "number" }
  ],
  "outputPins": [
    { "name": "exec", "type": "exec" },
    { "name": "value", "type": "number" }
  ],
  "inputNodeId": 15,
  "outputNodeId": 16,
  "graph": { "nodes": [], "connections": [] }
}
```

| Key | Rules |
| --- | --- |
| `id` | Unique integer, referenced by `funcId`. |
| `name` | **Valid JavaScript identifier**, unique among functions. Codegen emits `function <name>(...)`. |
| `inputPins` | Ordered array of `{ name, type }`. Order defines indices on `function_call` inputs and `function_input` outputs. |
| `outputPins` | Ordered array of `{ name, type }`. Order defines indices on `function_call` outputs and `function_output` inputs. |
| `inputNodeId` / `outputNodeId` | Ids of the `function_input` / `function_output` nodes **inside `graph`**. |
| `graph` | `{ nodes, connections }` for the function body. |
| `tests` | Optional Test Bench cases; omit entirely for generated graphs. |

Pin conventions and requirements:

- A signature has no exec pins (pure) or exactly one `exec` pin on each side; put
  it **first**. Data pin names must be unique, non-empty, and valid identifiers
  (they become parameters and object keys for multi-output returns). A parameter
  named like a keyword or variable gets a trailing `_` in generated code.
- **Exec function:** `inputPins` and `outputPins` both contain an `exec` pin. The
  body chain starts at `function_input`'s exec output and ends at
  `function_output`'s exec input (or a `return_`). Data wired into
  `function_output` inputs becomes the return value; multiple data outputs return an
  object keyed by pin name.
- **Pure function:** no `exec` pins anywhere in the signature. The body is just data
  nodes feeding `function_output`. The call node is a pure data node and is evaluated
  on demand.
- Inside the function graph, `function_input` outputs mirror `inputPins`
  (including the exec pin when present). `function_output` inputs mirror
  `outputPins`.
- The boundary nodes must carry `funcId` equal to the owning function's id.
- `function_call` nodes in any graph must set `funcId`. Their `inputDefaults` use the
  function's pin names.

Minimum valid function body (exec passthrough with one value):

```json
{
  "id": 1,
  "name": "identity",
  "inputPins": [ { "name": "exec", "type": "exec" }, { "name": "value", "type": "number" } ],
  "outputPins": [ { "name": "exec", "type": "exec" }, { "name": "value", "type": "number" } ],
  "inputNodeId": 10,
  "outputNodeId": 11,
  "graph": {
    "nodes": [
      { "id": 10, "type": "function_input", "x": 120, "y": 200, "funcId": 1 },
      { "id": 11, "type": "function_output", "x": 520, "y": 200, "funcId": 1 }
    ],
    "connections": [
      { "fromNodeId": 10, "fromPin": 0, "toNodeId": 11, "toPin": 0 },
      { "fromNodeId": 10, "fromPin": 1, "toNodeId": 11, "toPin": 1 }
    ]
  }
}
```

---

## 8. Execution semantics

`runtime.js` walks the exec chain from the single `entry` node. Generated code
mirrors these rules, so a graph that plays correctly also generates correctly.

### 8.1 Entry and the exec chain

- Exactly **one** `entry` node per main graph. Its output 0 is exec.
- From an exec output, the interpreter follows the single connected exec input.
- A chain ends where no exec output is wired.
- Exec output pins connect to at most one target (extra wires are ignored); exec
  input pins accept at most one source. Use `sequence`/`branch` to fan out control
  flow deliberately.
- Data outputs may feed many inputs; data inputs must have exactly one source.

### 8.2 `branch` — if/else

Inputs `[exec, condition]`; outputs `[true, false]`. Evaluates `condition`; runs the
`true` chain (out 0) or the `false` chain (out 1). Either may be unwired.

### 8.3 `forloop` — counted loop

Inputs `[exec, first, last, break]`; outputs `[body, index, completed]`.

- Runs `i` from `first` **inclusive** to `last` **exclusive** (`i < last`), or
  through `last` when `fields.inclusive` is true.
- Wiring a body node into `break` (in 3) ends the loop; `completed` still runs.
- `body` executes once per iteration, including the whole downstream chain.
- `index` (out 1) exposes the current `i` **inside** the body.
- `completed` (out 2) runs once after the loop.
- To iterate `1..n`, set `fields.inclusive` or wire `last = n + 1` (see §12.3).

### 8.4 `whileloop` — condition loop

Inputs `[exec, condition]`; outputs `[body, completed]`.

- Re-evaluates `condition` before each iteration; stops when false.
- A safety limit (Settings ▸ Execution ▸ While-loop safety limit, default 10 000)
  throws an error if exceeded. Make sure the body mutates the condition.

### 8.5 `foreach` — array iteration

Inputs `[exec, array]`; outputs `[body, item, index, completed]`.

- Iterates real JSON arrays only; non-arrays yield zero iterations.
- `item` (out 1) and `index` (out 2) are valid inside the body.
- `completed` runs after the loop.
- To iterate an `any` variable holding an array, `any` → `array` is compatible.

### 8.6 `sequence` — ordered fan-out

Inputs `[exec]`; outputs one exec pin per case, named `"0"`..`"count-1"`, no data
outputs. `fields.count` is 2–10 (default 2). Each output runs its full chain in
index order before the next starts.

### 8.7 `switch` — integer dispatch

Inputs `[exec, value]`; outputs case exec pins `"0"`..`"count-1"` plus `"default"`.
`fields.count` is 1–32 (default 3). `fields.startIndex` (default 0) numbers the
first case; `fields.hasDefault: false` removes the `default` pin.

- `value` is floored (`Math.floor`).
- The case pin whose **name** equals the floored value runs; otherwise `default`.
- Case pins are the first `count` outputs; `default` is at index `count`.

`switch_string` is the same with a `string` value: `fields.cases` is an array of
1–32 strings (one pin each, exact case-sensitive match), followed by `default`
unless `fields.hasDefault` is false.

Operators with a `dynamic` entry (`add`, `multiply`, `min`, `max`, `and`, `or`,
`xor`, `concat`) take `fields.count` inputs named `a`, `b`, `c`… (2–26).
`array_create` (Make Array) takes 0–32 inputs named `"0"`, `"1"`…

### 8.8 Gates and stateful flow

- `gate` (Gate (bool)): inputs `[exec, open]`, output `[exec]`. `open = false` stops
  the chain; `open = true` (default) continues.
- `gate_flow` (Gate): inputs `[enter, open, close, toggle, start closed]`, output
  `[exit]`. Only `enter` continues, and only while open.
- `do_once`: inputs `[exec, reset]`, output `[exec]`. Passes once until reset.
- `do_n`: inputs `[enter, n, reset]`, output `[exit]`. Passes `n` times until reset.
- `flip_flop`: input `[exec]`; outputs `[A, B, is A]`. Alternates, starting at A.
- `multi_gate`: inputs `[in, reset, random, loop, start]`; outputs `"out 0"`…
  (`fields.count` 2–16). Each hit fires the next unused output; `start` of -1 means
  the first (or a random one). Without `loop`, it stops after all have fired.

State is per node, and lasts for one run of the main graph or one function call.

### 8.9 `return_`

Inputs `[exec, value]`, no outputs. Sets the current graph's return value and stops
execution of that graph. Inside functions it is equivalent to returning early; in
the main graph it stops the run.

### 8.10 Function execution

- `function_call` executes the function when reached on an exec chain, then
  continues through its exec output. Data outputs are the results of that call.
- A pure (exec-less) `function_call` is evaluated inline wherever its data output is
  read; it is not part of an exec chain.
- `function_output` reached on an exec chain ends the function immediately, returning
  the values currently wired into its data inputs.
- The editor's **Expand Node** replaces a call with copies of the body nodes; the
  saved graph then has no `function_call` for it.
- Recursion is allowed up to Settings ▸ Execution ▸ Max call depth (default 64).

### 8.11 Variables

- Every run initialises variables from `defaultValue`.
- `set_variable` writes; `get_variable` reads the current value.
- `get_variable_validated` additionally reports whether the value exists and is not
  `NaN`.

### 8.12 Bypass (muted nodes)

`fields.disabled: true` bypasses a node:

- Exec node: skipped; control continues through its **first** exec output.
- Data node: evaluation passes the **first data input** through unchanged.

Do not leave accidental `disabled: true` flags in generated graphs.

### 8.13 Plotting

- `plot_series` is a **pure marker node**: inputs `[y, x]`, output `[series]`.
  Its output carries no usable arithmetic value; it exists to be wired into a
  `plot_graph` series input.
- `plot_graph` is an exec node: input 0 exec, input 1 `x`, then `series1..N`.
  When it runs it samples each connected series' `y` input at the current `x`
  (a series' own `x` input overrides the graph `x`).
- `plot_graph.fields.seriesCount` (1–16) controls how many series inputs exist;
  `series1` is always input index **2**.
- `plot_data` is an exec node that pushes a whole array/object of points at once and
  also exposes a `series` handle. Accepted shapes: an array of numbers (`x` = index),
  an array of `[x, y]` pairs, an array of `{ x, y }` objects, or an object whose keys
  are numeric x values.

### 8.14 Inputs and time

- `time` outputs seconds from a monotonic page clock (`performance.now()/1000`), not
  seconds since the run started.
- `mouse_position` outputs canvas x (out 0) and y (out 1).
- `random`/`random_int` have a `fields.seed`; a non-zero seed (or the deterministic
  seed setting) makes runs reproducible per node id.

### 8.15 Numeric coercion

Math nodes coerce with `Number(...)`. Comparisons: `equals`/`not_equals` are strict
(`===`/`!==`) and do **not** coerce, while `greater`/`less`/`greater_eq`/`less_eq`
coerce both sides to numbers. Keep types consistent to avoid surprises.

### 8.16 Run limits

Settings ▸ Execution bounds the interpreter:

- **Max exec steps** (default 100 000) aborts a runaway run.
- **While-loop safety limit** (default 10 000) aborts one loop.
- **Max call depth** (default 64) aborts deep/mutual recursion.

These limits belong to the runtime, not the graph file, and generated code does not
emit equivalent guards. A graph that only terminates because of a limit is a bug;
design terminating loops and base cases instead.

---

## 9. Authoring rules that prevent broken graphs

1. **Use only catalogue types.** Titles in the editor ("Branch (if)", "For Loop") are
   not type strings; use `branch`, `forloop`, etc.
2. **Compute dynamic pins first.** `sequence`/`switch`/`array_create` and the
   multi-input operators depend on `fields.count`, `switch_string` on
   `fields.cases`, `plot_graph` on `fields.seriesCount`. Set fields, then derive
   indices.
3. **Ids:** positive integers, unique per graph; keep `next*Id` above the maximum.
4. **No dangling connections.** Every `fromNodeId`/`toNodeId` must exist in the same
   graph and every pin index must be within range for that node's current def.
5. **Exec continuity:** one entry; every exec output has at most one wire; an exec
   chain cannot jump into a data pin.
6. **Data direction:** output → input, compatible types. Data outputs may fan out;
   each input pin accepts at most one source.
7. **Variables:** `number|string|boolean|any` plus `container`
   (`single|array|set|map`). Names must be valid JS identifiers and unique within
   their scope (`global` or one graph).
8. **Functions before calls:** declare the function record (pins, boundary nodes,
   graph) before/while referencing its `funcId`. Function and pin names must be valid
   identifiers.
9. **Do not rely on `plot_series` output** as a value; wire it to a `plot_graph`
   series input.
10. **No cycles in data wiring.** Cycles through data pins are unsupported; put
    state in variables instead.
11. **Comments are layout only** and have no pins.
12. **Reroutes are optional.** Avoid them in generated files unless required; each one
    adds a node and two connections.

### 9.1 Pre-flight checklist (run before returning JSON)

- [ ] `version` is `2`; `mainGraph.nodes` and `mainGraph.connections` exist.
- [ ] Every node has `id`, `type`, `x`, `y`; every `type` appears in section 10.
- [ ] Node ids unique within each graph; `nextNodeId` > max id across all graphs.
- [ ] Exactly one `entry` in `mainGraph`.
- [ ] Each connection resolves to existing nodes; `fromPin` < source output count;
      `toPin` < target input count.
- [ ] Exec → exec only; data pins are same-type, `any`, or a supported conversion
      (number/string/boolean, array↔set).
- [ ] At most one wire per input pin; at most one wire per **exec** output
      (data outputs may fan out).
- [ ] Dynamic counts set before index calculation
      (`sequence.count` 2–10, `switch.count` 1–32, `plot_graph.seriesCount` 1–16).
- [ ] `varId` values exist; variable names are valid identifiers and unique within
      their scope; `container`/`scope`/`graphId` are consistent.
- [ ] `funcId` values exist; `inputNodeId`/`outputNodeId` point at boundary nodes in
      that function's graph; pin arrays match the boundary node wiring.
- [ ] Values for unconnected data inputs are under `inputDefaults` keyed by pin name.
- [ ] Literals use `fields.value`.
- [ ] JSON parses (no comments, no trailing commas, no `NaN`/`Infinity`).
- [ ] The response contains **only** the JSON object.

### 9.2 Common failure modes

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Failed to load: Unknown node type: X" | Invented/renamed type | Use an exact catalogue `type`. |
| "Missing mainGraph." | Wrong wrapper or partial file | Emit the whole top-level object. |
| Graph imports but Play says "No Entry node found" | No `entry` in main | Add exactly one. |
| Values are `undefined` / `NaN` | Wrong pin index or exec/data mix-up | Recount pins from section 10; exec pins count too. |
| Wires appear connected to the wrong pins | Dynamic count changed after wiring | Set `fields.count`/`seriesCount` first and recompute. |
| Variable name errors in generated code | Name is not a JS identifier or is duplicated | Rename (`my_value`, not `my value`). |
| Function does nothing | `funcId` missing/mismatched or boundary nodes missing | Add `funcId` and both boundary nodes with `inputNodeId`/`outputNodeId`. |
| Plot is empty | `plot_series` wired to the wrong series index, or no exec reaches `plot_graph` | Series 1 is `toPin: 2`; wire exec into `plot_graph` input 0. |
| Only one branch of a fork runs | Several wires leave one exec output | Exec fan-out is not supported; use `sequence`/`branch` and one wire per exec output. |
| Loop never ends | `whileloop` condition never changes | Mutate state in the body; prefer `forloop`. |
| `forloop` runs one fewer iteration | `last` is exclusive | Set `fields.inclusive` or wire `last = n + 1`. |

---

## 10. Node catalogue

Generated from the editor's own `NODE_DEFS` / `getNodeDef()`. Pin `Index` values are
the exact indices to use in connections. `Default` is the pin default used when the
input is unwired and no `inputDefaults` entry exists.

### Flow

#### `entry` — Entry

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `return_` — Return

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `null` |

Outputs:

_none_

#### `branch` — Branch (if)

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | condition | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | true | `exec` |  |
| 1 | false | `exec` |  |

#### `forloop` — For Loop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | first | `number` | `0` |
| 2 | last | `number` | `10` |
| 3 | break | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | body | `exec` |  |
| 1 | index | `number` |  |
| 2 | completed | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `inclusive` | boolean | `false` |  |

#### `whileloop` — While Loop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | condition | `boolean` | `true` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | body | `exec` |  |
| 1 | completed | `exec` |  |

#### `reroute` — Reroute

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

Notes:

- Optional pass-through. Its pin type is taken from the wire; avoid unless the graph really needs a joint.

#### `sequence` — Sequence

Dynamic: `fields.count` (min 2, max 10, default 2). Outputs one exec pin per count, named "0".."count-1"; there are no data outputs.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | 0 | `exec` |  |
| 1 | 1 | `exec` |  |

#### `foreach` — For Each

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | body | `exec` |  |
| 1 | item | `any` |  |
| 2 | index | `number` |  |
| 3 | completed | `exec` |  |

#### `gate` — Gate (bool)

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | open | `boolean` | `true` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `gate_flow` — Gate

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | enter | `exec` |  |
| 1 | open | `exec` |  |
| 2 | close | `exec` |  |
| 3 | toggle | `exec` |  |
| 4 | start closed | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | exit | `exec` |  |

#### `do_once` — Do Once

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | reset | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `do_n` — Do N

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | enter | `exec` |  |
| 1 | n | `number` | `1` |
| 2 | reset | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | exit | `exec` |  |

#### `flip_flop` — Flip Flop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | A | `exec` |  |
| 1 | B | `exec` |  |
| 2 | is A | `boolean` |  |

#### `multi_gate` — MultiGate

Dynamic: `fields.count` (min 2, max 16, default 2). Outputs one exec pin per count, named "out 0"..; each activation fires the next unused one.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | reset | `exec` |  |
| 2 | random | `boolean` | `false` |
| 3 | loop | `boolean` | `false` |
| 4 | start | `number` | `-1` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | out 0 | `exec` |  |
| 1 | out 1 | `exec` |  |

#### `switch` — Switch on Int

Dynamic: `fields.count` (min 1, max 32, default 3). Outputs count case exec pins numbered from fields.startIndex, then a "default" exec pin unless fields.hasDefault is false.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | 0 | `exec` |  |
| 1 | 1 | `exec` |  |
| 2 | 2 | `exec` |  |
| 3 | default | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `startIndex` | number | `0` |  |
| `hasDefault` | boolean | `true` |  |

#### `switch_string` — Switch on String

Dynamic: `fields.cases` (min 1, max 32, default ["case 1","case 2"]). Outputs one exec pin per string in fields.cases (exact, case-sensitive match), then a "default" exec pin unless fields.hasDefault is false.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | case 1 | `exec` |  |
| 1 | case 2 | `exec` |  |
| 2 | default | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `hasDefault` | boolean | `true` |  |

### Layout

#### `comment` — Comment

Inputs:

_none_

Outputs:

_none_

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `text` | string | `"Comment"` |  |
| `icon` | select | `"none"` | `none`, `📌`, `⚙`, `✔`, `⚠`, `★`, `⚡`, `▶`, `●`, `◆`, `🔧`, `📄`, `🔍` |
| `fontSize` | number | `12` |  |
| `color` | color | `"#00dc82"` |  |
| `bgColor` | color | `"#00dc82"` |  |
| `bgStyle` | select | `"translucent"` | `translucent`, `solid`, `none` |
| `borderColor` | color | `"#00dc82"` |  |
| `borderStyle` | select | `"dashed"` | `dashed`, `solid`, `dotted`, `none` |
| `borderWidth` | number | `1.5` |  |

Notes:

- Layout-only node; it does not execute. `fields.w` and `fields.h` store its size.

### Output

#### `print` — Print

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `log_warn` — Log Warning

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `log_error` — Log Error

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `clear_output` — Clear Output

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `plot_graph` — Plot Graph

Dynamic: `fields.seriesCount` (min 1, max 16, default 3). Inputs are exec (index 0), x (index 1), then series1..seriesCount. Wire a Plot Series output to the matching series input index (series1 starts at index 2).

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | x | `number` | `0` |
| 2 | series1 | `series` |  |
| 3 | series2 | `series` |  |
| 4 | series3 | `series` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `chart` | string | `""` |  |
| `preset` | select | `""` | ``, `line`, `smooth`, `step`, `area`, `area-stacked`, `scatter`, `bubble`, `monitor`, `bar`, `bar-stacked`, `bar-horizontal`, `combo`, `histogram`, `box`, `heatmap`, `candlestick`, `pie`, `donut`, `radar`, `polar`, `minimal`, `presentation`, `print`, `neon` |
| `title` | string | `""` |  |
| `xLabel` | string | `"X"` |  |
| `yLabel` | string | `"Y"` |  |
| `y2Label` | string | `""` |  |
| `legendPos` | select | `"top-right"` | `top-right`, `top-left`, `bottom-right`, `bottom-left` |
| `showLegend` | boolean | `true` |  |
| `tickFormat` | select | `"auto"` | `auto`, `fixed`, `scientific` |
| `logX` | boolean | `false` |  |
| `logY` | boolean | `false` |  |
| `refLines` | string | `""` |  |

#### `plot_series` — Plot Series

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | y | `number` | `0` |
| 1 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | series | `series` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `label` | string | `"Series"` |  |
| `color` | color | `"#00dc82"` |  |
| `style` | select | `"line"` | `line`, `step`, `scatter`, `bar`, `area` |
| `lineWidth` | number | `1.5` |  |
| `dash` | select | `"solid"` | `solid`, `dash`, `dot` |
| `marker` | select | `"circle"` | `none`, `circle`, `square`, `triangle` |
| `opacity` | number | `0.8` |  |
| `axis` | select | `"left"` | `left`, `right` |
| `stack` | boolean | `false` |  |

#### `plot_data` — Plot Data

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` | `[]` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | series | `series` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `chart` | string | `""` |  |
| `preset` | select | `""` | ``, `line`, `smooth`, `step`, `area`, `area-stacked`, `scatter`, `bubble`, `monitor`, `bar`, `bar-stacked`, `bar-horizontal`, `combo`, `histogram`, `box`, `heatmap`, `candlestick`, `pie`, `donut`, `radar`, `polar`, `minimal`, `presentation`, `print`, `neon` |
| `label` | string | `"Data"` |  |
| `color` | color | `"#00dc82"` |  |
| `style` | select | `"line"` | `line`, `step`, `scatter`, `bar`, `area` |
| `lineWidth` | number | `1.5` |  |
| `dash` | select | `"solid"` | `solid`, `dash`, `dot` |
| `opacity` | number | `0.8` |  |

### Input

#### `time` — Time

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | seconds | `number` |  |

#### `mouse_position` — Mouse Position

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` |  |
| 1 | y | `number` |  |

#### `http_fetch` — HTTP Fetch

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | url | `string` | `""` |
| 2 | method | `string` | `"GET"` |
| 3 | body | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` |  |
| 2 | status | `number` |  |
| 3 | ok | `boolean` |  |
| 4 | error | `string` |  |

#### `data_stream` — Data Stream

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `source` | select | `"sine"` | `sine`, `random walk`, `noise`, `counter`, `constant` |
| `frequency` | number | `0.1` |  |
| `amplitude` | number | `1` |  |
| `constant` | number | `0` |  |

### Constants

#### `number_literal` — Number

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `value` | number | `0` |  |

#### `string_literal` — String

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `value` | string | `""` |  |

#### `bool_literal` — Boolean

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `value` | boolean | `false` |  |

### Math

#### `add` — Add

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `subtract` — Subtract

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `multiply` — Multiply

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `divide` — Divide

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `modulo` — Modulo

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `power` — Power

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `sin` — Sin

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `cos` — Cos

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `tan` — Tan

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `asin` — ASin

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `acos` — ACos

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `atan` — ATan

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `random` — Random

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | min | `number` | `0` |
| 1 | max | `number` | `1` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `seed` | number | `0` |  |

#### `negate` — Negate

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `sqrt` — Sqrt

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `abs` — Abs

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `floor` — Floor

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `ceil` — Ceil

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `round` — Round

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `sign` — Sign

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `exp` — Exp

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `ln` — Ln

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `log10` — Log10

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `deg2rad` — DegToRad

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `rad2deg` — RadToDeg

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `min` — Min

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `max` — Max

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `atan2` — Atan2

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | y | `number` | `0` |
| 1 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `clamp` — Clamp

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `number` | `0` |
| 1 | min | `number` | `0` |
| 2 | max | `number` | `1` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `lerp` — Lerp

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `1` |
| 2 | t | `number` | `0.5` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `map_range` — Map Range

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `number` | `0` |
| 1 | inMin | `number` | `0` |
| 2 | inMax | `number` | `1` |
| 3 | outMin | `number` | `0` |
| 4 | outMax | `number` | `100` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `random_int` — Random Int

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | min | `number` | `0` |
| 1 | max | `number` | `10` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `seed` | number | `0` |  |

#### `pi` — Pi

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `e_const` — E

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

### Logic

#### `equals` — Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `not_equals` — Not Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `greater` — Greater

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `less` — Less

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `greater_eq` — Greater or Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `less_eq` — Less or Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `and` — AND

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `boolean` | `false` |
| 1 | b | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `or` — OR

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `boolean` | `false` |
| 1 | b | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `not` — NOT

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `xor` — XOR

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `boolean` | `false` |
| 1 | b | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `select` — Select

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | condition | `boolean` | `true` |
| 1 | ifTrue | `any` | `0` |
| 2 | ifFalse | `any` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

### String

#### `concat` — Concat

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `any` | `""` |
| 1 | b | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `to_string` — To String

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `string_length` — String Length

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `to_upper` — To Upper

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `to_lower` — To Lower

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `substring` — Substring

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | start | `number` | `0` |
| 2 | end | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `split` — Split

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | separator | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `array` |  |

#### `string_replace` — Replace

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | search | `string` | `""` |
| 2 | replacement | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `trim` — Trim

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `index_of_str` — Index Of

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | search | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `char_at` — Char At

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | index | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

### Convert

#### `to_number` — To Number

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `to_boolean` — To Boolean

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

### Data

#### `array_create` — Make Array

Dynamic: `fields.count` (min 0, max 32, default 0). Inputs are named "0".."count-1" and become the array elements in order; count 0 makes an empty array.

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_push` — Array Push

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |
| 2 | item | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `array_get` — Array Get

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | index | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | item | `any` |  |

#### `array_length` — Array Length

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | length | `number` |  |

#### `array_set` — Array Set

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |
| 2 | index | `number` | `0` |
| 3 | value | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `array_pop` — Array Pop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `array_slice` — Array Slice

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | start | `number` | `0` |
| 2 | end | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_join` — Array Join

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | separator | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `array_contains` — Array Contains

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | item | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `array_index_of` — Array Index Of

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | item | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_sum` — Array Sum

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_min` — Array Min

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_max` — Array Max

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_reverse` — Array Reverse

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_sort` — Array Sort

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_concat` — Array Concat

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `array` |  |
| 1 | b | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `object_create` — Create Object

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |

#### `object_set` — Object Set

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | object | `object` |  |
| 2 | key | `string` | `"key"` |
| 3 | value | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `object_get` — Object Get

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |
| 1 | key | `string` | `"key"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` |  |

#### `object_keys` — Object Keys

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | keys | `array` |  |

#### `object_values` — Object Values

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | values | `array` |  |

#### `object_has` — Object Has

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |
| 1 | key | `string` | `"key"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

### Files

#### `open_file` — Open File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | text | `string` |  |
| 2 | fileName | `string` |  |
| 3 | size | `number` |  |
| 4 | ok | `boolean` |  |
| 5 | error | `string` |  |

#### `read_text_file` — Read Text File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | fileName | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | text | `string` |  |
| 2 | lines | `array` |  |
| 3 | ok | `boolean` |  |
| 4 | error | `string` |  |

#### `load_file` — Load File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` |  |
| 2 | text | `string` |  |
| 3 | success | `boolean` |  |
| 4 | error | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `format` | select | `"auto"` | `auto`, `json`, `csv`, `text` |
| `hasHeader` | boolean | `true` |  |

#### `parse_json` — Parse JSON

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | jsonText | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | data | `any` |  |
| 1 | ok | `boolean` |  |
| 2 | isArray | `boolean` |  |
| 3 | error | `string` |  |

#### `parse_csv` — Parse CSV

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | csvText | `string` | `""` |
| 1 | delimiter | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | rows | `array` |  |
| 1 | headers | `array` |  |
| 2 | rowCount | `number` |  |
| 3 | ok | `boolean` |  |
| 4 | error | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `hasHeader` | boolean | `true` |  |
| `autoNumber` | boolean | `true` |  |
| `emptyCell` | select | `"text"` | `text`, `null`, `zero` |

#### `write_text_file` — Write Text File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | text | `string` | `""` |
| 2 | fileName | `string` | `"output.txt"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | ok | `boolean` |  |
| 2 | error | `string` |  |

#### `export_json` — Export JSON

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` | `null` |
| 2 | fileName | `string` | `"data.json"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | jsonText | `string` |  |
| 2 | ok | `boolean` |  |
| 3 | error | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `prettyPrint` | boolean | `true` |  |

#### `export_csv` — Export CSV

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | rows | `array` |  |
| 2 | fileName | `string` | `"data.csv"` |
| 3 | delimiter | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | csvText | `string` |  |
| 2 | ok | `boolean` |  |
| 3 | error | `string` |  |

#### `download_file` — Download File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | content | `any` |  |
| 2 | filename | `string` | `"download.txt"` |
| 3 | mime | `string` | `"text/plain"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `file_info` — File Info

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | fileName | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | baseName | `string` |  |
| 1 | extension | `string` |  |
| 2 | mimeType | `string` |  |

#### `format_path` — Format Path

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | folder | `string` | `""` |
| 1 | name | `string` | `"file"` |
| 2 | extension | `string` | `".txt"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | path | `string` |  |

### Variables

#### `get_variable` — Get Variable

Requires: `varId`

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

Notes:

- varId must match an id in the top-level variables array.
- The value pin adopts the variable's declared type (number, string, boolean, any) and container (single, array, set, map).
- A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.
- An `any` variable accepts every type, so use it when a data pin is typed array, object or series.
- Output index 0 is the variable value.

#### `get_variable_validated` — Validated Get

Requires: `varId`

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` |  |
| 1 | is valid | `boolean` |  |

Notes:

- varId must match an id in the top-level variables array.
- The value pin adopts the variable's declared type (number, string, boolean, any) and container (single, array, set, map).
- A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.
- An `any` variable accepts every type, so use it when a data pin is typed array, object or series.
- Output index 0 is the variable value; output index 1 is `is valid` (boolean).

#### `set_variable` — Set Variable

Requires: `varId`

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Notes:

- varId must match an id in the top-level variables array.
- The value pin adopts the variable's declared type (number, string, boolean, any) and container (single, array, set, map).
- A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.
- An `any` variable accepts every type, so use it when a data pin is typed array, object or series.
- Input index 0 is the exec pin; input index 1 is the value. Reference the variable by id in `varId`; the node title comes from the variable name.

### Validation

#### `is_valid` — Is Valid

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `any` | `null` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | is valid | `boolean` |  |

Notes:

- Pure node: connect any value (including an unset reference or a variable get) to `in[0]`.
- Returns `false` only for `null`, `undefined`, and `NaN`; every other value (including `0` and `""`) is valid.
- Never throws on null input, so it is safe in front of `object_get`, array access or math on nullable variables.

### Functions

#### `function_call` — Function

Requires: `funcId`

Inputs:

_none_

Outputs:

_none_

Notes:

- funcId must match a function id in the top-level functions array.
- Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.

#### `function_input` — Input

Requires: `funcId`

Inputs:

_none_

Outputs:

_none_

Notes:

- funcId must match a function id in the top-level functions array.
- Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.

#### `function_output` — Output

Requires: `funcId`

Inputs:

_none_

Outputs:

_none_

Notes:

- funcId must match a function id in the top-level functions array.
- Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.

### Requested-node recipes

Array average (there is no average node): `array_sum` out 0 → `divide` in 0; `array_length` out 0 → `divide` in 1.

Array slice: `array` → in 0, `start` → in 1, `end` → in 2. Leave them unwired and set `inputDefaults: { start: 0, end: 0 }`.

Plot a value over time: `plot_series` in 0 ← the value; `plot_series` out 0 → `plot_graph` in 2 (series1); `time` out 0 → `plot_graph` in 1 (x); exec → `plot_graph` in 0.
Charts: set `fields.preset` (bar, pie, heatmap, …) and `fields.chart` (tab name) on `plot_graph` or `plot_data`. `plot_data.data` accepts numbers, [x,y], [x,y,size], {category: value}, {category: [values]} and {x,open,high,low,close}.

## Example nodes

These objects can be pasted into `mainGraph.nodes`. Ids are local to this example.

```json
[
  {
    "id": 1,
    "type": "entry",
    "x": 80,
    "y": 100
  },
  {
    "id": 2,
    "type": "time",
    "x": 80,
    "y": 200
  },
  {
    "id": 3,
    "type": "mouse_position",
    "x": 80,
    "y": 280
  },
  {
    "id": 4,
    "type": "whileloop",
    "x": 420,
    "y": 100,
    "inputDefaults": {
      "condition": true
    }
  },
  {
    "id": 5,
    "type": "sequence",
    "x": 640,
    "y": 100,
    "fields": {
      "count": 8
    }
  },
  {
    "id": 6,
    "type": "do_once",
    "x": 860,
    "y": 100
  },
  {
    "id": 7,
    "type": "branch",
    "x": 1060,
    "y": 100,
    "inputDefaults": {
      "condition": false
    }
  },
  {
    "id": 8,
    "type": "array_push",
    "x": 1060,
    "y": 260
  },
  {
    "id": 9,
    "type": "array_slice",
    "x": 1260,
    "y": 380,
    "inputDefaults": {
      "start": 0,
      "end": 0
    }
  },
  {
    "id": 10,
    "type": "array_length",
    "x": 1460,
    "y": 380
  },
  {
    "id": 11,
    "type": "array_sum",
    "x": 1460,
    "y": 460
  },
  {
    "id": 12,
    "type": "plot_series",
    "x": 1660,
    "y": 300,
    "fields": {
      "label": "Series",
      "color": "#00dc82",
      "style": "line"
    },
    "inputDefaults": {
      "y": 0
    }
  },
  {
    "id": 13,
    "type": "plot_graph",
    "x": 1860,
    "y": 200,
    "fields": {
      "seriesCount": 3
    },
    "inputDefaults": {
      "x": 0
    }
  },
  {
    "id": 14,
    "type": "set_variable",
    "x": 1260,
    "y": 100,
    "inputDefaults": {
      "value": 0
    },
    "varId": 1
  },
  {
    "id": 15,
    "type": "get_variable",
    "x": 860,
    "y": 380,
    "varId": 1
  },
  {
    "id": 16,
    "type": "divide",
    "x": 1660,
    "y": 460,
    "inputDefaults": {
      "a": 0,
      "b": 0
    }
  },
  {
    "id": 17,
    "type": "number_literal",
    "x": 1660,
    "y": 540,
    "fields": {
      "value": 2
    }
  }
]
```

Example connections (matching node ids above):

```json
[
  {
    "fromNodeId": 1,
    "fromPin": 0,
    "toNodeId": 4,
    "toPin": 0
  },
  {
    "fromNodeId": 4,
    "fromPin": 0,
    "toNodeId": 5,
    "toPin": 0
  },
  {
    "fromNodeId": 5,
    "fromPin": 0,
    "toNodeId": 6,
    "toPin": 0
  },
  {
    "fromNodeId": 6,
    "fromPin": 0,
    "toNodeId": 7,
    "toPin": 0
  },
  {
    "fromNodeId": 5,
    "fromPin": 1,
    "toNodeId": 14,
    "toPin": 0
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 14,
    "toPin": 1
  },
  {
    "fromNodeId": 15,
    "fromPin": 0,
    "toNodeId": 8,
    "toPin": 1
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 8,
    "toPin": 2
  },
  {
    "fromNodeId": 15,
    "fromPin": 0,
    "toNodeId": 9,
    "toPin": 0
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 9,
    "toPin": 1
  },
  {
    "fromNodeId": 3,
    "fromPin": 0,
    "toNodeId": 9,
    "toPin": 2
  },
  {
    "fromNodeId": 9,
    "fromPin": 0,
    "toNodeId": 10,
    "toPin": 0
  },
  {
    "fromNodeId": 15,
    "fromPin": 0,
    "toNodeId": 11,
    "toPin": 0
  },
  {
    "fromNodeId": 11,
    "fromPin": 0,
    "toNodeId": 16,
    "toPin": 0
  },
  {
    "fromNodeId": 10,
    "fromPin": 0,
    "toNodeId": 16,
    "toPin": 1
  },
  {
    "fromNodeId": 16,
    "fromPin": 0,
    "toNodeId": 12,
    "toPin": 0
  },
  {
    "fromNodeId": 12,
    "fromPin": 0,
    "toNodeId": 13,
    "toPin": 2
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 13,
    "toPin": 1
  },
  {
    "fromNodeId": 5,
    "fromPin": 2,
    "toNodeId": 13,
    "toPin": 0
  }
]
```

Example variables:

```json
[
  {
    "id": 1,
    "name": "values",
    "type": "any",
    "defaultValue": null
  }
]
```

Wiring notes:

- get_variable out[0] is typed `any` here because variable 1 is `any`; `any` connects to array pins.
- array_slice unwired start/end use inputDefaults.start/inputDefaults.end. Wiring them uses toPin 1 and toPin 2.
- There is no average node: wire array_sum (out 0) → divide.in[0] and array_length (out 0) → divide.in[1].
- plot_series.in[0] is y; plot_series.out[0] is series. Wire it to plot_graph.in[2] for series1.
- sequence.fields.count is 8 here, so its exec outputs are indices 0 through 7.
- do_once runs its output chain once per Play run or function call, until its reset input is entered. do_n, flip_flop, gate_flow and multi_gate keep state the same way.
- A node with several exec inputs acts on the one that was entered: wire forloop's break from inside its body to stop after the current iteration.
- time.out[0] is seconds; mouse_position.out[0] is x and out[1] is y.

## Notes

- There is no `array_average` node type. Use array_sum ÷ array_length, or define a user function.
- Variable types are number, string, boolean, and any; `container` adds array/set/map semantics (e.g. number+array = number[]).
- Variables with scope="graph" are local to that graph/function and cannot be referenced from other graphs.
- Use `is_valid` to test a nullable value; it returns a boolean and never throws on null/undefined.
- Nodes with a `dynamic` entry have field-driven pins, so set those fields before computing pin indices.
- The titles shown in the editor are not type strings; always use the `type` value from nodeTypes.

---

## 11. Layout conventions

Positions are cosmetic, but readable layouts make review and debugging far easier.

- Use integers. A 20 px grid is conventional.
- Flow left → right: `x` increases by ~220–260 px per exec step.
- Stack data sources below the node that consumes them (`y` +80…+140).
- Keep the exec chain on one row; branch/loop bodies offset by ±120 px.
- Leave ~80 px between an `entry` and the first node.
- Comments: place them behind nodes, with `fields.w`/`fields.h` large enough to
  enclose the group.
- Do not overlap nodes; selection and hit-testing use node rectangles.

---

## 12. Worked examples

All examples are complete, importable files. Copy one, change what you need, and
keep the structural rules intact.

### 12.1 Hello World — minimal exec chain

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 3,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 80, "y": 200 },
      { "id": 2, "type": "print", "x": 360, "y": 200, "inputDefaults": { "value": "Hello, World!" } }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 2, "toPin": 0 }
    ]
  }
}
```

### 12.2 Variables + for-loop accumulator (sum 1..N)

`forloop.last` is exclusive, so `last = n + 1`.

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 14,
  "nextVariableId": 3,
  "nextFunctionId": 1,
  "variables": [
    { "id": 1, "name": "sum", "type": "number", "defaultValue": 0 },
    { "id": 2, "name": "n", "type": "number", "defaultValue": 10 }
  ],
  "functions": [],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 80, "y": 200 },
      { "id": 2, "type": "set_variable", "x": 280, "y": 200, "varId": 1, "inputDefaults": { "value": 0 } },
      { "id": 3, "type": "get_variable", "x": 280, "y": 360, "varId": 2 },
      { "id": 4, "type": "number_literal", "x": 280, "y": 440, "fields": { "value": 1 } },
      { "id": 5, "type": "add", "x": 480, "y": 380 },
      { "id": 6, "type": "forloop", "x": 720, "y": 200, "inputDefaults": { "first": 1 } },
      { "id": 7, "type": "get_variable", "x": 720, "y": 380, "varId": 1 },
      { "id": 8, "type": "add", "x": 920, "y": 400 },
      { "id": 9, "type": "set_variable", "x": 1140, "y": 360, "varId": 1 },
      { "id": 10, "type": "string_literal", "x": 1140, "y": 540, "fields": { "value": "Sum 1..N = " } },
      { "id": 11, "type": "get_variable", "x": 1140, "y": 600, "varId": 1 },
      { "id": 12, "type": "concat", "x": 1340, "y": 560 },
      { "id": 13, "type": "print", "x": 1540, "y": 200 }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 2, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 0, "toNodeId": 6, "toPin": 0 },
      { "fromNodeId": 6, "fromPin": 0, "toNodeId": 9, "toPin": 0 },
      { "fromNodeId": 6, "fromPin": 2, "toNodeId": 13, "toPin": 0 },
      { "fromNodeId": 3, "fromPin": 0, "toNodeId": 5, "toPin": 0 },
      { "fromNodeId": 4, "fromPin": 0, "toNodeId": 5, "toPin": 1 },
      { "fromNodeId": 5, "fromPin": 0, "toNodeId": 6, "toPin": 2 },
      { "fromNodeId": 7, "fromPin": 0, "toNodeId": 8, "toPin": 0 },
      { "fromNodeId": 6, "fromPin": 1, "toNodeId": 8, "toPin": 1 },
      { "fromNodeId": 8, "fromPin": 0, "toNodeId": 9, "toPin": 1 },
      { "fromNodeId": 10, "fromPin": 0, "toNodeId": 12, "toPin": 0 },
      { "fromNodeId": 11, "fromPin": 0, "toNodeId": 12, "toPin": 1 },
      { "fromNodeId": 12, "fromPin": 0, "toNodeId": 13, "toPin": 1 }
    ]
  }
}
```

### 12.3 Branches + modulo (FizzBuzz 1..15)

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 22,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 100, "y": 320 },
      { "id": 2, "type": "forloop", "x": 320, "y": 320, "inputDefaults": { "first": 1, "last": 16 } },
      { "id": 3, "type": "number_literal", "x": 540, "y": 220, "fields": { "value": 15 } },
      { "id": 4, "type": "number_literal", "x": 540, "y": 280, "fields": { "value": 0 } },
      { "id": 5, "type": "modulo", "x": 740, "y": 240 },
      { "id": 6, "type": "equals", "x": 940, "y": 240 },
      { "id": 7, "type": "branch", "x": 1140, "y": 240 },
      { "id": 8, "type": "print", "x": 1380, "y": 200, "inputDefaults": { "value": "FizzBuzz" } },
      { "id": 9, "type": "number_literal", "x": 540, "y": 380, "fields": { "value": 3 } },
      { "id": 10, "type": "number_literal", "x": 540, "y": 440, "fields": { "value": 0 } },
      { "id": 11, "type": "modulo", "x": 740, "y": 400 },
      { "id": 12, "type": "equals", "x": 940, "y": 400 },
      { "id": 13, "type": "branch", "x": 1140, "y": 400 },
      { "id": 14, "type": "print", "x": 1380, "y": 360, "inputDefaults": { "value": "Fizz" } },
      { "id": 15, "type": "number_literal", "x": 540, "y": 540, "fields": { "value": 5 } },
      { "id": 16, "type": "number_literal", "x": 540, "y": 600, "fields": { "value": 0 } },
      { "id": 17, "type": "modulo", "x": 740, "y": 560 },
      { "id": 18, "type": "equals", "x": 940, "y": 560 },
      { "id": 19, "type": "branch", "x": 1140, "y": 560 },
      { "id": 20, "type": "print", "x": 1380, "y": 520, "inputDefaults": { "value": "Buzz" } },
      { "id": 21, "type": "print", "x": 1380, "y": 660 }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 2, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 0, "toNodeId": 7, "toPin": 0 },

      { "fromNodeId": 2, "fromPin": 1, "toNodeId": 5, "toPin": 0 },
      { "fromNodeId": 3, "fromPin": 0, "toNodeId": 5, "toPin": 1 },
      { "fromNodeId": 5, "fromPin": 0, "toNodeId": 6, "toPin": 0 },
      { "fromNodeId": 4, "fromPin": 0, "toNodeId": 6, "toPin": 1 },
      { "fromNodeId": 6, "fromPin": 0, "toNodeId": 7, "toPin": 1 },
      { "fromNodeId": 7, "fromPin": 0, "toNodeId": 8, "toPin": 0 },
      { "fromNodeId": 7, "fromPin": 1, "toNodeId": 13, "toPin": 0 },

      { "fromNodeId": 2, "fromPin": 1, "toNodeId": 11, "toPin": 0 },
      { "fromNodeId": 9, "fromPin": 0, "toNodeId": 11, "toPin": 1 },
      { "fromNodeId": 11, "fromPin": 0, "toNodeId": 12, "toPin": 0 },
      { "fromNodeId": 10, "fromPin": 0, "toNodeId": 12, "toPin": 1 },
      { "fromNodeId": 12, "fromPin": 0, "toNodeId": 13, "toPin": 1 },
      { "fromNodeId": 13, "fromPin": 0, "toNodeId": 14, "toPin": 0 },
      { "fromNodeId": 13, "fromPin": 1, "toNodeId": 19, "toPin": 0 },

      { "fromNodeId": 2, "fromPin": 1, "toNodeId": 17, "toPin": 0 },
      { "fromNodeId": 15, "fromPin": 0, "toNodeId": 17, "toPin": 1 },
      { "fromNodeId": 17, "fromPin": 0, "toNodeId": 18, "toPin": 0 },
      { "fromNodeId": 16, "fromPin": 0, "toNodeId": 18, "toPin": 1 },
      { "fromNodeId": 18, "fromPin": 0, "toNodeId": 19, "toPin": 1 },
      { "fromNodeId": 19, "fromPin": 0, "toNodeId": 20, "toPin": 0 },
      { "fromNodeId": 19, "fromPin": 1, "toNodeId": 21, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 1, "toNodeId": 21, "toPin": 1 }
    ]
  }
}
```

### 12.4 User-defined function + call

`distance(x1, y1, x2, y2)` uses `power(·, 2)` and `power(·, 0.5)` because there is no
`array_average`/hypot node. Node ids are globally unique here.

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 25,
  "nextVariableId": 1,
  "nextFunctionId": 2,
  "variables": [],
  "functions": [
    {
      "id": 1,
      "name": "distance",
      "inputPins": [
        { "name": "exec", "type": "exec" },
        { "name": "x1", "type": "number" },
        { "name": "y1", "type": "number" },
        { "name": "x2", "type": "number" },
        { "name": "y2", "type": "number" }
      ],
      "outputPins": [
        { "name": "exec", "type": "exec" },
        { "name": "value", "type": "number" }
      ],
      "inputNodeId": 15,
      "outputNodeId": 16,
      "graph": {
        "nodes": [
          { "id": 15, "type": "function_input", "x": 100, "y": 240, "funcId": 1 },
          { "id": 16, "type": "function_output", "x": 880, "y": 240, "funcId": 1 },
          { "id": 17, "type": "subtract", "x": 280, "y": 220 },
          { "id": 18, "type": "subtract", "x": 280, "y": 360 },
          { "id": 19, "type": "number_literal", "x": 280, "y": 100, "fields": { "value": 2 } },
          { "id": 20, "type": "power", "x": 460, "y": 240 },
          { "id": 21, "type": "power", "x": 460, "y": 380 },
          { "id": 22, "type": "add", "x": 640, "y": 320 },
          { "id": 23, "type": "number_literal", "x": 460, "y": 500, "fields": { "value": 0.5 } },
          { "id": 24, "type": "power", "x": 800, "y": 320 }
        ],
        "connections": [
          { "fromNodeId": 15, "fromPin": 3, "toNodeId": 17, "toPin": 0 },
          { "fromNodeId": 15, "fromPin": 1, "toNodeId": 17, "toPin": 1 },
          { "fromNodeId": 15, "fromPin": 4, "toNodeId": 18, "toPin": 0 },
          { "fromNodeId": 15, "fromPin": 2, "toNodeId": 18, "toPin": 1 },

          { "fromNodeId": 17, "fromPin": 0, "toNodeId": 20, "toPin": 0 },
          { "fromNodeId": 19, "fromPin": 0, "toNodeId": 20, "toPin": 1 },
          { "fromNodeId": 18, "fromPin": 0, "toNodeId": 21, "toPin": 0 },
          { "fromNodeId": 19, "fromPin": 0, "toNodeId": 21, "toPin": 1 },
          { "fromNodeId": 20, "fromPin": 0, "toNodeId": 22, "toPin": 0 },
          { "fromNodeId": 21, "fromPin": 0, "toNodeId": 22, "toPin": 1 },
          { "fromNodeId": 22, "fromPin": 0, "toNodeId": 24, "toPin": 0 },
          { "fromNodeId": 23, "fromPin": 0, "toNodeId": 24, "toPin": 1 },

          { "fromNodeId": 15, "fromPin": 0, "toNodeId": 16, "toPin": 0 },
          { "fromNodeId": 24, "fromPin": 0, "toNodeId": 16, "toPin": 1 }
        ]
      }
    }
  ],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 100, "y": 200 },
      { "id": 2, "type": "function_call", "x": 320, "y": 200, "funcId": 1,
        "inputDefaults": { "x1": 0, "y1": 0, "x2": 3, "y2": 4 } },
      { "id": 3, "type": "string_literal", "x": 320, "y": 360,
        "fields": { "value": "distance((0,0)→(3,4)) = " } },
      { "id": 4, "type": "concat", "x": 540, "y": 340 },
      { "id": 5, "type": "print", "x": 760, "y": 200 }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 2, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 0, "toNodeId": 5, "toPin": 0 },
      { "fromNodeId": 3, "fromPin": 0, "toNodeId": 4, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 1, "toNodeId": 4, "toPin": 1 },
      { "fromNodeId": 4, "fromPin": 0, "toNodeId": 5, "toPin": 1 }
    ]
  }
}
```

### 12.5 Live plotting (sin of time)

`plot_series` is a marker; `plot_graph` samples its `y` input when it executes.
Series 1 is `plot_graph` input index 2.

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 6,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 100, "y": 200 },
      { "id": 2, "type": "time", "x": 100, "y": 360 },
      { "id": 3, "type": "sin", "x": 320, "y": 420 },
      { "id": 4, "type": "plot_series", "x": 520, "y": 320,
        "fields": { "label": "sin(t)", "color": "#00dc82", "style": "line" } },
      { "id": 5, "type": "plot_graph", "x": 780, "y": 200,
        "fields": { "seriesCount": 1, "title": "sin(t)", "xLabel": "time (s)", "yLabel": "y" } }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 5, "toPin": 0 },
      { "fromNodeId": 2, "fromPin": 0, "toNodeId": 3, "toPin": 0 },
      { "fromNodeId": 3, "fromPin": 0, "toNodeId": 4, "toPin": 0 },
      { "fromNodeId": 4, "fromPin": 0, "toNodeId": 5, "toPin": 2 },
      { "fromNodeId": 2, "fromPin": 0, "toNodeId": 5, "toPin": 1 }
    ]
  }
}
```

### 12.6 Comment / group box

`comment` has no pins and does not execute. `fields.w`/`fields.h` set its size; `x`/`y`
is its top-left corner.

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 4,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [
      { "id": 1, "type": "entry", "x": 80, "y": 240 },
      { "id": 2, "type": "comment", "x": 300, "y": 160,
        "fields": {
          "text": "Greeting", "icon": "📌", "fontSize": 14,
          "w": 300, "h": 160,
          "color": "#00dc82", "bgColor": "#00dc82", "bgStyle": "translucent",
          "borderColor": "#00dc82", "borderStyle": "dashed", "borderWidth": 1.5
        } },
      { "id": 3, "type": "print", "x": 340, "y": 240,
        "inputDefaults": { "value": "Grouped output" } }
    ],
    "connections": [
      { "fromNodeId": 1, "fromPin": 0, "toNodeId": 3, "toPin": 0 }
    ]
  }
}
```

---

## 13. Prompt library

Copy a template into any LLM chat. Attach or paste `AGENT_INTEGRATION.md` (and the
graph JSON when modifying an existing one). Every template states the output
contract; keep it.

### 13.1 System / bootstrap preamble

Use as the first message, then follow with a task prompt.

```text
You are a Nodegroid graph author. Nodegroid is a browser visual algorithm editor
that imports version-2 graph JSON.

I will attach AGENT_INTEGRATION.md. Treat it as the authoritative specification:
node `type` strings, pin indices, pin types, fields, dynamic counts, execution
semantics, and validation rules.

Hard output contract:
- Return exactly one JSON object that imports via File ▸ Open Graph.
- Use only node types, pins, and fields from the guide. Never invent names.
- Raw JSON only: no markdown fences, no comments, no prose before or after.
- Set version to 2, include mainGraph, and keep nextNodeId/nextVariableId/
  nextFunctionId above every id used.
- One `entry` in mainGraph. At most one wire per input pin and per exec output
  (data outputs may fan out). Exec only to exec. Data pins only to the same type
  or `any`.
- Run the pre-flight checklist in §9.1 before answering.
```

### 13.2 Build a graph from scratch

```text
Using the attached AGENT_INTEGRATION.md, generate a complete Nodegroid graph JSON
file.

Goal: {{GOAL}}
Inputs / starting state: {{INPUTS}}
Required behaviour: {{BEHAVIOUR}}
Expected result: {{EXPECTED_OUTPUT}}
Constraints: {{CONSTRAINTS}}

Design notes:
- Prefer Entry → exec chain with clear left-to-right layout.
- Store state in variables declared in the top-level `variables` array.
- Use `forloop`/`foreach`/`whileloop` as appropriate; `forloop.last` is exclusive.
- Label groups with a `comment` node if it helps readability.

Return raw JSON only.
```

### 13.3 Modify an existing graph

```text
Here is an existing Nodegroid graph JSON:

{{GRAPH_JSON}}

Modify it as follows:
{{CHANGES}}

Rules:
- Keep the file valid version-2 graph JSON using only types/pins from the attached
  AGENT_INTEGRATION.md.
- Preserve existing node ids where possible; give new nodes unused ids.
- Update nextNodeId/nextVariableId/nextFunctionId if you add ids.
- Fix any connection indices affected by dynamic nodes (sequence/switch/
  plot_graph) before returning.
- Do not drop unrelated nodes, variables, functions, comments, or positions.

Return the complete modified JSON object only.
```

### 13.4 Fix / validate a broken graph

```text
The following Nodegroid graph JSON fails to import or behaves incorrectly:

Error / symptom: {{ERROR_OR_SYMPTOM}}

{{GRAPH_JSON}}

Diagnose it against AGENT_INTEGRATION.md (especially §5, §9.1, §9.2), then return a
corrected complete file. Common causes: unknown node type, missing mainGraph,
wrong pin index, exec wired to a data pin, dynamic count changed after wiring,
missing varId/funcId, duplicate or dangling connections.

Return raw corrected JSON only. Do not include an explanation unless I ask for one.
```

### 13.5 Convert pseudocode / algorithm to a graph

````text
Convert this algorithm into a Nodegroid graph using the attached
AGENT_INTEGRATION.md:

```text
{{PSEUDOCODE}}
```

Requirements:
- {{PARAMETERS_AND_TYPES}}
- {{EXPECTED_RESULT}}
- Use the closest existing nodes; if a helper is reused or the logic is complex,
  define a user function (section 7) and call it with `function_call`.
- Avoid unsupported constructs: no array_average node, no array/object variable
  types, no data-pin cycles.

Return one complete version-2 graph JSON object, raw, no fences.
````

### 13.6 Add a user-defined function

```text
Using the attached AGENT_INTEGRATION.md, add a user-defined function to this graph:

{{GRAPH_JSON}}

Function spec:
- Name: {{FUNCTION_NAME}} (valid JS identifier, unique)
- Inputs: {{INPUT_PINS}}        e.g. exec, x:number, y:number
- Outputs: {{OUTPUT_PINS}}      e.g. exec, value:number
- Behaviour: {{BEHAVIOUR}}

Requirements:
- Create the function record with inputPins/outputPins in the exact order above.
- Include `function_input` and `function_output` nodes with matching funcId and set
  inputNodeId/outputNodeId.
- Wire the body; exec functions start at function_input's exec output and end at
  function_output's exec input. Data pins into function_output are the return values.
- Optionally add a `function_call` node that demonstrates the function.
- Update nextFunctionId and nextNodeId.

Return the complete graph JSON only.
```

### 13.7 Add a live plot

```text
Using the attached AGENT_INTEGRATION.md, add live plotting to this graph:

{{GRAPH_JSON}}

Plot spec:
- Title: {{TITLE}}
- X axis: {{X_SOURCE}}        e.g. `time` output (seconds)
- Series: {{SERIES}}          e.g. "sin(t)" = sin of the time output
- Sample trigger: {{TRIGGER}} e.g. every loop iteration, or once per sequence step

Requirements:
- Create `plot_series` for each series (pure marker node) and set its fields
  (label/color/style).
- Create one `plot_graph` with fields.seriesCount >= number of series.
- Wire exec into plot_graph input 0, x into input 1, series1 into input 2, series2
  into input 3, and so on.
- Do not try to use a plot_series output as a number.

Return the complete graph JSON only.
```

### 13.8 Review-only (no rewrite)

```text
Review this Nodegroid graph JSON against the attached AGENT_INTEGRATION.md.

{{GRAPH_JSON}}

Do not modify the file. Report:
1. Schema/format errors (version, mainGraph, ids, counters).
2. Connection errors (missing nodes, out-of-range pins, exec/data mixing,
   incompatible types, duplicate wires).
3. Dynamic-pin issues (sequence/switch/plot_graph counts vs indices).
4. Variable/function reference errors (missing varId/funcId, boundary nodes,
   invalid identifiers).
5. Semantic issues (unreachable chains, infinite loops, exclusive `forloop.last`,
   plot wiring, unused nodes).
6. A prioritized fix list.

If the JSON is already valid, say so explicitly.
```

### 13.9 Explain a graph

```text
Explain what this Nodegroid graph does, using the attached
AGENT_INTEGRATION.md for node semantics:

{{GRAPH_JSON}}

Walk through the exec chain, describe each data branch and variable mutation, state
the output (logs/plots), and call out the loop bounds and any likely bugs. Do not
return JSON.
```

### 13.10 One-line prompt (when context is short)

```text
Generate a valid Nodegroid v2 graph JSON for: {{GOAL}}. Follow the attached
AGENT_INTEGRATION.md exactly — only real node types/pins, one entry, correct pin
indices and counters, raw JSON only.
```

### 13.11 Multi-turn workflow (recommended)

1. Send §13.1 plus the goal.
2. Ask the model to self-check against §9.1 and return the JSON.
3. Import it (File ▸ Open Graph…). If it fails, send the exact error and the file
   back using §13.4.
4. Once it runs, ask for a review (§13.8) before sharing the graph.

---

## 14. Keeping this document and the companion current

The node catalogue in section 10 and [`nodegroid-node-reference.json`](./nodegroid-node-reference.json)
are generated from the live node library, so they cannot drift from the editor when
regenerated.

- **In the app:** **Help ▸ Export Node Reference** (JSON or Markdown).
- **Headless:** `node tools/export-node-reference.mjs [--out DIR]` writes
  `nodegroid-node-reference.json` and `nodegroid-node-reference.md`.

Section 10 is the `Node types` portion of `buildNodeReferenceMarkdown()` (with its
recipes heading demoted one level). To refresh it, regenerate the reference and
replace the catalogue between `## 10. Node catalogue` and `## 11. Layout conventions`.

When you add a node (see `CLAUDE.md`), wire it in `nodes.js`, `runtime.js`, and
`codegen.js`, then regenerate the reference and update section 10 here.

---

## Appendix A — Minimal empty graph

Imports successfully and shows only an Entry node.

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 2,
  "nextVariableId": 1,
  "nextFunctionId": 1,
  "variables": [],
  "functions": [],
  "mainGraph": {
    "nodes": [ { "id": 1, "type": "entry", "x": 80, "y": 160 } ],
    "connections": []
  }
}
```

## Appendix B — Format scope

| Artifact | Shape | In scope here? |
| --- | --- | --- |
| Graph save file | `{ version, activeGraphId, next*Id, variables, functions, mainGraph }` | **Yes** |
| Custom presets | `{ version: 1, app: "nodegroid-custom-presets", presets: [{ id, name, description, createdAt, data }] }` | No — `data` is a graph file |
| Settings config | `{ version, settings: {...} }` (Settings ▸ Config tab) | No |
| Workspace | Panel registry + dock/float geometry | No |
| Node reference | `{ format: "nodegroid-node-reference", version, nodeTypes: [...] }` | Companion only |
