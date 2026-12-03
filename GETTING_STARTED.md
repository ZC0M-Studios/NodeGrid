# Getting Started with Nodegroid

This guide takes you from a blank canvas to your first working graph, then
serves as a reference for the editor's controls, node library, and workflows.

If you just want the 30-second version, see the **Quick start** in
[README.md](README.md).

---

## 1. Open the app

Nodegroid has **no build step and no server**. Just open
[`index.html`](index.html) in any modern browser (Chrome, Firefox, Edge, Safari)
— double-clicking the file works fine.

You'll see:

- **Top bar** — a full **File / Edit / View / Graph / Run / Help** menu bar,
  a theme toggle (🌓), a **speed** slider, and the **▶ Play** / **■ Stop**
  buttons. Click a menu name to open it; `Esc` or a click elsewhere closes it.
- **Node Library** (left) — a searchable list of every node, grouped by
  category. Drag from here onto the canvas.
- **Inspector** (right) — **Variables**, **Functions**, and details for the
  currently selected node.
- **Canvas** (center) — the infinite, pannable, zoomable graph surface.
- A **hint bar** at the bottom summarizing mouse and keyboard controls.

---

## 2. Learn by example (recommended first step)

The fastest way to understand the tool is to load a preset:

**`File ▸ Load Preset…`** and choose one of:

| Preset               | Teaches                                              |
| -------------------- | --------------------------------------------------- |
| **Hello World**      | The `entry` node, exec flow, and `print`.           |
| **Sum 1..N**         | A `for` loop accumulating into a variable.          |
| **FizzBuzz (1..15)** | Loops + branches + string logic.                    |
| **Quadratic Formula**| Math nodes wired into a real formula.               |
| **Distance Formula** | Chaining math nodes with multiple inputs.           |

With a preset loaded:

1. Press **▶ Play**. Watch the active node and wire light up as execution walks
   the graph. Output appears in the **Output** console panel.
2. Drag the **speed** slider (top bar) to slow the animation down or speed it up.
3. Open **`Run ▸ Generate Code`**. This exports the *same* graph as JavaScript.
   Compare it against what Play just printed — they produce identical results.
   That equivalence between **Play** and **Generate Code** is the core idea of
   the whole tool.

---

## 3. Build your first graph

Let's build a tiny "print the numbers 1 to 5" graph from scratch.

1. **Start clean** — `Edit ▸ Clear All Nodes…`.
2. **Add the entry point.** Every runnable graph starts at an `entry` node.
   Search "entry" in the Node Library and drag it onto the canvas. Execution
   begins here.
3. **Add a for-loop.** Search "for" and drag a `for` loop node out. Connect the
   **white exec pin** on the right of `entry` to the exec-in pin on the left of
   the loop — **drag from one pin to the other**. White pins are control flow.
4. **Set the range.** With the loop selected, use the Inspector (or the pins) to
   set the start/end (e.g. 1 and 5).
5. **Add a print.** Search "print" and drag a `print` node out. Wire the loop's
   **loop body** exec pin into `print`'s exec-in.
6. **Feed it the index.** Drag from the loop's **index** data output pin into
   `print`'s value input. Data pins are colored **and shaped** by type +
   container (circle = single, square = array, diamond = set, hexagon = map);
   Nodegroid only lets you connect compatible types, and automatically converts
   supported pairs (number/string/boolean, array↔set) on a gradient wire.
7. **Run it.** Press **▶ Play**. You should see `1 2 3 4 5` in the Output panel.

> **Tip:** Drag *from a pin onto empty canvas* and Nodegroid pops up a context
> menu of only the nodes that are compatible with that pin — a fast way to build
> chains without hunting through the library.

---

## 4. Variables

Variables hold typed values across the graph.

1. In the Inspector's **Variables** section, click **`+`** to add one. Give it a
   name, a **type** (`number` / `string` / `boolean` / `any`) and a
   **container** (`Single`, `Array`, `Set`, `Map`).
