# Nodegroid Workspace Framework

A dependency-free development layer that keeps the codebase, its documentation and
its agent workflow in sync. Everything runs on Node built-ins; nothing here is
loaded by the browser or shipped with the editor.

```text
npm run ws -- <command>       # canonical CLI
npm run check                 # CI gate (map + docs + changelog + symbols + doctor)
```

> The project still has no build step. This framework is development tooling only.

## Commands

| Command | What it does |
| --- | --- |
| `npm run ws -- init` | Scaffold/repair `.workspace/`, templates and ignore rules |
| `npm run ws -- status` | One-screen health summary (`--json` for machines) |
| `npm run map` | Scan `@anchor` comments, assign IDs/UUIDs, write `CODEMAP.md` |
| `npm run map:check` | Verify anchors, manifest and catalog without writing |
| `npm run ws -- anchor add <file> --title "…" --note "…"` | Insert an anchor at a line |
| `npm run ws -- anchor list` | List anchors (`--kind`, `--file`) |
| `npm run ws -- anchor get 12` | Show one anchor by short ID or UUID |
| `npm run ws -- anchor find <text>` | Search titles and notes |
| `npm run ws -- anchor remove 12` | Delete an anchor; its ID is retired |
| `npm run docs` | Regenerate README blocks + the docs hub |
| `npm run docs:check` | Audit links, paths, headings, blocks and stale docs |
| `npm run ws -- docs new docs/topic.md --title "Topic" --tracks src/js/runtime.js` | Create a tracked doc |
| `npm run ws -- changelog add Fixed "message" --files src/js/main.js` | Add an Unreleased entry |
| `npm run ws -- changelog release 1.2.0` | Promote Unreleased to a dated version |
| `npm run index` | Build the symbol index (`docs/SYMBOL_INDEX.md`) |
| `npm run ws -- find <term>` | Ranked search across symbols, anchors and headings |
| `npm run ws -- impact src/js/runtime.js` | Change-impact report for a file or symbol |
| `npm run ws -- snapshot` | Record metrics and regenerate `docs/STATUS.md` |
| `npm run ws -- trend` | Show recent snapshot deltas |
| `npm run doctor` | Structural checks; `--full` also runs `tools/verify.mjs` |
| `npm run check` | Everything CI needs, including self-tests |
| `npm run ws -- selftest` | Run the framework's in-memory tests directly |
| `npm run watch` | Debounced map/docs/index refresh while editing |
| `npm run ws -- hooks install` | Opt in to the git pre-commit hook |
| `npm run verify` | Existing headless parity verifier |

## Generated Files

| Path | Producer | Commit? |
| --- | --- | --- |
| `CODEMAP.md` | `npm run map` | yes |
| `.workspace/anchors.json` | `npm run map` | yes — stable IDs depend on it |
| `.workspace/docs.json` | `npm run docs` | yes — tracked-file hashes |
| `.workspace/symbols.json` | `npm run index` | yes |
| `docs/README.md` | `npm run ws -- docs index` | yes |
| `docs/STATUS.md` | `npm run ws -- snapshot` | yes |
| `docs/SYMBOL_INDEX.md` | `npm run index` | yes |
| `.workspace/history/*.json` | `npm run ws -- snapshot` | no (gitignored) |

Generated catalogs (`CODEMAP.md`, the README blocks, the docs hub and the symbol
index) are deterministic (sorted, no timestamps). The anchor manifest keeps
`createdAt`/`updatedAt` state, and `docs/STATUS.md` records the snapshot time.
`npm run check` byte-compares each catalog and fails when a source change requires
regeneration.

## Anchor Contract

Each anchor is a comment that starts with `@anchor`. The canonical form is:

```js
// @anchor(arch) #12 8f14e45f-ceea-467f-a8b1-2c3d4e5f6a7b | Title | One-line note.
// | A second line extends the note.
```

- **Short integer ID** — stable, never reused, retired into `tombstones` on removal.
- **UUID** — stable identity for the anchor; survives file moves and renames.
- **Location** — filename plus start/end lines, resolved by the scanner.
- **Title** — the human label shown in CODEMAP and search.
- **Note** — optional one-line or continuation detail.
- **Kind** — `arch`, `api`, `todo`, `fixme`, `risk`, `perf`, `test`, `doc`,
  `idea`, `ref`, or `note`. Kinds drive the open-items view and filtering.

