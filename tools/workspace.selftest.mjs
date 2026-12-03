// In-memory self-tests for the workspace framework (no fixtures on disk).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  composeHeader,
  emptyManifest,
  insertAnchor,
  parseAnchorsFromText,
  reconcile,
  removeAnchorFromFile,
} from "./lib/anchors.mjs";
import { renderCodemap } from "./lib/codemap.mjs";
import { addEntry, check as checkChangelog, release } from "./lib/changelog.mjs";
import { globToRegExp, normalizeEol } from "./lib/fsutil.mjs";
import { readBlock, replaceBlock } from "./lib/docs-lib.mjs";
import { extractSymbolsFromText } from "./lib/symbols.mjs";

const TEST_CONFIG = {
  anchors: {
    marker: "@anchor",
    defaultKind: "note",
    kinds: {
      note: { label: "Note" },
      arch: { label: "Architecture" },
      todo: { label: "Todo" },
    },
  },
  codemap: {
    includeKindViews: true,
    includeOpenItems: true,
    includeTombstones: true,
  },
};

function scanMap(entries, file) {
  const map = new Map();
  map.set(file, entries);
  return map;
}

export async function runSelftest(options = {}) {
  let passed = 0;
  let failed = 0;
  const errors = [];

  const test = (name, fn) => {
    try {
      fn();
      passed++;
    } catch (error) {
      failed++;
      errors.push(`${name}: ${error.message}`);
    }
  };

  test("parses a canonical anchor", () => {
    const uuid = crypto.randomUUID();
    const text = [
      "// @anchor(arch) #12 " + uuid + " | Pin registry | One source of truth.",
      "// | Second line of the note.",
      "const x = 1;",
    ].join("\n");
    const { anchors, errors: parseErrors } = parseAnchorsFromText(text, "src/js/nodes.js");
    assert.equal(parseErrors.length, 0);
    assert.equal(anchors.length, 1);
    const anchor = anchors[0];
    assert.equal(anchor.id, 12);
    assert.equal(anchor.uuid, uuid);
    assert.equal(anchor.kind, "arch");
    assert.equal(anchor.title, "Pin registry");
    assert.equal(anchor.note, "One source of truth.\nSecond line of the note.");
    assert.equal(anchor.startLine, 1);
    assert.equal(anchor.endLine, 2);
  });

  test("ignores anchors inside code strings", () => {
    const text = ['const text = "// @anchor(arch) | fake | nope";', "// @anchor(note) | real | yes"].join(
      "\n",
    );
    const { anchors } = parseAnchorsFromText(text, "x.js");
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0].title, "real");
  });

  test("flags malformed anchors", () => {
    const { errors: parseErrors } = parseAnchorsFromText(
      "// @anchor(arch) #1 not-a-uuid | Broken",
      "x.js",
    );
    assert.equal(parseErrors.length, 1);
  });

  test("composeHeader round-trips escaped pipes", () => {
    const uuid = crypto.randomUUID();
    const header = composeHeader({
      indent: "  ",
      leader: "//",
      kind: "note",
      id: 4,
      uuid,
      title: "a | b",
      inlineNote: "c | d",
    });
    const { anchors, errors: parseErrors } = parseAnchorsFromText(header, "x.js");
    assert.equal(parseErrors.length, 0);
    assert.equal(anchors[0].title, "a | b");
    assert.equal(anchors[0].inlineNote, "c | d");
    assert.equal(anchors[0].id, 4);
    assert.equal(anchors[0].uuid, uuid);
  });

  test("reconcile allocates IDs and UUIDs", () => {
    const { anchors } = parseAnchorsFromText(
      "// @anchor(arch) | Missing identity | Needs injection",
      "src/js/util.js",
    );
    const result = reconcile({
      scannedByFile: scanMap(anchors, "src/js/util.js"),
      manifest: emptyManifest(),
      config: TEST_CONFIG,
      now: "2026-01-01T00:00:00.000Z",
    });
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].id, 1);
    assert.match(result.entries[0].uuid, /^[0-9a-f-]{36}$/);
    const edits = result.editsByFile.get("src/js/util.js");
    assert.equal(edits.length, 1);
    assert.match(edits[0].text, /@anchor\(arch\) #1 [0-9a-f-]{36} \| Missing identity \| Needs injection/);
  });

  test("reconcile re-issues duplicate UUIDs", () => {
    const uuid = crypto.randomUUID();
    const a = parseAnchorsFromText(`// @anchor(arch) #5 ${uuid} | First | one`, "a.js").anchors;
    const b = parseAnchorsFromText(`// @anchor(arch) #5 ${uuid} | Copy | two`, "b.js").anchors;
    const manifest = {
      version: 1,
      nextId: 6,
      anchors: [
        {
          id: 5,
          uuid,
          kind: "arch",
          file: "a.js",
          startLine: 1,
          endLine: 1,
          title: "First",
          note: "one",
          hash: "old",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      tombstones: [],
    };
    const scanned = new Map([
      ["a.js", a],
      ["b.js", b],
    ]);
    const result = reconcile({
      scannedByFile: scanned,
      manifest,
      config: TEST_CONFIG,
      now: "2026-02-01T00:00:00.000Z",
    });
    assert.equal(result.entries.length, 2);
    const copy = result.entries.find((entry) => entry.title === "Copy");
    assert.notEqual(copy.uuid, uuid);
    assert.equal(copy.id, 6);
    assert.ok(result.warnings.some((warning) => warning.includes("duplicate UUID")));
  });

  test("reconcile tombstones removed anchors", () => {
    const uuid = crypto.randomUUID();
    const manifest = {
      version: 1,
      nextId: 8,
      anchors: [
        {
          id: 7,
          uuid,
          kind: "arch",
          file: "gone.js",
          startLine: 1,
          endLine: 1,
          title: "Gone",
          note: "",
          hash: "x",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      tombstones: [],
    };
    const result = reconcile({
      scannedByFile: new Map(),
      manifest,
      config: TEST_CONFIG,
      now: "2026-03-01T00:00:00.000Z",
    });
    assert.equal(result.entries.length, 0);
    assert.equal(result.tombstones.length, 1);
    assert.equal(result.tombstones[0].id, 7);
    assert.ok(result.warnings.some((warning) => warning.includes("retired")));
  });

  test("CODEMAP rendering is deterministic", () => {
    const uuid = crypto.randomUUID();
    const entries = [
      {
        id: 1,
        uuid,
        kind: "arch",
        file: "src/js/a.js",
        startLine: 2,
        endLine: 3,
        title: "A | title",
        note: "line one\nline two",
      },
    ];
    const first = renderCodemap({ config: TEST_CONFIG, entries, tombstones: [] });
    const second = renderCodemap({ config: TEST_CONFIG, entries, tombstones: [] });
    assert.equal(first, second);
    assert.match(first, /CODEMAP/);
    assert.match(first, /A \\\| title/);
    assert.match(first, /line one<br>line two/);
  });

  test("docs blocks replace and read", () => {
    const text = [
      "before",
      "<!-- workspace:tree:begin -->",
      "old",
      "<!-- workspace:tree:end -->",
      "after",
    ].join("\n");
    const updated = replaceBlock(text, "tree", "new");
    assert.ok(updated);
    assert.equal(readBlock(updated, "tree"), "new");
    assert.equal(replaceBlock(text, "missing", "x"), null);
  });

  test("changelog add, dedupe and release", () => {
    let text = "## [Unreleased]\n\n### Added\n\n- one\n";
    const added = addEntry(text, { category: "Changed", message: "two" });
    text = added.text;
    assert.match(text, /### Changed\n\n- two/);
    const duplicate = addEntry(text, { category: "Changed", message: "two" });
    assert.equal(duplicate.duplicate, true);
    const released = release(text, { version: "1.2.3", date: "2026-04-01" });
    assert.match(released.text, /## \[1\.2\.3\] - 2026-04-01/);
    assert.match(released.text, /## \[Unreleased\]/);
    const check = checkChangelog(released.text);
    assert.deepEqual(check.errors, []);
  });

  test("changelog rejects unknown categories", () => {
    assert.throws(
      () => addEntry("## [Unreleased]\n", { category: "Nope", message: "x" }),
      /Unknown changelog category/,
    );
  });

  test("glob matching handles ** and *", () => {
    assert.equal(globToRegExp("src/**/*.js").test("src/js/main.js"), true);
    assert.equal(globToRegExp("src/**/*.js").test("src/main.js"), true);
    assert.equal(globToRegExp("src/**/*.js").test("src/js/main.css"), false);
    assert.equal(globToRegExp("**/*.md").test("README.md"), true);
    assert.equal(globToRegExp("src/css/*.css").test("src/css/style-base.css"), true);
    assert.equal(globToRegExp("src/css/*.css").test("src/css/nested/a.css"), false);
  });

  test("symbol extraction finds top-level declarations only", () => {
    const text = [
      "function alpha() {}",
      "const beta = 1, gamma = 2;",
      "class Delta {}",
      "  function nested() {}",
    ].join("\n");
    const symbols = extractSymbolsFromText(text, "x.js");
    assert.deepEqual(
      symbols.map((symbol) => symbol.name),
      ["alpha", "beta", "gamma", "Delta"],
    );
  });

  test("insertAnchor keeps the HTML doctype first", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodegroid-workspace-"));
    try {
      const file = "index.html";
      fs.writeFileSync(path.join(dir, file), "<!doctype html>\n<html></html>\n", "utf8");
      insertAnchor(dir, file, { kind: "arch", title: "Shell", note: "" });
      const text = fs.readFileSync(path.join(dir, file), "utf8");
      assert.ok(text.startsWith("<!doctype html>\n<!-- @anchor"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("line endings and whitespace normalize", () => {
    assert.equal(normalizeEol("a\r\nb\rc"), "a\nb\nc");
  });

  test("insertAnchor and removeAnchorFromFile round-trip", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nodegroid-workspace-"));
    try {
      const file = "sample.js";
      const original = "const x = 1;\n";
      fs.writeFileSync(path.join(dir, file), original, "utf8");
      const inserted = insertAnchor(dir, file, {
        kind: "todo",
        title: "Round trip",
        note: "temporary",
      });
      const text = fs.readFileSync(path.join(dir, file), "utf8");
      assert.match(text, /@anchor\(todo\) \| Round trip \| temporary/);
      const parsed = parseAnchorsFromText(text, file).anchors;
      assert.equal(parsed.length, 1);
      assert.equal(parsed[0].startLine, inserted.line);
      removeAnchorFromFile(dir, parsed[0]);
      assert.equal(fs.readFileSync(path.join(dir, file), "utf8"), original);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  if (!options.quiet) {
    console.log(`\nSelftest: ${passed} passed, ${failed} failed`);
    for (const message of errors) console.log("  ✗ " + message);
  }
  return { passed, failed, errors };
}

if (process.argv[1] && process.argv[1].endsWith("workspace.selftest.mjs")) {
  runSelftest().then((result) => {
    process.exitCode = result.failed > 0 ? 1 : 0;
  });
}