2. Drag a **Get Variable** node onto the canvas to read it, or a
   **Set Variable** node (an exec node) to write it.

Changing a variable's type or container updates every bound Get/Set node
immediately (title, pin shape/color, cardinality). Wires that no longer
type-check are removed with a toast warning, so the graph can never silently
carry a mismatched value.

The **Sum 1..N** preset is a good reference: it sets an accumulator variable to
0, then adds the loop index to it each iteration.

### Local variables

The inspector's **Local Variables** section creates variables scoped to the
current graph/function. They are stored separately from globals, can reuse a
global's name, only resolve while that graph executes, and are deleted with the
function that owns them. **Promote to Variable** inside a function creates a
local automatically.

### Promote to Variable

Right-click any data pin (or drag a data pin into empty space) and choose
**Promote to Variable**:

- From an **input** pin — a matching `Get <variable>` node is inserted and wired
  in.
- From an **output** pin — a `Set <variable>` node is fed by the pin (the exec
  line is re-routed through it when possible), and existing consumers are
  redirected to a new `Get` node.

The variable's type **and container** are taken from the pin, so promoting a
number pin creates a number variable, while promoting an array pin creates a
`number[]`-style array variable.

### Validated Get / Is Valid

Right-click a **Get Variable** node and choose **Convert to Validated Get**. It
gains a second output, **is valid** (boolean). The value output returns the
variable's default when the runtime value is `null`, `undefined`, or `NaN`;
otherwise it returns the live value. Converting back keeps the value wire.

The standalone **Is Valid** node (Validation category) performs the same
null/undefined/NaN test on any value and is safe to place in front of operations
that would otherwise throw.

---

## 5. User-defined functions

Any cluster of nodes can become a reusable function:

1. **Box-select** the nodes you want (drag on empty canvas), or Shift-click to
   add to the selection.
2. In the Inspector's **Functions** section, click **Collapse**. The selection
   is replaced by a single **function call** node, and a new function graph is
   created.
3. **Double-click** the call node to *enter* the function and edit its innards.
   Use the **breadcrumb** (below the top bar) to navigate back out.

Functions get their own inputs/outputs via `function_input` / `function_output`
nodes and can be reused as many times as you like.

---

## 6. Plotting

Some Output nodes drive a live graph:

- **`plot_graph`** and **`plot_series`** feed a **draggable, resizable plotting
  panel** that appears when you Play a graph that uses them.
- **Settings → Plotting** controls axes on/off, labels, grid scale, chart type
  (per-series, or a global line/scatter/bar/area override), background and grid
  colors, line width, and point size. Use `View ▸ Show Plot Panel` to reveal the panel on demand.

---

## 7. Save, load, and export

- **`File ▸ Save (browser)`** — snapshots the graph into this browser's
  localStorage.
- **`File ▸ Save As… (JSON)`** — downloads the entire editor state (all graphs,
  variables, functions, node positions, locks) as a versioned JSON file.
- **`File ▸ Open Graph…` / `File ▸ Import Graph JSON…`** — restores a saved file.
- **`File ▸ Export Graph JSON`** — same download as *Save As*.
- **`Run ▸ Generate Code`** — exports the current graph as JavaScript. Use the
  **Copy** button in the code panel to grab it.

The JSON format is human-readable and versioned; loading a file from an
incompatible version is rejected with a clear message rather than silently
breaking.

### Giving the schema to an AI

A preset file shows the *shape* of a graph but not the full node library, so an
AI cannot guess exact `type` strings or pin indices. Use
**`Help ▸ Export Node Reference (JSON)`** (or **Markdown**) to download a schema
generated from the live node definitions — every node type, its pin indices,
names, types, defaults, dynamic pin counts (`Sequence`, `Switch`, `Plot Graph`),
variable requirements, and the connection rules. Upload it with your prompt and
ask the model to return a single JSON object importable via
`File ▸ Open Graph…`.

