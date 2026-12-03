#!/usr/bin/env node
// @anchor(arch) #25 93be0a2b-3ac1-4fe6-8b44-36c6bb929eeb | Workspace CLI | Dispatches the development framework commands.
// Nodegroid workspace CLI — dependency-free development framework.
//
// Run: node tools/workspace.mjs <command> [options]
//      npm run ws -- <command> [options]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, flagList, helpText } from "./lib/cli.mjs";
import {
  DEFAULT_CONFIG,
  configPath,
  loadConfig,
  sourceFiles,
} from "./lib/config.mjs";
import {
  exists,
  ensureDir,
  posix,
  readText,
  writeIfChanged,
  writeJson,
} from "./lib/fsutil.mjs";
import {
  buildAnchorState,
  findAnchor,
  insertAnchor,
  removeAnchorFromFile,
  todoAnchors,
  writeAnchorState,
} from "./lib/anchors.mjs";
import { writeCodemap } from "./lib/codemap.mjs";
import {
  checkDocs,
  collectDocMetadata,
  collectHeadings,
  createDoc,
  loadDocsState,
  syncDocsState,
  syncReadme,
  writeDocsHub,
} from "./lib/docs-lib.mjs";
import {
  addEntry,
  check as checkChangelog,
  release as releaseChangelog,
} from "./lib/changelog.mjs";
import {
  checkSymbolIndex,
  countWordOccurrences,
  findEntries,
  scanSymbols,
  writeSymbolIndex,
} from "./lib/symbols.mjs";
import {
  collectMetrics,
  readHistory,
  writeSnapshot,
  writeStatus,
} from "./lib/metrics.mjs";
import {
  checkAll,
  checkAnchors,
  checkChangelogFile,
  runDoctor,
} from "./lib/checks.mjs";
import * as report from "./lib/report.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IGNORE_WATCH = [
  "node_modules",
  ".git",
  ".remember",
  ".workspace",
  ".docs",
  "data",
];

function context() {
  const { config, errors, warnings } = loadConfig(ROOT);
  if (errors.length > 0) {
    for (const message of errors) report.error(message);
    process.exit(1);
  }
  return { config, warnings };
}

function anchorState(config) {
  return buildAnchorState(ROOT, config);
}

function reconcileAndWrite(config) {
  const state = anchorState(config);
  const written = writeAnchorState(ROOT, config, state.reconciled);
  const mapChanged = writeCodemap(
    ROOT,
    config,
    state.reconciled.entries,
    state.reconciled.tombstones,
  );
  return { state, changedFiles: written.changedFiles, manifestChanged: written.manifestChanged, mapChanged };
}

function renderCheckTable(checks) {
  report.table(
    ["Check", "Status", "Errors", "Warnings"],
    checks.map((check) => [
      check.name,
      check.errors === 0 ? "ok" : "FAIL",
      check.errors,
      check.warnings,
    ]),
  );
}

function failIfErrors(errors) {
  if (errors.length === 0) return false;
  for (const message of errors) report.error(message);
  return true;
}

