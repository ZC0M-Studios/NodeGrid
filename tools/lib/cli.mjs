// Minimal argument parser and help text for the workspace CLI.
const BOOLEAN_FLAGS = new Set([
  "check",
  "fix",
  "json",
  "strict",
  "full",
  "init",
  "touch",
  "force",
  "all",
  "help",
  "quiet",
  "verbose",
  "staged",
  "list",
  "open",
]);

export function parseArgs(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const eq = body.indexOf("=");
      if (eq !== -1) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
        continue;
      }
      const next = args[i + 1];
      if (!BOOLEAN_FLAGS.has(body) && next !== undefined && !next.startsWith("-")) {
        flags[body] = next;
        i++;
      } else {
        flags[body] = true;
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      flags[arg.slice(1)] = true;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

export function flagList(value) {
  if (!value || value === true) return [];
  return String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function helpText() {
  return `
Nodegroid workspace — dependency-free development framework

Usage: node tools/workspace.mjs <command> [options]
       npm run ws -- <command> [options]

Commands
  init                      Scaffold/repair .workspace, templates and generated docs
  status                    One-screen health summary (--json)
  map                       Scan @anchor comments, assign IDs/UUIDs, write CODEMAP.md
  map --check               Verify anchors, manifest and CODEMAP without writing
  anchor add <file>         Insert a new anchor (--line --kind --title --note)
  anchor list               List anchors (--kind --file)
  anchor get <id|uuid>      Show one anchor and its source location
  anchor find <text>        Search anchor titles/notes
  anchor remove <id|uuid>   Delete an anchor block and retire its ID
  docs sync                 Regenerate README blocks and the docs hub (--init --touch)
  docs check                Audit links, paths, headings, blocks and stale docs
  docs new <path>           Create a doc from the template (--title --tracks)
  docs index                Regenerate docs/README.md
  changelog add <category> <message>   Add an Unreleased entry (--files --anchor)
  changelog release [version]          Promote Unreleased to a dated version
  changelog check           Validate Keep-a-Changelog structure
  index                     Build the symbol index + docs/SYMBOL_INDEX.md (--check)
  find <query>              Ranked search across symbols, anchors and docs (--json)
  impact <file|symbol>      Report anchors, docs, symbols and load-order dependents
  snapshot                  Write a metrics snapshot and regenerate docs/STATUS.md
  trend                     Show recent snapshot deltas
  doctor [--full]           Structural checks; --full also runs tools/verify.mjs
  check [--strict]          CI gate: map/docs/changelog/index/selftest + doctor
  selftest                  Run the framework's in-memory tests
  watch                     Debounced map/docs/index refresh on save
  hooks install|uninstall   Manage the optional git pre-commit hook
  verify                    Run tools/verify.mjs

Global flags
  --json    Machine-readable output where supported
  --strict  Treat warnings as failures
  --help    Show this help
`;
}

export function fail(message) {
  console.error(message);
  process.exitCode = 1;
}