The same files can be produced headlessly with
`node tools/export-node-reference.mjs [--out DIR]`.

### Settings & configuration files

`File ▸ Settings…` (or `Edit` on the Help menu) opens the tabbed Settings modal.
Changes apply immediately and are stored in this browser. The **Config** tab can
export the full settings object as a JSON file, import one, reset to defaults,
save/restore a browser session, or clear stored data.

---

## 8. Controls reference

### Mouse

| Action                          | Result                                    |
| ------------------------------- | ----------------------------------------- |
| **Drag on empty canvas**        | Box-select nodes                          |
| **Shift + drag**                | Add to the current selection              |
| **RMB / MMB / Space + drag**    | Pan the canvas                            |
| **Mouse wheel**                 | Zoom in / out                             |
| **Right-click canvas**          | Open the custom context menu (the native browser menu is suppressed) |
| **Drag from a pin**             | Create a connection                       |
| **Drag from a pin → empty**     | Open a menu of compatible nodes to spawn (includes **Promote to Variable** for data pins) |
| **Right-click a pin**           | Promote to Variable, disconnect, or lock  |
| **Right-click a wire**          | Add a reroute/joint at that point, or delete the wire |
| **Double-click a wire**         | Insert a reroute/joint                    |
| **Right-click a reroute**       | Delete it (the wire heals) or lock it     |
| **Double-click a function call**| Enter that function's graph               |
| **Drag a comment box**          | Move the comment and every fully enclosed node |
| **Double-click a comment box**  | Edit its text                             |
| **Click the minimap** (bottom-right) | Recenter the camera                  |

### Keyboard

| Shortcut                | Action                          |
| ----------------------- | ------------------------------- |
| `F`                     | Fit graph to view               |
| `Ctrl+0`                | Reset zoom / pan                |
| `Ctrl+A`                | Select all                      |
| `Ctrl+C` / `Ctrl+V`     | Copy / paste (remaps connections) |
| `Ctrl+D`                | Duplicate selection             |
| `Ctrl+Z`                | Undo                            |
| `Ctrl+Shift+Z` / `Ctrl+Y` | Redo                          |
| `Delete` / `Backspace`  | Delete selection (locked nodes are skipped) |
| `Alt+G`                 | Toggle snap-to-grid             |
| `Alt+L`                 | Lock / unlock selection         |
| `Alt+←/→/↑/↓`           | Align left / right / top / bottom |
| `Alt+H` / `Alt+V`       | Center horizontally / vertically |
| `Alt+Shift+H` / `Alt+Shift+V` | Distribute horizontally / vertically |
| `Ctrl+Shift+L`          | Auto arrange (layered left-to-right layout) |

Undo/redo depth is configurable in **Settings → General** (default 50). All of
these commands are also in the menu bar, and `Help ▸ Show Controls` reprints
them in-app.

---

### Organizing the graph

Select two or more nodes and use the **Graph** menu:

- **Align** left/right/top/bottom/centre, **distribute** horizontally or
  vertically.
- **Auto Arrange** assigns dependency layers (Kahn topological pass) and lays
  the nodes out left-to-right in columns.
- **Group Selection** wraps the selection in a comment box; **Ungroup** removes
  selected comment boxes without deleting their contents.
- **Toggle Snap to Grid** and **smart alignment guides** make manual dragging
  tidy. Both are configurable in **Settings → Editor / Interaction**.

### Menu bar, locking, and per-category colors

- The menu bar exposes **File** (new/open/save/export/import/settings/presets),
  **Edit** (undo/redo, clipboard, select all, lock), **View** (fit/zoom,
  minimap/grid/hints, panels), **Graph** (comments, collapse, alignment,
  auto-arrange, snap), **Run** (play/stop, generate code, clear output), and
  **Help**.