async function commandInit(flags) {
  const { config } = context();
  const dirs = [
    ".workspace",
    config.paths.templates,
    config.paths.history,
    config.paths.tmp,
    config.paths.docsDir,
  ];
  for (const dir of dirs) ensureDir(path.join(ROOT, dir));

  const configAbs = configPath(ROOT);
  if (!exists(configAbs) || flags.force) {
    writeJson(configAbs, DEFAULT_CONFIG);
    report.ok(`Wrote ${path.relative(ROOT, configAbs)}`);
  } else {
    report.info(`${path.relative(ROOT, configAbs)} already exists`);
  }

  const templateAbs = path.join(ROOT, config.paths.templates, "doc.md");
  if (!exists(templateAbs) || flags.force) {
    writeIfChanged(
      templateAbs,
      `---\ntitle: "Document title"\nstatus: draft\nlast_reviewed: ${new Date()
        .toISOString()
        .slice(0, 10)}\ntracks: []\n---\n\n# Document title\n\n## Overview\n\nDescribe the problem this document solves.\n\n## Details\n\nAdd notes, decisions and links.\n\n## Verification\n\nList the commands that prove the document matches the code.\n`,
    );
    report.ok(`Wrote ${path.relative(ROOT, templateAbs)}`);
  }

  const gitignoreAbs = path.join(ROOT, ".gitignore");
  if (exists(gitignoreAbs)) {
    const text = readText(gitignoreAbs);
    const additions = [".workspace/history/", ".workspace/tmp/"].filter(
      (line) => !text.split(/\r?\n/).includes(line),
    );
    if (additions.length > 0) {
      const eol = text.includes("\r\n") ? "\r\n" : "\n";
      writeIfChanged(
        gitignoreAbs,
        text.replace(/\s*$/, eol + eol) + additions.join(eol) + eol,
      );
      report.ok("Updated .gitignore with workspace-local state");
    }
  }

  report.heading("Next steps");
  report.detail("npm run map        # index @anchor comments into CODEMAP.md");
  report.detail("npm run docs       # generate README blocks and the docs hub");
  report.detail("npm run index      # build the symbol index");
  report.detail("npm run ws -- snapshot");
  report.detail("npm run check");
  return 0;
}

function commandStatus(flags) {
  const { config } = context();
  const anchor = anchorState(config);
  const symbols = scanSymbols(ROOT, config);
  const entries = anchor.reconciled.entries;
  const metrics = collectMetrics({ root: ROOT, config, entries, symbols: symbols.symbols });
  const pendingEdits = [...anchor.reconciled.editsByFile.values()].reduce(
    (sum, list) => sum + list.length,
    0,
  );
  const docsState = loadDocsState(ROOT, config);
  const payload = {
    project: config.project.name,
    node: process.versions.node,
    files: metrics.files,
    codeLines: metrics.lines.code,
    symbols: metrics.symbols.total,
    anchors: {
      total: entries.length,
      open: todoAnchors(entries).length,
      pendingEdits,
      manifest: config.paths.manifest,
      codemap: exists(path.join(ROOT, config.paths.codemap)),
    },
    docs: {
      total: metrics.docs.total,
      stale: metrics.docs.stale,
      tracked: Object.keys(docsState.docs || {}).length,
    },
    changelog: checkChangelogFile(ROOT, config),
    errors: anchor.errors.length,
    warnings: anchor.warnings.length,
  };

  if (flags.json) {
    report.printJson(payload);
    return payload.errors > 0 ? 1 : 0;
  }

  report.banner(`${config.project.name} workspace`);
  report.detail(`root: ${ROOT}`);
  report.table(
    ["Metric", "Value"],
    [
      ["Node", process.versions.node],
      ["Source files", metrics.files.total],
      ["Code lines", metrics.lines.code],
      ["Top-level symbols", metrics.symbols.total],
      ["Comment anchors", `${entries.length} (${todoAnchors(entries).length} open)`],
      ["Anchors awaiting map", pendingEdits],
      ["CODEMAP.md", exists(path.join(ROOT, config.paths.codemap)) ? "present" : "missing"],
      ["Markdown docs", metrics.docs.total],
      ["Stale docs", metrics.docs.stale],
      ["Changelog", payload.changelog.errors.length === 0 ? "ok" : "needs attention"],
    ],
  );
  if (anchor.errors.length > 0) {
    report.heading("Anchor errors");
    for (const message of anchor.errors) report.error(message);
  }
  if (anchor.warnings.length > 0) {
    report.heading("Anchor warnings");
    for (const message of anchor.warnings) report.warn(message);
  }
  if (pendingEdits > 0) {
    report.warn(`${pendingEdits} anchor header(s) need \`npm run map\`.`);
  }
  return anchor.errors.length > 0 ? 1 : 0;
}