Missing IDs/UUIDs are injected by `npm run map`; duplicate UUIDs (copy/paste) are
re-issued; anchors that disappear are tombstoned. Only lines that begin with a
comment leader (`//`, `/*`, `*`, `#`, `<!--`) are treated as anchors, so strings
that merely contain `@anchor` are ignored.

### Where to anchor

Anchor things a newcomer cannot infer from the code alone: module ownership,
non-obvious invariants, cross-file contracts, known hazards, and deferred work.
Do not anchor every function — one module anchor plus targeted `todo`/`risk`
anchors is the intended density.

## Documentation Workflow

1. Change code.
2. Add or update an anchor if the change alters ownership, contracts or risk.
3. Run `npm run map`.
4. Add a `CHANGELOG.md` entry (`npm run ws -- changelog add …`).
5. Update prose docs; add front-matter (`title`, `status`, `last_reviewed`,
   `tracks`) to docs under `docs/`.
6. Run `npm run docs`, `npm run index`, `npm run ws -- snapshot`.
7. Run `npm run check` and `npm run verify`.

README sections between `<!-- workspace:name:begin -->` and
`<!-- workspace:name:end -->` are generated. Edit the surrounding prose, never
the block contents.

### Stale Detect

Docs under `docs/` may declare `tracks: [src/js/runtime.js, …]`. The framework
stores a hash of every tracked file in `.workspace/docs.json`; when a tracked
file changes, `npm run docs:check` reports the doc as **stale** until it is
reviewed and refreshed with:

```text
npm run ws -- docs sync --touch docs/runtime.md
```

## Health Checks

`npm run doctor` verifies:

- Node major version against `checks.nodeMinMajor`
- `node --check` for every configured JavaScript module
- `index.html` script tags exactly match `checks.scriptOrder`
- SCSS/CSS block parity and source-map presence
- anchor manifest, header canonicalization and CODEMAP freshness
- generated docs blocks, links, paths, headings and tracked-doc hashes
- Keep-a-Changelog structure
- symbol index freshness
- node-reference freshness (regenerates into a temp dir and compares)

`--full` additionally runs `tools/verify.mjs`, which exercises the interpreter,
code generator, trace recorder and persistence against a DOM stub.

## Configuration

Everything lives in [`.workspace/config.json`](.workspace/config.json):

- `scan.include` / `scan.exclude` — what the scanner reads (anchors, docs, links)
- `anchors.kinds` — kind names, labels and descriptions
- `paths` — generated file locations
- `docs.blocks` — generated README block names
- `checks.scriptOrder` — the canonical browser load order
- `checks.nodeReferenceFiles` — files compared for freshness

Unknown kinds and broken config fields fail `npm run check`.

## Watch Mode

`npm run watch` performs an initial map/docs/index pass and then watches for
saves. Generated files and local state are ignored to avoid feedback loops.
Press `Ctrl+C` to stop.

## Git Hook and CI

`npm run ws -- hooks install` sets `core.hooksPath` to `.githooks`; the
pre-commit hook runs `npm run check`. The optional GitHub Actions workflow in
`.github/workflows/workspace.yml` runs `check --strict` and `verify` on every
push and pull request.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `CODEMAP.md is stale` | `npm run map` |
| `block "tree" is stale` | `npm run docs` |
| `missing generated block` | `npm run ws -- docs sync --init` |
| `anchor is not canonical` | `npm run map` |
| `duplicate UUID was re-issued` | Expected after copy/paste; `npm run map` writes the new UUID |
| `manifest lists anchor that no longer exists` | `npm run map` retires it |
| `node reference is out of date` | `node tools/export-node-reference.mjs` |
| `Symbol index is out of date` | `npm run index` |
| Hook blocks a commit | Fix the reported check, then `git commit --no-verify` only as a last resort |

## Design Notes

- Node built-ins only; no package dependencies.
- Every writer is atomic (temp file + rename) and preserves BOM/CRLF.
- Manifests are state, not caches: IDs never change and tombstones never vanish.
- Scanners are intentionally line-oriented so they work for JS, SCSS, HTML and
  Markdown without a parser dependency.
