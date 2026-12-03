// Filesystem, glob and text helpers for the workspace framework.
// Node built-ins only; every write is atomic and every path is posix-normalized.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function posix(p) {
  return String(p).split(path.sep).join("/");
}

export function toAbs(root, rel) {
  return path.isAbsolute(rel) ? rel : path.join(root, rel);
}

export function relPosix(root, abs) {
  return posix(path.relative(root, abs));
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function globToRegExp(glob) {
  const source = posix(glob);
  let out = "^";
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "*") {
      if (source[i + 1] === "*") {
        i++;
        if (source[i + 1] === "/") {
          i++;
          out += "(?:.*/)?";
        } else {
          out += ".*";
        }
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else {
      out += escapeRegExp(ch);
    }
  }
  return new RegExp(out + "$");
}

export function compileGlobs(patterns) {
  return (patterns || []).map(globToRegExp);
}

export function matchesAny(rel, compiled) {
  return compiled.some((re) => re.test(rel));
}

function shouldSkipDir(relDir, excludePatterns) {
  if (!relDir) return false;
  const candidate = relDir + "/";
  return excludePatterns.some((pattern) => {
    const p = posix(pattern);
    if (p === relDir || p === candidate) return true;
    if (p.endsWith("/**")) {
      const base = p.slice(0, -3);
      return relDir === base || relDir.startsWith(base + "/");
    }
    return false;
  });
}

export function walkFiles(root, options = {}) {
  const excludePatterns = options.exclude || [];
  const excludeRegex = compileGlobs(excludePatterns);
  const maxFileBytes = options.maxFileBytes || 0;
  const files = [];

  function visit(absDir, relDir) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const rel = relDir ? relDir + "/" + entry.name : entry.name;
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipDir(rel, excludePatterns)) continue;
        visit(abs, rel);
      } else if (entry.isFile()) {
        if (matchesAny(rel, excludeRegex)) continue;
        if (maxFileBytes > 0) {
          try {
            if (fs.statSync(abs).size > maxFileBytes) continue;
          } catch {
            continue;
          }
        }
        files.push(posix(rel));
      }
    }
  }

  visit(root, "");
  return files;
}

export function listDirs(root, options = {}) {
  const excludePatterns = options.exclude || [];
  const dirs = [];
  function visit(absDir, relDir) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const rel = relDir ? relDir + "/" + entry.name : entry.name;
      if (shouldSkipDir(rel, excludePatterns)) continue;
      dirs.push(posix(rel));
      visit(path.join(absDir, entry.name), rel);
    }
  }
  visit(root, "");
  return dirs;
}

export function ensureDir(absDir) {
  fs.mkdirSync(absDir, { recursive: true });
}

export function exists(absPath) {
  try {
    fs.accessSync(absPath);
    return true;
  } catch {
    return false;
  }
}

export function readText(absPath) {
  return fs.readFileSync(absPath, "utf8");
}

export function splitBom(text) {
  if (text.charCodeAt(0) === 0xfeff) return { bom: "\uFEFF", text: text.slice(1) };
  return { bom: "", text };
}

export function detectEol(text) {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

export function normalizeEol(text) {
  return String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function writeAtomic(absPath, content) {
  ensureDir(path.dirname(absPath));
  const tmp = path.join(
    path.dirname(absPath),
    "." + path.basename(absPath) + "." + process.pid + ".tmp",
  );
  try {
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, absPath);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore cleanup failure */
    }
    throw error;
  }
}

export function writeIfChanged(absPath, content) {
  if (exists(absPath)) {
    const current = fs.readFileSync(absPath, "utf8");
    if (current === content) return false;
  }
  writeAtomic(absPath, content);
  return true;
}

export function hashText(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}

export function readJson(absPath, fallback = null) {
  if (!exists(absPath)) return fallback;
  const raw = fs.readFileSync(absPath, "utf8");
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${absPath}: ${error.message}`);
  }
}

export function writeJson(absPath, value) {
  return writeIfChanged(absPath, JSON.stringify(value, null, 2) + "\n");
}

export function stableJson(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

export function unique(values) {
  return [...new Set(values)];
}

export function countLines(text) {
  if (!text) return 0;
  return normalizeEol(text).split("\n").length;
}

export function relativeToRoot(root, target) {
  const abs = path.isAbsolute(target) ? target : path.resolve(root, target);
  return posix(path.relative(root, abs));
}