function commandMap(flags) {
  const { config } = context();
  if (flags.check) {
    const result = checkAnchors(ROOT, config);
    report.table(
      ["Metric", "Value"],
      [
        ["Anchors", result.entries?.length || 0],
        ["Manifest", config.paths.manifest],
        ["Catalog", config.paths.codemap],
      ],
    );
    const failed = report.summarize("Anchor map", result, { strict: flags.strict });
    return failed;
  }

  const state = anchorState(config);
  const written = writeAnchorState(ROOT, config, state.reconciled);
  const mapChanged = writeCodemap(
    ROOT,
    config,
    state.reconciled.entries,
    state.reconciled.tombstones,
  );
  const fixes = [
    ...written.changedFiles.map((file) => `rewrote anchor headers in ${file}`),
    ...(mapChanged ? [`updated ${config.paths.codemap}`] : []),
    ...(written.manifestChanged ? [`updated ${config.paths.manifest}`] : []),
  ];
  const result = {
    errors: state.errors,
    warnings: state.warnings,
    fixes,
  };
  report.table(
    ["Metric", "Value"],
    [
      ["Anchors", state.reconciled.entries.length],
      ["Files", new Set(state.reconciled.entries.map((entry) => entry.file)).size],
      ["Retired", state.reconciled.tombstones.length],
      ["Open", todoAnchors(state.reconciled.entries).length],
    ],
  );
  return report.summarize("Anchor map", result, { strict: flags.strict });
}

function commandAnchor(positional, flags) {
  const { config } = context();
  const action = positional[1] || "list";
  const state = anchorState(config);
  const entries = state.reconciled.entries;

  if (action === "add") {
    const file = positional[2];
    if (!file) throw new Error("Usage: anchor add <file> [--line N] [--kind arch] [--title ...] [--note ...]");
    const rel = posix(path.relative(ROOT, path.resolve(ROOT, file)));
    if (!exists(path.join(ROOT, rel))) throw new Error(`File not found: ${file}`);
    const inserted = insertAnchor(ROOT, rel, {
      line: flags.line ? Number(flags.line) : 1,
      kind: flags.kind || config.anchors.defaultKind,
      title: flags.title || "New anchor",
      note: flags.note || "",
    });
    const written = reconcileAndWrite(config);
    const created = written.state.reconciled.entries.find(
      (entry) => entry.file === rel && entry.startLine === inserted.line,
    );
    report.ok(
      created
        ? `Created anchor #${created.id} ${created.uuid} at ${rel}:${created.startLine}`
        : `Inserted anchor at ${rel}:${inserted.line}`,
    );
    for (const message of written.state.warnings) report.warn(message);
    return 0;
  }

  if (action === "remove") {
    const reference = positional[2];
    if (!reference) throw new Error("Usage: anchor remove <id|uuid>");
    const entry = findAnchor(entries, reference);
    if (!entry) throw new Error(`No anchor matches "${reference}"`);
    const file = removeAnchorFromFile(ROOT, entry);
    const written = reconcileAndWrite(config);
    report.ok(
      `Removed anchor #${entry.id} from ${file}; ID retired (${written.state.reconciled.tombstones.length} tombstones)`,
    );
    return 0;
  }

  if (action === "get" || action === "show") {
    const reference = positional[2];
    if (!reference) throw new Error("Usage: anchor get <id|uuid>");
    const entry = findAnchor(entries, reference);
    if (!entry) throw new Error(`No anchor matches "${reference}"`);
    if (flags.json) {
      report.printJson(entry);
      return 0;
    }
    report.banner(`#${entry.id} ${entry.title}`);
    report.detail(`uuid:     ${entry.uuid}`);
    report.detail(`kind:     ${entry.kind}`);
    report.detail(`location: ${entry.file}:${entry.startLine}-${entry.endLine}`);
    report.detail(`note:     ${entry.note || "(none)"}`);
    return 0;
  }

  const query = positional.slice(2).join(" ").trim();
  if (!["list", "find"].includes(action)) {
    throw new Error(
      `Unknown anchor action "${action}". Use add, list, get, find or remove.`,
    );
  }
  let filtered = entries;
  if (action === "find") {
    if (!query) throw new Error("Usage: anchor find <text>");
  }
  if (flags.kind) filtered = filtered.filter((entry) => entry.kind === flags.kind);
  if (flags.file) {
    filtered = filtered.filter((entry) => entry.file.includes(String(flags.file)));
  }
  if (action === "find" || query) {
    const needle = query.toLowerCase();
    filtered = filtered.filter(
      (entry) =>
        entry.title.toLowerCase().includes(needle) ||
        entry.note.toLowerCase().includes(needle),
    );
  }

  if (flags.json) {
    report.printJson(filtered);
    return 0;
  }
  report.heading(`Anchors (${filtered.length})`);
  report.table(
    ["ID", "Kind", "Location", "Title"],
    filtered.map((entry) => [
      entry.id,
      entry.kind,
      `${entry.file}:${entry.startLine}`,
      entry.title,
    ]),
  );
  return 0;
}

