# Nodegroid

**A browser-based visual algorithm editor** in the style of Unreal Engine
Blueprints. Wire together nodes — execution flow plus typed data pins — on an
infinite pannable, zoomable canvas to build algorithms, then either **Play**
them (an animated interpreter with a dockable terminal and advanced plots) or
**Generate Code** (export the graph as JavaScript).

No build step. No server. No dependencies. Open [`index.html`](index.html) in a
browser and start wiring.

> **Note:** Despite the folder name, Nodegroid is *not* a game. Earlier drafts
> described a "canvas game" — that description is obsolete.

---

## Highlights

- **Blueprint-style graph** — white **exec** pins for control flow, typed data
  pins (`number`, `string`, `boolean`, `array`, `object`, `series`, `any`) for
  values, each with a **container** (`single`, `array`, `set`, `map`). Every
  type has one canonical color registry; pins, variable nodes, inspector badges
  and wires all read from it. Supported implicit conversions connect
  automatically and render as a **source→target gradient** wire.
- **Universal type system** — pins are colored/shaped by data type + container
  (circle/square/diamond/hexagon), conversion compatibility is evaluated live
  while dragging (red dashed preview for invalid targets), and runtime/codegen
  apply the exact same coercion.
- **Two ways to run the same graph:**
  - ▶ **Play** — an animated interpreter highlights the active node and wire,
    streams output to a dockable terminal, and drives an advanced plotting panel.
  - **Generate Code** — emits equivalent, readable code you can copy out.
    Targets: **JavaScript, Python, C++, and pseudocode**.
- **Trace & Replay** — every run records its steps; scrub the timeline forward
  and backward, set breakpoints, step over/into, watch nodes, and export the
  auto-generated **trace table** (CSV / Markdown).
  *Deterministic seeds* (Settings → Execution) make `Random` nodes
  reproducible in Play; generated JavaScript still uses `Math.random()`, while
  the Python target uses `random.random()`.
- **Equation Studio** — render the selected nodes (or the whole graph) as real
  mathematical notation (MathML), copy it as **LaTeX** or plain text, and do the
  reverse: type a formula and **insert it as a node subgraph**.
- **Complexity Lab** — execution-count heatmap, loop instrumentation, and an
  empirical **Big-O** estimate fitted from headless runs.
- **Test Bench** — golden `{inputs, expected}` tests per user function, with
  pass/fail reporting, float tolerance, and fuzz mode.
- **Node bypass** — mute a node to skip it (exec) or pass its input through
  (data), with per-node error badges and hover messages.
- **~110 built-in nodes** across Flow, Math, Logic, String, Convert, Data
  (arrays + objects), Output, Input, Constants, Variables, Validation, and
  Functions.
- **Variables** — typed globals *and* graph-scoped **local variables**, with a
  UE5-style container type (`Single`, `Array`, `Set`, `Map`) managed from the
  inspector. Changing a variable's type/container immediately re-lays out every
  bound Get/Set node and severs wires that can no longer type-check.
- **Validation nodes** — `Is Valid` safely reports whether a value is
  `null`/`undefined`/`NaN` without runtime exceptions; `Validated Get` variable
  nodes also expose `value` + `is valid` pins.
- **User-defined functions** — select a cluster of nodes and *collapse* it into
  a reusable function; double-click a call to step inside and edit it.
- **A real editor** — box-select, copy/paste/duplicate with connection
  remapping, undo/redo (configurable depth), comment/group boxes that carry
  their enclosed nodes, a click-to-recenter minimap, `F`-to-fit, and
  pin-drag-to-empty to spawn a compatible node.
- **Blueprint-style editing assists** — **Promote to Variable** from any data
  pin, **Validated Get** variable nodes, reroute/joint nodes that can be
  dropped onto a wire (right-click a wire → *Add Reroute / Joint Here*), wire
  healing when a reroute is deleted, node locking, grid snap, smart alignment
  guides, and align/distribute/auto-arrange commands.
- **Full menu bar** — File, Edit, View, Graph, Run, and Help menus expose every
  editor command (open/save/export/import, clipboard, alignment, snapshotting,
  theme, panels, and more).
- **Dockable workspace** — move, float, dock, collapse, resize, reorder and
  restore editor panels across the sidebars and bottom tabbed panel. The bottom
  terminal also supports a safe command set (`help`, `run`, `vars`, `set`,
  `speed`, `plot`, `fit`, `echo`) without evaluating JavaScript.
