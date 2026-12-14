// @anchor(test) #24 681d6980-4826-40cb-b69b-09966851a208 | Headless verifier | Boots the app against a DOM stub and checks runtime/codegen parity.
// Dev-only headless verifier (not loaded by index.html).
// Boots the app against a DOM stub, then checks runtime/codegen/trace/persist.
// Run: node tools/verify.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const PYTHON = (() => {
  for (const cmd of ["python", "python3", "py"]) {
    try {
      execFileSync(cmd, ["--version"], { stdio: "ignore" });
      return cmd;
    } catch {
      /* try next */
    }
  }
  return null;
})();

function runPython(code) {
  if (!PYTHON) return { skipped: true, out: "", err: null };
  try {
    return {
      skipped: false,
      out: execFileSync(PYTHON, ["-c", code], {
        encoding: "utf8",
        timeout: 20000,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      }).replace(/\r/g, ""),
      err: null,
    };
  } catch (e) {
    return { skipped: false, out: null, err: e };
  }
}

const ROOT = path.resolve(import.meta.dirname, "..");
const ORDER = [
  "util.js",
  "themes.js",
  "settings.js",
  "variables.js",
  "nodes.js",
  "functions.js",
  "files.js",
  "codegen-targets.js",
  "codegen.js",
  "mathnotation.js",
  "formula-parser.js",
  "equation-studio.js",
  "trace.js",
  "complexity.js",
  "runtime.js",
  "tests.js",
  "persist.js",
  "node-reference.js",
  "presets.js",
  "panels.js",
  "main.js",
];

class ClassList {
  constructor() {
    this.s = new Set();
  }
  add(...c) {
    c.forEach((x) => this.s.add(x));
  }
  remove(...c) {
    c.forEach((x) => this.s.delete(x));
  }
  toggle(c, force) {
    const on = force === undefined ? !this.s.has(c) : !!force;
    if (on) this.s.add(c);
    else this.s.delete(c);
    return on;
  }
  contains(c) {
    return this.s.has(c);
  }
}

function makeCtx() {
  const target = {
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  return new Proxy(target, {
    get(t, p) {
      if (p in t) return t[p];
      return () => {};
    },
    set(t, p, v) {
      t[p] = v;
      return true;
    },
  });
}

const ctx2d = makeCtx();
const elements = new Map();

class El {
  constructor(tag) {
    this.tagName = String(tag || "div").toUpperCase();
    this.children = [];
    this.classList = new ClassList();
    this.style = {};
    this.dataset = {};
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this.files = [];
    this.offsetWidth = 200;
    this.offsetHeight = 100;
    this.clientWidth = 800;
    this.clientHeight = 600;
    this._text = "";
    this._html = "";
    this.parentElement = null;
    this.parentNode = null;
  }
  appendChild(c) {
    c.parentElement = this;
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  append(...cs) {
    cs.forEach((c) => this.appendChild(c));
  }
  insertBefore(c) {
    return this.appendChild(c);
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    return c;
  }
  remove() {}
  set innerHTML(v) {
    this._html = String(v);
    if (this._html === "") this.children = [];
  }
  get innerHTML() {
    return this._html;
  }
  set textContent(v) {
    this._text = String(v);
  }
  get textContent() {
    return this._text;
  }
  addEventListener() {}
  removeEventListener() {}
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  getContext() {
    return ctx2d;
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 800, height: 600 };
  }
  focus() {}
  blur() {}
  click() {}
  setAttribute() {}
  getAttribute() {
    return null;
  }
  closest() {
    return null;
  }
}

function el(id) {
  if (!elements.has(id)) {
    const e = new El(id.includes("canvas") ? "canvas" : "div");
    e.id = id;
    elements.set(id, e);
  }
  return elements.get(id);
}

const documentObj = {
  getElementById: el,
  createElement: (tag) => new El(tag),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
  body: new El("body"),
  documentElement: new El("html"),
  activeElement: null,
};

const store = new Map();
const localStorageObj = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const sandbox = {
  console,
  document: documentObj,
  localStorage: localStorageObj,
  sessionStorage: localStorageObj,
  navigator: { clipboard: { writeText: () => Promise.resolve() } },
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms);
    if (t.unref) t.unref();
    return t;
  },
  clearTimeout: (t) => clearTimeout(t),
  setInterval: () => 0,
  clearInterval: () => {},
  alert() {},
  confirm: () => true,
  prompt: () => "",
  performance,
  URL: Object.assign(Object.create(URL), {
    createObjectURL: () => "blob:stub",
    revokeObjectURL: () => {},
  }),
  Blob,
  Promise,
  Math,
  JSON,
  Date,
  Set,
  Map,
  Array,
  Object,
  Number,
  String,
  Boolean,
  Error,
  isFinite,
  parseInt,
  parseFloat,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;

const ctx = vm.createContext(sandbox);

let failures = 0;
function ok(cond, label) {
  if (cond) console.log("PASS  " + label);
  else {
    failures++;
    console.log("FAIL  " + label);
  }
}

// ---- boot ----
for (const file of ORDER) {
  const code = fs.readFileSync(path.join(ROOT, "src/js", file), "utf8");
  try {
    vm.runInContext(code, ctx, { filename: file });
  } catch (e) {
    failures++;
    console.log("BOOT FAIL in " + file + ": " + (e && e.stack ? e.stack : e));
  }
}
ok(failures === 0, "all scripts boot without throwing");