function commandDocs(positional, flags) {
  const { config } = context();
  const action = positional[1] || "check";

  if (action === "check") {
    const anchor = anchorState(config);
    const symbols = scanSymbols(ROOT, config).symbols;
    const result = checkDocs({
      root: ROOT,
      config,
      entries: anchor.reconciled.entries,
      symbols,
    });
    return report.summarize("Documentation", result, { strict: flags.strict });
  }

  if (action === "sync") {
    const anchor = anchorState(config);
    const symbols = scanSymbols(ROOT, config).symbols;
    const readme = syncReadme({
      root: ROOT,
      config,
      entries: anchor.reconciled.entries,
      symbols,
      init: !!flags.init,
    });
    if (readme.errors.length > 0) {
      for (const message of readme.errors) report.error(message);
      return 1;
    }
    const touchAll = !!flags.touch;
    const touch = positional.slice(2);
    const state = syncDocsState(ROOT, config, { touchAll, touch });
    const docs = collectDocMetadata(ROOT, config);
    const hubChanged = writeDocsHub({ root: ROOT, config, docs, state: state.state });
    const fixes = [];
    if (readme.changed) fixes.push(`updated ${config.paths.readme}`);
    if (state.changed) fixes.push(`updated ${config.paths.docsState}`);
    if (hubChanged) fixes.push(`updated ${config.paths.docsHub}`);
    return report.summarize(
      "Documentation",
      {
        errors: anchor.errors,
        warnings: [...anchor.warnings, ...(readme.warnings || [])],
        fixes,
      },
      { strict: flags.strict },
    );
  }

  if (action === "new") {
    const target = positional[2];
    if (!target) throw new Error("Usage: docs new <path> [--title ...] [--tracks a,b]");
    const file = createDoc(ROOT, config, target, {
      title: flags.title,
      tracks: flagList(flags.tracks),
    });
    const state = syncDocsState(ROOT, config, {});
    const docs = collectDocMetadata(ROOT, config);
    writeDocsHub({ root: ROOT, config, docs, state: state.state });
    report.ok(`Created ${file}`);
    report.detail("Docs hub updated; run npm run docs to refresh README stats.");
    return 0;
  }

  if (action === "index") {
    const state = syncDocsState(ROOT, config, {});
    const docs = collectDocMetadata(ROOT, config);
    const changed = writeDocsHub({ root: ROOT, config, docs, state: state.state });
    report.ok(changed ? `Updated ${config.paths.docsHub}` : `${config.paths.docsHub} is current`);
    return 0;
  }

  throw new Error(`Unknown docs action "${action}". Use check, sync, new or index.`);
}