- **Custom presets and workspace files** — save graph presets in the browser,
  import/export preset JSON, and save/load workspace layout, settings and plot
  configuration. Workspace layout and settings restore automatically.
- **Advanced plots** — per-series line/step/scatter/bar/area styles, markers,
  opacity, axes, linear/log scales, labels, dual Y axes, reference lines,
  legend placement, stacking, zoom/pan, and PNG/CSV export. `Plot Data` accepts
  arrays of values, coordinate pairs/objects, and numeric-keyed objects.
  Plot nodes reveal the Plot panel automatically, even when its bottom tab is
  behind another tab or the dock is collapsed.
- **Schema-driven Settings modal** — General, Appearance, Editor / Interaction,
  Execution, Plotting, and Config tabs. Every option lives in one `SETTINGS_DEFS`
  schema, applies immediately, persists to localStorage, and can be exported or
  imported as a JSON configuration file.
- **Unique per-category node colors** — Flow, Layout, Output, Input, Constants,
  Math, Logic, String, Convert, Data, Variables, Validation, and Functions each
  get a distinct accent (customizable in Settings → Appearance).
- **Save / Load** the entire editor state as versioned JSON, or start from a
  built-in **preset**.
- **AI / agent graph authoring** — [AGENT_INTEGRATION.md](AGENT_INTEGRATION.md)
  is the complete contract for getting an LLM to write importable graph JSON
  (file schema, execution semantics, full node catalogue, worked examples and
  copy/paste prompt templates). `Help ▸ Export Node Reference` writes the same
  node library data as JSON or Markdown, and
  [nodegroid-node-reference.json](nodegroid-node-reference.json) is the checked-in
  machine-readable copy.
- **Light/dark themes** via the 🌓 toggle or Settings → General.

---

## Quick start

```text
1. Open index.html in any modern browser (double-click it — no server needed).
2. File ▸ Load Preset… ▸ "Hello World" to see a working graph.
3. Press ▶ Play to watch it run, or Run ▸ Generate Code to see the JS.
4. Drag nodes from the left Node Library onto the canvas to build your own.
```

New here? Read **[GETTING_STARTED.md](GETTING_STARTED.md)** for a guided,
build-your-first-graph walkthrough.

---

## Tech stack

- **Language** — Vanilla JavaScript (ES6 classes); no modules, no framework.
- **Loading** — plain `<script>` tags in dependency order; one shared global scope.
- **Rendering** — HTML5 Canvas 2D (main graph canvas + a separate plot canvas).
- **Styling** — SCSS compiled **manually** to CSS (no watch/build step).
- **Dependencies** — none at runtime (`prettier` is the only dev dependency).
- **Dev check** — `node tools/verify.mjs` boots the app against a DOM stub and
  checks runtime/codegen/trace/persist (not loaded by the app).

Because there are no ES modules, every file shares one global scope and the
**script load order in `index.html` matters** — later files depend on globals
defined by earlier ones:

```
util → settings → variables → nodes → functions
     → codegen-targets → codegen → mathnotation
     → formula-parser → equation-studio
     → trace → complexity → runtime → tests
     → persist → node-reference → presets → panels → main
```

---

## Project structure

```text
index.html              # Entry point — DOM shell + loads all scripts in order
README.md               # This file
GETTING_STARTED.md      # Guided tutorial + editor reference
CLAUDE.md               # Deep architecture notes (for contributors / AI agents)
src/
  js/
    util.js             # Math/rand helpers (clamp, lerp, map, dist, …)
    settings.js         # SETTINGS_DEFS schema, persistence, Settings modal,
                        # config import/export, category color defaults
    variables.js        # Variable model + Variables inspector panel
    nodes.js            # PIN_* types, NODE_DEFS (node library), GNode/GConnection
    functions.js        # User-defined functions (collapse-to-function, FunctionRec)
    codegen-targets.js  # Python / C++ / pseudocode emitters
    codegen.js          # Graph → JavaScript source (emitNode / exprForOutput)
    mathnotation.js     # Expression AST → MathML / LaTeX / plain text
    formula-parser.js   # Text formula → expression AST → node subgraph
    equation-studio.js  # Equation panel + formula insertion UI
    trace.js            # Execution recorder, timeline, trace table, breakpoints
    complexity.js       # Profiling heatmap + empirical Big-O scan
    runtime.js          # Interpreter for Play mode (execNode / evalOutput) + console
    tests.js            # Test Bench: golden tests + fuzz for user functions
    persist.js          # Export/import editor state as versioned JSON
    node-reference.js   # Generated node schema (JSON/Markdown) for AI graph authoring
    presets.js          # Built-in and browser-stored custom graphs
    panels.js           # Docking, visibility and workspace persistence
    main.js             # Render loop, input, selection, panels, minimap, clipboard
  css/
    style-base.scss     # Source of truth for styles
    style-base.css      # Compiled output (+ .map) — edit alongside the .scss
    style-light.css     # Light theme, toggled by the 🌓 button
```

