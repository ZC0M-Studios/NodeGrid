// Documentation automation: generated README blocks, audits, tracked-file
// freshness, the docs hub and the document template.
import path from "node:path";
import {
  countLines,
  detectEol,
  exists,
  hashText,
  listDirs,
  normalizeEol,
  posix,
  readJson,
  readText,
  writeAtomic,
  writeIfChanged,
  writeJson,
  walkFiles,
} from "./fsutil.mjs";
import { isGeneratedDoc, sourceFiles } from "./config.mjs";

const BLOCK_BEGIN = (name) => `<!-- workspace:${name}:begin -->`;
const BLOCK_END = (name) => `<!-- workspace:${name}:end -->`;

export function replaceBlock(text, name, body) {
  const eol = detectEol(text);
  const normalized = normalizeEol(text);
  const begin = BLOCK_BEGIN(name);
  const end = BLOCK_END(name);
  const start = normalized.indexOf(begin);
  const finish = normalized.indexOf(end, start === -1 ? 0 : start + begin.length);
  if (start === -1 || finish === -1) return null;
  const content = String(body).replace(/\r\n/g, "\n").trim();
  const replacement = `${begin}\n\n${content}\n\n${end}`;
  return normalized.slice(0, start) + replacement + normalized.slice(finish + end.length);
}

export function readBlock(text, name) {
  const normalized = normalizeEol(text);
  const begin = BLOCK_BEGIN(name);
  const end = BLOCK_END(name);
  const start = normalized.indexOf(begin);
  const finish = normalized.indexOf(end, start === -1 ? 0 : start + begin.length);
  if (start === -1 || finish === -1) return null;
  return normalized.slice(start + begin.length, finish).trim();
}