function commandChangelog(positional, flags) {
  const { config } = context();
  const abs = path.join(ROOT, config.paths.changelog);
  const action = positional[1] || "check";
  if (!exists(abs) && action !== "add") {
    throw new Error(`${config.paths.changelog} is missing.`);
  }
  const original = exists(abs) ? readText(abs) : "# Changelog\n\n## [Unreleased]\n";
  if (!exists(abs)) report.info(`Creating ${config.paths.changelog}`);

  if (action === "check") {
    const result = checkChangelog(original);
    return report.summarize("Changelog", result, { strict: flags.strict });
  }

  if (action === "add") {
    const category = positional[2];
    const message = positional.slice(3).join(" ").trim();
    if (!category || !message) {
      throw new Error('Usage: changelog add <Added|Changed|Fixed|Removed|Security> "message"');
    }
    const result = addEntry(original, {
      category,
      message,
      files: flagList(flags.files),
      anchor: flags.anchor,
    });
    if (result.duplicate) {
      report.info("Entry already exists; nothing changed.");
      return 0;
    }
    writeIfChanged(abs, result.text);
    report.ok(`Added to ${category}: ${message}`);
    return 0;
  }

  if (action === "release") {
    const version = positional[2];
    if (!version) throw new Error("Usage: changelog release <version> [--date YYYY-MM-DD]");
    const result = releaseChangelog(original, { version, date: flags.date });
    writeIfChanged(abs, result.text);
    report.ok(`Released ${version} (${result.date}); a fresh Unreleased section is open.`);
    return 0;
  }

  throw new Error(`Unknown changelog action "${action}". Use add, release or check.`);
}

function commandIndex(flags) {
  const { config } = context();
  const scan = scanSymbols(ROOT, config);
  if (scan.errors.length > 0) {
    for (const message of scan.errors) report.error(message);
    return 1;
  }
  if (flags.check) {
    const result = checkSymbolIndex(ROOT, config, scan.symbols);
    const fixes =
      result.errors.length === 0
        ? []
        : ["run npm run index to regenerate .workspace/symbols.json and docs/SYMBOL_INDEX.md"];
    return report.summarize(
      "Symbol index",
      { errors: result.errors, warnings: result.warnings, fixes },
      { strict: flags.strict },
    );
  }
  const result = writeSymbolIndex(ROOT, config, scan.symbols);
  report.ok(
    `Indexed ${scan.symbols.length} symbols (json ${result.jsonChanged ? "updated" : "current"}, markdown ${
      result.mdChanged ? "updated" : "current"
    })`,
  );
  return 0;
}

function commandFind(positional, flags) {
  const { config } = context();
  const query = positional.slice(1).join(" ").trim();
  if (!query) throw new Error("Usage: find <query>");
  const anchor = anchorState(config);
  const symbols = scanSymbols(ROOT, config).symbols;
  const headings = collectHeadings(ROOT, config);
  const results = findEntries({
    query,
    symbols,
    entries: anchor.reconciled.entries,
    headings,
  });
  if (flags.json) {
    report.printJson(results);
    return results.length === 0 ? 1 : 0;
  }
  if (results.length === 0) {
    report.warn(`No matches for "${query}".`);
    return 1;
  }
  report.heading(`Matches for "${query}" (${results.length})`);
  report.table(
    ["Kind", "Match", "Where"],
    results.map((result) => [result.kind, result.title, result.detail]),
  );
  return 0;
}

