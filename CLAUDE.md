# Nodegroid — Visual Algorithm Editor

## Project Overview

A browser-based **visual scripting / node-graph editor** in the style of Unreal
Engine Blueprints. Users wire together nodes (exec + typed data pins) on an
infinite pannable/zoomable canvas to build algorithms, then either **Play** them
(animated interpreter with live console + plotting) or **Generate Code**
(exports the graph as JavaScript). Supports variables, user-defined functions
(collapse a selection into a reusable function), presets, and save/load to JSON.

> Note: this is **not** a game. Earlier docs described a "canvas game"; that is
> obsolete.

## Tech Stack

- **Language:** Vanilla JavaScript (ES6 classes, no modules, no framework)
- **Loading:** Plain `<script>` tags in dependency order — all files share one
  global scope (no imports/exports). Open `index.html` directly; no server/build.
- **Styling:** SCSS compiled manually — source `src/css/style-base.scss` →
  output `src/css/style-base.css` (+ `.map`). A light theme lives in
  `style-light.css` (toggled via the 🌓 button). Edit **both** the `.scss` and
  the `.css` when changing styles, since there is no watch/build step.
- **Rendering:** HTML5 Canvas 2D (main graph canvas + a separate plot canvas)
- **Dependencies:** None

## Project Structure

```text
index.html            # Entry point — DOM shell + loads all scripts in order
src/
  js/
    util.js           # Math/rand helpers (clamp, lerp, map, dist, …)
    themes.js         # THEMES token table, applyTheme()/getThemeColor() CSS vars
    settings.js       # SETTINGS_DEFS schema, localStorage persistence, settings
                      # modal builder, config import/export, category colors
    variables.js      # Variable model + Variables inspector panel
    nodes.js          # PIN_* types, NODE_DEFS (the node library), GNode/GConnection
    functions.js      # User-defined functions (collapse-to-function, FunctionRec)
    files.js          # Files-category helpers (CSV/JSON/paths, shared with codegen),
                      # picked-file store, legacy node migration
    codegen-targets.js # Python / C++ / pseudocode emitters (CODEGEN_TARGETS)
    codegen.js        # Graph → JavaScript source (emitNode / exprForOutput)
    mathnotation.js   # Expression AST → MathML / LaTeX / plain text
    formula-parser.js # Text formula → AST → node subgraph
    equation-studio.js # Equation panel + formula insertion
    trace.js          # Trace recorder, timeline, trace table, breakpoints
    complexity.js     # Profiling heatmap + empirical Big-O scan
    runtime.js        # Interpreter for Play mode (execNode / evalOutput) + console
    tests.js          # Test Bench: golden tests + fuzz for functions
    persist.js        # Export/import whole editor state as JSON (versioned)
    node-reference.js # Node-library schema export (JSON/Markdown) for AI authoring
    presets.js        # Built-in and browser-stored custom graph presets
    chart-spec.js     # Chart option schema, precedence, presets and preset files
    chart-data.js     # Pure point normalisation and chart transforms
    chart-render.js   # Drawing core and X/Y chart types
    chart-types.js    # Histogram, box, heatmap, candlestick, pie, radar, polar
    chart-panel.js    # Plot panel: chart tabs, data, drawer, interactions, export
    layout-model.js   # Workbench parts, view containers and views (pure state and moves)
    panels.js         # VS Code-style workbench rendering, drag and drop, workspace persistence
    main.js           # Canvas render loop, input, selection, panels, minimap, clipboard
  css/
    style-base.scss / style-base.css / .map
    style-light.css
tools/
  verify.mjs          # Dev-only headless boot + behaviour checks
```

Script load order (in `index.html`) matters — later files depend on globals
from earlier ones: `util → themes → settings → variables → nodes → functions →
codegen-targets → codegen → mathnotation → formula-parser → equation-studio →
trace → complexity → runtime → tests → persist → node-reference → presets →
chart-spec → chart-data → chart-render → chart-types → chart-panel → layout-model →
panels → main`.

## Key Architecture

