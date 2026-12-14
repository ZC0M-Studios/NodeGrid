// ============================================================
// FILES — helpers behind the Files node category.
//
// Two halves:
//   1. Portable helpers (ng*). The interpreter calls them directly and
//      codegen.js copies their source into generated programs, so both
//      behave identically. Each must be SELF-CONTAINED: no app globals,
//      only other helpers listed in NG_HELPER_DEPS.
//   2. App-only plumbing: node tables, picked-file store, file picker.
// ============================================================

// ---------------- portable: CSV ----------------

// What a CSV cell becomes. autoNumber is deliberately conservative: only
// strings that read back unchanged in meaning are converted, so "007" (codes),
// "+5", "1,234" and integers too large for a double stay strings.
function ngCsvCell(raw, autoNumber, emptyCell) {
  if (raw === "")
    return emptyCell === "null" ? null : emptyCell === "zero" ? 0 : "";
  if (!autoNumber) return raw;
  const s = raw.trim();
  if (!/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return raw;
  const n = Number(s);
  if (!Number.isFinite(n)) return raw;
  if (/^-?\d+$/.test(s) && !Number.isSafeInteger(n)) return raw;
  return n;
}

function ngCsvDelimiter(delimiter) {
  const d = String(delimiter === null || delimiter === undefined ? "" : delimiter);
  if (d === "") return ",";
  if (d === "\\t" || d.toLowerCase() === "tab") return "\t";
  if (/["\r\n]/.test(d))
    throw new Error("Delimiter cannot contain a quote or a line break.");
  return d;
}

// RFC 4180 style: quoted cells may hold delimiters, line breaks and "" quotes.
function ngCsvRecords(text, delimiter) {
  const records = [];
  let record = [];
  let cell = "";
  let inQuotes = false;
  let wasQuoted = false;
  const endRecord = () => {
    record.push(cell);
    // Skip blank lines.
    if (record.length > 1 || wasQuoted || record[0].trim() !== "")
      records.push(record);
    record = [];
    cell = "";
    wasQuoted = false;
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else inQuotes = false;
      i++;
    } else if (ch === '"' && cell === "") {
      inQuotes = true;
      wasQuoted = true;
      i++;
    } else if (text.startsWith(delimiter, i)) {
      record.push(cell);
      cell = "";
      i += delimiter.length;
    } else if (ch === "\r" || ch === "\n") {
      endRecord();
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else {
      cell += ch;
      i++;
    }
  }
  if (inQuotes) throw new Error("Unterminated quoted field.");
  if (cell !== "" || record.length || wasQuoted) endRecord();
  return records;
}

function ngParseCsv(text, delimiter, hasHeader, autoNumber, emptyCell) {
  try {
    const source = String(
      text === null || text === undefined ? "" : text,
    ).replace(/^﻿/, "");
    const records = ngCsvRecords(source, ngCsvDelimiter(delimiter));
    const value = (raw) => ngCsvCell(raw, autoNumber, emptyCell);
    let headers = [];
    let rows;
    if (!hasHeader) {
      rows = records.map((r) => r.map(value));
    } else {
      const width = records.reduce((w, r) => Math.max(w, r.length), 0);
      const used = new Set(["__proto__"]);
      // Blank, repeated and missing header names still get their own column.
      for (let c = 0; records.length && c < width; c++) {
        const base = records[0][c] || "column_" + (c + 1);
        let name = base;
        for (let n = 2; used.has(name); n++) name = base + "_" + n;
        used.add(name);
        headers.push(name);
      }
      rows = records.slice(1).map((r) => {
        const row = {};
        headers.forEach((h, c) => {
          row[h] = value(r[c] === undefined ? "" : r[c]);
        });
        return row;
      });
    }
    return { rows, headers, rowCount: rows.length, ok: true, error: "" };
  } catch (e) {
    return { rows: [], headers: [], rowCount: 0, ok: false, error: e.message };
  }
}

function ngToCsv(rows, delimiter) {
  try {
    const d = ngCsvDelimiter(delimiter);
    if (!Array.isArray(rows)) throw new Error("rows must be an array.");
    const isRecord = (r) =>
      r !== null && typeof r === "object" && !Array.isArray(r);
    const headers = [];
    const seen = new Set();
    for (const r of rows) {
      if (!isRecord(r)) continue;
      for (const key of Object.keys(r)) {
        if (seen.has(key)) continue;
        seen.add(key);
        headers.push(key);
      }
    }
    const cell = (v) => {
      if (v === null || v === undefined) return "";
      const s = typeof v === "object" ? JSON.stringify(v) : String(v);
      return s.includes(d) || /["\r\n]|^\s|\s$/.test(s)
        ? '"' + s.replace(/"/g, '""') + '"'
        : s;
    };
    const lines = headers.length ? [headers.map(cell).join(d)] : [];
    for (const r of rows) {
      const values = Array.isArray(r)
        ? r
        : isRecord(r)
          ? headers.map((h) => r[h])
          : [r];
      lines.push(values.map(cell).join(d));
    }
    return { text: lines.join("\n"), ok: true, error: "" };
  } catch (e) {
    return { text: "", ok: false, error: e.message };
  }
}

// ---------------- portable: JSON ----------------

function ngParseJson(text) {
  try {
    const data = JSON.parse(
      String(text === null || text === undefined ? "" : text).replace(
        /^﻿/,
        "",
      ),
    );
    return { data, isArray: Array.isArray(data), ok: true, error: "" };
  } catch (e) {
    return { data: null, isArray: false, ok: false, error: e.message };
  }
}

function ngToJson(data, pretty) {
  try {
    const text = JSON.stringify(
      data,
      // Sets and Maps would otherwise serialize as {}.
      (key, v) =>
        v instanceof Set
          ? Array.from(v)
          : v instanceof Map
            ? Object.fromEntries(v)
            : v,
      pretty ? 2 : 0,
    );
    if (text === undefined) throw new Error("Nothing to serialize.");
    return { text, ok: true, error: "" };
  } catch (e) {
    return { text: "", ok: false, error: e.message };
  }
}

// ---------------- portable: names and paths ----------------

function ngFileInfo(fileName) {
  const full = String(
    fileName === null || fileName === undefined ? "" : fileName,
  );
  const name = full.split(/[\\/]/).pop();
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot) : "";
  const types = {
    txt: "text/plain",
    log: "text/plain",
    md: "text/markdown",
    csv: "text/csv",
    tsv: "text/tab-separated-values",
    json: "application/json",
    js: "text/javascript",
    py: "text/x-python",
    html: "text/html",
    css: "text/css",
    xml: "application/xml",
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
    zip: "application/zip",
  };
  const key = extension.slice(1).toLowerCase();
  return {
    baseName: extension ? name.slice(0, dot) : name,
    extension,
    mimeType: !name
      ? ""
      : Object.prototype.hasOwnProperty.call(types, key)
        ? types[key]
        : "application/octet-stream",
  };
}

function ngJoinPath(folder, name, extension) {
  const str = (v) => String(v === null || v === undefined ? "" : v);
  const dir = str(folder).replace(/\\/g, "/");
  let file = str(name).replace(/\\/g, "/");
  let ext = str(extension);
  if (dir) file = file.replace(/^\/+/, "");
  if (ext && ext[0] !== ".") ext = "." + ext;
  if (ext && !file.toLowerCase().endsWith(ext.toLowerCase())) file += ext;
  const path = !dir ? file : dir.replace(/\/+$/, "") + "/" + file;
  return { path };
}

// ---------------- portable: reading and writing ----------------

function ngTextResult(fileName, text, size) {
  const lines =
    text === "" ? [] : text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return { text, lines, fileName, size, ok: true, error: "" };
}

function ngFileError(fileName, error) {
  return { text: "", lines: [], fileName, size: 0, ok: false, error };
}

// Used by generated programs only (Node.js). The app reads picked files instead.
function ngReadFile(fileName) {
  const name = String(
    fileName === null || fileName === undefined ? "" : fileName,
  );
  if (!name) return ngFileError(name, "No file name given.");
  if (typeof require !== "function")
    return ngFileError(name, "Reading by file name needs Node.js.");
  try {
    const fs = require("fs");
    return ngTextResult(
      name,
      fs.readFileSync(name, "utf8"),
      fs.statSync(name).size,
    );
  } catch (e) {
    return ngFileError(name, e.message);
  }
}

// Returns "" on success, otherwise the reason. Downloads in a browser,
// writes to disk (creating folders) under Node.js.
function ngSaveFile(fileName, text, mime) {
  try {
    if (typeof document !== "undefined") {
      const url = URL.createObjectURL(new Blob([text], { type: mime }));
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return "";
    }
    if (typeof require !== "function") return "Saving files is not supported here.";
    const fs = require("fs");
    fs.mkdirSync(require("path").dirname(fileName), { recursive: true });
    fs.writeFileSync(fileName, text, "utf8");
    return "";
  } catch (e) {
    return String((e && e.message) || e);
  }
}

// `save` is ngSaveFile in generated code and the interpreter's own saver in-app.
function ngWriteText(save, text, fileName) {
  const name = String(fileName || "output.txt");
  const body = String(text === null || text === undefined ? "" : text);
  const error = save(name, body, ngFileInfo(name).mimeType);
  return { ok: !error, error };
}

function ngExportJson(save, data, fileName, pretty) {
  const made = ngToJson(data, pretty);
  const error = made.ok
    ? save(String(fileName || "data.json"), made.text, "application/json")
    : made.error;
  return { jsonText: made.text, ok: !error, error };
}

function ngExportCsv(save, rows, fileName, delimiter) {
  const made = ngToCsv(rows, delimiter);
  const error = made.ok
    ? save(String(fileName || "data.csv"), made.text, "text/csv")
    : made.error;
  return { csvText: made.text, ok: !error, error };
}

// ============================================================
// APP-ONLY — node tables shared by runtime.js and codegen.js
// ============================================================

// Result property read by each output pin, by pin index (null = exec pin).
const FILE_OUTPUT_KEYS = {
  open_file: [null, "text", "fileName", "size", "ok", "error"],
  read_text_file: [null, "text", "lines", "ok", "error"],
  write_text_file: [null, "ok", "error"],
  export_json: [null, "jsonText", "ok", "error"],
  export_csv: [null, "csvText", "ok", "error"],
  parse_json: ["data", "ok", "isArray", "error"],
  parse_csv: ["rows", "headers", "rowCount", "ok", "error"],
  file_info: ["baseName", "extension", "mimeType"],
  format_path: ["path"],
};

// Value of an exec node's output before the node has run.
const FILE_OUTPUT_DEFAULTS = {
  text: "",
  lines: [],
  fileName: "",
  size: 0,
  jsonText: "",
  csvText: "",
  ok: false,
  error: "",
};

// How to call each helper: data input pins first, then inspector fields.
const FILE_PURE_NODES = {
  parse_json: { fn: "ngParseJson", inputs: ["jsonText"], fields: [] },
  parse_csv: {
    fn: "ngParseCsv",
    inputs: ["csvText", "delimiter"],
    fields: ["hasHeader", "autoNumber", "emptyCell"],
  },
  file_info: { fn: "ngFileInfo", inputs: ["fileName"], fields: [] },
  format_path: {
    fn: "ngJoinPath",
    inputs: ["folder", "name", "extension"],
    fields: [],
  },
};

const FILE_WRITE_NODES = {
  write_text_file: {
    fn: "ngWriteText",
    inputs: ["text", "fileName"],
    fields: [],
  },
  export_json: {
    fn: "ngExportJson",
    inputs: ["data", "fileName"],
    fields: ["prettyPrint"],
  },
  export_csv: {
    fn: "ngExportCsv",
    inputs: ["rows", "fileName", "delimiter"],
    fields: [],
  },
};

const FILE_READ_NODES = { open_file: true, read_text_file: true };

function fileFieldValue(node, key) {
  if (node.fields && node.fields[key] !== undefined) return node.fields[key];
  const field = (node.def().fields || []).find((f) => f.key === key);
  return field ? field.default : undefined;
}

// Helper source for generated programs, dependencies first.
const NG_HELPER_DEPS = {
  ngParseCsv: ["ngCsvDelimiter", "ngCsvRecords", "ngCsvCell"],
  ngToCsv: ["ngCsvDelimiter"],
  ngReadFile: ["ngFileError", "ngTextResult"],
  ngWriteText: ["ngFileInfo", "ngSaveFile"],
  ngExportJson: ["ngToJson", "ngSaveFile"],
  ngExportCsv: ["ngToCsv", "ngSaveFile"],
};

function ngSwitchEqual(a, b, pairs) {
  if (Object.is(a, b)) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  )
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  pairs = pairs || new WeakMap();
  if (pairs.has(a)) return pairs.get(a) === b;
  pairs.set(a, b);
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set && b instanceof Set) || a.size !== b.size)
      return false;
    const remaining = Array.from(b);
    for (const value of a) {
      const index = remaining.findIndex((other) =>
        ngSwitchEqual(value, other, pairs),
      );
      if (index < 0) return false;
      remaining.splice(index, 1);
    }
    return true;
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map) || a.size !== b.size)
      return false;
    for (const [key, value] of a) {
      if (!b.has(key) || !ngSwitchEqual(value, b.get(key), pairs))
        return false;
    }
    return true;
  }
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    if (
      keysA[i] !== keysB[i] ||
      !ngSwitchEqual(a[keysA[i]], b[keysB[i]], pairs)
    )
      return false;
  }
  return true;
}

