// Structural health checks and the aggregate CI gate.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  exists,
  normalizeEol,
  readText,
} from "./fsutil.mjs";
import { sourceFiles } from "./config.mjs";
import {
  buildAnchorState,
  loadManifest,
} from "./anchors.mjs";
import { renderCodemap, readCodemap } from "./codemap.mjs";
import { checkDocs, parseScriptTags } from "./docs-lib.mjs";
import { check as checkChangelog } from "./changelog.mjs";
import { checkSymbolIndex, scanSymbols } from "./symbols.mjs";

function normalizeForCompare(text) {
  return normalizeEol(text).trimEnd() + "\n";
}

export function checkNodeVersion(config) {
  const major = Number(process.versions.node.split(".")[0]);
  const minimum = config.checks.nodeMinMajor || 18;
  if (major < minimum) {
    return {
      errors: [`Node ${process.versions.node} is below the required major ${minimum}.`],
      warnings: [],
    };
  }
  return { errors: [], warnings: [] };
}

export function checkSyntax(root, config) {
  const errors = [];
  const files = sourceFiles(root, config).filter((file) =>
    /\.(js|mjs|cjs)$/.test(file),
  );
  for (const file of files) {
    try {
      execFileSync(process.execPath, ["--check", path.join(root, file)], {
        stdio: "pipe",
      });
    } catch (error) {
      const stderr = error.stderr ? error.stderr.toString().trim() : error.message;
      errors.push(`${file}: syntax check failed\n${stderr}`);
    }
  }
  return { errors, warnings: [], checked: files.length };
}

export function checkScriptOrder(root, config) {
  const errors = [];
  const warnings = [];
  const abs = path.join(root, config.paths.indexHtml);
  if (!exists(abs)) {
    return { errors: [`${config.paths.indexHtml} is missing.`], warnings };
  }
  const actual = parseScriptTags(readText(abs));
  const expected = config.checks.scriptOrder || [];
  if (expected.length === 0) {
    warnings.push("config.checks.scriptOrder is empty; load order is unchecked.");
    return { errors, warnings };
  }
  for (const file of expected) {
    if (!exists(path.join(root, file))) {
      errors.push(`Expected script "${file}" does not exist.`);
    }
  }
  for (const file of actual) {
    if (!expected.includes(file)) {
      errors.push(`${config.paths.indexHtml} loads unexpected script "${file}".`);
    }
  }
  for (const file of expected) {
    if (!actual.includes(file)) {
      errors.push(`${config.paths.indexHtml} is missing script "${file}".`);
    }
  }
  if (actual.length === expected.length) {
    for (let i = 0; i < actual.length; i++) {
      if (actual[i] !== expected[i]) {
        errors.push(
          `Script order mismatch at position ${i + 1}: expected "${expected[i]}", found "${actual[i]}".`,
        );
        break;
      }
    }
  }
  return { errors, warnings, actual, expected };
}

