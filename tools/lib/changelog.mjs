// Keep-a-Changelog parser and editor.
import { detectEol, normalizeEol } from "./fsutil.mjs";

export const CATEGORIES = ["Added", "Changed", "Fixed", "Removed", "Security"];

function canonicalCategory(name) {
  const lower = String(name || "").toLowerCase();
  return CATEGORIES.find((category) => category.toLowerCase() === lower) || null;
}

function findHeading(lines, predicate, start = 0) {
  for (let i = start; i < lines.length; i++) {
    if (predicate(lines[i])) return i;
  }
  return -1;
}

export function addEntry(text, options) {
  const category = canonicalCategory(options.category);
  if (!category) {
    throw new Error(
      `Unknown changelog category "${options.category}". Use one of: ${CATEGORIES.join(", ")}`,
    );
  }
  const message = String(options.message || "").trim();
  if (!message) throw new Error("Changelog message must not be empty.");

  const eol = detectEol(text);
  const lines = normalizeEol(text).split("\n");

  let unreleased = findHeading(lines, (line) => /^##\s+\[Unreleased\]/i.test(line));
  if (unreleased === -1) {
    lines.unshift("## [Unreleased]", "");
    unreleased = 0;
  }

  const nextVersion = findHeading(
    lines,
    (line) => /^##\s+\[[^\]]+\]/.test(line) && !/^##\s+\[Unreleased\]/i.test(line),
    unreleased + 1,
  );
  const sectionEnd = nextVersion === -1 ? lines.length : nextVersion;

  const entryText = `- ${message}${
    options.files && options.files.length > 0
      ? ` (${options.files.join(", ")})`
      : ""
  }${options.anchor ? ` (anchor #${String(options.anchor).replace(/^#/, "")})` : ""}`;

  for (let i = unreleased + 1; i < sectionEnd; i++) {
    if (lines[i].trim() === entryText) {
      return { text: lines.join(eol), changed: false, duplicate: true };
    }
  }

  const headingIndex = findHeading(
    lines,
    (line) => new RegExp(`^###\\s+${category}\\s*$`, "i").test(line),
    unreleased + 1,
  );

  if (headingIndex !== -1 && headingIndex < sectionEnd) {
    let insertAt = headingIndex + 1;
    while (insertAt < sectionEnd && lines[insertAt].trim() === "") insertAt++;
    lines.splice(insertAt, 0, entryText);
    return { text: lines.join(eol), changed: true, duplicate: false };
  }

  const existing = [];
  for (let i = unreleased + 1; i < sectionEnd; i++) {
    const match = /^###\s+(.+?)\s*$/.exec(lines[i]);
    if (match) existing.push({ index: i, name: match[1] });
  }

  const targetOrder = CATEGORIES.indexOf(category);
  const before = existing.find(
    (item) => CATEGORIES.indexOf(canonicalCategory(item.name)) > targetOrder,
  );
  const insertAt = before ? before.index : sectionEnd;
  const block = [`### ${category}`, "", entryText, ""];
  lines.splice(insertAt, 0, ...block);
  return { text: lines.join(eol), changed: true, duplicate: false };
}

export function release(text, options = {}) {
  const version = String(options.version || "").trim();
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Version "${version}" must look like 1.2.3 (semver).`);
  }
  const date = options.date || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Date "${date}" must be YYYY-MM-DD.`);
  }
  const eol = detectEol(text);
  const lines = normalizeEol(text).split("\n");
  const unreleased = findHeading(lines, (line) => /^##\s+\[Unreleased\]/i.test(line));
  if (unreleased === -1) throw new Error("No `## [Unreleased]` section to release.");

  const nextVersion = findHeading(
    lines,
    (line) => /^##\s+\[[^\]]+\]/.test(line) && !/^##\s+\[Unreleased\]/i.test(line),
    unreleased + 1,
  );
  const sectionEnd = nextVersion === -1 ? lines.length : nextVersion;
  const body = lines.slice(unreleased + 1, sectionEnd);
  while (body.length > 0 && body[body.length - 1].trim() === "") body.pop();
  if (!body.some((line) => /^###\s+/.test(line))) {
    throw new Error("Unreleased section has no category entries to release.");
  }

  lines.splice(
    unreleased,
    sectionEnd - unreleased,
    "## [Unreleased]",
    "",
    `## [${version}] - ${date}`,
    ...body,
    "",
  );
  return { text: lines.join(eol), version, date };
}

export function check(text) {
  const errors = [];
  const warnings = [];
  const normalized = normalizeEol(text);
  const lines = normalized.split("\n");

  if (!lines.some((line) => /^#\s+Changelog/i.test(line))) {
    warnings.push("No `# Changelog` title (Keep a Changelog recommends one).");
  }

  const unreleased = findHeading(lines, (line) => /^##\s+\[Unreleased\]/i.test(line));
  if (unreleased === -1) {
    errors.push("Missing `## [Unreleased]` section.");
  }

  const seen = new Set();
  let current = null;
  let categoryOrder = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const versionMatch = /^##\s+\[([^\]]+)\](?:\s*-\s*(.+))?/.exec(line);
    if (versionMatch) {
      current = versionMatch[1];
      if (seen.has(current)) errors.push(`Duplicate version heading [${current}].`);
      seen.add(current);
      if (versionMatch[2] && !/^\d{4}-\d{2}-\d{2}$/.test(versionMatch[2].trim())) {
        warnings.push(`Version [${current}] date "${versionMatch[2]}" is not YYYY-MM-DD.`);
      }
      categoryOrder = [];
      continue;
    }
    const categoryMatch = /^###\s+(.+?)\s*$/.exec(line);
    if (categoryMatch) {
      const canonical = canonicalCategory(categoryMatch[1]);
      if (!canonical) {
        warnings.push(`Unknown category "${categoryMatch[1]}" (expected ${CATEGORIES.join(", ")}).`);
      } else {
        const order = CATEGORIES.indexOf(canonical);
        if (categoryOrder.length > 0 && order < categoryOrder[categoryOrder.length - 1]) {
          warnings.push(
            `Category "${canonical}" is out of order (expected Added, Changed, Fixed, Removed, Security).`,
          );
        }
        categoryOrder.push(order);
      }
    }
  }

  const bullets = new Map();
  for (const line of lines) {
    const match = /^-\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    if (bullets.has(match[1])) {
      warnings.push(`Duplicate changelog entry: ${match[1].slice(0, 80)}`);
    }
    bullets.set(match[1], true);
  }

  return { errors, warnings };
}
