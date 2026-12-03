---
title: "NodeGrid Project Analysis"
status: legacy
last_reviewed: 2026-12-03
tracks: []
---

# NodeGrid (Nodegroid) — Project Analysis

**Repository:** https://github.com/ZC0M-Studios/NodeGrid  
**Name:** Nodegroid (folder/repo name NodeGrid)  
**Version:** 1.0.0  
**License:** ISC  

## Overview

Nodegroid is a **browser-based visual algorithm editor** in the style of Unreal Engine Blueprints. Users wire nodes (white **exec** pins for control flow + typed data pins) on an infinite pannable/zoomable Canvas to build algorithms. The same graph can be:

- **Played** — animated interpreter that highlights the active node/wire, streams to a dockable terminal, and drives advanced plots.
- **Code-generated** — emits equivalent, readable code (JavaScript, Python, C++, or pseudocode).

No build step, no server, no runtime dependencies. Open `index.html` directly.

> Note: Despite the folder name and earlier drafts, this is **not** a game.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Language | Vanilla JavaScript (ES6 classes) |
| Modules | None — plain `<script>` tags, single shared global scope |
| Rendering | HTML5 Canvas 2D (main graph + separate plot canvas) |
| Styling | SCSS compiled manually to CSS (`style-base.scss` → `style-base.css` + light theme) |
| Persistence | localStorage + versioned JSON files |
| Dependencies | None at runtime (`prettier` is the only devDependency) |
| Verification | `node tools/verify.mjs` (DOM stub, checks runtime/codegen/trace/persist) |

**Critical script load order** (later files depend on earlier globals):

```
util → settings → variables → nodes → functions
     → codegen-targets → codegen → mathnotation
     → formula-parser → equation-studio
     → trace → complexity → runtime → tests
     → persist → node-reference → presets → panels → main
```

## Project Structure

```
index.html                  # DOM shell + script loader
README.md / GETTING_STARTED.md / CLAUDE.md
AGENT_INTEGRATION.md        # Complete LLM graph-authoring contract
nodegroid-node-reference.json / .md   # Machine-readable node catalogue
src/
  js/
    util.js                 # clamp, lerp, map, dist, rand helpers
    settings.js             # SETTINGS_DEFS schema, modal, localStorage, themes
    variables.js            # Typed variables (Single/Array/Set/Map) + inspector
    nodes.js                # PIN_* types, DATA_TYPE_REGISTRY, NODE_DEFS (~111 nodes), GNode/GConnection
    functions.js            # Collapse-to-function, FunctionRec
    codegen.js              # Graph → JavaScript
    codegen-targets.js      # Python / C++ / pseudocode emitters
    mathnotation.js         # AST → MathML / LaTeX
    formula-parser.js       # Text formula → node subgraph
    equation-studio.js      # Equation panel UI
    trace.js                # Recorder, timeline, breakpoints, CSV/MD export
    complexity.js           # Execution heatmap + empirical Big-O
    runtime.js              # Play interpreter (execNode / evalOutput)
    tests.js                # Test Bench (golden + fuzz)
    persist.js              # Versioned JSON save/load
    node-reference.js       # Export node schema
    presets.js              # Built-in + custom presets
    panels.js               # Docking system
    main.js                 # Render loop, input, selection, minimap, clipboard (~5700 lines)
  css/
    style-base.scss / .css
    style-light.css
tools/
  verify.mjs
  export-node-reference.mjs
```

## Core Concepts

### Graph Model
```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": N,
  "nextVariableId": N,
  "nextFunctionId": N,
  "variables": [...],
  "functions": [...],
  "mainGraph": { "nodes": [...], "connections": [...] }
}
```

- One `mainGraph` + one graph per user-defined function.
- Nodes: `{ id, type, x, y, fields?, inputDefaults?, varId?, funcId?, locked? }`
- Connections: `{ fromNodeId, fromPin, toNodeId, toPin }` (zero-based pin indices)
- Exactly one `entry` node per main graph.

