// Comment-anchor parsing, canonical rewriting and manifest reconciliation.
//
// Canonical header:
//   // @anchor(arch) #12 8f14e45f-ceea-467f-a8b1-2c3d4e5f6a7b | Title | Note
//   // | continuation of the note
//
// IDs are stable integers that are never reused. UUIDs are stable for the life of
// the anchor. Removing an anchor retires it into `tombstones`.
import crypto from "node:crypto";
import path from "node:path";
import {
  detectEol,
  exists,
  hashText,
  normalizeEol,
  readJson,
  readText,
  splitBom,
  writeAtomic,
  writeJson,
} from "./fsutil.mjs";
import { sourceFiles } from "./config.mjs";

const UUID_PATTERN =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

const ANCHOR_RE = new RegExp(
  "^(\\s*)(?:(\\/\\/|\\/\\*|\\*|#|<!--)\\s*)?@anchor" +
    "(?:\\(([A-Za-z][A-Za-z0-9_-]*)\\))?" +
    "(?:\\s+#(\\d+))?" +
    "(?:\\s+(" + UUID_PATTERN + "))?" +
    "\\s*\\|\\s*(.*)$",
);

const CONTINUATION_RE = /^(\s*)(?:\/\/|\/\*|\*|#|<!--)\s*\|\s?(.*)$/;
const UNESCAPED_PIPE_RE = /(^|[^\\])\|/;

export const UUID_RE = new RegExp("^" + UUID_PATTERN + "$", "i");

function stripClosers(value) {
  return String(value)
    .replace(/\s*(?:-->|\*\/)\s*$/, "")
    .replace(/\s+$/, "");
}

export function splitTitleNote(rest) {
  const text = String(rest);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "|" && text[i - 1] !== "\\") {
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
    }
  }
  return [text.trim(), ""];
}

function unescapePipes(value) {
  return String(value).replace(/\\\|/g, "|");
}

function escapePipes(value) {
  return String(value).replace(/\|/g, "\\|");
}

export function anchorHash({ kind, title, note }) {
  return hashText(`${kind}\u0000${title}\u0000${note}`);
}