function commandImpact(positional, flags) {
  const { config } = context();
  const target = positional.slice(1).join(" ").trim();
  if (!target) throw new Error("Usage: impact <file|symbol>");
  const anchor = anchorState(config);
  const entries = anchor.reconciled.entries;
  const symbols = scanSymbols(ROOT, config).symbols;
  const docsState = loadDocsState(ROOT, config);

  let file = target.replace(/\\/g, "/");
  let symbol = null;
  if (!exists(path.join(ROOT, file))) {
    symbol = symbols.find((candidate) => candidate.name === target) || null;
    if (!symbol) {
      const partial = symbols.filter((candidate) =>
        candidate.name.toLowerCase().includes(target.toLowerCase()),
      );
      if (partial.length === 1) symbol = partial[0];
    }
    if (symbol) file = symbol.file;
    else throw new Error(`No file or symbol matches "${target}"`);
  }

  const fileSymbols = symbols.filter((candidate) => candidate.file === file);
  const fileAnchors = entries.filter((entry) => entry.file === file);
  const relatedAnchors = entries.filter((entry) => {
    if (entry.file === file) return false;
    const haystack = `${entry.title} ${entry.note}`.toLowerCase();
    const needle = (symbol ? symbol.name : target).toLowerCase();
    return haystack.includes(needle);
  });
  const docs = Object.entries(docsState.docs || {})
    .filter(([, meta]) => (meta.tracks || []).includes(file))
    .map(([doc]) => doc);
  const order = config.checks.scriptOrder || [];
  const position = order.indexOf(file);
  const loadedBefore = position > 0 ? order.slice(0, position) : [];
  const loadedAfter = position >= 0 ? order.slice(position + 1) : [];
  const names = fileSymbols.map((candidate) => candidate.name);
  const references = [];
  for (const name of names) {
    for (const hit of countWordOccurrences(ROOT, sourceFiles(ROOT, config), name, file)) {
      const existing = references.find((item) => item.file === hit.file);
      if (existing) existing.count += hit.count;
      else references.push({ file: hit.file, count: hit.count });
    }
  }
  references.sort((a, b) => b.count - a.count);

  const payload = {
    target,
    file,
    symbol: symbol ? { name: symbol.name, line: symbol.line } : null,
    anchors: fileAnchors,
    relatedAnchors,
    docs,
    symbols: fileSymbols,
    loadedBefore,
    loadedAfter,
    references: references.slice(0, 10),
  };

  if (flags.json) {
    report.printJson(payload);
    return 0;
  }

  report.banner(`Impact: ${file}${symbol ? ` (${symbol.name})` : ""}`);
  report.heading("Anchors in this file");
  if (fileAnchors.length === 0) report.detail("none");
  for (const entry of fileAnchors) {
    report.detail(`#${entry.id} ${entry.title} (${entry.kind}, line ${entry.startLine})`);
  }
  if (relatedAnchors.length > 0) {
    report.heading("Anchors mentioning this target");
    for (const entry of relatedAnchors) {
      report.detail(`#${entry.id} ${entry.title} — ${entry.file}:${entry.startLine}`);
    }
  }
  report.heading("Symbols");
  if (symbols.length === 0) report.detail("none");
  for (const candidate of fileSymbols.slice(0, 40)) {
    report.detail(`${candidate.name} (${candidate.kind}, line ${candidate.line})`);
  }
  report.heading("Tracked by docs");
  if (docs.length === 0) report.detail("none");
  for (const doc of docs) report.detail(doc);
  if (loadedBefore.length > 0 || loadedAfter.length > 0) {
    report.heading("Script load order");
    report.detail(`loaded before (potential providers): ${loadedBefore.join(", ") || "—"}`);
    report.detail(`loaded after (potential dependents): ${loadedAfter.join(", ") || "—"}`);
  }
  if (references.length > 0) {
    report.heading("Most referenced symbols in other files");
    for (const reference of references) {
      report.detail(`${reference.file} (${reference.count} references)`);
    }
  }
  return 0;
}

function commandSnapshot(flags) {
  const { config } = context();
  const anchor = anchorState(config);
  const symbols = scanSymbols(ROOT, config).symbols;
  const metrics = collectMetrics({
    root: ROOT,
    config,
    entries: anchor.reconciled.entries,
    symbols,
  });
  const abs = writeSnapshot(ROOT, config, metrics);
  const history = readHistory(ROOT, config);
  const statusChanged = writeStatus(
    ROOT,
    config,
    metrics,
    history,
    anchor.reconciled.entries,
  );
  if (flags.json) {
    report.printJson(metrics);
    return 0;
  }
  report.ok(`Snapshot ${path.relative(ROOT, abs)}`);
  report.ok(
    `${config.paths.statusDoc} ${statusChanged ? "updated" : "already current"} · ${
      history.length
    } snapshot(s)`,
  );
  return 0;
}

