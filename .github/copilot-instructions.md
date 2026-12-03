# Copilot Instructions — Nodegroid

Nodegroid is a browser-based visual algorithm editor (vanilla JS, no build step).
A dependency-free workspace framework keeps code, docs and agent workflow aligned.

Before changing anything:

1. Read [AGENTS.md](../AGENTS.md) and [WORKSPACE.md](../WORKSPACE.md).
2. Check [CODEMAP.md](../CODEMAP.md) for module ownership and open risks.
3. Use `npm run ws -- find <term>` or `npm run ws -- impact <file|symbol>` to
   locate contracts before editing.

Non-negotiables:

- A new node is wired in `src/js/nodes.js`, `src/js/runtime.js` and
  `src/js/codegen.js` (plus `src/js/codegen-targets.js` for Python/C++/pseudo,
  and `src/js/mathnotation.js` for pure nodes).
- Add or update an `@anchor` for non-trivial knowledge, then run `npm run map`.
- Add a `CHANGELOG.md` entry for every functional change.
- Never hand-edit generated files (`CODEMAP.md`, `docs/README.md`,
  `docs/STATUS.md`, `docs/SYMBOL_INDEX.md`, `.workspace/symbols.json`, or the
  `workspace:*` blocks in `README.md`).
- Do not add third-party dependencies.

Definition of done: `npm run check` passes; run `npm run verify` for interpreter,
codegen, trace or persistence changes.