**Agent integration files**

- [AGENT_INTEGRATION.md](AGENT_INTEGRATION.md) — complete contract for LLM graph
  authoring: file schema, execution semantics, the full node catalogue, worked
  examples and copy/paste prompt templates.
- [nodegroid-node-reference.json](nodegroid-node-reference.json) — generated
  machine-readable node schema. Regenerate with
  `node tools/export-node-reference.mjs`.

---

## How it works

A **graph** is `{ id, name, nodes[], connections[] }`. There's one `mainGraph`
plus one graph per user-defined function; `main.js` keeps `nodes`/`connections`
rebound to the *current* graph via `setCurrentGraph()`, while codegen and runtime
receive the target `graph` as an explicit parameter.

Each node is a `GNode` whose `type` maps to an entry in **`NODE_DEFS`**
(`{ title, category, color, in[], out[], fields? }`). Some nodes build their
definition dynamically per-instance from `node.fields` (e.g. the plot, sequence,
and switch nodes), and a few (`reroute`, `comment`) are special-cased in
rendering and hit-testing.

The interpreter and the code generator are **two mirrors of the same
semantics** — `runtime.js` walks the exec chain and resolves data pins on
demand; `codegen.js` emits the equivalent JavaScript. They must stay
behaviorally equivalent, which is why every node is wired in exactly three
places (see below).

---

## Contributing — adding a node

A node type must be wired into **three files, consistently**:

1. **`nodes.js`** — add an entry to `NODE_DEFS` (pins, category, color, fields).
   Pure math/logic can reuse the `mathUnary` / `numBin` / `cmp` factories.
2. **`runtime.js`** — add a `case` in `execNode` (for exec/statement nodes) **or**
   `evalOutput` (for pure/data nodes).
3. **`codegen.js`** — add a `case` in `emitNode` (exec) **or** `exprForOutput`
   (pure), producing equivalent JavaScript.

**Verify** by loading the same graph, pressing ▶ Play, and comparing the console
output against the output of the generated code. They should match. New field
kinds render via `makeFieldRow` in `main.js` (`number` / `string` / `boolean` /
`color` / `select`). Pure nodes can also add a `case` in `mathnotation.js` so
they render as proper notation instead of a generic function call.

Persistence is generic: `persist.js` serializes each node as
`{ type, x, y, fields, inputDefaults, varId, funcId, pinType?, pinContainer? }`, so
anything you store in `node.fields` is saved automatically (e.g. a comment box's
size lives in `fields.w` / `fields.h`). Variables are saved with
`{ id, name, type, container, defaultValue, scope, graphId }`; older files that
omit `container`/`scope` import as single-scoped globals.

### Type system & containers

`nodes.js` owns the universal registry: `DATA_TYPE_REGISTRY` / `PIN_COLOR`,
`CONTAINER_TYPES`, `pinColorFor`, `pinShapeFor`, `pinConnectionInfo`,
`pinTypesCompatible` and `convertPinValue`. A pin is `{ type, container? }`, so
`number + array` is `number[]` and `any + map` is a dictionary. Runtime
(`evalInputByIdx`) and codegen (`exprForInputByIdx`) both apply
`pinConnectionInfo(...).kind` conversions, keeping Play and generated code
identical. Wires with differing source/target colors are drawn with a per-frame
canvas gradient, so no gradient IDs are cached or reused.

### Editing styles

There is **no watch/build step**. When you change styling you must edit **both**
`src/css/style-base.scss` (the source of truth) and `src/css/style-base.css`
(the compiled output), and `style-light.css` if the change affects the light
theme. Recompile the SCSS with any Sass compiler, e.g.:

```bash
sass src/css/style-base.scss src/css/style-base.css
```

See [CLAUDE.md](CLAUDE.md) for the full architecture reference.

---

## License

ISC.
