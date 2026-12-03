// Configuration loading, defaulting and validation for the workspace CLI.
import path from "node:path";
import {
  compileGlobs,
  exists,
  readJson,
  relPosix,
  walkFiles,
  writeJson,
} from "./fsutil.mjs";

export const DEFAULT_CONFIG = {
  version: 1,
  project: {
    name: "Nodegroid",
    description: "",
  },
  paths: {
    codemap: "CODEMAP.md",
    manifest: ".workspace/anchors.json",
    docsState: ".workspace/docs.json",
    symbols: ".workspace/symbols.json",
    history: ".workspace/history",
    tmp: ".workspace/tmp",
    templates: ".workspace/templates",
    docsDir: "docs",
    docsHub: "docs/README.md",
    statusDoc: "docs/STATUS.md",
    symbolIndexDoc: "docs/SYMBOL_INDEX.md",
    readme: "README.md",
    changelog: "CHANGELOG.md",
    indexHtml: "index.html",
  },
  scan: {
    include: ["*.md", "src/**/*.js", "tools/**/*.mjs"],
    exclude: ["node_modules/**", ".git/**"],
    maxFileBytes: 2097152,
  },
  anchors: {
    marker: "@anchor",
    defaultKind: "note",
    kinds: {
      note: { label: "Note", description: "General implementation note." },
      arch: { label: "Architecture", description: "Module ownership." },
      todo: { label: "Todo", description: "Planned work." },
      fixme: { label: "Fixme", description: "Known defect." },
      risk: { label: "Risk", description: "Regression hazard." },
      doc: { label: "Documentation", description: "Documentation duty." },
    },
  },
  codemap: {
    groupBy: "file",
    includeKindViews: true,
    includeOpenItems: true,
    includeTombstones: true,
  },
  docs: {
    requiredHeadings: {},
    blocks: ["stats", "tree", "scripts", "anchors"],
    staleDays: 90,
    hub: [],
  },
  symbols: {
    include: ["src/js/**/*.js", "tools/**/*.mjs"],
    exclude: [],
  },
  checks: {
    nodeMinMajor: 20,
    scriptOrder: [],
    styleSource: "src/css/style-base.scss",
    styleCss: "src/css/style-base.css",
    styleMap: "src/css/style-base.css.map",
    verifyScript: "tools/verify.mjs",
    nodeReferenceExporter: "tools/export-node-reference.mjs",
    nodeReferenceFiles: [],
  },
};

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function deepMerge(base, override) {
  if (override === undefined) return base;
  if (Array.isArray(base) || Array.isArray(override)) return override;
  if (isPlainObject(base) && isPlainObject(override)) {
    const result = { ...base };
    for (const [key, value] of Object.entries(override)) {
      result[key] = deepMerge(base[key], value);
    }
    return result;
  }
  return override;
}

function requireString(value, field, errors) {
  if (typeof value !== "string" || value.trim() === "") {
    errors.push(`config.${field} must be a non-empty string`);
  }
}

export function validateConfig(config, errors, warnings) {
  if (config.version !== 1) {
    errors.push(`config.version must be 1 (found ${JSON.stringify(config.version)})`);
  }
  requireString(config.project?.name, "project.name", errors);

  const requiredPaths = ["codemap", "manifest", "docsState", "symbols"];
  for (const key of requiredPaths) {
    requireString(config.paths?.[key], `paths.${key}`, errors);
  }

  if (!Array.isArray(config.scan?.include) || config.scan.include.length === 0) {
    errors.push("config.scan.include must be a non-empty array of globs");
  }
  if (!Array.isArray(config.scan?.exclude)) {
    errors.push("config.scan.exclude must be an array of globs");
  }
  if (!Number.isFinite(config.scan?.maxFileBytes) || config.scan.maxFileBytes <= 0) {
    errors.push("config.scan.maxFileBytes must be a positive number");
  }

  if (!config.anchors || typeof config.anchors.marker !== "string") {
    errors.push("config.anchors.marker must be a string");
  }
  const kinds = config.anchors?.kinds;
  if (!isPlainObject(kinds) || Object.keys(kinds).length === 0) {
    errors.push("config.anchors.kinds must define at least one kind");
  } else if (!kinds[config.anchors.defaultKind]) {
    errors.push(
      `config.anchors.defaultKind "${config.anchors.defaultKind}" is not declared in anchors.kinds`,
    );
  }

  if (!Array.isArray(config.docs?.blocks)) {
    errors.push("config.docs.blocks must be an array");
  } else {
    const known = new Set(["stats", "tree", "scripts", "anchors"]);
    for (const block of config.docs.blocks) {
      if (!known.has(block)) {
        errors.push(
          `config.docs.blocks contains unknown block "${block}" (expected ${[...known].join(", ")})`,
        );
      }
    }
  }
  if (!Number.isFinite(config.docs?.staleDays) || config.docs.staleDays < 1) {
    warnings.push("config.docs.staleDays should be a positive number");
  }

  if (!Array.isArray(config.checks?.scriptOrder)) {
    errors.push("config.checks.scriptOrder must be an array");
  }
  if (!Number.isFinite(config.checks?.nodeMinMajor) || config.checks.nodeMinMajor < 1) {
    warnings.push("config.checks.nodeMinMajor should be a positive number");
  }
}

export function configPath(root) {
  return path.join(root, ".workspace", "config.json");
}

export function loadConfig(root) {
  const file = configPath(root);
  const errors = [];
  const warnings = [];
  let raw = {};
  if (exists(file)) {
    try {
      raw = readJson(file, {});
    } catch (error) {
      errors.push(error.message);
    }
  } else {
    warnings.push(`No ${path.relative(root, file)} found; using built-in defaults.`);
  }
  const config = deepMerge(DEFAULT_CONFIG, raw);
  validateConfig(config, errors, warnings);
  return { config, errors, warnings, file, raw };
}

export function saveConfig(root, config) {
  return writeJson(configPath(root), config);
}

export function scanCompiled(config) {
  return {
    include: compileGlobs(config.scan.include),
    exclude: config.scan.exclude || [],
  };
}

export function isGeneratedDoc(rel, config) {
  const generated = new Set([
    config.paths.codemap,
    config.paths.docsHub,
    config.paths.statusDoc,
    config.paths.symbolIndexDoc,
  ]);
  return generated.has(rel);
}

export function sourceFiles(root, config) {
  const compiled = compileGlobs(config.scan.include);
  const files = walkFiles(root, {
    exclude: config.scan.exclude,
    maxFileBytes: config.scan.maxFileBytes,
  });
  return files
    .filter((rel) => compiled.some((re) => re.test(rel)) && !isGeneratedDoc(rel, config))
    .sort();
}

export function symbolFiles(root, config) {
  const include = compileGlobs(config.symbols.include);
  const exclude = compileGlobs(config.symbols.exclude || []);
  const files = walkFiles(root, {
    exclude: config.scan.exclude,
    maxFileBytes: config.scan.maxFileBytes,
  });
  return files
    .filter(
      (rel) =>
        include.some((re) => re.test(rel)) && !exclude.some((re) => re.test(rel)),
    )
    .sort();
}

export function configRelPath(root, config, key) {
  return relPosix(root, path.join(root, config.paths[key]));
}