export function parseAnchorsFromText(text, file) {
  const normalized = normalizeEol(text);
  const lines = normalized.split("\n");
  const anchors = [];
  const errors = [];
  const inFence = new Set();
  if (/\.(md|markdown)$/i.test(file)) {
    let fence = null;
    for (let i = 0; i < lines.length; i++) {
      const match = /^\s*(```+|~~~+)/.exec(lines[i]);
      if (match) {
        if (!fence) fence = match[1][0];
        else if (match[1][0] === fence) fence = null;
        inFence.add(i);
      } else if (fence) {
        inFence.add(i);
      }
    }
  }
  let i = 0;
  while (i < lines.length) {
    if (inFence.has(i)) {
      i++;
      continue;
    }
    const line = lines[i];
    if (!line.includes("@anchor")) {
      i++;
      continue;
    }
    const match = ANCHOR_RE.exec(line);
    if (!match) {
      if (/^\s*(?:\/\/|\/\*|\*|#|<!--)?\s*@anchor\b/.test(line)) {
        errors.push({
          file,
          line: i + 1,
          message: `Malformed anchor (expected "@anchor[(kind)] [#id] [uuid] | Title"): ${line.trim()}`,
        });
      }
      i++;
      continue;
    }

    const indent = match[1] || "";
    const leader = match[2] || "";
    const kind = (match[3] || "").toLowerCase();
    const id = match[4] === undefined ? null : Number(match[4]);
    const uuid = match[5] ? match[5].toLowerCase() : null;
    const [rawTitle, rawInline] = splitTitleNote(stripClosers(match[6]));
    const title = unescapePipes(rawTitle).trim();
    const inlineNote = unescapePipes(rawInline).trim();

    if (!title) {
      errors.push({
        file,
        line: i + 1,
        message: "Anchor is missing a title.",
      });
      i++;
      continue;
    }

    const noteLines = [];
    let endLine = i + 1;
    let j = i + 1;
    while (j < lines.length) {
      if (ANCHOR_RE.test(lines[j])) break;
      const cont = CONTINUATION_RE.exec(lines[j]);
      if (!cont) break;
      noteLines.push(unescapePipes(stripClosers(cont[2])).trimEnd());
      endLine = j + 1;
      j++;
    }

    const note = [inlineNote, ...noteLines.filter(Boolean)].filter(Boolean).join("\n");
    anchors.push({
      file,
      startLine: i + 1,
      endLine,
      kind,
      id,
      uuid,
      title,
      note,
      inlineNote,
      noteLines,
      indent,
      leader,
      hash: anchorHash({ kind, title, note }),
      headerText: line,
    });
    i = j;
  }
  return { anchors, errors };
}

export function composeHeader({
  indent = "",
  leader = "//",
  kind = "note",
  id = null,
  uuid = null,
  title = "",
  inlineNote = "",
}) {
  const close = leader === "<!--" ? " -->" : leader === "/*" ? " */" : "";
  const kindPart = kind ? `(${kind})` : "";
  const idPart = id ? ` #${id}` : "";
  const uuidPart = uuid ? ` ${uuid}` : "";
  const notePart = inlineNote ? ` | ${escapePipes(inlineNote)}` : "";
  const prefix = leader ? `${leader} ` : "";
  return `${indent}${prefix}@anchor${kindPart}${idPart}${uuidPart} | ${escapePipes(title)}${notePart}${close}`;
}

export function emptyManifest() {
  return { version: 1, nextId: 1, anchors: [], tombstones: [] };
}

export function manifestPath(root, config) {
  return path.join(root, config.paths.manifest);
}

export function loadManifest(root, config) {
  const file = manifestPath(root, config);
  const manifest = readJson(file, emptyManifest());
  if (!manifest || typeof manifest !== "object") return emptyManifest();
  return {
    version: 1,
    nextId: Number.isFinite(manifest.nextId) ? manifest.nextId : 1,
    anchors: Array.isArray(manifest.anchors) ? manifest.anchors : [],
    tombstones: Array.isArray(manifest.tombstones) ? manifest.tombstones : [],
  };
}

export function saveManifest(root, config, manifest) {
  return writeJson(manifestPath(root, config), manifest);
}

export function scanAnchors(root, config) {
  const byFile = new Map();
  const errors = [];
  for (const file of sourceFiles(root, config)) {
    let text;
    try {
      text = readText(path.join(root, file));
    } catch (error) {
      errors.push({ file, line: 0, message: `Unable to read file: ${error.message}` });
      continue;
    }
    if (!text.includes(config.anchors.marker)) continue;
    const parsed = parseAnchorsFromText(text, file);
    errors.push(...parsed.errors);
    if (parsed.anchors.length > 0) byFile.set(file, parsed.anchors);
  }
  return { byFile, errors };
}

function sortByFileAndLine(byFile) {
  const files = [...byFile.keys()].sort();
  const result = new Map();
  for (const file of files) {
    const anchors = [...byFile.get(file)].sort((a, b) => a.startLine - b.startLine);
    result.set(file, anchors);
  }
  return result;
}

export function reconcile({ scannedByFile, manifest, config, now }) {
  const stamp = now || new Date().toISOString();
  const errors = [];
  const warnings = [];
  const editsByFile = new Map();
  const knownAnchors = [...(manifest.anchors || [])];
  const tombstones = [...(manifest.tombstones || [])];
  const byUuid = new Map();
  const byId = new Map();
  for (const entry of knownAnchors) {
    if (entry.uuid) byUuid.set(String(entry.uuid).toLowerCase(), entry);
    if (Number.isFinite(entry.id)) byId.set(entry.id, entry);
  }
  const tombByUuid = new Map();
  for (const tomb of tombstones) {
    if (tomb.uuid) tombByUuid.set(String(tomb.uuid).toLowerCase(), tomb);
  }

  const usedIds = new Set();
  for (const entry of knownAnchors) if (Number.isFinite(entry.id)) usedIds.add(entry.id);
  for (const tomb of tombstones) if (Number.isFinite(tomb.id)) usedIds.add(tomb.id);

  let nextId = Number.isFinite(manifest.nextId) ? manifest.nextId : 1;
  while (usedIds.has(nextId)) nextId++;
  const allocate = () => {
    while (usedIds.has(nextId)) nextId++;
    const id = nextId;
    usedIds.add(id);
    nextId++;
    return id;
  };

  const kindDefs = config?.anchors?.kinds || {};
  const defaultKind = config?.anchors?.defaultKind || "note";
  const seenUuids = new Set();
  const revivedTombstones = new Set();
  const entries = [];

  for (const [file, anchors] of sortByFileAndLine(scannedByFile)) {
    for (const anchor of anchors) {
      let id = anchor.id;
      let uuid = anchor.uuid;
      let kind = anchor.kind;
      let previous = null;

      if (kind && !kindDefs[kind]) {
        errors.push(
          `${file}:${anchor.startLine} anchor uses unknown kind "${kind}"; expected one of ${Object.keys(
            kindDefs,
          ).join(", ")}`,
        );
      }
      if (!kind) kind = defaultKind;

      if (uuid && seenUuids.has(uuid)) {
        const oldUuid = uuid;
        uuid = crypto.randomUUID();
        id = allocate();
        warnings.push(
          `${file}:${anchor.startLine} duplicate UUID ${oldUuid} was re-issued as #${id} ${uuid}`,
        );
      } else if (uuid && byUuid.has(uuid)) {
        previous = byUuid.get(uuid);
        id = previous.id;
        if (anchor.id !== null && anchor.id !== id) {
          warnings.push(
            `${file}:${anchor.startLine} UUID ${uuid} belongs to #${id}, not #${anchor.id}`,
          );
        }
      } else if (uuid && tombByUuid.has(uuid)) {
        const tomb = tombByUuid.get(uuid);
        id = tomb.id;
        revivedTombstones.add(uuid);
        warnings.push(
          `${file}:${anchor.startLine} revived retired anchor #${id} (${uuid})`,
        );
      } else if (uuid) {
        if (id !== null && !usedIds.has(id)) {
          usedIds.add(id);
          nextId = Math.max(nextId, id + 1);
        } else {
          id = allocate();
        }
      } else if (id !== null && byId.has(id) && !seenUuids.has(byId.get(id).uuid)) {
        previous = byId.get(id);
        uuid = previous.uuid;
      } else {
        id = allocate();
        uuid = crypto.randomUUID();
      }

      seenUuids.add(uuid);
      const hash = anchorHash({ kind, title: anchor.title, note: anchor.note });
      const unchanged =
        previous &&
        previous.hash === hash &&
        previous.file === file &&
        previous.startLine === anchor.startLine &&
        previous.endLine === anchor.endLine &&
        previous.kind === kind &&
        previous.title === anchor.title &&
        previous.note === anchor.note;

      const entry = {
        id,
        uuid,
        kind,
        file,
        startLine: anchor.startLine,
        endLine: anchor.endLine,
        title: anchor.title,
        note: anchor.note,
        hash,
        createdAt: previous?.createdAt || stamp,
        updatedAt: unchanged ? previous.updatedAt : stamp,
      };
      entries.push(entry);

      const needsHeaderRewrite =
        anchor.id !== id || anchor.uuid !== uuid || anchor.kind !== kind;
      if (needsHeaderRewrite) {
        if (!editsByFile.has(file)) editsByFile.set(file, []);
        editsByFile.get(file).push({
          line: anchor.startLine,
          text: composeHeader({
            indent: anchor.indent,
            leader: anchor.leader,
            kind,
            id,
            uuid,
            title: anchor.title,
            inlineNote: anchor.inlineNote,
          }),
        });
      }
    }
  }

  entries.sort((a, b) => a.id - b.id);

  const seen = new Set(entries.map((entry) => entry.uuid));
  const retired = [];
  for (const entry of knownAnchors) {
    if (seen.has(entry.uuid)) continue;
    if (tombstones.some((tomb) => tomb.uuid === entry.uuid)) continue;
    retired.push({
      id: entry.id,
      uuid: entry.uuid,
      file: entry.file,
      title: entry.title,
      kind: entry.kind,
      removedAt: stamp,
    });
    warnings.push(
      `anchor #${entry.id} ${entry.title} (${entry.file}) is no longer present; retired`,
    );
  }

  const finalTombstones = [
    ...tombstones.filter((tomb) => !revivedTombstones.has(tomb.uuid)),
    ...retired,
  ].sort((a, b) => a.id - b.id);

  const highest = [...usedIds, ...entries.map((entry) => entry.id)].reduce(
    (max, value) => Math.max(max, value),
    0,
  );
  const finalManifest = {
    version: 1,
    nextId: Math.max(nextId, highest + 1, 1),
    anchors: entries,
    tombstones: finalTombstones,
  };

  return {
    entries,
    tombstones: finalTombstones,
    manifest: finalManifest,
    editsByFile,
    errors,
    warnings,
  };
}

export function buildAnchorState(root, config, options = {}) {
  const manifest = options.manifest || loadManifest(root, config);
  const scan = scanAnchors(root, config);
  const reconciled = reconcile({
    scannedByFile: scan.byFile,
    manifest,
    config,
    now: options.now,
  });
  return {
    scan,
    manifest,
    reconciled,
    errors: [...scan.errors.map(formatScanError), ...reconciled.errors],
    warnings: reconciled.warnings,
  };
}

export function formatScanError(item) {
  return item.line
    ? `${item.file}:${item.line} ${item.message}`
    : `${item.file} ${item.message}`;
}

export function applyHeaderEdits(root, editsByFile) {
  const changed = [];
  for (const [file, edits] of editsByFile) {
    const abs = path.join(root, file);
    if (!exists(abs)) continue;
    const original = readText(abs);
    const { bom, text } = splitBom(original);
    const eol = detectEol(text);
    const lines = normalizeEol(text).split("\n");
    const ordered = [...edits].sort((a, b) => b.line - a.line);
    let touched = false;
    for (const edit of ordered) {
      const index = edit.line - 1;
      if (index < 0 || index >= lines.length) continue;
      if (lines[index] !== edit.text) {
        lines[index] = edit.text;
        touched = true;
      }
    }
    if (touched) {
      writeAtomic(abs, bom + lines.join(eol));
      changed.push(file);
    }
  }
  return changed;
}

export function writeAnchorState(root, config, reconciled) {
  const manifestChanged = saveManifest(root, config, reconciled.manifest);
  const changedFiles = applyHeaderEdits(root, reconciled.editsByFile);
  return { manifestChanged, changedFiles };
}

export function findAnchor(entries, reference) {
  const text = String(reference).replace(/^#/, "").toLowerCase();
  return (
    entries.find((entry) => String(entry.id) === text) ||
    entries.find((entry) => String(entry.uuid).toLowerCase() === text) ||
    entries.find((entry) => String(entry.uuid).toLowerCase().startsWith(text)) ||
    null
  );
}

export function removeAnchorFromFile(root, entry) {
  const abs = path.join(root, entry.file);
  const original = readText(abs);
  const { bom, text } = splitBom(original);
  const eol = detectEol(text);
  const lines = normalizeEol(text).split("\n");
  const start = entry.startLine - 1;
  const end = entry.endLine - 1;
  if (start < 0 || end >= lines.length) {
    throw new Error(
      `Anchor #${entry.id} location ${entry.file}:${entry.startLine}-${entry.endLine} is out of range; run map first.`,
    );
  }
  lines.splice(start, end - start + 1);
  writeAtomic(abs, bom + lines.join(eol));
  return entry.file;
}

export function leaderForFile(file) {
  if (/\.(js|mjs|cjs|scss|sass|less)$/i.test(file)) return "//";
  if (/\.css$/i.test(file)) return "/*";
  if (/\.(md|html?|xml|svg)$/i.test(file)) return "<!--";
  return "#";
}

export function insertAnchor(root, file, options = {}) {
  const abs = path.join(root, file);
  if (!exists(abs)) throw new Error(`File not found: ${file}`);
  const original = readText(abs);
  const { bom, text } = splitBom(original);
  const eol = detectEol(text);
  const lines = normalizeEol(text).split("\n");
  const leader = leaderForFile(file);
  const kind = options.kind || "note";
  const header = composeHeader({
    indent: "",
    leader,
    kind,
    id: null,
    uuid: null,
    title: options.title || "Untitled anchor",
    inlineNote: options.note || "",
  });
  const requested = options.line ? Number(options.line) : 1;
  let index = Math.max(0, Math.min(lines.length, requested - 1));
  if (!options.line && lines[0] && lines[0].startsWith("#!")) index = 1;
  if (!options.line && /\.(html?|xml|svg)$/i.test(file) && /^<!doctype/i.test(lines[0] || "")) {
    index = 1;
  }
  lines.splice(index, 0, header);
  writeAtomic(abs, bom + lines.join(eol));
  return { file, line: index + 1 };
}

export function todoAnchors(entries) {
  const openKinds = new Set(["todo", "fixme", "risk"]);
  return entries.filter((entry) => openKinds.has(entry.kind));
}

export function anchorSummary(entries) {
  const summary = new Map();
  for (const entry of entries) {
    summary.set(entry.kind, (summary.get(entry.kind) || 0) + 1);
  }
  return summary;
}
