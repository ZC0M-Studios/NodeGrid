# Agent Contract

This repository is instrumented by a development workspace. Follow this contract
when you change code, docs or configuration.

## Read First

1. [WORKSPACE.md](WORKSPACE.md) — framework commands and anchor rules.
2. [CODEMAP.md](CODEMAP.md) — generated index of module ownership and open risks.
3. [CLAUDE.md](CLAUDE.md) — architecture, render loop, interpreter, codegen.
4. [README.md](README.md) — user-facing feature set and load order.

## Rules

- **Anchor non-trivial knowledge.** Add or update an `@anchor` when you introduce
  a module, an invariant, a cross-file contract, a hazard or deferred work.
  Use the canonical form and run `npm run map` afterward.
- **Never hand-edit generated files.** `CODEMAP.md`, `docs/README.md`,
  `docs/STATUS.md`, `docs/SYMBOL_INDEX.md`, `.workspace/symbols.json` and the
  workspace blocks inside `README.md` are produced by commands.
- **Keep IDs stable.** Do not renumber anchors or reuse retired IDs. The
  manifest in `.workspace/anchors.json` is the source of truth.
- **Log every functional change.** Add a `CHANGELOG.md` entry with
  `npm run ws -- changelog add <Added|Changed|Fixed|Removed|Security> "message"`.
- **Keep docs current.** Update prose and front-matter; refresh tracked docs with
  `npm run ws -- docs sync --touch <doc>`.
- **Respect the three-file rule.** A new node must be wired in `src/js/nodes.js`,
  `src/js/runtime.js` and `src/js/codegen.js` (plus `codegen-targets.js` for
  non-JS targets, and `mathnotation.js` for pure nodes).
- **No new dependencies.** The workspace and the app both use platform APIs only.
- **Never edit `.workspace/history/`** — snapshots are local audit data.

## Commands

```text
npm run ws -- status                 # where am I?
npm run ws -- find <term>            # find a symbol, anchor or heading
npm run ws -- impact <file|symbol>   # what might break?
npm run map                          # reindex anchors after edits
npm run docs                         # regenerate README blocks + hub
npm run index                        # regenerate symbol index
npm run ws -- snapshot               # record metrics
npm run check                        # required before declaring done
```

## Definition of Done

- [ ] Code changes are complete and behave identically in Play and generated code.
- [ ] `npm run map` has no pending edits and `CODEMAP.md` is current.
- [ ] `CHANGELOG.md` has an entry under `## [Unreleased]`.
- [ ] Affected docs are updated and no tracked doc is stale.
- [ ] `npm run check` passes (`--strict` in CI).
- [ ] `npm run verify` passes for runtime/codegen/trace/persistence changes.
- [ ] No generated file was edited by hand.

If a check cannot pass, explain which one and why in your final response rather
than bypassing it.