export function renderTree(root, config) {
  const files = walkFiles(root, { exclude: config.scan.exclude, maxFileBytes: 0 });
  const dirs = listDirs(root, { exclude: config.scan.exclude });
  const tree = { name: config.project.name + "/", dirs: new Map(), files: [] };

  const ensure = (rel) => {
    let node = tree;
    for (const part of rel.split("/")) {
      if (!node.dirs.has(part)) {
        node.dirs.set(part, { name: part + "/", dirs: new Map(), files: [] });
      }
      node = node.dirs.get(part);
    }
    return node;
  };

  for (const dir of dirs) ensure(dir);
  for (const file of files) {
    const parts = file.split("/");
    const parent = parts.slice(0, -1).join("/");
    const node = parent ? ensure(parent) : tree;
    node.files.push(parts[parts.length - 1]);
  }

  const lines = [];
  const renderNode = (node, prefix, isRoot) => {
    const children = [];
    for (const [name, dir] of [...node.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      children.push({ name: dir.name, node: dir, type: "dir" });
    }
    for (const file of [...node.files].sort()) {
      children.push({ name: file, type: "file" });
    }
    children.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    children.forEach((child, index) => {
      const last = index === children.length - 1;
      lines.push(prefix + (last ? "└── " : "├── ") + child.name);
      if (child.node) {
        renderNode(child.node, prefix + (last ? "    " : "│   "), false);
      }
    });
  };

  lines.push(config.project.name + "/");
  renderNode(tree, "", true);
  return "```text\n" + lines.join("\n") + "\n```";
}

export function parseScriptTags(html) {
  const tags = [];
  const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = re.exec(html))) {
    tags.push(match[1].replace(/^\.\//, ""));
  }
  return tags;
}

export function renderScripts(root, config) {
  const abs = path.join(root, config.paths.indexHtml);
  if (!exists(abs)) return "_index.html not found._";
  const tags = parseScriptTags(readText(abs));
  if (tags.length === 0) return "_No script tags found._";
  return tags.map((tag, index) => `${index + 1}. \`${tag}\``).join("\n");
}

function extractNodeTypeCount(root) {
  const abs = path.join(root, "src", "js", "nodes.js");
  if (!exists(abs)) return 0;
  const text = readText(abs);
  const block = /const NODE_DEFS\s*=\s*\{([\s\S]*?)\n\};/.exec(text);
  const body = block ? block[1] : text;
  const matches = body.match(/^ {2}[A-Za-z_][A-Za-z0-9_]*\s*:\s*\{/gm);
  return matches ? matches.length : 0;
}

export function renderStats({ root, config, entries, symbols }) {
  const files = sourceFiles(root, config);
  const codeFiles = files.filter((file) => /\.(js|mjs|cjs|scss|css|html)$/.test(file));
  let codeLines = 0;
  for (const file of codeFiles) {
    try {
      codeLines += countLines(readText(path.join(root, file)));
    } catch {
      /* ignore unreadable file */
    }
  }
  const docs = files.filter((file) => file.endsWith(".md"));
  const nodes = extractNodeTypeCount(root);
  const kinds = new Map();
  for (const entry of entries) kinds.set(entry.kind, (kinds.get(entry.kind) || 0) + 1);
  const kindText =
    [...kinds.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => `${kind} ${count}`)
      .join(", ") || "none";

  return [
    "| Metric | Value |",
    "| --- | ---: |",
    `| Source files scanned | ${files.length} |`,
    `| Code files | ${codeFiles.length} |`,
    `| Code lines | ${codeLines.toLocaleString("en-US")} |`,
    `| Static node definitions | ${nodes} |`,
    `| Top-level symbols | ${symbols.length} |`,
    `| Comment anchors | ${entries.length} (${kindText}) |`,
    `| Markdown docs | ${docs.length} |`,
  ].join("\n");
}

export function renderAnchorBlock({ config, entries }) {
  const openKinds = new Set(["todo", "fixme", "risk"]);
  const open = entries.filter((entry) => openKinds.has(entry.kind));
  const kinds = new Map();
  for (const entry of entries) kinds.set(entry.kind, (kinds.get(entry.kind) || 0) + 1);
  const lines = [];
  lines.push(
    `${entries.length} indexed anchors. The full catalog lives in [CODEMAP.md](CODEMAP.md).`,
  );
  lines.push("");
  lines.push("| Kind | Count |");
  lines.push("| --- | ---: |");
  for (const kind of Object.keys(config.anchors.kinds)) {
    if (!kinds.has(kind)) continue;
    lines.push(`| ${config.anchors.kinds[kind].label || kind} | ${kinds.get(kind)} |`);
  }
  if (open.length > 0) {
    lines.push("");
    lines.push("**Open items**");
    lines.push("");
    for (const entry of open.slice(0, 10)) {
      lines.push(
        `- \`#${entry.id}\` ${entry.title} — \`${entry.file}:${entry.startLine}\``,
      );
    }
    if (open.length > 10) {
      lines.push(`- …and ${open.length - 10} more in [CODEMAP.md](CODEMAP.md).`);
    }
  }
  return lines.join("\n");
}

export function buildReadmeBlocks({ root, config, entries, symbols }) {
  return {
    stats: renderStats({ root, config, entries, symbols }),
    tree: renderTree(root, config),
    scripts: renderScripts(root, config),
    anchors: renderAnchorBlock({ config, entries }),
  };
}

export function readmeSection() {
  return [
    "## Workspace map",
    "",
    "Generated by the dependency-free workspace framework. Refresh with",
    "`npm run docs`; verify in CI with `npm run docs:check`.",
    "",
    BLOCK_BEGIN("stats"),
    "",
    "_Run `npm run docs` to populate._",
    "",
    BLOCK_END("stats"),
    "",
    "### Repository layout",
    "",
    BLOCK_BEGIN("tree"),
    "",
    "_Run `npm run docs` to populate._",
    "",
    BLOCK_END("tree"),
    "",
    "### Script load order",
    "",
    "Later scripts depend on globals from earlier ones — keep this order.",
    "",
    BLOCK_BEGIN("scripts"),
    "",
    "_Run `npm run docs` to populate._",
    "",
    BLOCK_END("scripts"),
    "",
    "### Anchor index",
    "",
    BLOCK_BEGIN("anchors"),
    "",
    "_Run `npm run docs` to populate._",
    "",
    BLOCK_END("anchors"),
    "",
  ].join("\n");
}

export function syncReadme({ root, config, entries, symbols, init = false }) {
  const abs = path.join(root, config.paths.readme);
  if (!exists(abs)) {
    return { errors: [`${config.paths.readme} is missing.`], warnings: [], changed: false };
  }
  const original = readText(abs);
  const eol = detectEol(original);
  let normalized = normalizeEol(original);
  const blocks = buildReadmeBlocks({ root, config, entries, symbols });
  const missing = [];

  for (const name of config.docs.blocks) {
    const replaced = replaceBlock(normalized, name, blocks[name]);
    if (replaced === null) missing.push(name);
    else normalized = replaced;
  }

  if (missing.length > 0) {
    if (!init) {
      return {
        errors: [
          `${config.paths.readme} is missing generated block(s): ${missing.join(
            ", ",
          )}. Run \`npm run ws -- docs sync --init\` to append the Workspace map section.`,
        ],
        warnings: [],
        changed: false,
      };
    }
    normalized = normalized.replace(/\s*$/, "\n\n") + readmeSection() + "\n";
    for (const name of config.docs.blocks) {
      const replaced = replaceBlock(normalized, name, blocks[name]);
      if (replaced !== null) normalized = replaced;
    }
  }

  const output = normalized.replace(/\n/g, eol);
  const changed = writeIfChanged(abs, output);
  return { errors: [], warnings: [], changed };
}

export function parseFrontMatter(text) {
  const normalized = normalizeEol(text);
  if (!normalized.startsWith("---\n")) {
    return { data: {}, body: normalized, hasFrontMatter: false };
  }
  const end = normalized.indexOf("\n---", 3);
  if (end === -1) return { data: {}, body: normalized, hasFrontMatter: false };
  const header = normalized.slice(4, end);
  const body = normalized.slice(end + 4).replace(/^\n+/, "");
  const data = {};
  for (const line of header.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const index = line.indexOf(":");
    if (index === -1) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (/^\[.*\]$/.test(value)) {
      value = value
        .slice(1, -1)
        .split(",")
        .map((item) => item.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }
    data[key] = value;
  }
  return { data, body, hasFrontMatter: true };
}

export function collectHeadings(root, config) {
  const headings = [];
  for (const file of sourceFiles(root, config)) {
    if (!file.endsWith(".md")) continue;
    if (isGeneratedDoc(file, config)) continue;
    const text = normalizeEol(readText(path.join(root, file)));
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (match) {
        headings.push({
          file,
          line: index + 1,
          level: match[1].length,
          title: match[2],
        });
      }
    });
  }
  return headings;
}

function docsStatePath(root, config) {
  return path.join(root, config.paths.docsState);
}

export function loadDocsState(root, config) {
  return readJson(docsStatePath(root, config), { version: 1, docs: {} });
}

export function saveDocsState(root, config, state) {
  return writeJson(docsStatePath(root, config), state);
}

function hashTrackedFiles(root, tracks) {
  const hashes = {};
  for (const track of tracks) {
    const abs = path.join(root, track);
    if (!exists(abs)) continue;
    hashes[track] = hashText(readText(abs));
  }
  return hashes;
}

function normalizeTracks(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function collectDocMetadata(root, config) {
  const docs = [];
  for (const file of sourceFiles(root, config)) {
    if (!file.endsWith(".md") || isGeneratedDoc(file, config)) continue;
    if (!file.startsWith(config.paths.docsDir + "/")) continue;
    const original = readText(path.join(root, file));
    const parsed = parseFrontMatter(original);
    docs.push({
      file,
      title: parsed.data.title || path.basename(file, ".md"),
      status: parsed.data.status || "active",
      lastReviewed: parsed.data.last_reviewed || "",
      tracks: normalizeTracks(parsed.data.tracks),
      hasFrontMatter: parsed.hasFrontMatter,
      data: parsed.data,
    });
  }
  return docs.sort((a, b) => a.file.localeCompare(b.file));
}

export function syncDocsState(root, config, options = {}) {
  const state = loadDocsState(root, config);
  const docs = collectDocMetadata(root, config);
  const today = new Date().toISOString().slice(0, 10);
  const next = { version: 1, docs: {} };
  for (const doc of docs) {
    const previous = state.docs?.[doc.file] || {};
    const touch = options.touchAll || (options.touch || []).includes(doc.file);
    const currentHashes = hashTrackedFiles(root, doc.tracks);
    const hashes = {};
    for (const track of doc.tracks) {
      if (touch || !previous.hashes || previous.hashes[track] === undefined) {
        hashes[track] = currentHashes[track];
      } else {
        hashes[track] = previous.hashes[track];
      }
    }
    next.docs[doc.file] = {
      title: doc.title,
      status: doc.status,
      lastReviewed: touch ? today : doc.lastReviewed || previous.lastReviewed || "",
      tracks: doc.tracks,
      hashes,
    };
  }
  const changed = writeJson(docsStatePath(root, config), next);
  return { changed, state: next, docs };
}

export function checkMarkdownLinks(root, file, errors) {
  const abs = path.join(root, file);
  if (!exists(abs)) return;
  const normalized = normalizeEol(readText(abs));
  const linkRe = /(^|[^!])\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
  let match;
  while ((match = linkRe.exec(normalized))) {
    let target = match[2].replace(/^<|>$/g, "");
    if (/^(?:[a-z]+:)?\/\//i.test(target) || /^(?:mailto|tel|data):/i.test(target)) {
      continue;
    }
    if (target.startsWith("#")) continue;
    target = target.split("#")[0];
    if (!target || target.includes("*")) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      decoded = target;
    }
    const resolved = path.resolve(path.dirname(abs), decoded);
    if (!exists(resolved)) {
      errors.push(`${file}: broken link "${target}"`);
    }
  }
}

export function auditDocs({ root, config, entries = [] }) {
  const errors = [];
  const warnings = [];
  const state = loadDocsState(root, config);
  const files = sourceFiles(root, config).filter((file) => file.endsWith(".md"));
  const packageAbs = path.join(root, "package.json");
  const scripts = exists(packageAbs)
    ? Object.keys(readJson(packageAbs, {}).scripts || {})
    : [];
  const today = new Date();
  const staleDays = config.docs.staleDays || 90;

  for (const file of files) {
    const abs = path.join(root, file);
    const text = readText(abs);
    const normalized = normalizeEol(text);
    const required = config.docs.requiredHeadings?.[file] || [];
    for (const heading of required) {
      if (!normalized.includes(heading)) {
        errors.push(`${file}: missing required heading "${heading}"`);
      }
    }

    checkMarkdownLinks(root, file, errors);

    const pathRe = /`([A-Za-z0-9_.@\-/]+\.(?:js|mjs|cjs|css|scss|html|json|md|yml|yaml|sh))`/g;
    let match;
    while ((match = pathRe.exec(normalized))) {
      const target = match[1];
      if (target.includes("*") || /^(?:https?:)?\/\//.test(target)) continue;
      if (!target.includes("/")) continue;
      if (!exists(path.join(root, target))) {
        warnings.push(`${file}: referenced path "${target}" does not exist`);
      }
    }

    const scriptRe = /npm run ([A-Za-z0-9:_-]+)/g;
    while ((match = scriptRe.exec(normalized))) {
      if (!scripts.includes(match[1])) {
        warnings.push(`${file}: mentions "npm run ${match[1]}" but package.json has no such script`);
      }
    }

    if (file.startsWith(config.paths.docsDir + "/")) {
      const parsed = parseFrontMatter(text);
      if (!parsed.hasFrontMatter) {
        warnings.push(`${file}: missing front-matter (title, status, last_reviewed, tracks)`);
      } else {
        const data = parsed.data;
        if (!data.title) warnings.push(`${file}: front-matter is missing "title"`);
        if (!data.last_reviewed) {
          warnings.push(`${file}: front-matter is missing "last_reviewed"`);
        } else {
          const reviewed = new Date(data.last_reviewed + "T00:00:00Z");
          if (!Number.isNaN(reviewed.getTime())) {
            const ageDays = Math.floor((today - reviewed) / 86400000);
            if (ageDays > staleDays) {
              warnings.push(
                `${file}: last reviewed ${data.last_reviewed} (${ageDays} days ago; threshold ${staleDays})`,
              );
            }
          } else {
            warnings.push(`${file}: last_reviewed "${data.last_reviewed}" is not a date`);
          }
        }
        const tracks = normalizeTracks(data.tracks);
        const previous = state.docs?.[file];
        if (tracks.length > 0) {
          if (!previous) {
            warnings.push(`${file}: no docs state recorded; run npm run ws -- docs sync --touch`);
          } else {
            const hashes = hashTrackedFiles(root, tracks);
            for (const [track, hash] of Object.entries(hashes)) {
              if (previous.hashes?.[track] && previous.hashes[track] !== hash) {
                warnings.push(
                  `${file}: stale — tracked file "${track}" changed since last review`,
                );
              }
            }
            for (const track of tracks) {
              if (!exists(path.join(root, track))) {
                warnings.push(`${file}: tracks missing file "${track}"`);
              }
            }
          }
        }
      }
    }
  }

  const mentionedAnchors = new Set();
  for (const file of files) {
    const text = normalizeEol(readText(path.join(root, file)));
    const re = /\banchor\s+#(\d+)/gi;
    let match;
    while ((match = re.exec(text))) mentionedAnchors.add(Number(match[1]));
  }
  const validAnchors = new Set(entries.map((entry) => entry.id));
  for (const id of mentionedAnchors) {
    if (!validAnchors.has(id)) {
      warnings.push(`Documentation references anchor #${id}, which is not in CODEMAP`);
    }
  }

  return { errors, warnings, state };
}

export function renderDocsHub({ config, docs, state }) {
  const generated = new Set([
    config.paths.docsHub,
    config.paths.statusDoc,
    config.paths.symbolIndexDoc,
    config.paths.codemap,
  ]);
  const lines = [];
  lines.push("# Documentation");
  lines.push("");
  lines.push("<!-- Generated by `npm run ws -- docs index`. Do not edit by hand. -->");
  lines.push("");
  lines.push("Start with the workspace framework, then follow the topic you need.");
  lines.push("");
  lines.push("## Guides");
  lines.push("");
  lines.push("| Document | Status | Reviewed | What it covers |");
  lines.push("| --- | --- | --- | --- |");
  for (const entry of config.docs.hub || []) {
    const href = entry.path.startsWith(config.paths.docsDir + "/")
      ? entry.path.slice(config.paths.docsDir.length + 1)
      : "../" + entry.path;
    lines.push(
      `| [${entry.title}](${href}) | — | — | ${String(entry.description || "").replace(
        /\|/g,
        "\\|",
      )} |`,
    );
  }
  for (const doc of docs) {
    if (generated.has(doc.file)) continue;
    const meta = state.docs?.[doc.file] || {};
    const tracks = (meta.tracks || doc.tracks || []).join(", ");
    const href = doc.file.startsWith(config.paths.docsDir + "/")
      ? doc.file.slice(config.paths.docsDir.length + 1)
      : "../" + doc.file;
    lines.push(
      `| [${doc.title}](${href}) | ${doc.status || meta.status || "active"} | ${
        doc.lastReviewed || meta.lastReviewed || "—"
      } | ${tracks ? "Tracks: " + tracks.replace(/\|/g, "\\|") : "—"} |`,
    );
  }
  lines.push("");
  lines.push("## Generated reports");
  lines.push("");
  lines.push(
    `- [Status](STATUS.md) — metrics, open anchors and trend deltas (npm run ws -- snapshot)`,
  );
  lines.push(
    `- [Symbol index](SYMBOL_INDEX.md) — every top-level declaration (npm run index)`,
  );
  lines.push(`- [Code map](../CODEMAP.md) — anchor catalog (npm run map)`);
  lines.push("");
  return lines.join("\n");
}

export function writeDocsHub({ root, config, docs, state }) {
  const abs = path.join(root, config.paths.docsHub);
  const content = renderDocsHub({ config, docs, state });
  return writeIfChanged(abs, content);
}

export function newDocContent(title, tracks) {
  const date = new Date().toISOString().slice(0, 10);
  const trackValue = tracks && tracks.length > 0 ? `[${tracks.join(", ")}]` : "[]";
  return [
    "---",
    `title: "${String(title).replace(/"/g, '\\"')}"`,
    "status: draft",
    `last_reviewed: ${date}`,
    `tracks: ${trackValue}`,
    "---",
    "",
    `# ${title}`,
    "",
    "## Overview",
    "",
    "Describe the problem this document solves and who should read it.",
    "",
    "## Details",
    "",
    "Add the implementation notes, decisions and links that matter.",
    "",
    "## Verification",
    "",
    "List the commands or checks that prove the document matches the code.",
    "",
  ].join("\n");
}

export function checkDocs({ root, config, entries, symbols }) {
  const errors = [];
  const warnings = [];
  const audit = auditDocs({ root, config, entries });
  errors.push(...audit.errors);
  warnings.push(...audit.warnings);

  const readmeAbs = path.join(root, config.paths.readme);
  if (exists(readmeAbs)) {
    const text = readText(readmeAbs);
    const blocks = buildReadmeBlocks({ root, config, entries, symbols });
    for (const name of config.docs.blocks) {
      const current = readBlock(text, name);
      if (current === null) {
        errors.push(`${config.paths.readme}: missing generated block "${name}"`);
      } else if (current !== blocks[name].trim()) {
        errors.push(
          `${config.paths.readme}: block "${name}" is stale; run npm run docs`,
        );
      }
    }
  } else {
    errors.push(`${config.paths.readme} is missing.`);
  }

  const hubAbs = path.join(root, config.paths.docsHub);
  if (!exists(hubAbs)) {
    warnings.push(`${config.paths.docsHub} is missing; run npm run ws -- docs index`);
  } else {
    const docs = collectDocMetadata(root, config);
    const expected = renderDocsHub({ config, docs, state: audit.state });
    if (normalizeEol(readText(hubAbs)) !== normalizeEol(expected)) {
      errors.push(`${config.paths.docsHub} is stale; run npm run ws -- docs index`);
    }
    checkMarkdownLinks(root, config.paths.docsHub, errors);
  }

  return { errors, warnings, state: audit.state };
}

export function createDoc(root, config, relativePath, options = {}) {
  const rel = posix(relativePath).replace(/^\/+/, "");
  const fullRel = rel.endsWith(".md") ? rel : rel + ".md";
  if (!fullRel.startsWith(config.paths.docsDir + "/")) {
    throw new Error(
      `New docs must live under ${config.paths.docsDir}/ (got "${fullRel}").`,
    );
  }
  const abs = path.join(root, fullRel);
  if (exists(abs)) throw new Error(`${fullRel} already exists.`);
  const title =
    options.title ||
    path.basename(fullRel, ".md").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const templateAbs = path.join(root, config.paths.templates, "doc.md");
  let content = newDocContent(title, options.tracks || []);
  if (exists(templateAbs)) {
    const date = new Date().toISOString().slice(0, 10);
    const tracks = options.tracks && options.tracks.length > 0 ? `[${options.tracks.join(", ")}]` : "[]";
    content = readText(templateAbs)
      .replace(/title:\s*".*"/, `title: "${String(title).replace(/"/g, '\\"')}"`)
      .replace(/last_reviewed:\s*\d{4}-\d{2}-\d{2}/, `last_reviewed: ${date}`)
      .replace(/tracks:\s*\[.*\]/, `tracks: ${tracks}`)
      .replace(/^#\s+Document title$/m, `# ${title}`);
  }
  writeAtomic(abs, content);
  return fullRel;
}
