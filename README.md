# Nodegroid
<p align="center">
    <img src="./nodegrid-logo.png" alt="App Screenshot" width="15%"><br>
    <img src="./nodegrid-logo-title.png" alt="App Screenshot" width="30%">
</p>

[![License: ISC](https://img.shields.io/badge/license-ISC-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.0.0-green.svg)]()
[![GitHub stars](https://img.shields.io/github/stars/ZC0M-Studios/NodeGrid.svg?style=social)](https://github.com/ZC0M-Studios/NodeGrid/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/ZC0M-Studios/NodeGrid.svg?style=social)](https://github.com/ZC0M-Studios/NodeGrid/network/members)
[![GitHub issues](https://img.shields.io/github/issues/ZC0M-Studios/NodeGrid.svg)](https://github.com/ZC0M-Studios/NodeGrid/issues)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](http://makeapullrequest.com)

> A browser-based visual algorithm editor in the style of Unreal Engine Blueprints.

Wire together nodes — execution flow plus typed data pins — on an infinite pannable, zoomable canvas to build algorithms. Then either **Play** them (an animated interpreter with a dockable terminal and advanced plots) or **Generate Code** (export the graph as JavaScript, Python, C++, or pseudocode).

No build step. No server. No runtime dependencies. Open [`index.html`](index.html) in a browser and start wiring.

> **Note:** Despite the folder name, Nodegroid is *not* a game. Earlier drafts described a "canvas game" — that description is obsolete.

## Table of Contents

- [Features](#features)
- [Demo](#demo)
- [Quick start](#quick-start)
- [Project structure](#project-structure)
- [License](#license)

## Features

- **Blueprint-style graph** — White exec pins for control flow, typed data pins (`number`, `string`, `boolean`, `array`, `object`, `series`, `any`) with UE5-style containers (`single`, `array`, `set`, `map`). Pins are colored and shaped by type + container; supported implicit conversions render as gradient wires.
- **Universal type system** — Live compatibility checking while dragging, canonical color registry shared by pins, variables, inspector badges, and wires. Runtime and codegen apply identical coercions.
- **Two ways to run the same graph** — ▶ **Play** (animated interpreter with highlighting, dockable terminal, and plots) or **Generate Code** (JavaScript, Python, C++, and pseudocode).
- **Trace & Replay** — Recorded steps, timeline scrubbing, breakpoints, step over/into, watch nodes, and exportable trace tables (CSV/Markdown). Deterministic seeds for reproducible `Random` nodes.
- **Equation Studio** — Render selected nodes or the whole graph as MathML / LaTeX / plain text, or type a formula and insert it as a node subgraph, or **As function**: a pure function with one input per unknown name.
- **Complexity Lab** — Execution-count heatmap, loop instrumentation, and empirical Big-O estimation.
- **Test Bench** — Golden `{inputs, expected}` tests per user function with float tolerance and fuzz mode.
- **~110 built-in nodes** across Flow, Math, Logic, String, Convert, Data, Output, Input, Constants, Variables, Validation, and Functions.
- **Variables** — Typed globals *and* graph-scoped local variables. Type/container changes propagate instantly and sever incompatible wires.
- **User-defined functions** — Collapse a cluster of nodes into a function, or create an empty one with **New**; double-click a call to edit inside it. Add, remove, reorder, rename and retype inputs and outputs from the Functions panel (**Pins**) or the Inspector, and mark a function **Pure** to drop its exec pins. Right-click a call ▸ **Expand Node** to inline it again.
- **Flow control** — Branch, For/While/For Each loops (For Loop has **break** and **inclusive**), Sequence, Switch, Gate, Do Once, Do N, Flip Flop and MultiGate.
- **Wiring and keys** — `Alt+click` a pin to break its wires, `Ctrl+drag` to move them. Drag a variable by ⠿ onto the graph, a pin or a Get/Set. Hold `B` `S` `G` `M` `F` `N` `O` and click to place a flow node. `Ctrl+F` finds nodes, `F2` renames, `C` comments, arrows nudge, `F9` sets breakpoints, `PageUp`/`PageDown` move between graphs.
- **Real editor** — Box-select, copy/paste/duplicate with connection remapping, undo/redo, comment/group boxes, minimap, `F`-to-fit, promote-to-variable, reroute/joint nodes, wire healing, node locking, grid snap, alignment tools, and a full menu bar.
- **Growable pins** — Sequence, the Switch nodes, Plot Graph, Make Array and the multi-input math, logic and Concat nodes have a **+ Add pin** row; right-click a generated pin to remove it. Other wires stay connected.
- **VS Code-style workbench** — Activity bar, primary and secondary side bars, and a tabbed panel (Terminal and Plot by default). Drag tabs and views between them, resize the borders, move the panel to the bottom, left or right, and toggle parts with `Ctrl+B`, `Ctrl+Alt+B`, `Ctrl+J` and `` Ctrl+` ``. Custom presets, workspace layout/settings import/export, and autosave.
- **Charts** — 17 chart types with a preset dropdown, a ⚙ drawer for appearance and behaviour, one tab per named chart, custom presets exported/imported as local files, zoom/pan, reference lines and PNG/CSV export. Plot nodes automatically reveal the Plot panel.
- **AI / agent graph authoring** — Complete contract in [`AGENT_INTEGRATION.md`](AGENT_INTEGRATION.md) plus machine-readable node schema (`nodegroid-node-reference.json`).
- **Built-in themes** — Dark, Light, High Contrast and Midnight, driven by a
  central token table (`src/js/themes.js`) that emits CSS custom properties for
  surfaces, hover/active states, buttons, terminal output, plots, selection and
  scrollbars, plus a schema-driven Settings modal and per-category node accent
  colors. Variants inherit `dark` and override only the tokens that differ.
- **User theme files** — Settings → Appearance can import theme JSON files
  (`{ "theme": { "name": "…", "colors": { … }, "extends": "dark" } }`), export
  the current effective theme, and delete imported themes. `extends` names a
  built-in or imported theme, so a file only needs the tokens that differ;
  resolution runs extended theme → own colours → overrides, and a missing or
  dangling parent falls back gracefully to the last selected built-in theme.
- **Theme overrides** — Settings → Appearance includes a live colour editor for
  20 curated tokens (backgrounds, text, accent, borders, canvas, terminal and
  selection). Picking a colour writes only that token into the existing override
  map; clearing the value or pressing ↺ falls back to the theme, and **Reset all
  overrides** clears the whole map without changing the selected theme. The raw
  value field accepts `rgb()`/`rgba()` so transparency-capable tokens keep their
  alpha.

## Demo

<!-- Add screenshots, GIFs, or a short screen recording here -->

![Nodegroid editor screenshot](docs/demo.png)

*Optional: Live demo or video link*

## Quick start

Open [`index.html`](index.html) directly in a modern browser (Chrome, Firefox, Edge or Safari).
There is no build step, no server and no runtime dependency.

For the development checks:

- Node.js 20+ to run `npm run check` and `npm run verify`
- No global installs — the workspace tools use platform APIs only

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/ZC0M-Studios/NodeGrid.git
   cd NodeGrid
   ```

2. Open `index.html` in your browser, or run the checks with `npm run verify`.

## Project structure

- `index.html` — DOM shell; loads every script in dependency order.
- `src/js/` — the editor (see [`CLAUDE.md`](CLAUDE.md) and [`CODEMAP.md`](CODEMAP.md) for ownership).
- `src/css/` — `style-base.scss`/`.css` (dark base + theme tokens) and `style-light.css`.
- `tools/` — the dependency-free workspace tools, verifier and node-reference exporter.

## License

Released under the ISC license — see [`LICENSE`](LICENSE).

## Workspace map

Generated by the dependency-free workspace framework. Refresh with
`npm run docs`; verify in CI with `npm run docs:check`.

<!-- workspace:stats:begin -->

| Metric | Value |
| --- | ---: |
| Source files scanned | 60 |
| Code files | 47 |
| Code lines | 40,003 |
| Static node definitions | 93 |
| Top-level symbols | 1198 |
| Comment anchors | 33 (arch 29, test 2, ref 1, risk 1) |
| Markdown docs | 13 |

<!-- workspace:stats:end -->

### Repository layout

<!-- workspace:tree:begin -->

```text
Nodegroid/
├── .githooks/
│   └── pre-commit
├── .github/
│   ├── instructions/
│   │   └── workspace.instructions.md
│   ├── workflows/
│   │   └── workspace.yml
│   └── copilot-instructions.md
├── .vscode/
│   ├── extensions.json
│   ├── settings.json
│   └── tasks.json
├── .workspace/
│   ├── templates/
│   │   └── doc.md
│   ├── anchors.json
│   ├── config.json
│   ├── docs.json
│   └── symbols.json
├── content/
│   ├── color-palette_dark.csv
│   ├── color-palette_light.csv
│   ├── nodegrid-logo.psd
│   └── nodegrid-title.psd
├── docs/
│   └── grok/
│       ├── graphs/
│       │   ├── example_fibonacci.json
│       │   └── example_hello_counter.json
│       ├── NodeGrid_Analysis.md
│       ├── NodeGrid_Grok_Bot_System_Prompt.md
│       └── NodeGrid_Grok_Bot_Usage.md
├── src/
│   ├── css/
│   │   ├── style-base.css
│   │   ├── style-base.scss
│   │   └── style-light.css
│   └── js/
│       ├── chart-data.js
│       ├── chart-panel.js
│       ├── chart-render.js
│       ├── chart-spec.js
│       ├── chart-types.js
│       ├── codegen-targets.js
│       ├── codegen.js
│       ├── complexity.js
│       ├── equation-studio.js
│       ├── files.js
│       ├── formula-parser.js
│       ├── functions.js
│       ├── layout-model.js
│       ├── main.js
│       ├── mathnotation.js
│       ├── node-reference.js
│       ├── nodes.js
│       ├── panels.js
│       ├── persist.js
│       ├── presets.js
│       ├── runtime.js
│       ├── settings.js
│       ├── tests.js
│       ├── themes.js
│       ├── trace.js
│       ├── util.js
│       └── variables.js
├── themes/
│   ├── nodegroid-theme-dark.json
│   ├── nodegroid-theme-daybreak.json
│   ├── nodegroid-theme-ember.json
│   ├── nodegroid-theme-graphite.json
│   ├── nodegroid-theme-obsidian.json
│   ├── nodegroid-theme-paper.json
│   └── nodegroid-theme-slate.json
├── tools/
│   ├── lib/
│   │   ├── anchors.mjs
│   │   ├── changelog.mjs
│   │   ├── checks.mjs
│   │   ├── cli.mjs
│   │   ├── codemap.mjs
│   │   ├── config.mjs
│   │   ├── docs-lib.mjs
│   │   ├── fsutil.mjs
│   │   ├── metrics.mjs
│   │   ├── report.mjs
│   │   └── symbols.mjs
│   ├── check-equation.mjs
│   ├── export-node-reference.mjs
│   ├── verify.mjs
│   ├── workspace.mjs
│   └── workspace.selftest.mjs
├── .gitattributes
├── .gitignore
├── AGENT_INTEGRATION.md
├── AGENTS.md
├── CHANGELOG.md
├── CLAUDE.md
├── favicon.ico
├── GETTING_STARTED.md
├── index.html
├── LICENSE
├── nodegrid-logo-full.png
├── nodegrid-logo-title.png
├── nodegrid-logo.png
├── package.json
├── README_OLD.md
├── README.md
└── WORKSPACE.md
```

<!-- workspace:tree:end -->

### Script load order

Later scripts depend on globals from earlier ones — keep this order.

<!-- workspace:scripts:begin -->

1. `src/js/util.js`
2. `src/js/themes.js`
3. `src/js/settings.js`
4. `src/js/variables.js`
5. `src/js/nodes.js`
6. `src/js/functions.js`
7. `src/js/files.js`
8. `src/js/codegen-targets.js`
9. `src/js/codegen.js`
10. `src/js/mathnotation.js`
11. `src/js/formula-parser.js`
12. `src/js/equation-studio.js`
13. `src/js/trace.js`
14. `src/js/complexity.js`
15. `src/js/runtime.js`
16. `src/js/tests.js`
17. `src/js/persist.js`
18. `src/js/node-reference.js`
19. `src/js/presets.js`
20. `src/js/chart-spec.js`
21. `src/js/chart-data.js`
22. `src/js/chart-render.js`
23. `src/js/chart-types.js`
24. `src/js/chart-panel.js`
25. `src/js/layout-model.js`
26. `src/js/panels.js`
27. `src/js/main.js`

<!-- workspace:scripts:end -->

### Anchor index

<!-- workspace:anchors:begin -->

33 indexed anchors. The full catalog lives in [CODEMAP.md](CODEMAP.md).

| Kind | Count |
| --- | ---: |
| Architecture | 29 |
| Risk | 1 |
| Test | 2 |
| Reference | 1 |

**Open items**

- `#27` Recursive presets avoid two codegen gaps — `src/js/presets.js:587`

<!-- workspace:anchors:end -->