- **Graphs:** A graph is `{ id, name, nodes[], connections[] }`. `mainGraph`
  plus one graph per user function. `main.js` keeps `nodes`/`connections`
  rebound to the *current* graph via `setCurrentGraph()`; codegen/runtime instead
  receive `graph` as a parameter. Navigation between function graphs uses
  `graphStack` + the breadcrumb.
- **Nodes:** `GNode` instances (`nodes.js`). Each `type` maps to an entry in
  `NODE_DEFS` describing `{ title, category, color, in[], out[], fields? }`.
  Pins are either `PIN_EXEC` (white control-flow) or typed data pins
  (`number/string/boolean/array/object/series/any`) with an optional
  `container` (`single/array/set/map`). `nodes.js` owns the universal registry
  (`DATA_TYPE_REGISTRY`/`PIN_COLOR`, `CONTAINER_TYPES`, `pinColorFor`,
  `pinShapeFor`, `pinConnectionInfo`, `convertPinValue`); `pinTypesCompatible()`
  accepts same-type, `any`, scalar casts and array↔set. Some nodes have
  **dynamic defs** built per-instance from `node.fields`/`varId` (see
  `buildVariadicDef`, `buildVariableDef`). A def with a `variadic` descriptor
  (Sequence, Switch, Plot Graph, Make Array, multi-input operators) gets N
  generated pins; change pin layouts only
  through `setNodePins()` so wires and input defaults follow. Some are special-cased in rendering/hit-testing
  (`reroute`, `comment`). Node title colors come from `categoryColor(node)`,
  which reads the configurable `categoryColors` setting. Nodes may carry
  `locked` (persisted), which blocks dragging/deleting.
- **Settings:** `settings.js` owns `SETTINGS_DEFS` — one schema array describing
  every option grouped by tab (General, Appearance, Editor / Interaction,
  Execution, Plotting, Config). The modal, localStorage persistence, apply
  hooks and config import/export all derive from that schema. Renderers read
  options through `getSetting(key)` so changes apply without reloads; changes
  dispatch `nodegroid:settings-changed` on `window` for consumers such as the
  plot panel.
- **Theming:** `themes.js` holds `THEMES` (flat `token → colour` maps for `dark`
  and `light`) as the single source of truth. `applyTheme(id)` writes every token
  as a `--<token>` custom property on `document.documentElement`, sets
  `data-theme`, and dispatches `nodegroid:theme-changed`. `applyThemeSetting()`
  in `settings.js` is the only caller, so startup and the 🌓 button share one
  path. CSS uses `var(--token)`; JS reads colours via `getThemeColor(token)`.
  The `:root` block in `src/css/style-base.scss` and `src/css/style-base.css` mirrors `THEMES.dark` solely to
  prevent an unthemed first paint — keep it in sync. New tokens must be added to
  both themes (and that block). A `themeOverrides` setting (flat token → colour
  map) is sanitised in `themes.js` and merged **after** the base or user theme in
  `resolveTheme()`, `getEffectiveTheme()` and `applyTheme()`, so CSS variables,
  canvas colours and theme export agree. `setThemeOverride()`/`clearThemeOverrides()`
  are the write hooks used by the Appearance UI. Canvas colours follow the theme
  when the `canvasBackground`/`gridColor` settings are unset; explicit values
  override.
- **Panels/workspace:** laid out like VS Code. `layout-model.js` (no DOM) holds
  three parts (`primary` and `secondary` side bars, `panel`), the view containers
  in each and their views; register new views in `VIEW_DEFS` and add a
  `<section class="wb-view">` with a header, `.wb-view-actions` and
  `.wb-view-body` inside `#wb-park`. `panels.js` renders it and moves those
  elements between parts, so look view controls up by id or on `document`, not
  inside the view root. A `hidden` class on a view root means closed. Features
  open views with `panelShow(id)`; canvas code gets the uncovered area from
  `editorRect()`. Workspace JSON/autosave stores this layout; graph data and
  custom presets remain separate from workspace files.