### Type System
- **Exec** (white) — control flow only.
- **Data types**: `number`, `string`, `boolean`, `array`, `object`, `series`, `any`.
- **Containers** (UE5-style): `single` (circle), `array` (square), `set` (diamond), `map` (hexagon).
- Implicit conversions (number↔string↔boolean, array↔set) render as gradient wires.
- Single source of truth: `DATA_TYPE_REGISTRY` / `pinColorFor` / `pinShapeFor` / `pinTypesCompatible` / `convertPinValue` in `nodes.js`.

### Node Categories (~111 nodes)
| Category | Count | Examples |
|----------|-------|----------|
| Flow | 14 | entry, branch, forloop, whileloop, sequence, switch, foreach, gate, do_once, reroute |
| Data | 22 | array_create/get/set/push/pop/length, object_create/get/set, map ops, etc. |
| Math | 11 | add/subtract/multiply/divide/modulo/power, sin/cos/tan, sqrt, abs, random, negate |
| String | 11 | concat, length, substring, contains, replace, split, toUpper, etc. |
| Logic | 6 | and/or/not, equal, greater, less |
| Output | 8 | print, log_warn/error, clear_output, plot_data/graph/series |
| Variables | 6 | get/set variable, validated get |
| Functions | 3 | function_input, function_output, function_call |
| Others | — | Constants, Input (time, mouse), Convert, Validation, Layout (comment) |

### Dual Execution Model (must stay equivalent)
1. **runtime.js** — walks the exec chain from `entry`, evaluates data pins on demand (`execNode` / `evalOutput`).
2. **codegen.js** — emits equivalent JavaScript (`emitNode` / `exprForOutput`).
3. Additional targets in `codegen-targets.js` (Python, C++, pseudocode).

Adding a node requires wiring it in **three places**: `NODE_DEFS` (nodes.js), runtime case, and codegen case.

### Major Features
- **Play mode** — animated interpreter, dockable terminal, advanced plots (line/step/scatter/bar/area, dual Y, zoom/pan, PNG/CSV export).
- **Trace & Replay** — full execution timeline, breakpoints, step over/into, watch, CSV/Markdown trace table.
- **Complexity Lab** — execution-count heatmap + empirical Big-O fit.
- **Test Bench** — golden tests + fuzz for user functions.
- **Equation Studio** — render subgraph as MathML/LaTeX; reverse: formula → node subgraph.
- **Variables** — typed globals + graph-scoped locals with containers; type changes re-layout bound nodes and sever invalid wires.
- **User-defined functions** — collapse selection into reusable function; double-click to step inside.
- **Editor** — box select, copy/paste/duplicate with connection remapping, undo/redo, comment boxes, minimap, grid snap, alignment guides, promote-to-variable, reroute-on-wire, pin-drag-to-empty.
- **Dockable workspace** — panels can be floated, docked, resized, reordered; layout persists.
- **AI Agent Integration** — `AGENT_INTEGRATION.md` is the complete contract for LLMs to emit importable graph JSON (schema, execution semantics, full node catalogue, worked examples, prompt templates). Companion `nodegroid-node-reference.json`.

## How to Run
1. Clone the repo.
2. Open `index.html` in any modern browser.
3. `File ▸ Load Preset… ▸ "Hello World"` → ▶ Play.
4. Or `Run ▸ Generate Code`.

## Strengths
- Zero-dependency, single-file deployable.
- Extremely rich feature set for a pure Canvas + vanilla JS project.
- Strong dual-model (interpreter ≡ codegen) discipline.
- First-class AI authoring support (the agent contract is excellent).
- Full editor experience (undo, docking, themes, plots, tracing, complexity, tests).

## Areas for Future Development
- Module system / bundler (current global-scope approach is fragile for large teams).
- Automated SCSS compilation / hot reload.
- Collaborative multi-user editing.
- More codegen targets (Rust, Go, etc.).
- Performance optimizations for very large graphs.
- Mobile / touch support.
- Export to other visual formats (e.g. Mermaid, DOT).

This analysis is based on the full source tree (cloned and inspected), README, CLAUDE.md, AGENT_INTEGRATION.md, and the generated node reference.