function ngHelperSource(names) {
  const done = new Set();
  const out = [];
  const add = (name) => {
    if (done.has(name)) return;
    done.add(name);
    for (const dep of NG_HELPER_DEPS[name] || []) add(dep);
    out.push(String(globalThis[name]));
  };
  for (const name of names) add(name);
  return out;
}

// ============================================================
// APP-ONLY — picked files (memory only, never saved into graph JSON)
// ============================================================

// nodeId -> { name, text, size }. Survives Play runs and undo/redo.
const FILE_STORE = new Map();

function clearPickedFiles() {
  FILE_STORE.clear();
}

function pickedFileByName(name) {
  for (const file of FILE_STORE.values()) if (file.name === name) return file;
  return null;
}

// Resolves { file } or { error }; never leaves a run hanging on Cancel.
function pickTextFile() {
  return new Promise((resolve) => {
    // Browsers only open a picker shortly after a click or key press.
    if (
      typeof navigator !== "undefined" &&
      navigator.userActivation &&
      !navigator.userActivation.isActive
    ) {
      resolve({
        error:
          "The browser blocked the file picker. Choose the file in the node inspector.",
      });
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.oncancel = () => resolve({ error: "No file selected." });
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return resolve({ error: "No file selected." });
      const reader = new FileReader();
      reader.onload = (e) =>
        resolve({
          file: { name: file.name, text: e.target.result, size: file.size },
        });
      reader.onerror = () => resolve({ error: "Could not read " + file.name });
      reader.readAsText(file);
    };
    input.click();
  });
}

// ============================================================
// APP-ONLY — graphs saved before the Files category existed
// ============================================================

// Returns graph data with old Parse CSV / Parse JSON nodes upgraded.
function migrateFileNodes(graphData) {
  const legacyCsv = new Set();
  const nodes = (graphData.nodes || []).map((n) => {
    const old = n.inputDefaults || {};
    if (n.type === "parse_json" && "text" in old) {
      const { text, ...rest } = old;
      return { ...n, inputDefaults: { ...rest, jsonText: text } };
    }
    if (n.type === "parse_csv" && "hasHeader" in old) {
      legacyCsv.add(n.id);
      return {
        ...n,
        // Old nodes never coerced numbers, so keep them that way.
        fields: {
          hasHeader: old.hasHeader !== false,
          autoNumber: false,
          emptyCell: "text",
        },
        inputDefaults: { csvText: old.text || "", delimiter: "," },
      };
    }
    return n;
  });
  // The old second input was a boolean; that pin is now the delimiter.
  const connections = (graphData.connections || []).filter(
    (c) => !(legacyCsv.has(c.toNodeId) && c.toPin === 1),
  );
  return { nodes, connections };
}