- **Render loop:** `render()` on `requestAnimationFrame` — background grid →
  comment boxes (behind) → connections → nodes → overlays (zoom badge, minimap).
- **Play (interpreter):** `runtime.js` walks the exec chain from the `entry`
  node. `execNode()` handles exec/statement nodes; `evalOutput()` resolves data
  pins on demand. Animates the active node/wire and captures console output;
  `plot_graph`/`plot_series`/`plot_data` feed the dockable plotting panel.
  `rtExecute({graph, animate, silent, captureTrace, vars})` is the shared
  headless/animated executor used by Play, the Test Bench and the Complexity
  scanner. `rtInvokeFunction(fn, args, env)` is the single function-call path.
- **Trace:** `trace.js` hooks (`traceEnterNode`, `traceCaptureInput`,
  `traceCaptureOutput`, `traceLog`, `tracePlotPoint`, `traceMaybePause`) are
  called by `runtime.js`. A `TraceRun` is a flat step list plus `counts`,
  `loops`, `plotPoints` and `seed`. The timeline scrubs it **without**
  re-executing; values come from the recorded steps. Breakpoints and
  step-over/into live here.
- **Charts:** every chart option is a flat key in `CHART_SCHEMA`
  (`chart-spec.js`); the drawer, sanitiser and defaults derive from it, so add
  options there. Precedence, lowest first: defaults → Settings ▸ Plotting →
  preset → plot-node fields changed from their defaults → drawer edits
  (`resolveChartSpec`). `chart-panel.js` holds one chart per tab name; chart
  types register in `CHART_RENDERERS`. Preset files are untrusted input and go
  through `sanitizeChartSpec`. Graph JSON stores `charts`/`chartPresets`.
- **Generate Code:** `codegen.js` mirrors the interpreter — `emitNode()` for
  exec statements, `exprForOutput()` for data expressions — emitting JS. Other
  languages live in `codegen-targets.js` (`CODEGEN_TARGETS[lang].generate()`),
  dispatched by `generateCode(language)`. Runtime and codegen must stay
  behaviorally equivalent.
- **Notation:** `mathnotation.js` builds an expression AST and serializes it to
  MathML, LaTeX or plain text. `formula-parser.js` is the inverse (text →
  AST → `GNode`s). `equation-studio.js` owns the panel.
- **Persistence:** `persist.js` serializes nodes generically as
  `{ type, x, y, fields, inputDefaults, varId, funcId, pinType?, pinContainer?, locked? }`.
  Anything you store in `node.fields` is saved for free (e.g. comment size lives
  in `fields.w/h`). Variables serialize as
  `{ id, name, type, container, defaultValue, scope, graphId }` (sets are written
  as arrays). Settings are stored separately in localStorage and exported by
  `settings.js` — graph JSON and config JSON are independent formats.
- **Files:** `files.js` owns the Files nodes. Its `ng*` helpers are used by the
  interpreter and copied into generated JS via `toString()`, so they must stay
  self-contained. Picked files live in `FILE_STORE` (memory only, never saved).
  Python/C++/pseudocode targets do not cover these nodes yet.
- **Variables:** `get_variable` / `set_variable` defs are built dynamically from
  the referenced variable's type + container via `buildVariableDef()`. A third
  kind, `get_variable_validated`, outputs `value` + `is valid`; the standalone
  `is_valid` node returns the same boolean for any value. Variables have a
  `scope` — `global` (in `env.vars`) or `graph`/local (in the executing frame's
  `env.locals`, guarded by `graphId`). `setVariableType`/`setVariableContainer`
  call `syncVariableNodesForVariable()` to re-layout bound nodes and sever wires
  that no longer type-check.
- **Editor commands:** `runMenuCommand()` in `main.js` is the single dispatcher
  behind the File/Edit/View/Graph/Run/Help menu bar. Alignment/distribution and
  `autoArrangeSelection()` operate on the current selection; `snapPointForNode()`
  handles grid snap + alignment guides during drags.

## Adding a New Node — the golden rule

A node type must be wired in **three places**, consistently:

1. **`nodes.js`** — add an entry to `NODE_DEFS` (pins, category, color, fields).
   Pure math/logic can reuse the `mathUnary` / `numBin` / `cmp` factories.
2. **`runtime.js`** — add a `case` in `execNode` (exec/statement nodes) **or**
   `evalOutput` (pure/data nodes).
3. **`codegen.js`** — add a `case` in `emitNode` (exec) **or** `exprForOutput`
   (pure), producing equivalent JS.

Verify by comparing Play output against the generated code for the same graph —
they should match. New field kinds render via `makeFieldRow` in `main.js`
(`number/string/boolean/color/select`).

A new **pure** node also benefits from a `case` in `mathnotation.js` (otherwise
it falls back to `name(args)` notation). Exec and data nodes are traced
automatically by `runtime.js`; no extra wiring is needed for the timeline.

For the non-JavaScript targets, add the node to `codegen-targets.js` as well
(or it emits a `WARNING` comment in the generated Python/C++/pseudocode).

## Node Categories

Flow (entry, return, branch, loops, sequence, for-each, gate, gate (bool),
do-once, do-n, flip-flop, multi-gate, switch, reroute), Layout (comment/group boxes), Output (print, log warn/error, clear,
plot), Input (time, mouse position), Constants, Math, Logic, String, Convert,
Data (arrays + objects), Variables (get/set/validated get, container types,
locals), Validation (`is_valid`), Functions. Each category has a unique,
configurable title color (Settings → Appearance).

## Editor Features

- Pan (RMB/MMB/Space+drag), wheel-zoom, `F` fit (on key release), `Ctrl+0` reset view
- Box-select, Shift add-to-select, `Ctrl+A` select all
- **Copy/Paste/Duplicate** (`Ctrl+C/V/D`) with connection remapping
- **Comment/group boxes** — resizable and customizable (icon, font size,
  accent/background/border colors and styles); nodes fully enclosed by a
  comment move with it; double-click to edit text
- **Minimap** (bottom-right) — click to recenter the camera
- Undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`), configurable depth (default 50)
- Collapse a selection into a reusable function (at most one exec entry and
  exit); double-click a call to enter it
- **Signature editor** (Functions panel ▸ Pins, or Inspector): add/remove/
  reorder/rename/retype pins, **Pure** toggle, **New** function. All changes go
  through `setFunctionSignature()` in `functions.js`
- Drag from a pin onto empty canvas → context menu of compatible nodes, with
  **Promote to Variable** for data pins
- **Promote to Variable** from any data pin (right-click or drag-to-empty):
  input pins get a Get; output pins get a Set (exec re-routed) + redirected Get
- **Validated Get** variable nodes (value + `is valid`, falls back to default)
- **Is Valid** node for null/undefined/NaN-safe checks
- **Container types** (`single/array/set/map`) on variables, with instant
  propagation to bound nodes and automatic severing of incompatible wires
- **Local variables** scoped to a function/graph context, with scope-safe
  evaluation and clipboard guards
- **Gradient conversion wires** for implicit casts, live compatibility preview
  while dragging, and container-shaped pins (circle/square/diamond/hexagon)
- **Reroute/joint** editing: double-click a wire or use its context menu to
  insert one, drop wires onto it, drag its centre for a new wire or its rim to
  move it, delete it to heal the connections
- **Wire cardinality** (as in UE5): exec inputs accept many wires, exec outputs
  one; data inputs one, data outputs many. Play follows exec loop-backs
  (bounded by `maxIterations`); Generate Code only warns on them
- **Pin wires**: `Alt+click` breaks, `Ctrl+drag` moves (all or nothing);
  variables drag from the panel onto canvas, pin or Get/Set node
- **Keys** (`handleEditorKey`): held `B S G M F N O` + click places a node,
  arrows nudge, `C` comment, `F2` rename, `F9` breakpoint, `PageUp`/`PageDown`,
  `Ctrl+F` find
- **Expand Node** (`expandFunctionCall`) inlines a call; it refuses bodies with
  locals, `return_`, per-call flow state or exec paths that miss the output
- **Node locking** (`Alt+L`, context menu, Edit menu) blocks move/delete
- **Smart drag**: grid snap + edge/centre alignment guides (configurable)
- **Align / distribute / auto-arrange** commands and shortcuts
- **Full menu bar** (File/Edit/View/Graph/Run/Help) dispatching `runMenuCommand`
- **Schema-driven Settings modal** with General/Appearance/Editor/Execution/
  Plotting/Config tabs and config JSON import/export
- **Unique category colors** for all 14 node categories (configurable)
- Save/Load JSON, browser session snapshots, load presets, generate JS, live
  plotting panel
- VS Code-style side bars and tabbed panel with drag and drop, workspace
  import/export/autosave, custom graph presets, and a safe command terminal
  (`` Ctrl+` ``)
