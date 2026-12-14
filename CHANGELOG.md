# Changelog

## [Unreleased]

### Added
- Flow nodes: **Do N**, **Flip Flop**, **MultiGate** and a stateful **Gate** (open/close/toggle); **reset** on Do Once; **break** and **inclusive** on For Loop. The old Gate is now **Gate (bool)**. Play, JavaScript, Python, C++ and pseudocode agree. (src/js/nodes.js, src/js/runtime.js, src/js/codegen.js, src/js/codegen-targets.js)
- Wire and variable actions: `Alt+click` breaks a pin's wires, `Ctrl+drag` moves them, hovering a pin highlights them; variables drag from the panel onto the canvas, a pin or a Get/Set node. (src/js/main.js, src/js/variables.js, src/css/)
- Shortcuts: hold `B S G M F N O` and click to place a node, arrows nudge, `C` comment, `F2` rename, `Ctrl+click` toggle, `F9`/`Ctrl+Shift+F9` breakpoints, `PageUp`/`PageDown` graph navigation, `Ctrl+F` find. `F` (fit) now acts on key release. (src/js/main.js)
- Equation panel **As function** turns a formula into a pure function, and **Expand Node** inlines a function call. (src/js/equation-studio.js, src/js/formula-parser.js, src/js/functions.js, src/js/main.js, index.html, tools/verify.mjs)
- Function signature editor in the Functions panel (**Pins**) and Inspector: add, remove, reorder, rename and retype inputs and outputs, with a **Pure** checkbox. Calls, wires, defaults and Test Bench keys follow. A **New** button creates an empty function. (src/js/functions.js, src/js/main.js, index.html, tools/verify.mjs)
- Collapse now refuses a selection with more than one exec entry or exit, and gives an exec function exactly one of each. (src/js/functions.js)
- Fixed generated code for functions: pins named like keywords or variables, multi-output calls and repeated calls in Python/C++/pseudocode. (src/js/codegen.js, src/js/codegen-targets.js)
- Add, Multiply, Min, Max, AND, OR, XOR and Concat accept any number of inputs through **+ Add pin**. Create Array is now **Make Array** and takes its elements as inputs. Saved graphs load unchanged. (src/js/nodes.js, src/js/runtime.js, src/js/codegen.js, src/js/codegen-targets.js, src/js/mathnotation.js)
- Switch on Int has **Start index** and **Default pin** options and allows 32 cases. New **Switch on String** node with case names edited in the Inspector. (src/js/nodes.js, src/js/main.js, src/js/persist.js, tools/verify.mjs)
- Sequence, Switch on Int and Plot Graph grow from a **+ Add pin** row on the node, and a generated pin can be removed from its right-click menu. Other wires stay connected, and dragging from an exec input now offers Sequence and Switch. (src/js/nodes.js, src/js/main.js, src/js/node-reference.js, tools/verify.mjs)
- VS Code-style workbench: activity bar, primary and secondary side bars and a tabbed panel. Tabs, icons and view headers drag between them; drag the borders to resize; right-click to move or hide; the panel sits at the bottom, left or right and can be maximized. `Ctrl+B`, `Ctrl+Alt+B`, `Ctrl+J` and `` Ctrl+` `` toggle the parts and the terminal. (src/js/layout-model.js, src/js/panels.js, index.html, src/css/)
- Chart system for the Plot panel: 17 chart types (line, step, spline, area, scatter, bubble, bar, horizontal bar, combo, histogram, box, heatmap, candlestick, pie, donut, radar, polar), a preset dropdown with 24 built-ins, a ⚙ drawer for titles, frame, axes, grid, legend, series, behaviour and reference lines, and one tab per named chart. (src/js/chart-*.js, index.html)
- Custom chart presets: save, rename, delete, and export/import as `*.nodegroid-chart.json` files; graph saves embed the presets their charts use. (src/js/chart-spec.js, src/js/persist.js)
- **Chart tab** and **Chart preset** fields on Plot Graph and Plot Data; Plot Data also accepts categories, bubble and OHLC data. (src/js/nodes.js, src/js/runtime.js)
- Built-in presets: Binary Search (beginner), recursive Quicksort (advanced) and Dijkstra Shortest Path (expert), with verifier checks on their results. (src/js/presets.js, tools/verify.mjs)
- Built-in themes (Phase 7): High Contrast (black/white surfaces, brighter green accent) and Midnight (deep navy surfaces, teal accent) inherit `dark` through THEME_BUILTIN_EXTENDS and are listed automatically by getThemeOptions() via THEME_BUILTIN_NAMES; overrides, export naming and imported themes that extend a variant keep working. (src/js/themes.js, tools/verify.mjs, README.md)
- Theme inheritance (Phase 6): user themes and built-ins can declare an `extends` parent, resolved parent-first with cycle protection before `themeOverrides`; import validates the parent (dangling references are dropped) and export round-trips the field. Settings → Appearance shows the parent next to the token count. (src/js/themes.js, src/js/settings.js, tools/verify.mjs, README.md)
- Theme overrides (Phase 5): Settings → Appearance now has a live colour editor for 20 curated tokens (backgrounds, text, accent, borders, canvas, terminal, selection). Swatches and raw CSS value fields write through setThemeOverride()/clearThemeOverrides(), per-token reset falls back to the active theme, and Reset all overrides clears the map without a modal re-render on each pick. (src/js/themes.js, src/js/settings.js, src/css/style-base.scss, src/css/style-base.css, tools/verify.mjs, README.md)
- Theme overrides (Phase 4): the `themeOverrides` setting stores a sanitised token → colour map in the existing settings store and merges it over the active built-in or imported theme; Settings → Appearance shows the override count with a **Reset overrides** action, and `themes.js` exposes `setThemeOverride`/`clearThemeOverrides` write hooks for the upcoming per-token editor.
- User theme JSON import/export: themes.js stores imported themes in localStorage, merges recognised tokens over the last selected built-in, and exposes getThemeOptions/importThemeData/exportEffectiveThemeJSON; Settings → Appearance adds the theme selector plus a Theme files manager for import, export and delete.
- Theme token layer: src/js/themes.js defines THEMES.dark/light, applyTheme() writes CSS custom properties on :root, sets data-theme and emits nodegroid:theme-changed, and getThemeColor() exposes tokens to canvas code.
- Added `AGENTS.md`, `.github/copilot-instructions.md`, workspace VS Code tasks and Todo Tree anchor highlighting.
- Anchored every source module with an `@anchor` header (25 anchors) and generated the stable-ID manifest in `.workspace/anchors.json`.
- Added a dependency-free development workspace framework (`tools/workspace.mjs` + `tools/lib/`) with anchor indexing, generated `CODEMAP.md`, docs automation, symbol search, impact reports, metrics snapshots, watch mode, a git-hook installer and a CI workflow.
- Added a universal data-type + container registry in `src/js/nodes.js` (`DATA_TYPE_REGISTRY`/`PIN_COLOR`, `CONTAINER_TYPES`, `pinColorFor`, `pinShapeFor`, `pinConnectionInfo`, `convertPinValue`) shared by pins, variable nodes, inspector badges and wires.
- Added gradient conversion wires: connections that bridge different data types render with a source→target color gradient, and the in-progress drag previews the same gradient (or a red dashed guard for incompatible targets) without mutating the graph.
- Added UE5-style container types (`single`, `array`, `set`, `map`) to variables and dynamic pins, with instant propagation into every bound variable node and automatic severing of newly incompatible connections.
- Added real-time implicit conversions (number/string/boolean casts and array↔set) applied identically in `runtime.js` and `codegen.js`/`codegen-targets.js`.
- Added the `is_valid` (“Is Valid”) validation node (pure boolean, null/undefined/NaN safe) plus Python/C++/pseudocode emitters.
- Added graph-scoped **local variables** (`scope: "graph"`, `graphId`) with a Local Variables inspector section, scope-safe runtime frames, clipboard guards, function-deletion cleanup and persistence.
- Added verified coverage to `tools/verify.mjs` for type colors/shapes/gradients, conversion compatibility and runtime/codegen parity, container propagation, `Is Valid`, and local variable lifecycle.

### Changed
- Changing the pin count of Sequence or Switch on Int no longer deletes all outgoing wires.
- Terminal and Plot are open tabs in the bottom panel by default.
- Floating panels and the per-panel × buttons are gone. Hide a view from its right-click menu, or a whole part with its × or title-bar button.
- Panel layouts saved by earlier versions are ignored, so the default layout loads once. Other workspace settings are kept.
- Plot code moved from `main.js` into `src/js/chart-*.js`.
- Series left at the default colour now take distinct palette colours.
- Plot node fields override Settings and presets only when changed from their defaults.
- Bar widths are sized automatically, and bar and area charts start at zero.
- Workspaces no longer restore chart styling (it lives in Settings and the graph file).
- Theme resolution now flows extended theme → own colours → themeOverrides for resolveTheme(), getEffectiveTheme() and applyTheme(); getThemeBaseId() follows the chain so the light stylesheet and 🌓 toggle work for themes extending light. Existing themes without extends keep the last-built-in fallback.
- `applyTheme()`, `resolveTheme()` and `getEffectiveTheme()` now apply `themeOverrides` last, so CSS variables, `getThemeColor()` and theme export stay consistent; overrides are persisted sanitised and unknown or invalid tokens are ignored.
- The Theme selector moved to Settings → Appearance and now lists imported themes alongside Dark/Light; applyTheme() resolves user ids, the light stylesheet follows the resolved base theme, clear-storage clears imported themes, and the 🌓 button toggles the active base theme.
- Expanded the theme token layer with semantic hover/active, button, terminal, plot, selection and scrollbar colours; style-base.scss/.css and the plot canvas now follow the active theme while explicit plot/canvas settings still override. (src/js/themes.js, src/css/style-base.scss, src/css/style-base.css, src/js/main.js, tools/verify.mjs, README.md)
- style-base.scss/.css now drive the major UI surfaces through CSS custom properties (:root dark defaults plus var(--token) usages), applyThemeSetting() delegates to applyTheme(), and the canvas background/grid follow the active theme when the canvasBackground/gridColor settings are unset (new ↺ reset in Settings ▸ Appearance).
- Added npm workspace scripts (`ws`, `map`, `docs`, `index`, `check`, `watch`, `doctor`) and made `npm test` run the workspace gate.
- Variable nodes now display a data-type/container badge and accent strip derived from the central registry; pins use container-specific shapes and colors.
- The Variables panel exposes a container selector, scope chip and container-aware default editor; the node inspector can edit the referenced variable's type/container with instant graph-wide propagation.
- Node reference export (`nodegroid-node-reference.json`/`.md`) and `AGENT_INTEGRATION.md` now document containers, conversion rules, `is_valid`, and local-variable scope.
- Generated JavaScript/Python/C++ declare globals at module scope so user functions can read/write them.

- Added `AGENT_INTEGRATION.md`: the complete LLM graph-authoring contract (save-file schema, pin/connection model, execution semantics, variables/functions, generated node catalogue, pre-flight checklist, six importable examples and copy/paste prompt templates).
- Added `nodegroid-node-reference.json`, the generated machine-readable node schema companion for AI tooling (produced from `NODE_DEFS` via `tools/export-node-reference.mjs`).
- Added a synchronized numeric input for execution speed in `index.html` and `main.js`.
- Added dockable, floatable, collapsible panels and workspace import/export/autosave in `src/js/panels.js`.
- Added a safe command terminal, custom preset import/export, and advanced chart controls and `Plot Data` support across `src/js/main.js`, `src/js/presets.js`, `src/js/nodes.js`, and `src/js/runtime.js`.

### Fixed
- **Show / Hide Plot** works again: a Plot panel that had been floated could stay invisible.
- Trace replay keeps each series' own x values and style.
- Plot nodes now reliably bring the Plot panel on screen while playing: `rtShowGraphPanel` in `src/js/main.js` reveals the panel when its bottom tab is buried behind another tab or the dock is collapsed (and falls back to the floating popup if the panel system is unavailable). Terminal logging no longer steals the bottom tab from a visible panel for system messages, so `✔ Done.` can no longer hide the plot that just ran (`rtLog` in `src/js/runtime.js`, `panelNeedsOpen`/`panelNeedsReveal` in `src/js/panels.js`).
- Floating panels now use responsive drag and resize controls with persisted geometry in `src/js/panels.js`.
- Toggling the bottom dock (View > Toggle Bottom Panel, `Ctrl+J`, or the expand/collapse arrow) now always renders a panel instead of leaving an empty bar: the external-visibility `MutationObserver` no longer treats `bottom-inactive`/`panel-collapsed` class churn as a show/hide event and re-activates the previous tab, and the toggle re-docks and shows the active (or fallback) panel when none is visible (`showBottomPanel`, `toggleBottomPanel` in `src/js/panels.js`).
- Docked panel headers now use the styled `dock-panel-header` class instead of the unstyled `panel-dock-header` in `src/js/panels.js`.
- The Terminal's own close button now hides `outputpanel` (it used the non-existent `output` id) in `src/js/main.js`, and View > Show Terminal re-docks the panel to the bottom dock.