export function checkStyles(root, config) {
  const errors = [];
  const warnings = [];
  const scssAbs = path.join(root, config.checks.styleSource);
  const cssAbs = path.join(root, config.checks.styleCss);
  const mapAbs = path.join(root, config.checks.styleMap);
  if (!exists(scssAbs)) warnings.push(`${config.checks.styleSource} is missing.`);
  if (!exists(cssAbs)) warnings.push(`${config.checks.styleCss} is missing.`);
  if (!exists(mapAbs)) warnings.push(`${config.checks.styleMap} is missing.`);
  if (exists(scssAbs) && exists(cssAbs)) {
    const scssBlocks = (readText(scssAbs).match(/\{/g) || []).length;
    const cssBlocks = (readText(cssAbs).match(/\{/g) || []).length;
    const difference = Math.abs(scssBlocks - cssBlocks);
    const tolerance = Math.max(5, Math.round(scssBlocks * 0.15));
    if (difference > tolerance) {
      warnings.push(
        `${config.checks.styleSource} has ${scssBlocks} blocks but ${config.checks.styleCss} has ${cssBlocks}; recompile the stylesheet.`,
      );
    }
  }
  return { errors, warnings };
}

export function checkNodeReference(root, config) {
  const errors = [];
  const warnings = [];
  const exporter = path.join(root, config.checks.nodeReferenceExporter);
  if (!exists(exporter)) {
    warnings.push(`${config.checks.nodeReferenceExporter} is missing; node reference freshness is unchecked.`);
    return { errors, warnings };
  }
  const outDir = path.join(root, config.paths.tmp, "node-reference");
  fs.rmSync(outDir, { recursive: true, force: true });
  try {
    execFileSync(process.execPath, [exporter, "--out", outDir], { stdio: "pipe" });
    for (const file of config.checks.nodeReferenceFiles || []) {
      const committed = path.join(root, file);
      const generated = path.join(outDir, file);
      if (!exists(committed)) {
        errors.push(`${file} is missing; run node ${config.checks.nodeReferenceExporter}.`);
        continue;
      }
      if (!exists(generated)) {
        errors.push(`Exporter did not produce ${file}.`);
        continue;
      }
      if (
        normalizeForCompare(readText(committed)) !==
        normalizeForCompare(readText(generated))
      ) {
        if (file.endsWith(".json")) {
          const left = JSON.parse(readText(committed));
          const right = JSON.parse(readText(generated));
          delete left.generatedAt;
          delete right.generatedAt;
          if (JSON.stringify(left) === JSON.stringify(right)) continue;
        }
        errors.push(
          `${file} is out of date; run node ${config.checks.nodeReferenceExporter}.`,
        );
      }
    }
  } catch (error) {
    const stderr = error.stderr ? error.stderr.toString().trim() : error.message;
    errors.push(`Node reference exporter failed:\n${stderr}`);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  return { errors, warnings };
}

export function checkAnchors(root, config) {
  const errors = [];
  const warnings = [];
  const state = buildAnchorState(root, config);
  errors.push(...state.errors);
  warnings.push(...state.warnings);

  const reconciled = state.reconciled;
  for (const [file, edits] of reconciled.editsByFile) {
    for (const edit of edits) {
      errors.push(
        `${file}:${edit.line} anchor is not canonical; run npm run map`,
      );
    }
  }

  const manifest = loadManifest(root, config);
  const byUuid = new Map(manifest.anchors.map((entry) => [entry.uuid, entry]));
  const expectedByUuid = new Map(reconciled.entries.map((entry) => [entry.uuid, entry]));
  for (const entry of reconciled.entries) {
    const existing = byUuid.get(entry.uuid);
    if (!existing) {
      errors.push(
        `anchor #${entry.id} (${entry.title}) is missing from ${config.paths.manifest}; run npm run map`,
      );
      continue;
    }
    const fields = [
      "id",
      "kind",
      "file",
      "startLine",
      "endLine",
      "title",
      "note",
      "hash",
    ];
    for (const field of fields) {
      if (existing[field] !== entry[field]) {
        errors.push(
          `anchor #${entry.id} ${field} drifted (${JSON.stringify(
            existing[field],
          )} → ${JSON.stringify(entry[field])}); run npm run map`,
        );
        break;
      }
    }
  }
  for (const entry of manifest.anchors) {
    if (!expectedByUuid.has(entry.uuid)) {
      errors.push(
        `manifest lists anchor #${entry.id} (${entry.title}) that no longer exists; run npm run map`,
      );
    }
  }

  const expectedTombs = new Map(
    reconciled.tombstones.map((tomb) => [tomb.uuid, tomb]),
  );
  const actualTombs = new Map(manifest.tombstones.map((tomb) => [tomb.uuid, tomb]));
  for (const [uuid, tomb] of expectedTombs) {
    if (!actualTombs.has(uuid)) {
      errors.push(
        `anchor #${tomb.id} (${tomb.title}) should be retired in ${config.paths.manifest}; run npm run map`,
      );
    }
  }
  for (const [uuid, tomb] of actualTombs) {
    if (!expectedTombs.has(uuid)) {
      errors.push(
        `manifest retires anchor #${tomb.id} (${tomb.title}) that is not retired by the source; run npm run map`,
      );
    }
  }

  const expectedMap = renderCodemap({
    config,
    entries: reconciled.entries,
    tombstones: reconciled.tombstones,
  });
  const currentMap = readCodemap(root, config);
  if (!currentMap) {
    errors.push(`${config.paths.codemap} is missing; run npm run map`);
  } else if (normalizeEol(currentMap) !== normalizeEol(expectedMap)) {
    errors.push(`${config.paths.codemap} is stale; run npm run map`);
  }
  return { errors, warnings, entries: reconciled.entries };
}

export function checkChangelogFile(root, config) {
  const abs = path.join(root, config.paths.changelog);
  if (!exists(abs)) {
    return { errors: [`${config.paths.changelog} is missing.`], warnings: [] };
  }
  const result = checkChangelog(readText(abs));
  return { errors: result.errors, warnings: result.warnings };
}

export function runDoctor({
  root,
  config,
  full = false,
  skip = {},
}) {
  const errors = [];
  const warnings = [];
  const checks = [];

  const record = (name, result) => {
    const checkErrors = result.errors || [];
    const checkWarnings = result.warnings || [];
    errors.push(...checkErrors.map((message) => `[${name}] ${message}`));
    warnings.push(...checkWarnings.map((message) => `[${name}] ${message}`));
    checks.push({
      name,
      ok: checkErrors.length === 0,
      errors: checkErrors.length,
      warnings: checkWarnings.length,
    });
  };

  record("node", checkNodeVersion(config));
  let anchorEntries = [];
  if (!skip.anchors) {
    const anchorsResult = checkAnchors(root, config);
    anchorEntries = anchorsResult.entries || [];
    record("anchors", anchorsResult);
  }
  if (!skip.docs) {
    const symbols = scanSymbols(root, config).symbols;
    record("docs", checkDocs({ root, config, entries: anchorEntries, symbols }));
  }
  if (!skip.changelog) record("changelog", checkChangelogFile(root, config));
  if (!skip.symbols) {
    const scan = scanSymbols(root, config);
    const indexCheck = checkSymbolIndex(root, config, scan.symbols);
    record("symbols", {
      errors: [...scan.errors, ...indexCheck.errors],
      warnings: indexCheck.warnings,
    });
  }
  record("syntax", checkSyntax(root, config));
  record("scripts", checkScriptOrder(root, config));
  record("styles", checkStyles(root, config));
  record("node-reference", checkNodeReference(root, config));

  if (full) {
    const verifyAbs = path.join(root, config.checks.verifyScript);
    if (!exists(verifyAbs)) {
      record("verify", { errors: [`${config.checks.verifyScript} is missing.`], warnings: [] });
    } else {
      try {
        execFileSync(process.execPath, [verifyAbs], { stdio: "pipe" });
        record("verify", { errors: [], warnings: [] });
      } catch (error) {
        const stderr = error.stderr ? error.stderr.toString().trim() : error.message;
        record("verify", { errors: [`tools/verify.mjs failed\n${stderr}`], warnings: [] });
      }
    }
  }

  return { errors, warnings, checks };
}

export async function checkAll({ root, config, strict = false }) {
  const errors = [];
  const warnings = [];
  const results = [];

  const add = (name, result) => {
    const resultErrors = result.errors || [];
    const resultWarnings = result.warnings || [];
    errors.push(...resultErrors.map((message) => `[${name}] ${message}`));
    warnings.push(...resultWarnings.map((message) => `[${name}] ${message}`));
    results.push({
      name,
      errors: resultErrors.length,
      warnings: resultWarnings.length,
    });
  };

  const anchorResult = checkAnchors(root, config);
  add("anchors", anchorResult);
  const scan = scanSymbols(root, config);
  add("symbols", checkSymbolIndex(root, config, scan.symbols));
  add("docs", checkDocs({ root, config, entries: anchorResult.entries || [], symbols: scan.symbols }));
  add("changelog", checkChangelogFile(root, config));

  let selftest = { errors: [], warnings: [] };
  try {
    const module = await import("../workspace.selftest.mjs");
    selftest = await module.runSelftest({ quiet: true });
  } catch (error) {
    selftest = { errors: [`selftest failed to load: ${error.message}`], warnings: [] };
  }
  add("selftest", selftest);

  add(
    "doctor",
    runDoctor({
      root,
      config,
      full: false,
      skip: { anchors: true, docs: true, changelog: true, symbols: true },
    }),
  );

  const failed = errors.length > 0 || (strict && warnings.length > 0);
  return { errors, warnings, results, failed };
}