- Advanced plots with series styling, dual axes, log scales, annotations,
  stacking, and PNG/CSV export
- **AI node reference export** (`Help ▸ Export Node Reference`, JSON or
  Markdown) — generated from `NODE_DEFS`/`getNodeDef()` so the type strings,
  pin indices, dynamic counts and field schemas always match the build. The
  headless equivalent is `node tools/export-node-reference.mjs`.
- **Trace & Replay** — timeline scrubber (forward/back), breakpoints, step
  over/into/continue (`F10`/`F11`/`F5`), watched nodes, trace-table export
- **Equation panel** (`Ctrl+Shift+E`) — MathML/LaTeX/text, formula → nodes or a
  pure function
- **Complexity Lab** — heatmap + empirical Big-O scan
- **Test Bench** — per-function golden tests, fuzz mode (`Ctrl+Shift+T`)
- **Node bypass** — muted nodes are skipped/pass through; per-node error
  badges with hover messages

## Workspace Framework

Development is supported by a dependency-free workspace layer (`tools/workspace.mjs`
and `tools/lib/`). It is not loaded by `index.html`.

- **[WORKSPACE.md](WORKSPACE.md)** — command reference, anchor contract, generated
  files, watch mode, hooks and troubleshooting.
- **[AGENTS.md](AGENTS.md)** — operating contract and definition of done.
- **[CODEMAP.md](CODEMAP.md)** — generated catalog of every `@anchor` comment
  (stable short ID, UUID, location, title, note).
- `.workspace/anchors.json` — committed manifest that keeps IDs stable and keeps
  tombstones for removed anchors.
- `.workspace/symbols.json` + `docs/SYMBOL_INDEX.md` — top-level symbol index.
- `docs/STATUS.md` — generated metrics and trend snapshot.

Common commands:

```text
npm run map                 # reindex anchors into CODEMAP.md
npm run docs                # regenerate README blocks + docs hub
npm run index               # regenerate the symbol index
npm run ws -- find <term>   # find symbols, anchors, headings
npm run ws -- impact <x>    # change-impact report
npm run check               # CI gate (run before finishing)
npm run verify              # runtime/codegen parity verifier
```

Generated files must never be hand-edited. `npm run check --strict` is the CI
contract and includes the framework self-tests in `tools/workspace.selftest.mjs`.

## Development Notes

- No git repository, no test suite, no build tooling. `package.json` exists only
  for the `prettier` dev dependency.
- Canvas resizes with the window (`resizeCanvas`, DPR-aware).
- Heavy use of module-scope globals (`w`, `h`, `view`, `nodes`, `connections`,
  `RUNTIME`, `NODE_DEFS`, `SETTINGS`, …) shared across files.
- Quick verification without a browser: load `util/settings/variables/nodes/
  functions/codegen/runtime.js` into a Node `vm` context with DOM stubs, build a
  graph with `GNode`/`GConnection`, then compare `evalOutput()` results against
  the expression strings returned by `exprForOutput()` (or run
  `generateCode()`). The full app can also be bootstrapped against a DOM stub to
  catch missing element IDs and init-time errors.
- Keyboard handling lives in `main.js`; the settings modal intercepts `Escape`
  in the capture phase so canvas shortcuts do not fire while it is open.