function commandTrend(flags) {
  const { config } = context();
  const history = readHistory(ROOT, config);
  if (history.length === 0) {
    report.warn("No snapshots yet. Run npm run ws -- snapshot.");
    return 1;
  }
  const recent = history.slice(-10);
  if (flags.json) {
    report.printJson(recent);
    return 0;
  }
  report.heading(`Snapshots (last ${recent.length})`);
  report.table(
    ["Captured", "Files", "Code lines", "Symbols", "Anchors", "Open"],
    recent.map((snapshot) => [
      String(snapshot.capturedAt).slice(0, 19).replace("T", " "),
      snapshot.files.total,
      snapshot.lines.code,
      snapshot.symbols.total,
      snapshot.anchors.total,
      snapshot.anchors.open,
    ]),
  );
  return 0;
}

function commandDoctor(flags) {
  const { config } = context();
  const result = runDoctor({ root: ROOT, config, full: !!flags.full });
  renderCheckTable(result.checks);
  return report.summarize("Doctor", result, { strict: flags.strict });
}

async function commandCheck(flags) {
  const { config } = context();
  const result = await checkAll({ root: ROOT, config, strict: !!flags.strict });
  report.table(
    ["Check", "Errors", "Warnings"],
    result.results.map((item) => [item.name, item.errors, item.warnings]),
  );
  return report.summarize("Workspace check", result, { strict: flags.strict });
}

async function commandSelftest(flags) {
  const module = await import("./workspace.selftest.mjs");
  const result = await module.runSelftest();
  if (flags.json) {
    report.printJson(result);
    return result.errors.length > 0 ? 1 : 0;
  }
  report.heading(`Selftest — ${result.passed} passed, ${result.failed} failed`);
  for (const message of result.errors) report.error(message);
  return result.errors.length > 0 ? 1 : 0;
}

function commandWatch() {
  const { config } = context();
  const runAll = (reason) => {
    try {
      const written = reconcileAndWrite(config);
      const symbols = scanSymbols(ROOT, config).symbols;
      const readme = syncReadme({
        root: ROOT,
        config,
        entries: written.state.reconciled.entries,
        symbols,
      });
      const index = writeSymbolIndex(ROOT, config, symbols);
      const docsState = syncDocsState(ROOT, config, {});
      const docs = collectDocMetadata(ROOT, config);
      const hubChanged = writeDocsHub({
        root: ROOT,
        config,
        docs,
        state: docsState.state,
      });
      const stamp = new Date().toTimeString().slice(0, 8);
      const details = [
        written.mapChanged ? "CODEMAP" : null,
        readme.changed ? "README" : null,
        index.jsonChanged || index.mdChanged ? "symbols" : null,
        docsState.changed || hubChanged ? "docs" : null,
        written.changedFiles.length > 0 ? `${written.changedFiles.length} anchor file(s)` : null,
      ].filter(Boolean);
      report.info(
        `[${stamp}] ${reason}${details.length > 0 ? " → " + details.join(", ") : " → no changes"}`,
      );
      for (const message of written.state.errors) report.error(message);
    } catch (error) {
      report.error(`watch: ${error.message}`);
    }
  };

  runAll("initial");
  report.heading("Watching for changes (Ctrl+C to stop)");
  let timer = null;
  const pending = new Set();
  const shouldIgnore = (rel) => {
    const normalized = rel.replace(/\\/g, "/");
    if (IGNORE_WATCH.some((prefix) => normalized === prefix || normalized.startsWith(prefix + "/"))) {
      return true;
    }
    if (
      normalized === config.paths.codemap ||
      normalized === config.paths.docsHub ||
      normalized === config.paths.statusDoc ||
      normalized === config.paths.symbolIndexDoc
    ) {
      return true;
    }
    return false;
  };

  fs.watch(ROOT, { recursive: true }, (event, filename) => {
    if (!filename || shouldIgnore(String(filename))) return;
    pending.add(String(filename));
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const changed = [...pending];
      pending.clear();
      runAll(changed.slice(0, 3).join(", ") + (changed.length > 3 ? "…" : ""));
    }, 350);
  });

  return new Promise(() => {
    process.on("SIGINT", () => {
      report.info("Stopped watching.");
      process.exit(0);
    });
  });
}

