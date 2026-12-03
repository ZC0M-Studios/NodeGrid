---
applyTo: "**"
---
# Workspace Framework

This repository has a dependency-free workspace framework. Consult
`WORKSPACE.md` for the full command reference and `AGENTS.md` for the operating
contract.

- `npm run ws -- status` — health summary.
- `npm run ws -- find <term>` — symbols, anchors and doc headings.
- `npm run ws -- impact <file|symbol>` — change-impact report.
- `npm run map` — reindex `@anchor` comments into `CODEMAP.md`.
- `npm run docs` — regenerate README blocks and `docs/README.md`.
- `npm run index` — regenerate `.workspace/symbols.json` and `docs/SYMBOL_INDEX.md`.
- `npm run ws -- snapshot` — metrics snapshot + `docs/STATUS.md`.
- `npm run check` — required CI gate before finishing.

Anchor syntax: `// @anchor(kind) #id <uuid> | Title | Note`. Use
`npm run map` to inject missing IDs/UUIDs; never renumber or reuse IDs.
Generated files must not be edited by hand.