- **Lock** a node (`Edit ▸ Lock / Unlock Selection`, `Alt+L`, or its context
  menu) to prevent accidental moves and deletes. Locks are saved in graph JSON.
- Node title bars are tinted by **category** (12 unique accents). Recolor them
  in **Settings → Appearance → Category colors**.

---

## 9. The node library at a glance

Nodes are grouped into these categories (search the library by name or browse by
group):

- **Flow** — `entry`, `return`, `branch`, `for` / `while` loops, `sequence`,
  `for-each`, `gate`, `do-once`, `switch`, `reroute`.
- **Layout** — comment / group boxes (resizable; icon, font size, accent,
  background and border colors/styles are editable in the inspector; fully
  enclosed nodes move with the box; double-click to edit text).
- **Output** — `print`, `log warn` / `log error`, `clear output`, plotting.
- **Input** — `time`, `mouse position`.
- **Constants** — number / string / boolean literals, `pi`, `e`.
- **Math** — arithmetic, `random`, `clamp`, `lerp`, `map range`, and more.
- **Logic** — `and`, `or`, `not`, `xor`, comparisons, `select`.
- **String** — `concat`, `length`, case, `substring`, `split`, `replace`,
  `trim`, indexing, and more.
- **Convert** — `to number`, `to boolean`, `to string`.
- **Data** — array creation and manipulation (`push`, `get`, `slice`, `sort`,
  `sum`, `min`/`max`, …) plus object nodes (`create`, `get`/`set`, `keys`,
  `values`, `has`).
- **Variables** — get / set your typed variables, plus **Validated Get**
  (value + is-valid) created from a Get node's context menu or the add-node
  menu.
- **Functions** — call user-defined functions and define their inputs/outputs.

---

## 10. Analysis tools

Once a graph runs, Nodegroid can explain it from several angles.

- **Trace & Replay** — after ▶ Play the timeline appears at the bottom.
  Scrub it, step backward/forward, press the replay button, or right-click a
  node to add a **Breakpoint** or **Watch** it. Run ▸ Step Over / Step Into /
  Continue (`F10` / `F11` / `F5`). **Trace Table** exports every captured step
  as CSV or Markdown.
- **Equation Studio** (`Ctrl+Shift+E`) — shows the selected nodes (or whole
  graph) as real math notation. Switch to **LaTeX** or **Text** to copy, or
  type a formula such as `(x^2 + 3x) / (x - 1)` and press **Insert** to build
  the equivalent node subgraph.
- **Complexity Lab** — Run ▸ Complexity Scan runs the graph headlessly for
  growing input sizes and reports the fitted **Big-O**; View ▸ Toggle Profiling
  Heatmap tints nodes by execution count.
- **Test Bench** — select a function to add `{inputs, expected}` cases; Run ▸
  Run All Tests (`Ctrl+Shift+T`) reports pass/fail. Fuzz generates random
  inputs to find crashes.
- **Bypass** — right-click a node ▸ Bypass to skip it. Data nodes pass their
  first input through; exec nodes are skipped.
- **Generate Code** now offers JavaScript, Python, C++, and pseudocode in the
  Run menu's language selector.

---

## 11. Where to go next

- **Development workspace** — [WORKSPACE.md](WORKSPACE.md) documents the
  dependency-free tooling: anchor indexing (`CODEMAP.md`), generated docs,
  changelog entries, symbol search, metrics snapshots and the `npm run check`
  gate. Agents should also read [AGENTS.md](AGENTS.md).
- **Contributing / adding a node** — see the "Adding a node" section in
  [README.md](README.md); a node lives in **three** files
  (`nodes.js`, `runtime.js`, `codegen.js`), and pure nodes can add notation in
  `mathnotation.js`.
- **Full architecture** — [CLAUDE.md](CLAUDE.md) documents the graph model,
  render loop, interpreter, code generator, trace system, and persistence in
  depth.

Happy wiring.