if (failures === 0) {
  const run = (code) => vm.runInContext(code, ctx);
  const asyncRun = (code) =>
    vm.runInContext("(async () => {" + code + "})()", ctx);

  // ---- theme tokens ----
  const phase2Tokens = [
    "bg-hover",
    "bg-selected",
    "bg-active",
    "border-hover",
    "border-focus",
    "fg-hover",
    "fg-disabled",
    "button-bg",
    "button-bg-hover",
    "button-border",
    "terminal-bg",
    "terminal-fg",
    "terminal-error",
    "terminal-warn",
    "terminal-success",
    "plot-bg",
    "plot-grid",
    "plot-series",
    "selection-bg",
    "selection-border",
    "scrollbar-thumb",
    "scrollbar-track",
  ];
  const missingTokens = run(
    "(function () {" +
      "const tokens = " +
      JSON.stringify(phase2Tokens) +
      ";" +
      "const missing = [];" +
      'for (const id of ["dark", "light"]) {' +
      "for (const token of tokens) {" +
      "if (!THEMES[id] || !THEMES[id][token]) missing.push(id + ':' + token);" +
      "}" +
      "}" +
      "return missing;" +
      "})()",
  );
  ok(
    missingTokens.length === 0,
    "both themes define the Phase 2 semantic tokens" +
      (missingTokens.length ? " (missing " + missingTokens.join(", ") + ")" : ""),
  );
  ok(
    run('getThemeColor("bg-hover", "dark")') !==
      run('getThemeColor("bg-hover", "light")'),
    "getThemeColor resolves tokens per theme",
  );
  run('applyTheme("light")');
  ok(run("getCurrentThemeId()") === "light", "applyTheme records the active theme");
  run('applyTheme("dark")');

  // ---- user themes (Phase 3) ----
  run(
    'localStorage.removeItem(USER_THEMES_STORAGE_KEY); localStorage.removeItem(THEME_BASE_STORAGE_KEY); setSetting("theme", "dark");',
  );
  const importedMeta = JSON.parse(
    run(`(function () {
      const theme = importThemeData({
        app: "nodegroid-theme",
        version: 1,
        theme: {
          name: "Ocean",
          colors: {
            accent: "#00aaff",
            "bg-app": "#001122",
            "not-a-token": "#ff0000",
            "fg-primary": "not a colour",
          },
        },
      });
      return JSON.stringify(theme);
    })()`),
  );
  ok(
    importedMeta.id.indexOf("user-") === 0,
    "importThemeData assigns a generated id",
  );
  ok(importedMeta.name === "Ocean", "importThemeData keeps the display name");
  ok(
    importedMeta.colors.accent === "#00aaff",
    "importThemeData keeps valid tokens",
  );
  ok(
    importedMeta.colors["not-a-token"] === undefined,
    "importThemeData ignores unknown tokens",
  );
  ok(
    importedMeta.colors["fg-primary"] === undefined,
    "importThemeData drops invalid colour values",
  );
  ok(
    run("getUserThemes().length") === 1,
    "imported themes persist to localStorage",
  );

  const userId = JSON.stringify(importedMeta.id);
  ok(
    run(`getThemeColor("bg-app", ${userId})`) === "#001122",
    "user theme tokens override the base theme",
  );
  ok(
    run(`getThemeColor("fg-primary", ${userId})`) ===
      run('THEMES.dark["fg-primary"]'),
    "missing user-theme tokens fall back to dark",
  );
  ok(
    run(
      `getThemeOptions().some(function (o) { return o.value === ${userId}; })`,
    ),
    "the theme selector lists imported themes",
  );

  const duplicateMeta = JSON.parse(
    run(`(function () {
      const theme = importThemeData({
        id: "dark",
        name: "Dup",
        colors: { accent: "#abcdef" },
      });
      return JSON.stringify(theme);
    })()`),
  );
  ok(
    duplicateMeta.id !== "dark" && duplicateMeta.id !== importedMeta.id,
    "imported ids cannot shadow built-ins or existing themes",
  );

  run('applyTheme("light")');
  ok(
    run(`getThemeBaseId(${userId})`) === "light",
    "user themes inherit from the last selected built-in",
  );
  ok(
    run(`getThemeColor("bg-panel", ${userId})`) ===
      run('THEMES.light["bg-panel"]'),
    "missing tokens follow the new built-in base after switching",
  );
  run('applyTheme("dark")');
  run(`applyTheme(${userId})`);
  ok(
    run("getCurrentThemeId()") === importedMeta.id,
    "applyTheme accepts imported theme ids",
  );
  ok(
    run(`getEffectiveTheme(${userId}).colors.accent`) === "#00aaff",
    "getEffectiveTheme merges user overrides for export",
  );
  const exportedTheme = JSON.parse(
    run(`JSON.stringify(exportEffectiveThemeJSON(${userId}))`),
  );
  ok(
    exportedTheme.app === "nodegroid-theme" &&
      Object.keys(exportedTheme.theme.colors).length ===
        run("THEME_TOKENS.length"),
    "export includes every effective token",
  );
  ok(
    run(`(function () {
      try { importThemeData({ colors: [] }); return false; }
      catch (e) { return /colors object/.test(e.message); }
    })()`),
    "import rejects files without a colors object",
  );
  ok(
    run(`(function () {
      try { importThemeData({ colors: { "not-a-token": "#ffffff" } }); return false; }
      catch (e) { return /recognised/.test(e.message); }
    })()`),
    "import rejects themes with no recognised tokens",
  );
  ok(run(`deleteUserTheme(${userId})`), "deleteUserTheme removes an imported theme");
  ok(
    run(`findUserTheme(${userId})`) === null,
    "deleted user themes are no longer resolvable",
  );
  run('applyTheme("dark")');
  run(
    'localStorage.removeItem(USER_THEMES_STORAGE_KEY); localStorage.removeItem(THEME_BASE_STORAGE_KEY);',
  );

  // ---- partial theme overrides (Phase 4) ----
  run('setSetting("themeOverrides", {}); setSetting("theme", "dark");');
  ok(
    run("Object.keys(getThemeOverrides()).length") === 0,
    "an empty override map is a no-op",
  );
  ok(
    run('getThemeColor("accent")') === run('THEMES.dark["accent"]'),
    "the base theme is unchanged without overrides",
  );

  run(
    'setSetting("themeOverrides", { accent: "#123456", "bg-app": "#010203", "not-a-token": "#ff0000", "fg-primary": "not a colour" });',
  );
  const storedOverrides = JSON.parse(run("JSON.stringify(getThemeOverrides())"));
  ok(storedOverrides.accent === "#123456", "valid overrides are kept");
  ok(
    storedOverrides["not-a-token"] === undefined,
    "unknown override tokens are ignored",
  );
  ok(
    storedOverrides["fg-primary"] === undefined,
    "invalid override colours are dropped",
  );
  ok(
    run('getThemeColor("accent")') === "#123456",
    "overrides win over the base theme",
  );
  ok(
    run('getThemeColor("bg-app")') === "#010203",
    "overrides apply to surface tokens",
  );
  ok(
    run('getThemeColor("fg-primary")') === run('THEMES.dark["fg-primary"]'),
    "untouched tokens still follow the base theme",
  );
  ok(
    run('applyTheme("dark").accent') === "#123456",
    "applyTheme emits the merged theme",
  );

  const persistedOverrides = JSON.parse(
    run("localStorage.getItem(SETTINGS_STORAGE_KEY)"),
  );
  ok(
    persistedOverrides.themeOverrides &&
      persistedOverrides.themeOverrides.accent === "#123456" &&
      persistedOverrides.themeOverrides["not-a-token"] === undefined,
    "overrides persist sanitised in the settings store",
  );
  ok(
    run(
      'JSON.stringify(coerceSettingValue(findSettingField("themeOverrides"), { accent: "#abcdef", bogus: "#ffffff", "fg-muted": "not a colour" }))',
    ) === '{"accent":"#abcdef"}',
    "imported overrides are sanitised",
  );

  run('setThemeOverride("border", "#abcdef")');
  ok(
    run('getThemeColor("border")') === "#abcdef",
    "setThemeOverride updates a single token",
  );
  run('setThemeOverride("border", "not a colour")');
  ok(
    run('getThemeColor("border")') === run('THEMES.dark["border"]'),
    "setThemeOverride removes invalid values",
  );

  const overrideUserId = JSON.parse(
    run(`(function () {
      const theme = importThemeData({ name: "Override Base", colors: { accent: "#00aaff", "bg-app": "#001122", "fg-muted": "#111111" } });
      return JSON.stringify(theme.id);
    })()`),
  );
  const overrideUserJson = JSON.stringify(overrideUserId);
  ok(
    run(`getThemeColor("accent", ${overrideUserJson})`) === "#123456",
    "overrides win over imported theme tokens",
  );
  ok(
    run(`getThemeColor("bg-app", ${overrideUserJson})`) === "#010203",
    "overrides win over imported surface tokens",
  );
  ok(
    run(`getThemeColor("fg-muted", ${overrideUserJson})`) === "#111111",
    "imported tokens without overrides are preserved",
  );

  run("clearThemeOverrides()");
  ok(
    run(`getThemeColor("accent", ${overrideUserJson})`) === "#00aaff",
    "clearing overrides restores the imported theme",
  );
  ok(
    run(`getThemeColor("bg-app", ${overrideUserJson})`) === "#001122",
    "clearing overrides restores imported surface tokens",
  );
  ok(
    run("Object.keys(getThemeOverrides()).length") === 0,
    "clearThemeOverrides empties the override map",
  );

  // ---- live colour editor (Phase 5) ----
  const editorTokens = JSON.parse(
    run(
      "JSON.stringify(THEME_EDITOR_TOKENS.map(function (t) { return t.token; }))",
    ),
  );
  ok(
    editorTokens.length >= 15 && editorTokens.length <= 20,
    "the colour editor exposes a curated token subset",
  );
  ok(
    new Set(editorTokens).size === editorTokens.length,
    "curated editor tokens are unique",
  );
  ok(
    run(
      "THEME_EDITOR_TOKENS.every(function (t) { return THEME_TOKENS.indexOf(t.token) !== -1; })",
    ),
    "curated editor tokens exist in the theme table",
  );
  ok(
    run(
      'THEME_EDITOR_TOKENS.every(function (t) { return !!(t.label && t.group); })',
    ),
    "curated editor tokens carry labels and groups",
  );
  ok(
    run('themeColorToHex("#00DC82")') === "#00dc82",
    "hex colours normalise for the swatch",
  );
  ok(
    run('themeColorToHex("#0c8")') === "#00cc88",
    "short hex colours expand for the swatch",
  );
  ok(
    run('themeColorToHex("rgb(255, 0, 16)")') === "#ff0010",
    "rgb() colours convert for the swatch",
  );
  ok(
    run('themeColorToHex("rgba(10, 13, 18, 0.94)")') === "#0a0d12",
    "rgba() colours drop alpha for the swatch",
  );
  ok(
    run('themeColorToHex("hsl(120, 100%, 50%)", "#123456")') === "#123456",
    "unsupported syntax keeps the fallback swatch",
  );

  run('setSetting("themeOverrides", { accent: "#123456" });');
  run('setThemeOverride("border", "#abcdef")');
  ok(
    run('getThemeOverrides().accent === "#123456" && getThemeOverrides().border === "#abcdef"'),
    "setThemeOverride preserves other overrides",
  );
  run('setThemeOverride("border", "")');
  ok(
    run(
      'getThemeOverrides().border === undefined && getThemeOverrides().accent === "#123456"',
    ),
    "clearing one token keeps the remaining overrides",
  );
  run("clearThemeOverrides()");

  run(`deleteUserTheme(${overrideUserJson})`);
  run('setSetting("theme", "dark");');
  run(
    'localStorage.removeItem(USER_THEMES_STORAGE_KEY); localStorage.removeItem(THEME_BASE_STORAGE_KEY);',
  );

  // ---- theme inheritance (Phase 6) ----
  run(
    'setSetting("themeOverrides", {}); setSetting("theme", "dark"); localStorage.removeItem(USER_THEMES_STORAGE_KEY); localStorage.removeItem(THEME_BASE_STORAGE_KEY);',
  );
  const parentTheme = JSON.parse(
    run(`(function () {
      return JSON.stringify(importThemeData({
        name: "Inherit Parent",
        colors: { accent: "#111111", "bg-app": "#222222", "fg-muted": "#333333" },
      }));
    })()`),
  );
  const childTheme = JSON.parse(
    run(`(function () {
      return JSON.stringify(importThemeData({
        name: "Inherit Child",
        extends: ${JSON.stringify(parentTheme.id)},
        colors: { accent: "#aaaaaa" },
      }));
    })()`),
  );
  const childJson = JSON.stringify(childTheme.id);
  ok(
    childTheme.extends === parentTheme.id,
    "import keeps a resolvable extends parent",
  );
  ok(
    run(`getThemeColor("accent", ${childJson})`) === "#aaaaaa",
    "own tokens win over the extended theme",
  );
  ok(
    run(`getThemeColor("bg-app", ${childJson})`) === "#222222",
    "extended tokens fill missing values",
  );
  ok(
    run(`getThemeColor("fg-primary", ${childJson})`) ===
      run('THEMES.dark["fg-primary"]'),
    "unset tokens fall through the chain to the base theme",
  );
  ok(
    run(`getThemeBaseId(${childJson})`) === "dark",
    "getThemeBaseId follows the extends chain",
  );

  run('setSetting("themeOverrides", { accent: "#cccccc" });');
  ok(
    run(`getThemeColor("accent", ${childJson})`) === "#cccccc",
    "theme overrides win over inherited tokens",
  );
  run("clearThemeOverrides()");

  const exportedChild = JSON.parse(
    run(`JSON.stringify(exportEffectiveThemeJSON(${childJson}))`),
  );
  ok(
    exportedChild.theme.extends === parentTheme.id,
    "export includes the extends parent",
  );
  const roundTripChild = JSON.parse(
    run(`(function () {
      const data = exportEffectiveThemeJSON(${childJson});
      data.theme.name = "Inherit Round Trip";
      return JSON.stringify(importThemeData(data));
    })()`),
  );
  ok(
    roundTripChild.extends === parentTheme.id,
    "extends round-trips through export/import",
  );

  const danglingTheme = JSON.parse(
    run(`JSON.stringify(importThemeData({
      name: "Dangling",
      extends: "user-does-not-exist",
      colors: { border: "#dddddd" },
    }))`),
  );
  const danglingJson = JSON.stringify(danglingTheme.id);
  ok(
    danglingTheme.extends === undefined,
    "import drops an unknown extends parent",
  );
  ok(
    run(`getThemeColor("border", ${danglingJson})`) === "#dddddd",
    "a dangling parent keeps the theme's own tokens",
  );
  ok(
    run(`getThemeColor("bg-app", ${danglingJson})`) ===
      run('THEMES.dark["bg-app"]'),
    "a dangling parent falls back to the active base",
  );

  const deltaTheme = JSON.parse(
    run(`JSON.stringify(importThemeData({
      name: "Delta",
      extends: "light",
      colors: {},
    }))`),
  );
  const deltaJson = JSON.stringify(deltaTheme.id);
  ok(
    deltaTheme.extends === "light" &&
      run(`getThemeColor("bg-app", ${deltaJson})`) ===
        run('THEMES.light["bg-app"]'),
    "an extends-only theme inherits its parent",
  );
  ok(
    run(`getThemeBaseId(${deltaJson})`) === "light",
    "getThemeBaseId resolves a light-extending theme",
  );

  run(`saveUserThemes([
    { id: "user-cycle-a", name: "Cycle A", colors: { accent: "#010101" }, extends: "user-cycle-b" },
    { id: "user-cycle-b", name: "Cycle B", colors: { accent: "#020202" }, extends: "user-cycle-a" },
  ]);`);
  ok(
    run('getThemeColor("bg-app", "user-cycle-a")') ===
      run('THEMES.dark["bg-app"]') &&
      run('getThemeColor("accent", "user-cycle-a")') === "#010101",
    "cyclic extends chains terminate and still apply own tokens",
  );
  ok(
    run('getThemeBaseId("user-cycle-a")') === "dark",
    "a cyclic chain falls back to a safe base",
  );

  run(
    'localStorage.removeItem(USER_THEMES_STORAGE_KEY); localStorage.removeItem(THEME_BASE_STORAGE_KEY); setSetting("theme", "dark"); setSetting("themeOverrides", {}); applyTheme("dark");',
  );

  // ---- built-in themes (Phase 7) ----
  ok(
    run(
      'getThemeOptions().some(function (o) { return o.value === "high-contrast" && o.label === "High Contrast"; })',
    ),
    "the theme selector lists High Contrast",
  );
  ok(
    run(
      'getThemeOptions().some(function (o) { return o.value === "midnight" && o.label === "Midnight"; })',
    ),
    "the theme selector lists Midnight",
  );
  ok(
    run(
      'getThemeOptions().some(function (o) { return o.value === "dark" && o.label === "Dark"; }) && getThemeOptions().some(function (o) { return o.value === "light" && o.label === "Light"; })',
    ),
    "the theme selector keeps Dark and Light",
  );

  const missingBuiltInTokens = run(
    `(function () {
      const missing = [];
      for (const id of ["high-contrast", "midnight"]) {
        for (const token of THEME_TOKENS) {
          if (!getThemeColor(token, id)) missing.push(id + ":" + token);
        }
      }
      return missing;
    })()`,
  );
  ok(
    missingBuiltInTokens.length === 0,
    "built-in variants resolve every token" +
      (missingBuiltInTokens.length
        ? " (missing " + missingBuiltInTokens.join(", ") + ")"
        : ""),
  );
  ok(
    run(
      'getThemeParentId("high-contrast") === "dark" && getThemeParentId("midnight") === "dark"',
    ),
    "the new built-ins inherit the dark palette",
  );
  ok(
    run('getThemeColor("bg-app", "high-contrast")') === "#000000" &&
      run('getThemeColor("accent", "midnight")') === "#2dd4bf",
    "built-in variants override their parent tokens",
  );
  ok(
    run('getEffectiveTheme("high-contrast").name') === "High Contrast" &&
      run('getEffectiveTheme("midnight").name') === "Midnight",
    "effective built-in themes keep their display names",
  );

  run('setSetting("themeOverrides", { accent: "#123456" });');
  ok(
    run('getThemeColor("accent", "midnight")') === "#123456",
    "theme overrides apply to built-in variants",
  );
  run("clearThemeOverrides()");
  ok(
    run('getThemeColor("accent", "midnight")') === "#2dd4bf",
    "clearing overrides restores the variant accent",
  );

  const variantChild = JSON.parse(
    run(`JSON.stringify(importThemeData({
      name: "Variant Child",
      extends: "midnight",
      colors: { accent: "#ffffff" },
    }))`),
  );
  ok(
    variantChild.extends === "midnight" &&
      run(
        `getThemeColor("accent", ${JSON.stringify(variantChild.id)})`,
      ) === "#ffffff",
    "imported themes can extend a built-in variant",
  );
  run(`deleteUserTheme(${JSON.stringify(variantChild.id)})`);

  const appliedVariant = JSON.parse(
    run('JSON.stringify(applyTheme("high-contrast"))'),
  );
  ok(
    run("getCurrentThemeId()") === "high-contrast" &&
      appliedVariant["bg-app"] === "#000000",
    "applyTheme switches to a built-in variant",
  );
  run('applyTheme("dark")');

  run('setSetting("plotBackground", "#123456"); syncGraphConfigFromSettings();');
  ok(
    run("graphConfig.backgroundColor") === "#123456",
    "an explicit plot colour overrides the theme token",
  );
  run('setSetting("plotBackground", "#10131a"); syncGraphConfigFromSettings();');
  ok(
    run("graphConfig.backgroundColor") === run('THEMES.dark["plot-bg"]'),
    "a default plot colour follows the plot-bg token",
  );

  // ---- build: entry -> set_variable(value = add(2,3)) ----
  run(`
    variables.length = 0;
    variables.push({ id: 1, name: "result", type: "number", defaultValue: 0 });
    functions.clear();
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    setCurrentGraph(mainGraph);
    const entry = new GNode("entry", 0, 0);
    const add = new GNode("add", 200, 0);
    add.inputDefaults.a = 2;
    add.inputDefaults.b = 3;
    const setv = new GNode("set_variable", 400, 0, { varId: 1 });
    mainGraph.nodes.push(entry, add, setv);
    mainGraph.connections.push(new GConnection(entry.id, 0, setv.id, 0));
    mainGraph.connections.push(new GConnection(add.id, 0, setv.id, 1));
    globalThis.__ids = { entry: entry.id, add: add.id, setv: setv.id };
  `);

  let result = await asyncRun(`
    const r = await rtExecute({ graph: mainGraph, animate: false, silent: true, captureTrace: true });
    globalThis.__run1 = r;
    return r;
  `);
  ok(result.status === "done", "rtExecute finishes a simple graph");
  ok(
    result.env.vars.result === 5,
    "runtime computes add(2,3) = 5 (got " + result.env.vars.result + ")",
  );
  ok(
    result.trace && result.trace.steps.length >= 1,
    "trace records exec steps (" +
      (result.trace ? result.trace.steps.length : 0) +
      ")",
  );
  ok(
    result.trace && result.trace.counts[run("__ids.add")] >= 1,
    "trace counts the add node",
  );

  // ---- codegen equivalence ----
  const js = run("generateCode('javascript')");
  ok(js.includes("2 + 3"), "JS codegen emits the add expression");
  ok(js.includes("result"), "JS codegen emits the set_variable statement");

  // ---- bypass ----
  run("getNodeById(__ids.add).fields.disabled = true;");
  result = await asyncRun(`
    return await rtExecute({ graph: mainGraph, animate: false, silent: true, captureTrace: false });
  `);
  ok(
    result.env.vars.result === 2,
    "bypassed add passes 'a' through (got " + result.env.vars.result + ")",
  );
  run("delete getNodeById(__ids.add).fields.disabled;");

  // ---- persist round-trip ----
  const persisted = run("JSON.stringify(exportGraph())");
  ok(JSON.parse(persisted).version === 3, "exportGraph writes schema v3");
  run("importGraph(JSON.parse(" + JSON.stringify(persisted) + "));");
  ok(run("mainGraph.nodes.length") === 3, "importGraph restores nodes");

  // ---- custom preset storage round-trip ----
  const customPresetResult = run(`
    (function () {
      const key = "nodegroid:custom-presets:v1";
      const previous = localStorage.getItem(key);
      try {
        localStorage.setItem(key, "[]");
        const saved = saveCustomPreset("Verifier preset", "temporary", exportGraph());
        const exported = exportCustomPresetsJSON();
        const importedCount = importCustomPresetsData(exported);
        const presets = getCustomPresets();
        const imported = presets.find((preset) => preset.id !== saved.id);
        deleteCustomPreset(saved.id);
        if (imported) deleteCustomPreset(imported.id);
        return importedCount === 1 && presets.length === 2 &&
          presets.every((preset) => preset.data.mainGraph);
      } finally {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      }
    })()
  `);
  ok(customPresetResult, "custom presets save, export, import and delete");

  // ---- Plot Data input formats ----
  const plottedData = await asyncRun(`
    const graph = { id: "plot-data-check", name: "Plot Data check", nodes: [], connections: [] };
    const entry = new GNode("entry", 0, 0);
    const data = new GNode("plot_data", 200, 0);
    data.inputDefaults.data = [{ x: 2, y: 4 }, [3, 9], 5, "invalid"];
    graph.nodes.push(entry, data);
    graph.connections.push(new GConnection(entry.id, 0, data.id, 0));
    graphSeries.clear();
    const execution = await rtExecute({
      graph,
      animate: false,
      silent: false,
      captureTrace: false,
    });
    const series = graphSeries.get(data.id);
    return {
      status: execution.status,
      points: series ? series.points : [],
      style: series && series.style,
    };
  `);
  ok(
    plottedData.status === "done" &&
      plottedData.points.length === 3 &&
      plottedData.points[0].x === 2 &&
      plottedData.points[0].y === 4 &&
      plottedData.points[1].x === 3 &&
      plottedData.points[1].y === 9 &&
      plottedData.points[2].x === 2 &&
      plottedData.points[2].y === 5,
    "Plot Data converts coordinate objects, pairs and values; skips invalid items",
  );

  // ---- Plot panel auto-open brings a buried Plot tab forward ----
  const plotPanelShow = await asyncRun(`
    const graph = { id: "plot-panel-check", name: "Plot panel check", nodes: [], connections: [] };
    const entry = new GNode("entry", 0, 0);
    const plot = new GNode("plot_graph", 200, 0);
    graph.nodes.push(entry, plot);
    graph.connections.push(new GConnection(entry.id, 0, plot.id, 0));
    document.getElementById("graphpanel").classList.remove("hidden");
    // Plot is "visible" but its bottom tab is buried and the dock collapsed.
    panelLayout.panels.graphpanel = { dock: "bottom", visible: true, collapsed: false, float: null };
    panelLayout.docks.bottom.active = "outputpanel";
    panelLayout.docks.bottom.collapsed = true;
    const calls = [];
    const realPanelShow = panelShow;
    globalThis.panelShow = (id) => {
      calls.push(id);
      return true;
    };
    try {
      await rtExecute({ graph, animate: false, silent: false, captureTrace: false });
      const buriedCalls = calls.length;
      // Once the Plot tab is in front, further plots must not re-show it.
      panelLayout.docks.bottom.active = "graphpanel";
      panelLayout.docks.bottom.collapsed = false;
      await rtExecute({ graph, animate: false, silent: false, captureTrace: false });
      return { calls, buriedCalls, foregroundCalls: calls.length };
    } finally {
      globalThis.panelShow = realPanelShow;
    }
  `);
  ok(
    plotPanelShow.buriedCalls === 1 &&
      plotPanelShow.calls[0] === "graphpanel" &&
      plotPanelShow.foregroundCalls === 1,
    "Plot nodes bring a buried Plot tab to the front once, then leave it alone",
  );

  // ---- System log lines must not steal the tab a plot just revealed ----
  const logFocus = run(`
    (function () {
      const calls = [];
      const realPanelShow = panelShow;
      globalThis.panelShow = (id) => {
        calls.push(id);
        return true;
      };
      try {
        panelLayout.panels.outputpanel = { dock: "bottom", visible: true, collapsed: false, float: null };
        panelLayout.docks.bottom.active = "graphpanel";
        panelLayout.docks.bottom.collapsed = false;
        rtLog("system chatter", "sys");
        const sysCalls = calls.length;
        rtLog("user print");
        return { sysCalls, totalCalls: calls.length, last: calls[calls.length - 1] };
      } finally {
        globalThis.panelShow = realPanelShow;
      }
    })()
  `);
  ok(
    logFocus.sysCalls === 0 &&
      logFocus.totalCalls === 1 &&
      logFocus.last === "outputpanel",
    "System log lines leave the Plot tab in front; print nodes still reveal Terminal",
  );

  // ---- node reference schema (AI export) ----
  const ref = JSON.parse(run("nodeReferenceJSONText()"));
  const refByType = new Map(ref.nodeTypes.map((e) => [e.type, e]));
  const requestedRefTypes = [
    "time",
    "mouse_position",
    "whileloop",
    "sequence",
    "do_once",
    "branch",
    "array_push",
    "array_slice",
    "array_length",
    "plot_series",
    "plot_data",
    "plot_graph",
    "set_variable",
  ];
  ok(
    requestedRefTypes.every((t) => refByType.has(t)),
    "node reference lists every requested type",
  );
  ok(
    !refByType.has("array_average"),
    "node reference does not invent an array_average type",
  );
  ok(
    refByType.get("array_slice").inputs.map((p) => p.name).join(",") ===
      "array,start,end",
    "array_slice documents array/start/end at indices 0/1/2",
  );
  ok(
    refByType.get("plot_graph").inputs[1].name === "x" &&
      refByType.get("plot_graph").inputs[2].type === "series",
    "plot_graph documents exec,x,series pins",
  );
  const seqOut = JSON.parse(
    run(
      "JSON.stringify(getNodeDef({ type: 'sequence', fields: { count: 8 } }).out.map(p => p.name))",
    ),
  );
  ok(
    seqOut.join(",") === "0,1,2,3,4,5,6,7",
    "sequence count 8 yields outputs 0..7",
  );
  ok(
    ref.notes.some((n) => n.includes("array_average")),
    "node reference explains the array_average fallback",
  );
  const exampleProblems = run(`
    (function () {
      const ref = buildNodeReference();
      const savedVars = variables.slice();
      variables.length = 0;
      for (const v of ref.examples.variables) variables.push(Object.assign({}, v));
      const byId = new Map(ref.examples.nodes.map((n) => [n.id, n]));
      const problems = [];
      for (const n of ref.examples.nodes) {
        if (!NODE_DEFS[n.type]) problems.push("unknown type " + n.type);
        else if (!getNodeDef(n)) problems.push("no def for " + n.type);
      }
      for (const c of ref.examples.connections) {
        const from = byId.get(c.fromNodeId);
        const to = byId.get(c.toNodeId);
        if (!from || !to) { problems.push("missing node " + JSON.stringify(c)); continue; }
        const fromDef = getNodeDef(from);
        const toDef = getNodeDef(to);
        const out = fromDef.out[c.fromPin];
        const inp = toDef.in[c.toPin];
        if (!out || !inp) problems.push("bad pin index " + JSON.stringify(c));
        else if (!pinTypesCompatible(out.type, inp.type))
          problems.push("incompatible " + out.type + "->" + inp.type + " " + JSON.stringify(c));
      }
      variables.length = 0;
      for (const v of savedVars) variables.push(v);
      return problems;
    })()
  `);
  ok(
    exampleProblems.length === 0,
    "node reference examples wire with compatible pins" +
      (exampleProblems.length ? ": " + exampleProblems.join("; ") : ""),
  );

  // ---- trace table + seek ----
  ok(
    run("typeof traceTableData === 'function' && !!traceTableData(false)"),
    "trace table builds data",
  );
  ok(
    (() => {
      try {
        run("traceSeek(0)");
        return true;
      } catch (e) {
        console.log(e);
        return false;
      }
    })(),
    "traceSeek(0) does not throw",
  );

  // ---- math notation still works ----
  const mml = run("mathNotationForNode(getNodeById(__ids.add), mainGraph)");
  ok(
    typeof mml === "string" && mml.includes("<math"),
    "math notation renders MathML",
  );

  // ---- every preset: interpreter output must equal generated-JS output ----
  const presetIds = JSON.parse(run("JSON.stringify(PRESETS.map(p => p.id))"));
  for (const id of presetIds) {
    await asyncRun(`
      loadPresetById(${JSON.stringify(id)});
      return await rtExecute({ graph: mainGraph, animate: false, silent: true, captureTrace: true });
    `);
    const runtimeLines = run(`
      (function () {
        const r = traceGetRun();
        if (!r) return [];
        return r.steps
          .filter((s) => s.log && s.log.kind !== "sys")
          .map((s) => (s.log.kind ? s.log.kind + ":" : "") + s.log.text);
      })()
    `);
    const code = run("generateCode('javascript')");
    const jsLines = [];
    const jsCtx = vm.createContext({
      console: {
        log: (...a) => jsLines.push(a.map(String).join(" ")),
        warn: (...a) => jsLines.push("warn:" + a.map(String).join(" ")),
        error: (...a) => jsLines.push("err:" + a.map(String).join(" ")),
        clear: () => {},
      },
      performance,
      Math,
      Number,
      String,
      Boolean,
      JSON,
      Array,
      Object,
      isNaN,
      parseInt,
      parseFloat,
      undefined,
    });
    let jsError = null;
    try {
      vm.runInContext(code, jsCtx, { filename: "generated-" + id + ".js" });
    } catch (e) {
      jsError = e;
    }
    // Parity alone would pass a wrong answer that all targets agree on.
    const expectedTail = {
      binarysearch: ["Found 42 at index 6"],
      quicksort: ["Sorted: 3, 10, 14, 29, 33, 47, 55, 62, 71, 90"],
      dijkstra: ["distance to F = 12", "Shortest path: A → C → B → D → E → F"],
    }[id];
    if (expectedTail) {
      ok(
        JSON.stringify(runtimeLines.slice(-expectedTail.length)) ===
          JSON.stringify(expectedTail),
        "preset '" + id + "': computes the right answer (got " +
          JSON.stringify(runtimeLines.slice(-expectedTail.length)) + ")",
      );
    }
    if (id === "sum") {
      const loops = run("traceGetRun() && traceGetRun().loops");
      ok(
        Array.isArray(loops) &&
          loops.length === 1 &&
          loops[0].iterations === 10,
        "sum preset: loop instrumentation records 10 iterations",
      );
    }
    ok(!jsError, "preset '" + id + "': generated JS runs");
    ok(
      !jsError && JSON.stringify(runtimeLines) === JSON.stringify(jsLines),
      "preset '" + id + "': runtime output matches generated JS",
    );
    if (!jsError && JSON.stringify(runtimeLines) !== JSON.stringify(jsLines)) {
      console.log("  runtime:", JSON.stringify(runtimeLines));
      console.log("  genjs  :", JSON.stringify(jsLines));
    }

    // ---- Python / pseudocode / C++ ----
    const pyCode = run("generateCode('python')");
    const pyRes = runPython(pyCode);
    if (pyRes.skipped) {
      console.log("SKIP  preset '" + id + "': Python not installed");
    } else {
      ok(!pyRes.err, "preset '" + id + "': generated Python runs");
      if (!pyRes.err) {
        const pyLines = pyRes.out.split("\n");
        if (pyLines.length && pyLines[pyLines.length - 1] === "") pyLines.pop();
        ok(
          JSON.stringify(pyLines) === JSON.stringify(runtimeLines),
          "preset '" + id + "': Python output matches runtime",
        );
        if (JSON.stringify(pyLines) !== JSON.stringify(runtimeLines)) {
          console.log("  runtime:", JSON.stringify(runtimeLines));
          console.log("  python :", JSON.stringify(pyLines));
        }
      } else if (pyRes.err && pyRes.err.stderr) {
        console.log("  python stderr:", String(pyRes.err.stderr).slice(0, 800));
      }
    }
    const pseudo = run("generateCode('pseudocode')");
    ok(
      pseudo.length > 20 && pseudo.indexOf("Unsupported language") === -1,
      "preset '" + id + "': pseudocode generated",
    );
  const cpp = run("generateCode('cpp')");
  ok(
    cpp.indexOf("int main") !== -1 && cpp.indexOf("Unsupported language") === -1,
    "preset '" + id + "': C++ generated",
  );
  const braceBalance =
    (cpp.match(/{/g) || []).length - (cpp.match(/}/g) || []).length;
  ok(braceBalance === 0, "preset '" + id + "': C++ braces balanced");
  }

  // ---- synthetic graph: foreach / while / sequence / switch / do_once ----
  run(`
    (function () {
    variables.length = 0;
    variables.push({ id: 1, name: "acc", type: "number", defaultValue: 0 });
    functions.clear();
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    setCurrentGraph(mainGraph);
    const mk = (t, f) => { const n = new GNode(t, 0, 0); if (f) { n.fields = Object.assign(n.fields, f); n.layout(); } mainGraph.nodes.push(n); return n; };
    const e = mk("entry");
    const fe = mk("foreach");
    const arr = mk("array_create");
    const pr1 = mk("print");
    const up = mk("to_upper");
    const str = mk("string_literal", { value: "héllo" });
    const wl = mk("whileloop");
    const bf = mk("bool_literal", { value: false });
    const seq = mk("sequence", { count: 3 });
    const dop = mk("do_once");
    const pr2 = mk("print");
    const ts = mk("to_string");
    const len = mk("array_length");
    const arr2 = mk("array_create");
    const one = mk("number_literal", { value: 1 });
    const add = mk("add");
    const sw = mk("switch", { count: 2 });
    const z = mk("number_literal", { value: 0 });
    const pr3 = mk("print");
    const sz = mk("string_literal", { value: "zero" });
    const setv = mk("set_variable", {});
    const len2 = mk("array_length");
    const arr3 = mk("array_create");
    const five = mk("number_literal", { value: 5 });
    const add2 = mk("add");
    setv.varId = 1;
    const wire = (a, ap, b, bp) => mainGraph.connections.push(new GConnection(a.id, ap, b.id, bp));
    wire(e, 0, fe, 0);
    wire(arr, 0, fe, 1);
    wire(fe, 0, pr1, 0);
    wire(up, 0, pr1, 1);
    wire(str, 0, up, 0);
    wire(fe, 3, wl, 0);
    wire(bf, 0, wl, 1);
    wire(wl, 0, pr1, 0);
    wire(wl, 1, seq, 0);
    wire(seq, 0, dop, 0);
    wire(dop, 0, pr2, 0);
    wire(ts, 0, pr2, 1);
    wire(add, 0, ts, 0);
    wire(len, 0, add, 0);
    wire(one, 0, add, 1);
    wire(arr2, 0, len, 0);
    wire(seq, 1, sw, 0);
    wire(z, 0, sw, 1);
    wire(sw, 0, pr3, 0);
    wire(sz, 0, pr3, 1);
    wire(seq, 2, setv, 0);
    wire(add2, 0, setv, 1);
    wire(len2, 0, add2, 0);
    wire(five, 0, add2, 1);
    wire(arr3, 0, len2, 0);
    })();
  `);
  const synPy = run("generateCode('python')");
  const synRes = runPython(synPy);
  if (synRes.skipped) {
    console.log("SKIP  synthetic graph: Python not installed");
  } else {
    ok(!synRes.err, "synthetic graph: Python runs");
    if (synRes.err) {
      console.log(
        "  synthetic python stderr:",
        String(synRes.err.stderr || synRes.err).slice(0, 1200),
      );
    } else {
      const lines = synRes.out.split("\n");
      if (lines.length && lines[lines.length - 1] === "") lines.pop();
      ok(
        JSON.stringify(lines) === JSON.stringify(["1", "zero"]),
        "synthetic graph: Python output is 1/zero (got " +
          JSON.stringify(lines) +
          ")",
      );
    }
  }
  const synPseudo = run("generateCode('pseudocode')");
  ok(
    synPseudo.indexOf("FOR EACH") !== -1 &&
      synPseudo.indexOf("WHILE") !== -1 &&
      synPseudo.indexOf("END IF") !== -1,
    "synthetic graph: pseudocode covers loops and branches",
  );
  const synCpp = run("generateCode('cpp')");
  const synBrace =
    (synCpp.match(/{/g) || []).length - (synCpp.match(/}/g) || []).length;
  ok(synBrace === 0, "synthetic graph: C++ braces balanced");

  // ---- complexity fitting on the Sum preset (linear growth) ----
  run('loadPresetById("sum");');
  const pts = [];
  for (const n of [4, 8, 16, 32]) {
    await asyncRun(`
      return await rtExecute({ graph: mainGraph, animate: false, silent: true,
        captureTrace: true, vars: { n: ${n} } });
    `);
    pts.push({
      n,
      ops: run(
        "Object.keys(traceGetRun().counts).reduce((s,k)=>s+traceGetRun().counts[k],0)",
      ),
    });
  }
  const fit = JSON.parse(
    run("JSON.stringify(fitComplexity(" + JSON.stringify(pts) + "))"),
  );
  ok(
    fit && fit.name === "O(n)",
    "complexity fit reports O(n) for Sum preset (got " +
      (fit ? fit.name : "null") +
      ")",
  );
  run('setSetting("showHeatmap", true);');
  const heat = run(
    "nodeHeatColor(Number(Object.keys(traceGetRun().counts)[0]))",
  );
  ok(
    typeof heat === "string" && heat.indexOf("rgba") === 0,
    "heatmap returns a colour when enabled",
  );
  run('setSetting("showHeatmap", false);');

  // ---- Test Bench: function distance(0,0,3,4) = 5 ----
  run('loadPresetById("distance");');
  const fnId = run(
    '(function(){ const f=[...functions.values()].find(x=>x.name==="distance"); return f?f.id:null; })()',
  );
  ok(fnId !== null, "distance preset registers a user function");
  const passRes = JSON.parse(
    JSON.stringify(
      await asyncRun(`
      return await runTest(getFunctionById(${fnId}), {
        id: 1, name: "t", enabled: true, tolerance: null,
        inputs: { x1: 0, y1: 0, x2: 3, y2: 4 },
        expected: { value: 5 },
      });
    `),
    ),
  );
  ok(passRes.status === "pass", "Test Bench passes distance(0,0,3,4)=5");
  const failRes = JSON.parse(
    JSON.stringify(
      await asyncRun(`
      return await runTest(getFunctionById(${fnId}), {
        id: 2, name: "t", enabled: true, tolerance: null,
        inputs: { x1: 0, y1: 0, x2: 3, y2: 4 },
        expected: { value: 4 },
      });
    `),
    ),
  );
  ok(failRes.status === "fail", "Test Bench detects a wrong expectation");
  ok(run("RUNTIME.silent") === false, "Test Bench restores RUNTIME.silent");

  // ---- Universal data-type registry: colors, shapes, gradients ----
  const typeRegistry = JSON.parse(
    run(`
      JSON.stringify({
        colors: Object.keys(PIN_COLOR).length,
        number: pinColorFor({ type: "number" }),
        numberArray: pinColorFor({ type: "number", container: "array" }),
        numberSet: pinColorFor({ type: "number", container: "set" }),
        numberMap: pinColorFor({ type: "number", container: "map" }),
        shapes: [
          pinShapeFor({ type: "number" }),
          pinShapeFor({ type: "number", container: "array" }),
          pinShapeFor({ type: "number", container: "set" }),
          pinShapeFor({ type: "number", container: "map" })
        ],
        castPaint: wirePaintForPins({ type: "number" }, { type: "string" }),
        samePaint: wirePaintForPins({ type: "number" }, { type: "number" }),
      })
    `),
  );
  ok(typeRegistry.colors >= 8, "type registry exposes a color for every pin type");
  const containerColors = [
    typeRegistry.number,
    typeRegistry.numberArray,
    typeRegistry.numberSet,
    typeRegistry.numberMap,
  ];
  ok(
    new Set(containerColors).size === 4,
    "each container variant of a type gets a distinct color",
  );
  ok(
    new Set(typeRegistry.shapes).size === 4 &&
      typeRegistry.shapes[0] === "circle" &&
      typeRegistry.shapes[1] === "square" &&
      typeRegistry.shapes[2] === "diamond" &&
      typeRegistry.shapes[3] === "hex",
    "container types map to distinct pin shapes",
  );
  ok(
    typeof typeRegistry.castPaint === "object" &&
      typeRegistry.castPaint.from &&
      typeRegistry.castPaint.to &&
      typeRegistry.castPaint.from !== typeRegistry.castPaint.to,
    "conversion edges request a source→target gradient",
  );
  ok(
    typeof typeRegistry.samePaint === "string",
    "same-type edges stay a solid color",
  );

  // ---- Real-time conversion compatibility + runtime/codegen parity ----
  const compat = JSON.parse(
    run(`
      JSON.stringify({
        numberString: pinTypesCompatible({ type: "number" }, { type: "string" }),
        numberSeries: pinTypesCompatible({ type: "number" }, { type: "series" }),
        execNumber: pinTypesCompatible({ type: "exec" }, { type: "number" }),
        arraySet: pinTypesCompatible({ type: "array" }, { type: "number", container: "set" }),
        singleArray: pinTypesCompatible({ type: "number" }, { type: "number", container: "array" }),
        arrayToSetKind: pinConnectionInfo(
          { type: "array" },
          { type: "number", container: "set" },
        ).kind,
      })
    `),
  );
  ok(compat.numberString, "number→string is auto-convertible");
  ok(!compat.numberSeries, "number→series is rejected");
  ok(!compat.execNumber, "exec does not connect to data pins");
  ok(compat.arraySet && compat.arrayToSetKind === "array-set", "array→set converts");
  ok(!compat.singleArray, "single→array is rejected");

  const converted = await asyncRun(`
    variables.length = 0;
    variables.push({ id: 1, name: "converted", type: "number", container: "single",
      defaultValue: 0, scope: "global", graphId: null });
    functions.clear();
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    setCurrentGraph(mainGraph);
    const entry = new GNode("entry", 0, 0);
    const text = new GNode("string_literal", 200, 0);
    text.fields.value = "42";
    const setv = new GNode("set_variable", 400, 0, { varId: 1 });
    mainGraph.nodes.push(entry, text, setv);
    const wiredExec = tryConnect(entry.id, "out", 0, setv.id, "in", 0);
    const wiredValue = tryConnect(text.id, "out", 0, setv.id, "in", 1);
    const outType = text.def().out[0].type;
    const inType = setv.def().in[1].type;
    const varRec = getVariableById(1);
    const r = await rtExecute({ graph: mainGraph, animate: false, silent: true });
    return { wiredExec, wiredValue, outType, inType, varRec, result: r.env.vars.converted, status: r.status, conns: mainGraph.connections.length };
  `);
  ok(
    converted.wiredExec && converted.wiredValue,
    "dragging a string pin onto a number input is accepted",
  );
  ok(
    converted.result === 42,
    "runtime coerces string→number on conversion edges (got " +
      converted.result +
      ")",
  );
  const convertedJs = run("generateCode('javascript')");
  ok(
    convertedJs.includes("Number(") && convertedJs.includes("converted"),
    "codegen emits the same string→number conversion",
  );

  // ---- Container type propagation across bound nodes ----
  const containerSync = JSON.parse(
    run(`
      JSON.stringify((function () {
        variables.length = 0;
        variables.push({ id: 1, name: "bucket", type: "number", container: "single",
          defaultValue: 0, scope: "global", graphId: null });
        functions.clear();
        mainGraph.nodes.length = 0;
        mainGraph.connections.length = 0;
        setCurrentGraph(mainGraph);
        const entry = new GNode("entry", 0, 0);
        const arr = new GNode("array_create", 200, 0);
        const setv = new GNode("set_variable", 400, 0, { varId: 1 });
        mainGraph.nodes.push(entry, arr, setv);
        tryConnect(entry.id, "out", 0, setv.id, "in", 0);
        setVariableContainer(1, "array");
        const setDefAfterArray = setv.def().in[1];
        const wiredArray = tryConnect(arr.id, "out", 0, setv.id, "in", 1);
        setVariableContainer(1, "set");
        const stillWiredAfterSet = mainGraph.connections.some(
          (c) => c.toNodeId === setv.id && c.toPin === 1,
        );
        const setDefAfterSet = setv.def().in[1];
        setVariableContainer(1, "map");
        const stillWiredAfterMap = mainGraph.connections.some(
          (c) => c.toNodeId === setv.id && c.toPin === 1,
        );
        return {
          arrayContainer: setDefAfterArray.container,
          setContainer: setDefAfterSet.container,
          wiredArray,
          stillWiredAfterSet,
          stillWiredAfterMap,
          varContainer: getVariableById(1).container,
        };
      })())
    `),
  );
  ok(
    containerSync.arrayContainer === "array" &&
      containerSync.setContainer === "set" &&
      containerSync.varContainer === "map",
    "variable container changes propagate into bound node pin defs",
  );
  ok(
    containerSync.wiredArray && containerSync.stillWiredAfterSet,
    "array→set conversion keeps compatible connections alive",
  );
  ok(
    !containerSync.stillWiredAfterMap,
    "switching to an incompatible container severs wired connections",
  );

  const containerRuntime = await asyncRun(`
    variables.length = 0;
    variables.push({ id: 1, name: "items", type: "number", container: "array",
      defaultValue: [1, 2, 2], scope: "global", graphId: null });
    variables.push({ id: 2, name: "bucket", type: "number", container: "set",
      defaultValue: new Set(), scope: "global", graphId: null });
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    setCurrentGraph(mainGraph);
    const entry = new GNode("entry", 0, 0);
    const get = new GNode("get_variable", 200, 0, { varId: 1 });
    const setv = new GNode("set_variable", 500, 0, { varId: 2 });
    mainGraph.nodes.push(entry, get, setv);
    tryConnect(entry.id, "out", 0, setv.id, "in", 0);
    tryConnect(get.id, "out", 0, setv.id, "in", 1);
    const r = await rtExecute({ graph: mainGraph, animate: false, silent: true });
    const v = r.env.vars.bucket;
    return { isSet: v instanceof Set, size: v && v.size, status: r.status };
  `);
  ok(
    containerRuntime.isSet && containerRuntime.size === 2,
    "runtime converts an array value into a set-container variable",
  );
  const containerJs = run("generateCode('javascript')");
  ok(
    containerJs.includes("new Set("),
    "codegen emits a Set initializer/conversion for set containers",
  );

  // ---- Enumerations, structures and Object variables ----
  const typedData = JSON.parse(
    run(`
      (function () {
      enumDefinitions.length = 0;
      structDefinitions.length = 0;
      nextEnumId = 1;
      nextStructId = 1;
      const state = createEnumDefinition("State", ["Idle", "Active"]);
      const actor = createStructDefinition("Actor", [
        { name: "health", type: "number" },
        { name: "state", type: dataTypeId("enum", state.id) },
      ]);
      variables.length = 0;
      const actorVar = createVariableOfType(dataTypeId("struct", actor.id), "actor");
      const entry = new GNode("entry", 0, 0);
      const enumNode = new GNode("enum_literal", 200, 0, {
        fields: { enumId: state.id, value: "Active" },
      });
      const make = new GNode("make_struct", 400, 0, {
        fields: { structId: actor.id },
      });
      make.inputDefaults.health = 42;
      const set = new GNode("set_variable", 600, 0, { varId: actorVar.id });
      const get = new GNode("get_variable", 800, 0, { varId: actorVar.id });
      const split = new GNode("break_struct", 1000, 0, {
        fields: { structId: actor.id },
      });
      const print = new GNode("print", 1200, 0);
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      mainGraph.nodes.push(entry, enumNode, make, set, get, split, print);
      const enumWired = tryConnect(enumNode.id, "out", 0, make.id, "in", 1);
      const makeWired = tryConnect(make.id, "out", 0, set.id, "in", 1);
      const getWired = tryConnect(get.id, "out", 0, split.id, "in", 0);
      const fieldWired = tryConnect(split.id, "out", 0, print.id, "in", 1);
      tryConnect(entry.id, "out", 0, set.id, "in", 0);
      tryConnect(set.id, "out", 0, print.id, "in", 0);
      globalThis.__typedData = { state, actor, actorVar, enumWired, makeWired, getWired, fieldWired };
      return JSON.stringify(globalThis.__typedData);
      })()
    `),
  );
  ok(
    typedData.enumWired &&
      typedData.makeWired &&
      typedData.getWired &&
      typedData.fieldWired,
    "enum and structure pins connect with their declared types",
  );
  const typedDataRun = await asyncRun(`
    return await rtExecute({ graph: mainGraph, animate: false, silent: true, captureTrace: true });
  `);
  const typedDataLogs = typedDataRun.trace.steps
    .filter((step) => step.log && step.log.kind !== "sys")
    .map((step) => step.log.text);
  ok(
    typedDataRun.env.vars.actor.health === 42 &&
      typedDataRun.env.vars.actor.state === "Active" &&
      typedDataLogs.includes("42"),
    "Make/Break Struct and enum values execute correctly (" +
      JSON.stringify({
        actor: typedDataRun.env.vars.actor,
        logs: typedDataLogs,
      }) +
      ")",
  );
  const typedDataJs = run("generateCode('javascript')");
  const typedDataJsLogs = [];
  vm.runInContext(typedDataJs, vm.createContext({
    console: { log: (...args) => typedDataJsLogs.push(args.map(String).join(" ")) },
    performance,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    isNaN,
    parseInt,
    parseFloat,
  }));
  ok(
    JSON.stringify(typedDataJsLogs) === JSON.stringify(typedDataLogs),
    "generated JavaScript matches enum/structure runtime output",
  );
  const typedDataPy = runPython(run("generateCode('python')"));
  if (typedDataPy.skipped) console.log("SKIP  Python enum/structure execution");
  else
    ok(
      !typedDataPy.err && typedDataPy.out.trim().endsWith("42"),
      "generated Python handles enum and structure nodes",
    );
  const typedDataSave = JSON.parse(run("JSON.stringify(exportGraph())"));
  run("importGraph(JSON.parse(" + JSON.stringify(JSON.stringify(typedDataSave)) + "));");
  ok(
    run("getDataTypeDefinition('enum:' + __typedData.state.id).values[1]") === "Active" &&
      run("getDataTypeDefinition('struct:' + __typedData.actor.id).fields.length") === 2,
    "enum and structure definitions round-trip with the graph",
  );
  const typedDataEditing = JSON.parse(run(`
    (function () {
      const { state, actor } = __typedData;
      const enumUpdated = updateEnumDefinition(state.id, "Mode", ["Idle", "Active", "Paused"]);
      const structUpdated = updateStructDefinition(actor.id, "Actor", [
        { name: "health", type: "number" },
        { name: "state", type: dataTypeId("enum", state.id) },
        { name: "alive", type: "boolean" },
      ]);
      const make = mainGraph.nodes.find((node) => node.type === "make_struct");
      const literal = mainGraph.nodes.find((node) => node.type === "enum_literal");
      return JSON.stringify({
        enumUpdated,
        structUpdated,
        enumName: getDataTypeDefinition(dataTypeId("enum", state.id)).name,
        enumValue: literal.fields.value,
        structFields: make.def().in.map((pin) => pin.name),
        structDefault: make.inputDefaults.alive,
        enumDeleteBlocked: !deleteDataType("enum", state.id),
        structDeleteBlocked: !deleteDataType("struct", actor.id),
      });
    })()
  `));
  ok(
    typedDataEditing.enumUpdated &&
      typedDataEditing.structUpdated &&
      typedDataEditing.enumName === "Mode" &&
      typedDataEditing.enumValue === "Active" &&
      typedDataEditing.structFields.includes("alive") &&
      typedDataEditing.structDefault === false &&
      typedDataEditing.enumDeleteBlocked &&
      typedDataEditing.structDeleteBlocked,
    "editing named types updates dependent nodes and blocks deletion while in use",
  );

  const objectSwitch = run(`
    (function () {
      variables.length = 0;
      variables.push({ id: 1, name: "record", type: "object", container: "single",
        defaultValue: { a: 1 }, scope: "global", graphId: null });
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      const entry = new GNode("entry", 0, 0);
      const get = new GNode("get_variable", 200, 0, { varId: 1 });
      const sw = new GNode("switch", 400, 0, {
        fields: { count: 1, switchType: "object", caseValues: [{ a: 1 }] },
      });
      const match = new GNode("print", 600, 0);
      match.inputDefaults.value = "object-match";
      const fallback = new GNode("print", 600, 100);
      fallback.inputDefaults.value = "default";
      mainGraph.nodes.push(entry, get, sw, match, fallback);
      tryConnect(entry.id, "out", 0, sw.id, "in", 0);
      tryConnect(get.id, "out", 0, sw.id, "in", 1);
      tryConnect(sw.id, "out", 0, match.id, "in", 0);
      tryConnect(sw.id, "out", 1, fallback.id, "in", 0);
      return JSON.stringify({
        compatible: pinTypesCompatible(get.def().out[0], sw.def().in[1]),
        output: get.def().out[0],
        input: sw.def().in[1],
        values: [getVariableById(1).type, getVariableById(1).container],
      });
    })()
  `);
  ok(JSON.parse(objectSwitch).compatible, "Object variables connect to Object Switch inputs (" + objectSwitch + ")");
  const objectSwitchRun = await asyncRun(`
    return await rtExecute({ graph: mainGraph, animate: false, silent: true, captureTrace: true });
  `);
  const objectSwitchLogs = objectSwitchRun.trace.steps
    .filter((step) => step.log && step.log.kind !== "sys")
    .map((step) => step.log.text);
  ok(
    objectSwitchLogs.includes("object-match"),
    "Object Switch compares structured values deeply (" +
      JSON.stringify(objectSwitchLogs) +
      ")",
  );
  const objectSwitchJsLogs = [];
  vm.runInContext(run("generateCode('javascript')"), vm.createContext({
    console: { log: (...args) => objectSwitchJsLogs.push(args.map(String).join(" ")) },
    performance,
    Math,
    Number,
    String,
    Boolean,
    JSON,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    isNaN,
    parseInt,
    parseFloat,
  }));
  ok(
    JSON.stringify(objectSwitchJsLogs) === JSON.stringify(objectSwitchLogs),
    "generated JavaScript matches Object Switch runtime output",
  );
  const objectSave = JSON.parse(run("JSON.stringify(exportGraph())"));
  run("importGraph(JSON.parse(" + JSON.stringify(JSON.stringify(objectSave)) + "));");
  ok(
    run("getVariableById(1).type") === "object" &&
      run("getVariableById(1).defaultValue.a") === 1,
    "Object variable definitions and map defaults round-trip through graph JSON",
  );

  const enumSwitchType = "enum:" + run("__typedData.state.id");
  const structSwitchType = "struct:" + run("__typedData.actor.id");
  const switchScenarios = [
    { type: "number", label: "Number", value: 2.8, cases: [1, 2], expected: "number-case" },
    { type: "string", label: "String", value: "green", cases: ["red", "green"], expected: "string-case" },
    { type: "boolean", label: "Boolean", value: true, cases: [true, false], matchIndex: 0, expected: "boolean-case" },
    { type: "array", label: "Array", value: [1, { a: 2 }], cases: [[0], [1, { a: 2 }]], expected: "array-case" },
    { type: "series", label: "Series", value: { x: [1], y: [2] }, cases: [{ x: [0] }, { x: [1], y: [2] }], expected: "series-case" },
    { type: "any", label: "Any", value: { wrapped: [true] }, cases: [{ wrapped: [false] }, { wrapped: [true] }], expected: "any-case" },
    { type: enumSwitchType, label: "Enum", value: "Active", cases: ["Idle", "Active"], expected: "enum-case" },
    { type: structSwitchType, label: "Struct", value: { health: 5, state: "Active", alive: true }, cases: [{ health: 0, state: "Idle", alive: false }, { health: 5, state: "Active", alive: true }], expected: "struct-case" },
  ];
  for (const scenario of switchScenarios) {
    run(`
      (function () {
        mainGraph.nodes.length = 0;
        mainGraph.connections.length = 0;
        setCurrentGraph(mainGraph);
        const entry = new GNode("entry", 0, 0);
        const sw = new GNode("switch", 200, 0, {
          fields: {
            count: ${scenario.cases.length},
            switchType: ${JSON.stringify(scenario.type)},
            caseValues: ${JSON.stringify(scenario.cases)},
          },
          inputDefaults: { value: ${JSON.stringify(scenario.value)} },
        });
        const matched = new GNode("print", 400, 0, {
          inputDefaults: { value: ${JSON.stringify(scenario.expected)} },
        });
        const fallback = new GNode("print", 400, 100, {
          inputDefaults: { value: "wrong-default" },
        });
        mainGraph.nodes.push(entry, sw, matched, fallback);
        tryConnect(entry.id, "out", 0, sw.id, "in", 0);
        tryConnect(sw.id, "out", ${scenario.matchIndex ?? scenario.cases.length - 1}, matched.id, "in", 0);
        tryConnect(sw.id, "out", ${scenario.cases.length}, fallback.id, "in", 0);
      })()
    `);
    const scenarioRun = await asyncRun(`
      return await rtExecute({ graph: mainGraph, animate: false, silent: true, captureTrace: true });
    `);
    const scenarioLogs = scenarioRun.trace.steps
      .filter((step) => step.log && step.log.kind !== "sys")
      .map((step) => step.log.text);
    ok(
      scenarioLogs.includes(scenario.expected),
      "Switch on " + scenario.label + " selects its matching case",
    );
    const scenarioJsLogs = [];
    vm.runInContext(run("generateCode('javascript')"), vm.createContext({
      console: { log: (...args) => scenarioJsLogs.push(args.map(String).join(" ")) },
      performance,
      Math,
      Number,
      String,
      Boolean,
      JSON,
      Array,
      Object,
      Set,
      Map,
      WeakMap,
      isNaN,
      parseInt,
      parseFloat,
    }));
    ok(
      JSON.stringify(scenarioJsLogs) === JSON.stringify(scenarioLogs),
      "generated " + scenario.label + " Switch matches Play",
    );
    const scenarioPy = runPython(run("generateCode('python')"));
    if (scenarioPy.skipped)
      console.log("SKIP  Python " + scenario.label + " Switch execution");
    else
      ok(
        !scenarioPy.err &&
          scenarioPy.out.trim().endsWith(scenario.expected),
        "generated Python Switch matches " + scenario.label + " Play",
      );
  }

  const commentHitTest = run(`
    (function () {
      mainGraph.nodes.length = 0;
      setCurrentGraph(mainGraph);
      const comment = new GNode("comment", 0, 0);
      comment.fields.w = 300;
      comment.fields.h = 200;
      comment.fields.color = "#123456";
      comment.fields.bgColor = "#234567";
      comment.fields.borderColor = "#345678";
      comment.layout();
      const style = commentStyle(comment);
      const styleUsesCustomColors =
        style.accent === "#123456" &&
        style.bg === "#234567" &&
        style.border === "#345678";
      mainGraph.nodes.push(comment);
      const resizePoint = { x: 292, y: 192 };
      const commentResizeWorks = commentResizeTargetAt(resizePoint.x, resizePoint.y) === comment;
      const child = new GNode("entry", 270, 175);
      mainGraph.nodes.push(child);
      const childTakesClick = nodeAt(resizePoint.x, resizePoint.y) === child;
      const resizeDoesNotStealChild = commentResizeTargetAt(resizePoint.x, resizePoint.y) === null;
      return styleUsesCustomColors &&
        commentResizeWorks &&
        childTakesClick &&
        resizeDoesNotStealChild;
    })()
  `);
  ok(
    commentHitTest,
    "nodes inside a comment take priority over the comment resize handle",
  );

  // ---- Is Valid node ----
  const validGraph = `
    (function () {
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    variables.length = 0;
    variables.push({ id: 1, name: "maybe", type: "any", container: "single",
      defaultValue: null, scope: "global", graphId: null });
    variables.push({ id: 2, name: "ok", type: "boolean", container: "single",
      defaultValue: false, scope: "global", graphId: null });
    setCurrentGraph(mainGraph);
    const entry = new GNode("entry", 0, 0);
    const get = new GNode("get_variable", 200, 0, { varId: 1 });
    const valid = new GNode("is_valid", 400, 0);
    const setv = new GNode("set_variable", 600, 0, { varId: 2 });
    mainGraph.nodes.push(entry, get, valid, setv);
    tryConnect(entry.id, "out", 0, setv.id, "in", 0);
    tryConnect(get.id, "out", 0, valid.id, "in", 0);
    tryConnect(valid.id, "out", 0, setv.id, "in", 1);
    })()
  `;
  run(validGraph);
  let validNull = await asyncRun(
    `const r = await rtExecute({ graph: mainGraph, animate: false, silent: true, vars: { maybe: null } }); return r.env.vars.ok;`,
  );
  ok(validNull === false, "Is Valid returns false for null");
  let validNumber = await asyncRun(
    `const r = await rtExecute({ graph: mainGraph, animate: false, silent: true, vars: { maybe: 5 } }); return r.env.vars.ok;`,
  );
  ok(validNumber === true, "Is Valid returns true for a value");
  let validNaN = await asyncRun(
    `const r = await rtExecute({ graph: mainGraph, animate: false, silent: true, vars: { maybe: NaN } }); return r.env.vars.ok;`,
  );
  ok(validNaN === false, "Is Valid returns false for NaN");
  const validJs = run("generateCode('javascript')");
  ok(
    validJs.includes("__v !== null") && validJs.includes("is_valid") === false,
    "Is Valid codegen guards null/undefined/NaN",
  );

  // ---- Local variables: scope, runtime isolation, persistence, clipboard ----
  const localGraph = {
    id: "local-graph",
    name: "local-graph",
    nodes: [],
    connections: [],
  };
  run(`
    variables.length = 0;
    variables.push({ id: 1, name: "tmp", type: "number", container: "single",
      defaultValue: 100, scope: "global", graphId: null });
    variables.push({ id: 2, name: "tmp", type: "number", container: "single",
      defaultValue: 7, scope: "graph", graphId: "local-graph" });
  `);
  const localRun = await asyncRun(`
    const g = { id: "local-graph", name: "local-graph", nodes: [], connections: [] };
    const entry = new GNode("entry", 0, 0);
    const lit = new GNode("number_literal", 200, 0);
    lit.fields.value = 3;
    const setv = new GNode("set_variable", 400, 0, { varId: 2 });
    g.nodes.push(entry, lit, setv);
    g.connections.push(new GConnection(entry.id, 0, setv.id, 0));
    g.connections.push(new GConnection(lit.id, 0, setv.id, 1));
    const r = await rtExecute({ graph: g, animate: false, silent: true });
    return {
      local: r.env.locals ? r.env.locals.tmp : undefined,
      global: r.env.vars.tmp,
      status: r.status,
    };
  `);
  ok(
    localRun.local === 3 && localRun.global === 100,
    "local variables are isolated from same-named globals",
  );

  const outOfScope = await asyncRun(`
    const g = { id: "other-graph", name: "other-graph", nodes: [], connections: [] };
    const entry = new GNode("entry", 0, 0);
    const lit = new GNode("number_literal", 200, 0);
    lit.fields.value = 3;
    const setv = new GNode("set_variable", 400, 0, { varId: 2 });
    g.nodes.push(entry, lit, setv);
    g.connections.push(new GConnection(entry.id, 0, setv.id, 0));
    g.connections.push(new GConnection(lit.id, 0, setv.id, 1));
    const r = await rtExecute({ graph: g, animate: false, silent: true });
    return { local: r.env.locals ? r.env.locals.tmp : undefined, status: r.status };
  `);
  ok(
    outOfScope.status === "done" && outOfScope.local === undefined,
    "local variables cannot be written from another graph",
  );

  const localPersist = JSON.parse(
    run(`
      JSON.stringify((function () {
        const data = exportGraph();
        importGraph(JSON.parse(JSON.stringify(data)));
        const restored = getVariableById(2);
        return {
          container: restored.container,
          scope: restored.scope,
          graphId: restored.graphId,
          defaultValue: restored.defaultValue,
        };
      })())
    `),
  );
  ok(
    localPersist.scope === "graph" &&
      localPersist.graphId === "local-graph" &&
      localPersist.container === "single" &&
      localPersist.defaultValue === 7,
    "local variables round-trip through export/import",
  );

  const clipboardScope = JSON.parse(
    run(`
      JSON.stringify((function () {
        setCurrentGraph(mainGraph);
        const before = mainGraph.nodes.length;
        clipboard = {
          nodes: [{ id: 900, type: "get_variable", x: 0, y: 0, varId: 2 }],
          connections: [],
          minX: 0,
          minY: 0,
        };
        pasteFromClipboard(10, 10);
        return { before, after: mainGraph.nodes.length };
      })())
    `),
  );
  ok(
    clipboardScope.after === clipboardScope.before,
    "pasting a node that references another graph's local is skipped",
  );

  const localLifecycle = JSON.parse(
    run(`
      JSON.stringify((function () {
        const fn = new FunctionRec(99, "locals_fn");
        functions.set(fn.id, fn);
        variables.push({ id: 50, name: "inside", type: "number", container: "single",
          defaultValue: 1, scope: "graph", graphId: fn.graph.id });
        const before = localVariablesForGraph(fn.graph).length;
        deleteFunction(fn.id);
        return { before, after: localVariablesForGraph(fn.graph).length };
      })())
    `),
  );
  ok(
    localLifecycle.before === 1 && localLifecycle.after === 0,
    "deleting a function removes its local variables",
  );

  const inUse = JSON.parse(
    run(`
      JSON.stringify((function () {
        variables.length = 0;
        variables.push({ id: 1, name: "used", type: "number", container: "single",
          defaultValue: 0, scope: "global", graphId: null });
        mainGraph.nodes.length = 0;
        mainGraph.connections.length = 0;
        setCurrentGraph(mainGraph);
        const get = new GNode("get_variable", 0, 0, { varId: 1 });
        mainGraph.nodes.push(get);
        deleteVariable(1);
        return { nodes: mainGraph.nodes.length, vars: variables.length };
      })())
    `),
  );
  ok(
    inUse.nodes === 0 && inUse.vars === 0,
    "deleting a variable in use removes its nodes",
  );

  // ---- Node reference documents the new type system ----
  const refJson = JSON.parse(run("nodeReferenceJSONText()"));
  ok(
    refJson.nodeTypes.some((n) => n.type === "is_valid") &&
      (refJson.pinContainers || []).indexOf("set") !== -1 &&
      refJson.graphFormat.variable.container.indexOf("array") !== -1,
    "node reference exports Is Valid and container metadata",
  );

  // ---- Files category: helpers ----
  const helper = (expr) => JSON.parse(run("JSON.stringify(" + expr + ")"));
  const same = (actual, expected, label) => {
    const good = JSON.stringify(actual) === JSON.stringify(expected);
    ok(good, label);
    if (!good) console.log("  got:", JSON.stringify(actual));
  };

  same(
    helper(
      String.raw`ngParseCsv('﻿name,note,code\r\n"Ada, L.","say ""hi""\nbye",007\r\n\r\nBob,,3.5', ",", true, true, "null").rows`,
    ),
    [
      { name: "Ada, L.", note: 'say "hi"\nbye', code: "007" },
      { name: "Bob", note: null, code: 3.5 },
    ],
    "CSV: quotes, embedded newlines, BOM, blank lines, leading zeros",
  );
  same(
    helper(String.raw`ngParseCsv("a\ta\t\n1\t2\t3\t4", "\\t", true, false, "text").headers`),
    ["a", "a_2", "column_3", "column_4"],
    "CSV: tab delimiter; repeated, blank and missing headers stay distinct",
  );
  same(
    helper(`ngParseCsv('a\\n"open', ",", true, true, "text")`),
    { rows: [], headers: [], rowCount: 0, ok: false, error: "Unterminated quoted field." },
    "CSV: unterminated quote reports an error",
  );
  same(
    helper(
      `ngParseCsv(ngToCsv([{ a: "x,y", b: 1 }, { b: 'q"q', c: " pad " }], ",").text, ",", true, true, "text").rows`,
    ),
    [
      { a: "x,y", b: 1, c: "" },
      { a: "", b: 'q"q', c: " pad " },
    ],
    "CSV: export collects headers across rows and round-trips",
  );
  same(
    helper(
      `[ngJoinPath("experiments/", "run_01", "csv").path, ngJoinPath("", "a.csv", ".csv").path, ngJoinPath("/", "a", "").path]`,
    ),
    ["experiments/run_01.csv", "a.csv", "/a"],
    "Format Path: separators and extensions are not doubled",
  );
  same(
    helper(`[ngFileInfo("dir/data.CSV"), ngFileInfo(".env").extension]`),
    [{ baseName: "data", extension: ".CSV", mimeType: "text/csv" }, ""],
    "File Info: base name, extension, MIME type",
  );

  // ---- Files category: interpreter vs generated JavaScript ----
  run(`(function () {
    const b = _builder();
    const entry = _node(b, "entry", 0, 0);
    const open = _node(b, "open_file", 0, 0);
    const csv = _node(b, "parse_csv", 0, 0);
    const count = _node(b, "print", 0, 0);
    const each = _node(b, "foreach", 0, 0);
    const get = _node(b, "object_get", 0, 0, { inputDefaults: { key: "name" } });
    const item = _node(b, "print", 0, 0);
    const path = _node(b, "format_path", 0, 0, {
      inputDefaults: { folder: "out", name: "copy", extension: "csv" } });
    const csvOut = _node(b, "export_csv", 0, 0);
    const read = _node(b, "read_text_file", 0, 0);
    const back = _node(b, "print", 0, 0);
    const parsed = _node(b, "parse_json", 0, 0, { inputDefaults: { jsonText: "{bad" } });
    const bad = _node(b, "print", 0, 0);
    const json = _node(b, "export_json", 0, 0, { fields: { prettyPrint: false } });
    const jsonOut = _node(b, "print", 0, 0);
    const txt = _node(b, "write_text_file", 0, 0);
    const info = _node(b, "file_info", 0, 0);
    const mime = _node(b, "print", 0, 0);

    _wire(b, entry, 0, open, 0);
    _wire(b, open, 0, count, 0);
    _wire(b, open, 1, csv, 0);
    _wire(b, csv, 2, count, 1);
    _wire(b, count, 0, each, 0);
    _wire(b, csv, 0, each, 1);
    _wire(b, each, 0, item, 0);
    _wire(b, each, 1, get, 0);
    _wire(b, get, 0, item, 1);
    _wire(b, each, 3, csvOut, 0);
    _wire(b, csv, 0, csvOut, 1);
    _wire(b, path, 0, csvOut, 2);
    _wire(b, csvOut, 0, read, 0);
    _wire(b, path, 0, read, 1);
    _wire(b, read, 0, back, 0);
    _wire(b, read, 1, back, 1);
    _wire(b, back, 0, bad, 0);
    _wire(b, parsed, 1, bad, 1);
    _wire(b, bad, 0, json, 0);
    _wire(b, csv, 1, json, 1);
    _wire(b, json, 0, jsonOut, 0);
    _wire(b, json, 1, jsonOut, 1);
    _wire(b, jsonOut, 0, txt, 0);
    _wire(b, read, 1, txt, 1);
    _wire(b, txt, 0, mime, 0);
    _wire(b, path, 0, info, 0);
    _wire(b, info, 2, mime, 1);

    importGraph(_build(b));
    FILE_STORE.set(open.id, { name: "people.csv", text: "name,age\\nAda,36\\nBob,41\\n", size: 23 });
  })()`);

  const appRun = JSON.parse(
    await asyncRun(`
      const res = await rtExecute({ graph: mainGraph, silent: false, animate: false, captureTrace: true });
      return JSON.stringify({
        status: res.status,
        lines: traceGetRun().steps.filter((s) => s.log).map((s) => s.log.text),
        files: Array.from(RUNTIME.runFiles),
      });
    `),
  );
  same(
    appRun.lines,
    [
      "2",
      "Ada",
      "Bob",
      "name,age\nAda,36\nBob,41",
      "false",
      '["name","age"]',
      "text/csv",
    ],
    "Files graph: interpreter output",
  );

  const fileCode = run("generateCode('javascript')");
  const written = new Map();
  const genLines = [];
  const fakeRequire = (name) =>
    name === "path"
      ? path.posix
      : {
          readFileSync: (f) =>
            f === "people.csv" ? "name,age\nAda,36\nBob,41\n" : written.get(f),
          statSync: () => ({ size: 23 }),
          mkdirSync() {},
          writeFileSync: (f, text) => written.set(f, text),
        };
  let genError = null;
  try {
    vm.runInContext(
      fileCode,
      vm.createContext({
        console: { log: (...a) => genLines.push(a.map(String).join(" ")) },
        require: fakeRequire,
      }),
    );
  } catch (e) {
    genError = e;
    console.log("  " + e.message);
  }
  ok(!genError && !fileCode.includes("// WARNING"), "Files graph: generated JS runs cleanly");
  // console.log prints arrays with String(); the interpreter prints JSON.
  same(genLines, appRun.lines, "Files graph: generated JS output matches");
  same(Array.from(written), appRun.files, "Files graph: generated JS writes the same files");

  const headless = await asyncRun(`
    const res = await rtExecute({ graph: mainGraph, silent: true, captureTrace: false });
    return res.status + ":" + RUNTIME.runFiles.size;
  `);
  same(headless, "done:3", "Files graph: headless run still round-trips written files");

  same(
    helper(`(function () {
      const before = FILE_STORE.size;
      isUndoRedoAction = true;
      importGraph(exportGraph());
      isUndoRedoAction = false;
      const afterUndo = FILE_STORE.size;
      importGraph(exportGraph());
      return [before, afterUndo, FILE_STORE.size, JSON.stringify(exportGraph()).includes("Ada,36")];
    })()`),
    [1, 1, 0, false],
    "picked files survive undo, clear on load, and are never saved",
  );

  same(
    helper(`(function () {
      const b = _builder();
      const flag = _node(b, "bool_literal", 0, 0);
      const csv = _node(b, "parse_csv", 0, 0, { inputDefaults: { text: "1,2", hasHeader: false } });
      _wire(b, flag, 0, csv, 1);
      importGraph(_build(b));
      const n = mainGraph.nodes.find((x) => x.type === "parse_csv");
      return [n.inputDefaults, n.fields.hasHeader, n.fields.autoNumber, mainGraph.connections.length];
    })()`),
    [{ csvText: "1,2", delimiter: "," }, false, false, 0],
    "old Parse CSV saves migrate (header flag to inspector, strings stay strings)",
  );
}

console.log(
  failures === 0 ? "\nALL CHECKS PASSED" : "\n" + failures + " CHECK(S) FAILED",
);
process.exit(failures === 0 ? 0 : 1);