function commandHooks(positional, flags) {
  const { config } = context();
  const action = positional[1] || "status";
  const runGit = (args) =>
    execFileSync("git", args, { cwd: ROOT, stdio: "pipe" }).toString().trim();
  try {
    runGit(["rev-parse", "--is-inside-work-tree"]);
  } catch {
    report.warn("Not a git work tree; hooks are unavailable.");
    return 0;
  }
  if (action === "install") {
    let current = "";
    try {
      current = runGit(["config", "--get", "core.hooksPath"]);
    } catch {
      current = "";
    }
    if (current && posix(current) !== ".githooks" && !flags.force) {
      throw new Error(
        `core.hooksPath is already "${current}". Re-run with --force to replace it.`,
      );
    }
    runGit(["config", "core.hooksPath", ".githooks"]);
    try {
      fs.chmodSync(path.join(ROOT, ".githooks", "pre-commit"), 0o755);
    } catch {
      /* Windows and some filesystems do not expose the executable bit */
    }
    report.ok("Installed git hook path (.githooks)");
    report.detail("pre-commit runs: node tools/workspace.mjs check");
    return 0;
  }
  if (action === "uninstall") {
    let current = "";
    try {
      current = runGit(["config", "--get", "core.hooksPath"]);
    } catch {
      current = "";
    }
    if (posix(current) === ".githooks") {
      runGit(["config", "--unset", "core.hooksPath"]);
      report.ok("Removed core.hooksPath");
    } else {
      report.info(`core.hooksPath is not managed by this workspace (${current || "unset"})`);
    }
    return 0;
  }
  let current = "";
  try {
    current = runGit(["config", "--get", "core.hooksPath"]);
  } catch {
    current = "";
  }
  report.info(`core.hooksPath: ${current || "(unset)"}`);
  report.detail("Install with: npm run ws -- hooks install");
  return 0;
}

function commandVerify() {
  const { config } = context();
  const abs = path.join(ROOT, config.checks.verifyScript);
  if (!exists(abs)) {
    report.error(`${config.checks.verifyScript} is missing.`);
    return 1;
  }
  try {
    execFileSync(process.execPath, [abs], { cwd: ROOT, stdio: "inherit" });
    return 0;
  } catch (error) {
    return error.status || 1;
  }
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0] || "help";
  if (flags.help || command === "help" || command === "--help" || command === "-h") {
    console.log(helpText());
    return 0;
  }

  switch (command) {
    case "init":
      return commandInit(flags);
    case "status":
      return commandStatus(flags);
    case "map":
      return commandMap(flags);
    case "anchor":
    case "anchors":
      return commandAnchor(positional, flags);
    case "docs":
    case "doc":
      return commandDocs(positional, flags);
    case "changelog":
    case "log":
      return commandChangelog(positional, flags);
    case "index":
    case "symbols":
      return commandIndex(flags);
    case "find":
    case "search":
      return commandFind(positional, flags);
    case "impact":
      return commandImpact(positional, flags);
    case "snapshot":
      return commandSnapshot(flags);
    case "trend":
      return commandTrend(flags);
    case "doctor":
      return commandDoctor(flags);
    case "check":
    case "ci":
      return commandCheck(flags);
    case "selftest":
      return commandSelftest(flags);
    case "watch":
      return commandWatch();
    case "hooks":
      return commandHooks(positional, flags);
    case "verify":
      return commandVerify();
    default:
      report.error(`Unknown command "${command}".`);
      console.log(helpText());
      return 1;
  }
}

main()
  .then((code) => {
    if (typeof code === "number") process.exitCode = code;
  })
  .catch((error) => {
    report.error(error.stack || error.message);
    process.exitCode = 1;
  });
