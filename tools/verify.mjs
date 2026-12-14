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
  "chart-spec.js",
  "chart-data.js",
  "chart-render.js",
  "chart-types.js",
  "chart-panel.js",
  "layout-model.js",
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
    return this.insertBefore(c, null);
  }
  append(...cs) {
    cs.forEach((c) => this.appendChild(c));
  }
  // Like the DOM: inserting a node moves it out of its old parent.
  insertBefore(c, ref) {
    if (c.parentElement) c.parentElement.removeChild(c);
    const at = ref ? this.children.indexOf(ref) : -1;
    this.children.splice(at < 0 ? this.children.length : at, 0, c);
    c.parentElement = this;
    c.parentNode = this;
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentElement = null;
    c.parentNode = null;
    return c;
  }
  remove() {
    if (this.parentElement) this.parentElement.removeChild(this);
  }
  get firstChild() {
    return this.children[0] || null;
  }
  set innerHTML(v) {
    this._html = String(v);
    if (this._html === "") while (this.children.length) this.removeChild(this.children[0]);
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
    run("chartColors(resolveChartSpec(activeChart())).bg") === "#123456",
    "an explicit plot colour overrides the theme token",
  );
  run('setSetting("plotBackground", "#10131a"); syncGraphConfigFromSettings();');
  ok(
    run("chartColors(resolveChartSpec(activeChart())).bg") === run('THEMES.dark["plot-bg"]'),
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
  ok(JSON.parse(persisted).version === 2, "exportGraph writes schema v2");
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
    clearAllChartData();
    const execution = await rtExecute({
      graph,
      animate: false,
      silent: false,
      captureTrace: false,
    });
    const series = getChart("Main").series.get(data.id);
    return {
      status: execution.status,
      points: series ? series.points : [],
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

  // ---- chart data transforms ----
  const transforms = run(`
    (function () {
      const q = chartQuartiles([1, 2, 3, 4, 100]);
      const hist = chartHistogram([[0, 1, 2, 3, 4]], 2);
      const heat = chartHeatmapMatrix(chartNormalizeData([[0, 0, 5], [1, 0, 7], [0, 1, 1]]));
      const cats = chartNormalizeData({ apples: 3, pears: 5 });
      const candle = chartNormalizeData([{ x: 1, open: 2, high: 6, low: 1, close: 4 }])[0];
      const boxed = chartNormalizeData({ a: [1, 2], b: [3] });
      const totals = new Map();
      chartStack(totals, "0", 2);
      const stacked = chartStack(totals, "0", 3);
      const long = Array.from({ length: 1000 }, (_, i) => ({ x: i, y: i === 500 ? 99 : 0 }));
      const thin = chartDecimate(long, 100);
      return {
        quartiles: q.median === 3 && q.outliers[0] === 100 && q.max === 4,
        histogram: hist.counts[0].join() === "2,3" && hist.edges.length === 3,
        heatmap: heat.cells.get("1,0") === 7 && heat.min === 1 && heat.max === 7,
        categories: cats.length === 2 && cats[1].cat === "pears" && cats[1].y === 5,
        candle: candle.o === 2 && candle.h === 6 && candle.y === 4,
        lists: boxed.length === 3 && boxed[2].cat === "b",
        stack: stacked.base === 2 && stacked.top === 5,
        decimate: thin.length <= 100 && thin.some((p) => p.y === 99),
      };
    })()
  `);
  for (const [name, passed] of Object.entries(transforms)) ok(passed, "chart transform: " + name);

  // ---- precedence: preset < node changes < drawer edits ----
  const layers = run(`
    (function () {
      const chart = getChart("Main");
      const node = new GNode("plot_graph", 0, 0);
      const untouched = Object.keys(chartNodeSpec(node)).length === 0;
      node.fields.title = "From node";
      node.fields.logY = true;
      chart.presetId = "presentation";
      const preset = resolveChartSpec(chart);
      chart.nodeSpec = chartNodeSpec(node);
      const fromNode = resolveChartSpec(chart);
      chart.overrides = { title: "From drawer" };
      const fromDrawer = resolveChartSpec(chart);
      chart.presetId = ""; chart.overrides = {}; chart.nodeSpec = {};
      return {
        untouched,
        preset: preset.titleSize === 20 && preset.yScale === "linear",
        node: fromNode.title === "From node" && fromNode.yScale === "log" && fromNode.titleSize === 20,
        drawer: fromDrawer.title === "From drawer",
      };
    })()
  `);
  for (const [name, passed] of Object.entries(layers)) ok(passed, "chart precedence: " + name);

  // ---- preset files ----
  const presetFiles = run(`
    (function () {
      localStorage.removeItem(CHART_PRESETS_KEY);
      const saved = saveCustomChartPreset("Mine", "", { type: "bar", stack: true });
      const file = JSON.parse(JSON.stringify(exportChartPresetsData()));
      deleteCustomChartPreset(saved.id);
      const emptied = getCustomChartPresets().length === 0;
      const back = importChartPresetsData(file)[0];
      const roundTrip = emptied && back.spec.type === "bar" && back.spec.stack === true && back.id === saved.id;
      const again = importChartPresetsData(file)[0];
      const hostile = sanitizeChartSpec(JSON.parse(
        '{"type":"nope","lineWidth":1e9,"background":"url(x)","junk":1,"__proto__":{"polluted":1},' +
        '"series":{"__proto__":{"color":"#000000"},"3":{"color":"red","stack":true}}}'));
      let rejected = 0;
      for (const bad of [null, {}, { app: CHART_PRESET_APP, version: 2, presets: [] },
        { app: CHART_PRESET_APP, version: 1, presets: [{ name: "ok", spec: {} }, { name: 5 }] }]) {
        try { importChartPresetsData(bad); } catch (e) { rejected++; }
      }
      const count = getCustomChartPresets().length;
      localStorage.removeItem(CHART_PRESETS_KEY);
      return {
        roundTrip,
        clashGetsNewId: again.id !== back.id,
        sanitised: hostile.type === undefined && hostile.lineWidth === 12 && hostile.background === undefined &&
          hostile.junk === undefined && ({}).polluted === undefined &&
          JSON.stringify(hostile.series) === '{"3":{"stack":true}}',
        badFilesRejected: rejected === 4 && count === 2,
      };
    })()
  `);
  for (const [name, passed] of Object.entries(presetFiles)) ok(passed, "chart presets: " + name);

  // ---- graph file: chart settings travel with it ----
  const chartSave = run(`
    (function () {
      chartImportState({}, false);
      const clean = exportGraph();
      const preset = saveCustomChartPreset("Travels", "", { type: "donut" });
      chartSelectPreset(preset.id);
      chartSetOverride("title", "Saved title");
      const data = JSON.parse(JSON.stringify(exportGraph()));
      localStorage.removeItem(CHART_PRESETS_KEY);
      chartImportState({}, false);
      importGraph(data);
      const spec = resolveChartSpec(getChart("Main"));
      importGraph(clean);
      return {
        optional: clean.charts === undefined,
        restored: spec.type === "donut" && spec.title === "Saved title",
        oldFileResets: getChart("Main").presetId === "" && !getChart("Main").overrides.title,
      };
    })()
  `);
  for (const [name, passed] of Object.entries(chartSave)) ok(passed, "chart save/load: " + name);

  // ---- two charts, run behaviour and trace replay ----
  const routing = await asyncRun(`
    chartImportState({}, false);
    const graph = { id: "chart-route", name: "chart route", nodes: [], connections: [] };
    const entry = new GNode("entry", 0, 0);
    const series = new GNode("plot_series", 0, 0);
    series.fields.lineWidth = 4;
    series.inputDefaults.y = 7;
    series.inputDefaults.x = 9;
    const plot = new GNode("plot_graph", 0, 0);
    plot.fields.chart = "Speed";
    plot.fields.preset = "bar";
    plot.inputDefaults.x = 3;
    const data = new GNode("plot_data", 0, 0);
    data.inputDefaults.data = { a: 1, b: 2 };
    graph.nodes.push(entry, series, plot, data);
    graph.connections.push(
      new GConnection(entry.id, 0, plot.id, 0),
      new GConnection(series.id, 0, plot.id, 2),
      new GConnection(plot.id, 0, data.id, 0));
    const run1 = await rtExecute({ graph, animate: false, silent: false, captureTrace: true });
    const speed = getChart("Speed");
    const shown = chartSeriesList(speed, resolveChartSpec(speed), chartColors(resolveChartSpec(speed)))[0];
    const routed = speed.series.get(series.id).points.length === 1 &&
      getChart("Main").series.get(data.id).points.length === 2;
    await rtExecute({ graph, animate: false, silent: false, captureTrace: false });
    const appended = speed.series.get(series.id).points.length === 2;
    speed.overrides = { onRun: "clear" };
    await rtExecute({ graph, animate: false, silent: false, captureTrace: false });
    const cleared = speed.series.get(series.id).points.length === 1;
    chartReplay(run1.trace.plotPoints, Infinity);
    const replayed = speed.series.get(series.id);
    const result = {
      routed,
      appended,
      cleared,
      nodeStyle: shown.lineWidth === 4 && shown.style === "bar" && shown.label === "Series 1",
      replay: replayed.node.lineWidth === 4 && replayed.points[0].x === 3 && speed.nodePresetId === "bar",
    };
    chartImportState({}, false);
    return result;
  `);
  for (const [name, passed] of Object.entries(routing)) ok(passed, "chart routing: " + name);

  // ---- every chart type draws awkward data ----
  const renderFailures = run(`
    (function () {
      const context = document.createElement("canvas").getContext("2d");
      const datasets = [
        [], [[1, 2]], [[-5, -3], [0, 0], [5, 8]], { a: 3, b: -2, c: 9 },
        [{ x: 1, open: 2, high: 6, low: 1, close: 4 }],
        Array.from({ length: 6000 }, (_, i) => [i, Math.sin(i), i % 7]),
      ];
      const failed = [];
      for (const type of CHART_TYPE_OPTIONS.map((o) => o.value))
        for (const [index, data] of datasets.entries())
          for (const log of [false, true]) {
            chartClearData(getChart("Main"));
            const chart = getChart("Main");
            chart.limit = 10000;
            for (const id of [1, 2])
              for (const point of chartNormalizeData(data))
                chartStorePoint(chart, Object.assign({ seriesId: id, label: "s" + id }, point), point.x);
            chart.overrides = {
              type, title: "t", subtitle: "s", valueLabels: true, stack: true, sortX: true,
              refLines: "x=1; y=2:Limit:#ff0000:dot; y=0..1:Band",
              xScale: log ? "log" : "linear", yScale: log ? "log" : "linear",
              legendPos: log ? "bottom" : "right",
              series: { 2: { axis: "right", smoothing: 3 } },
            };
            try {
              const layout = renderChart(context, 500, 300, chart, resolveChartSpec(chart));
              for (const [x, y] of [[250, 150], [0, 0], [60, 60]])
                drawChartHover(context, 500, 300, layout, x, y);
            } catch (error) {
              failed.push(type + "/" + index + "/" + log + ": " + error.message);
            }
          }
      chartImportState({}, false);
      return failed.slice(0, 8);
    })()
  `);
  ok(renderFailures.length === 0, "every chart type renders and hovers " + renderFailures.join(" | "));

  // ---- Plot panel auto-open brings a buried Plot tab forward ----
  const plotPanelShow = await asyncRun(`
    const graph = { id: "plot-panel-check", name: "Plot panel check", nodes: [], connections: [] };
    const entry = new GNode("entry", 0, 0);
    const plot = new GNode("plot_graph", 200, 0);
    graph.nodes.push(entry, plot);
    graph.connections.push(new GConnection(entry.id, 0, plot.id, 0));
    document.getElementById("graphpanel").classList.remove("hidden");
    // Plot is open but its tab is buried and the panel hidden.
    panelLayout = layoutDefault();
    panelLayout.parts.panel.visible = false;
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
      panelLayout.parts.panel.active = "graphpanel";
      panelLayout.parts.panel.visible = true;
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
        panelLayout = layoutDefault();
        panelLayout.parts.panel.active = "graphpanel";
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

  // ---- workbench layout model ----
  const model = run(`
    (function () {
      const s = layoutDefault();
      const tabs = (part) => layoutContainers(s, part).map((box) => box.id).join(",");
      const out = { panel: tabs("panel"), secondary: tabs("secondary") };

      layoutMoveView(s, "functions-panel", { part: "primary" });
      out.split = tabs("primary") + "|" + s.parts.primary.active;
      layoutMoveContainer(s, "graphpanel", { part: "panel", before: "outputpanel" });
      out.reordered = tabs("panel");
      layoutMoveContainer(s, "graphpanel", { into: "outputpanel" });
      out.joined = layoutContainerOf(s, "graphpanel").views.join(",");
      layoutResetView(s, "functions-panel");
      out.reset = layoutContainerOf(s, "functions-panel").views.join(",");

      layoutCloseView(s, "outputpanel");
      layoutCloseView(s, "graphpanel");
      out.emptied = s.parts.panel.visible;
      layoutTogglePart(s, "panel");
      out.reshown = tabs("panel");

      out.roundTrip = JSON.stringify(layoutSanitize(JSON.parse(JSON.stringify(s)))) === JSON.stringify(s);
      const dirty = JSON.parse(JSON.stringify(s));
      dirty.containers = dirty.containers.filter((box) => !box.views.includes("testpanel"));
      dirty.containers.push(
        { id: "x", part: "nowhere", views: ["codepanel"] },
        { id: "y", part: "panel", views: ["bogus", "library"] },
      );
      const clean = layoutSanitize(dirty);
      out.eachViewOnce = VIEW_DEFS.every(
        (def) => clean.containers.filter((box) => box.views.includes(def.id)).length === 1,
      );
      out.oldRejected = layoutSanitize({ docks: {}, panels: {} }) === null;
      return out;
    })()
  `);
  ok(
    model.panel === "outputpanel,graphpanel" && model.secondary === "inspector",
    "default layout puts Terminal and Plot side by side in the panel",
  );
  ok(
    model.split === "library,functions-panel|functions-panel" &&
      model.reordered === "graphpanel,outputpanel" &&
      model.joined === "outputpanel,graphpanel" &&
      model.reset === "variables-panel,local-variables-panel,functions-panel,selected-panel",
    "views and tabs move, reorder, join and reset " + JSON.stringify(model),
  );
  ok(
    model.emptied === false && model.reshown === "outputpanel",
    "closing the last view hides the part; toggling brings one back",
  );
  ok(
    model.roundTrip && model.eachViewOnce && model.oldRejected,
    "saved layouts round-trip, are repaired, and old dock layouts are rejected",
  );

  // ---- workbench rendering and panel API ----
  const bench = run(`
    (function () {
      const node = (id) => document.getElementById(id);
      const panel = workbench.parts.panel;
      panelLayout = layoutDefault();
      renderWorkbench();
      const out = { first: panel.content.children[0] === node("outputpanel") };
      panelShow("graphpanel");
      out.plotOnly = panel.content.children.length === 1 && panel.content.children[0] === node("graphpanel");
      out.parked = node("outputpanel").parentElement === workbench.park;
      out.actionsInTitle = viewUi.graphpanel.actions.parentElement === panel.actions;
      out.tabs = panel.tabs.children.map((tab) => tab.textContent).join(",");
      out.reveal = !panelNeedsReveal("graphpanel") && panelNeedsReveal("outputpanel");
      panelToggle("graphpanel");
      out.closed = panelIsClosed("graphpanel") && node("graphpanel").classList.contains("hidden");
      applyWorkspace({ version: 1, app: "nodegroid", panelLayout: { docks: {}, panels: {} } }, { silent: true });
      out.oldIgnored = panelIsClosed("graphpanel");
      resetWorkspaceLayout();
      out.reset = panelIsVisible("graphpanel");
      return out;
    })()
  `);
  ok(
    bench.first && bench.plotOnly && bench.parked && bench.actionsInTitle && bench.tabs === "Terminal,Plot",
    "the panel shows one tab at a time with its actions in the title bar " + JSON.stringify(bench),
  );
  ok(
    bench.reveal && bench.closed && bench.oldIgnored && bench.reset,
    "panel API reveals, closes and resets views",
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

// ---- variadic pins keep unrelated wires ----
{
  const result = run(`
    (function () {
      variables.length = 0;
      functions.clear();
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      undoStack.length = 0;
      redoStack.length = 0;
      const mk = (t) => { const n = new GNode(t, 0, 0); mainGraph.nodes.push(n); return n; };
      const wire = (a, ap, b, bp) => mainGraph.connections.push(new GConnection(a.id, ap, b.id, bp));
      const wires = (id) => mainGraph.connections
        .filter((c) => c.fromNodeId === id || c.toNodeId === id)
        .map((c) => (c.fromNodeId === id ? "out" + c.fromPin + ">" + c.toNodeId : "in" + c.toPin + "<" + c.fromNodeId))
        .sort();
      const seq = mk("sequence");
      const sw = mk("switch");
      const plot = mk("plot_graph");
      const t = [mk("print"), mk("print"), mk("print"), mk("print")];
      const s = [mk("plot_series"), mk("plot_series"), mk("plot_series")];
      const ids = { seq: seq.id, sw: sw.id, plot: plot.id, t: t.map((n) => n.id), s: s.map((n) => n.id) };

      addVariadicPin(mainGraph, seq);
      wire(seq, 0, t[0], 0); wire(seq, 1, t[1], 0); wire(seq, 2, t[2], 0);
      for (let i = 0; i < 4; i++) wire(sw, i, t[i], 0);
      for (let i = 0; i < 3; i++) wire(s[i], 0, plot, 2 + i);
      saveHistoryState();

      removeVariadicPin(mainGraph, seq, 1);
      const afterSeq = wires(seq.id);
      saveHistoryState();
      undo();
      const undone = wires(ids.seq);
      redo();

      const node = (id) => mainGraph.nodes.find((n) => n.id === id);
      addVariadicPin(mainGraph, node(ids.sw));
      const added = wires(ids.sw);
      removeVariadicPin(mainGraph, node(ids.sw), 0);
      const removed = wires(ids.sw);
      removeVariadicPin(mainGraph, node(ids.plot), 3);
      const plotWires = wires(ids.plot);

      const floor = removeVariadicPin(mainGraph, node(ids.seq), 0);
      const tail = canRemovePin(node(ids.sw), "out", node(ids.sw).def().out.length - 1);

      const snapshot = JSON.stringify(exportGraph().mainGraph);
      importGraph(exportGraph());
      const stable = JSON.stringify(exportGraph().mainGraph) === snapshot;

      return { ids, afterSeq, undone, added, removed, plotWires, floor, tail, stable,
        menu: getNodeDef({ type: "sequence", fields: {} }).out.length };
    })()
  `);
  const r = JSON.parse(JSON.stringify(result));
  const t = r.ids.t;
  const s = r.ids.s;
  const is = (actual, expected, label) => {
    const good = JSON.stringify(actual) === JSON.stringify(expected);
    ok(good, label);
    if (!good) console.log("  got:", JSON.stringify(actual));
  };
  is(r.afterSeq, ["out0>" + t[0], "out1>" + t[2]], "pins: removing a middle output keeps the others");
  is(r.undone, ["out0>" + t[0], "out1>" + t[1], "out2>" + t[2]], "pins: undo restores the removed pin and wire");
  is(r.added, ["out0>" + t[0], "out1>" + t[1], "out2>" + t[2], "out4>" + t[3]], "pins: adding a case keeps the default wire");
  is(r.removed, ["out0>" + t[1], "out1>" + t[2], "out3>" + t[3]], "pins: removing a case shifts later wires down");
  is(r.plotWires, ["in2<" + s[0], "in3<" + s[2]], "pins: removing a series keeps the other series");
  is([r.floor, r.tail, r.stable, r.menu], [false, false, true, 2], "pins: minimum, tail pin, round-trip, menu def");
}

// ---- growable operators, switch options, switch on string ----
{
  run(`
    (function () {
      variables.length = 0;
      functions.clear();
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      const mk = (type, fields, defaults) => {
        const n = new GNode(type, 0, 0);
        Object.assign(n.fields, fields || {});
        Object.assign(n.inputDefaults, defaults || {});
        n.layout();
        mainGraph.nodes.push(n);
        return n;
      };
      const wire = (a, ap, b, bp) => mainGraph.connections.push(new GConnection(a.id, ap, b.id, bp));
      let tail = mk("entry");
      const chain = (node) => { wire(tail, 0, node, 0); tail = node; };
      const show = (source) => { const pr = mk("print"); wire(source, 0, pr, 1); chain(pr); };

      show(mk("add", { count: 3 }, { a: 1, b: 2, c: 3 }));
      show(mk("multiply", { count: 4 }, { a: 2, b: 3, c: 4, d: 5 }));
      show(mk("min", { count: 3 }, { a: 5, b: 2, c: 8 }));
      show(mk("max", { count: 3 }, { a: 5, b: 2, c: 8 }));
      show(mk("and", { count: 3 }, { a: true, b: true, c: false }));
      show(mk("or", { count: 3 }, { a: false, b: false, c: true }));
      show(mk("xor", { count: 3 }, { a: true, b: true, c: true }));
      show(mk("concat", { count: 3 }, { a: "x", b: "y", c: "z" }));
      const list = mk("array_create", { count: 3 }, { 0: 4, 1: 5, 2: 6 });
      const sum = mk("array_sum");
      wire(list, 0, sum, 0);
      show(sum);
      const none = mk("array_length");
      wire(mk("array_create"), 0, none, 0);
      show(none);

      const fan = mk("sequence", { count: 6 });
      chain(fan);
      const say = (from, pinName, text) => {
        const pr = mk("print", {}, { value: text });
        wire(from, from.def().out.findIndex((p) => p.name === pinName), pr, 0);
      };
      const pick = (slot, type, fields, value) => {
        const n = mk(type, fields, { value });
        wire(fan, slot, n, 0);
        return n;
      };
      const offset = pick(0, "switch", { startIndex: 5 }, 6);
      say(offset, "6", "offset hit");
      say(offset, "default", "offset miss");
      const bare = pick(1, "switch", { hasDefault: false }, 99);
      say(bare, "0", "bare hit");
      const negative = pick(2, "switch", { startIndex: -2 }, -1.5);
      say(negative, "-2", "floor hit");
      say(negative, "default", "floor miss");
      const word = pick(3, "switch_string", { cases: ["red", "green"] }, "green");
      say(word, "red", "word red");
      say(word, "green", "word green");
      const other = pick(4, "switch_string", { cases: ["default", "two words"] }, "zz");
      wire(other, 0, mk("print", {}, { value: "case named default" }), 0);
      wire(other, 2, mk("print", {}, { value: "fallback" }), 0);
      const spaced = pick(5, "switch_string", { cases: ["default", "two words"] }, "two words");
      say(spaced, "two words", "spaced hit");
    })()
  `);
  const expected = [
    "6", "120", "2", "8", "false", "true", "true", "xyz", "15", "0",
    "offset hit", "floor hit", "word green", "fallback", "spaced hit",
  ];
  const is = (actual, wanted, label) => {
    const good = JSON.stringify(actual) === JSON.stringify(wanted);
    ok(good, label);
    if (!good) console.log("  got:", JSON.stringify(actual));
  };
  const played = JSON.parse(await asyncRun(`
    await rtExecute({ graph: mainGraph, silent: false, animate: false, captureTrace: true });
    return JSON.stringify(traceGetRun().steps.filter((s) => s.log).map((s) => s.log.text));
  `));
  is(played, expected, "growable nodes: Play output");

  const printed = [];
  vm.runInContext(
    run("generateCode('javascript')"),
    vm.createContext({ console: { log: (...a) => printed.push(a.map(String).join(" ")) } }),
  );
  is(printed, expected, "growable nodes: generated JS output matches");

  const py = runPython(run("generateCode('python')"));
  if (py.skipped) console.log("SKIP  growable nodes: Python not installed");
  else {
    if (py.err) console.log("  " + String(py.err.stderr || py.err).slice(0, 800));
    is(py.out.split("\n").filter(Boolean), expected, "growable nodes: generated Python output matches");
  }
  const cppText = run("generateCode('cpp')");
  ok(
    !cppText.includes("Unsupported") &&
      (cppText.match(/{/g) || []).length === (cppText.match(/}/g) || []).length,
    "growable nodes: C++ generated with balanced braces",
  );
  ok(!run("generateCode('pseudocode')").includes("Unsupported"), "growable nodes: pseudocode generated");

  const state = JSON.parse(run(`
    (function () {
      const before = JSON.stringify(exportGraph().mainGraph);
      importGraph(exportGraph());
      const stable = JSON.stringify(exportGraph().mainGraph) === before;
      const byType = (type) => mainGraph.nodes.find((n) => n.type === type);

      const add = byType("add");
      removeVariadicPin(mainGraph, add, 1);
      const defaults = JSON.stringify(add.inputDefaults);

      const word = byType("switch_string");
      const targets = () => mainGraph.connections
        .filter((c) => c.fromNodeId === word.id)
        .map((c) => word.def().out[c.fromPin].name)
        .sort();
      addVariadicPin(mainGraph, word);
      const names = word.def().out.map((p) => p.name);
      removeVariadicPin(mainGraph, word, 0);
      const afterRemove = targets();
      setNodePins(mainGraph, word, () => { word.fields.hasDefault = false; });
      const noDefault = targets();

      importGraph({
        version: 2,
        mainGraph: {
          nodes: [
            { id: 1, type: "add", x: 0, y: 0, inputDefaults: { a: 2, b: 3 } },
            { id: 2, type: "switch", x: 0, y: 0, fields: { count: 2 } },
            { id: 3, type: "array_create", x: 0, y: 0 },
          ],
          connections: [],
        },
      });
      const old = mainGraph.nodes.map((n) => ({
        pins: n.def().in.concat(n.def().out).map((p) => p.name).join(","),
        fields: n.fields,
      }));
      return JSON.stringify({ stable, defaults, names, afterRemove, noDefault, old });
    })()
  `));
  ok(state.stable, "growable nodes: save/load round-trip");
  is(state.defaults, JSON.stringify({ a: 1, b: 3 }), "growable nodes: defaults follow their pins");
  is(state.names, ["red", "green", "case 3", "default"], "switch on string: new case gets a free name");
  is([state.afterRemove, state.noDefault], [["green"], ["green"]], "switch on string: removing cases keeps other wires");
  is(
    state.old,
    [
      { pins: "a,b,", fields: { count: 2 } },
      { pins: ",value,0,1,default", fields: { count: 2, startIndex: 0, hasDefault: true } },
      { pins: "array", fields: { count: 0 } },
    ],
    "growable nodes: old saves load unchanged",
  );
}

// ---- shared: Play / JS / Python / C++ parity of mainGraph ----
const isSame = (actual, wanted, label) => {
  const good = JSON.stringify(actual) === JSON.stringify(wanted);
  ok(good, label);
  if (!good) console.log("  got:", JSON.stringify(actual));
};
const json = (code) => JSON.parse(run("JSON.stringify(" + code + ")"));
const parity = async (wanted, label) => {
  const played = JSON.parse(await asyncRun(`
    await rtExecute({ graph: mainGraph, silent: false, animate: false, captureTrace: true });
    return JSON.stringify(traceGetRun().steps.filter((s) => s.log).map((s) => s.log.text));
  `));
  isSame(played, wanted, label + ": Play output");
  const printed = [];
  vm.runInContext(
    run("generateCode('javascript')"),
    vm.createContext({ console: { log: (...a) => printed.push(a.map(String).join(" ")) } }),
  );
  isSame(printed, wanted, label + ": generated JS matches");
  const py = runPython(run("generateCode('python')"));
  if (py.skipped) console.log("SKIP  " + label + ": Python not installed");
  else {
    if (py.err) console.log("  " + String(py.err.stderr || py.err).slice(0, 800));
    isSame(String(py.out).split("\n").filter(Boolean), wanted, label + ": generated Python matches");
  }
  const cpp = run("generateCode('cpp')");
  ok(
    !cpp.includes("Unsupported") &&
      (cpp.match(/{/g) || []).length === (cpp.match(/}/g) || []).length,
    label + ": C++ generated with balanced braces",
  );
};

// ---- function signatures: edit, pure, new function, collapse ----
{
  const is = isSame;

  run(`
    (function () {
      variables.length = 0;
      functions.clear();
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      variables.push({ id: 1, name: "base", type: "number", container: "single", defaultValue: 100 });
      const mk = (graph, type, opts, defaults) => {
        const n = new GNode(type, 0, 0, opts || {});
        Object.assign(n.inputDefaults, defaults || {});
        graph.nodes.push(n);
        return n;
      };
      const wire = (graph, a, ap, b, bp) => graph.connections.push(new GConnection(a.id, ap, b.id, bp));
      const node = (graph, id) => graph.nodes.find((n) => n.id === id);

      const calc = createFunction("calc");
      addSignaturePin(calc, "in");
      addSignaturePin(calc, "in");
      addSignaturePin(calc, "out");
      addSignaturePin(calc, "out");
      renameSignaturePin(calc, "in", 1, "in");
      renameSignaturePin(calc, "in", 2, "base");
      renameSignaturePin(calc, "out", 1, "sum");
      renameSignaturePin(calc, "out", 2, "diff");
      const g = calc.graph;
      const input = node(g, calc.inputNodeId);
      const output = node(g, calc.outputNodeId);
      g.connections.length = 0;
      const body = mk(g, "print", {}, { value: "body" });
      const add = mk(g, "add");
      const sub = mk(g, "subtract");
      const global = mk(g, "get_variable", { varId: 1 });
      wire(g, input, 0, body, 0);
      wire(g, body, 0, output, 0);
      wire(g, input, 1, add, 0);
      wire(g, global, 0, add, 1);
      wire(g, input, 2, sub, 0 + 1);
      wire(g, input, 1, sub, 0);
      wire(g, add, 0, output, 1);
      wire(g, sub, 0, output, 2);

      const twice = createFunction("twice");
      setFunctionPure(twice, true);
      addSignaturePin(twice, "in");
      addSignaturePin(twice, "out");
      addSignaturePin(twice, "out");
      const tg = twice.graph;
      const dbl = mk(tg, "add");
      const inc = mk(tg, "add", {}, { b: 1 });
      const tin = node(tg, twice.inputNodeId);
      const tout = node(tg, twice.outputNodeId);
      wire(tg, tin, 0, dbl, 0);
      wire(tg, tin, 0, dbl, 1);
      wire(tg, tin, 0, inc, 0);
      wire(tg, dbl, 0, tout, 0);
      wire(tg, inc, 0, tout, 1);

      const entry = mk(mainGraph, "entry");
      const call = mk(mainGraph, "function_call", { funcId: calc.id }, { in: 10, base: 4 });
      const pure = mk(mainGraph, "function_call", { funcId: twice.id }, { value: 7 });
      const prints = [0, 1, 2, 3].map(() => mk(mainGraph, "print"));
      wire(mainGraph, entry, 0, call, 0);
      wire(mainGraph, call, 0, prints[0], 0);
      for (let i = 0; i < 3; i++) wire(mainGraph, prints[i], 0, prints[i + 1], 0);
      wire(mainGraph, call, 1, prints[0], 1);
      wire(mainGraph, call, 2, prints[1], 1);
      wire(mainGraph, pure, 0, prints[2], 1);
      wire(mainGraph, pure, 1, prints[3], 1);
      calc.tests = [{ id: 1, name: "t", enabled: true, inputs: { in: 1, base: 2 }, expected: { sum: 101, diff: -1 } }];
    })()
  `);
  const calc = "Array.from(functions.values())[0]";
  const call = "mainGraph.nodes.find((n) => n.type === 'function_call')";
  const names = (pins) => pins + ".map((p) => p.name)";
  const callWires = () =>
    json(`mainGraph.connections.filter((c) => c.fromNodeId === ${call}.id)
      .map((c) => ${call}.def().out[c.fromPin].name)`).sort();
  const expected = ["body", "110", "6", "14", "8"];
  is(
    [json(names(calc + ".inputPins")), json(names(calc + ".outputPins"))],
    [["exec", "in", "base"], ["exec", "sum", "diff"]],
    "signature: pins added and renamed",
  );
  await parity(expected, "signature");

  run(`moveSignaturePin(${calc}, "in", 1, 1); moveSignaturePin(${calc}, "out", 1, 1)`);
  is(
    [json(names(calc + ".inputPins")), json(names(calc + ".outputPins")), json(call + ".inputDefaults")],
    [["exec", "base", "in"], ["exec", "diff", "sum"], { base: 4, in: 10 }],
    "signature: reorder keeps defaults on their pins",
  );
  await parity(expected, "signature reorder");

  run(`renameSignaturePin(${calc}, "in", 2, "first"); addSignaturePin(${calc}, "in")`);
  is(json(calc + ".tests[0].inputs"), { base: 2, first: 1, value: 0 }, "signature: test inputs follow pins");
  is(
    JSON.parse(await asyncRun(`const fn = ${calc}; return JSON.stringify((await runTest(fn, fn.tests[0])).status);`)),
    "pass",
    "signature: golden test still passes",
  );
  run(`removeSignaturePin(${calc}, "in", 3)`);
  await parity(expected, "signature rename");

  run(`setFunctionPure(${calc}, true)`);
  is(
    [json(names(calc + ".inputPins")), json(names(calc + ".outputPins")), callWires()],
    [["base", "first"], ["diff", "sum"], ["diff", "sum"]],
    "signature: pure drops exec pins and keeps data wires",
  );
  run(`setFunctionPure(${calc}, false)`);
  is(
    [json(names(calc + ".inputPins")), callWires(), json(`${calc}.graph.connections.filter((c) => c.toPin === 0 && c.toNodeId === ${calc}.outputNodeId).length`)],
    [["exec", "base", "first"], ["diff", "sum"], 1],
    "signature: impure again restores one exec in and out",
  );

  const stable = json(`(function () {
    const before = JSON.stringify([exportGraph().mainGraph, exportGraph().functions]);
    importGraph(exportGraph());
    return JSON.stringify([exportGraph().mainGraph, exportGraph().functions]) === before;
  })()`);
  ok(stable, "signature: save/load round-trip");

  run(`removeSignaturePin(${calc}, "out", 1)`);
  is(
    [callWires(), json(calc + ".tests[0].expected")],
    [["sum"], { sum: 101 }],
    "signature: removing an output drops only its wire and expectation",
  );
  const beforeWires = json(`${calc}.graph.connections.length`);
  run(`retypeSignaturePin(${calc}, "in", 1, "array")`);
  is(
    [json(call + ".inputDefaults.base"), beforeWires - json(`${calc}.graph.connections.length`)],
    [[], 1],
    "signature: retype reseeds the default and drops unfit wires",
  );

  is(
    JSON.parse(await asyncRun(`
      const fn = createFunction("late");
      fn.tests = [{ id: 1, name: "t", enabled: true, inputs: {}, expected: {} }];
      addSignaturePin(fn, "out");
      addSignaturePin(fn, "out");
      const two = (await runTest(fn, fn.tests[0])).status;
      removeSignaturePin(fn, "out", 2);
      return JSON.stringify([two, (await runTest(fn, fn.tests[0])).status, fnParamName({ inputPins: [{ name: "in_" }] }, "in")]);
    `)),
    ["pass", "pass", "in__"],
    "signature: empty expectations survive new outputs; parameter names stay unique",
  );

  const collapse = JSON.parse(run(`
    (function () {
      functions.clear();
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      const mk = (type, opts) => {
        const n = new GNode(type, 0, 0, opts || {});
        mainGraph.nodes.push(n);
        return n;
      };
      const wire = (a, ap, b, bp) => mainGraph.connections.push(new GConnection(a.id, ap, b.id, bp));
      const entry = mk("entry");
      const branch = mk("branch");
      const left = mk("print");
      const right = mk("print");
      wire(entry, 0, branch, 0);
      wire(branch, 0, left, 0);
      wire(branch, 1, right, 0);
      const rejected = collapseToFunction(mainGraph, new Set([left.id, right.id]), "two");
      const untouched = mainGraph.nodes.length === 4 && functions.size === 0;

      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      const start = mk("entry");
      const value = mk("get_variable", { varId: 1 });
      const say = mk("print");
      wire(start, 0, say, 0);
      wire(value, 0, say, 1);
      const done = collapseToFunction(mainGraph, new Set([say.id]), "say");
      const fn = getFunctionById(done.funcId);
      return JSON.stringify({
        rejected: rejected.ok === false && /at most one/.test(rejected.error),
        untouched,
        ins: fn.inputPins.map((p) => p.type + ":" + p.name),
        outs: fn.outputPins.map((p) => p.type + ":" + p.name),
      });
    })()
  `));
  ok(collapse.rejected && collapse.untouched, "collapse: two exec entries are rejected");
  is(
    [collapse.ins, collapse.outs],
    [["exec:exec", "number:in"], ["exec:exec"]],
    "collapse: one exec in and out, exec first",
  );
  await parity(["100"], "collapse");
}

// ---- flow control: break, inclusive, reset, Flip Flop, Do N, Gate, MultiGate ----
{
  run(`
    (function () {
      variables.length = 0;
      functions.clear();
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      const mk = (type, fields, defaults) => {
        const n = new GNode(type, 0, 0);
        Object.assign(n.fields, fields || {});
        Object.assign(n.inputDefaults, defaults || {});
        n.layout();
        mainGraph.nodes.push(n);
        return n;
      };
      // Pins by name ("" is the plain exec pin).
      const at = (pins, name) => typeof name === "number" ? name : pins.findIndex((q) => q.name === name);
      const wire = (a, out, b, into) => mainGraph.connections.push(
        new GConnection(a.id, at(a.def().out, out), b.id, at(b.def().in, into)));
      const say = (from, out, text) => { const n = mk("print", {}, { value: text }); wire(from, out, n, 0); return n; };
      const show = (from, out, source, pin) => { const n = mk("print"); wire(from, out, n, 0); wire(source, pin, n, 1); return n; };
      const loop = (from, out, last, fields) => {
        const n = mk("forloop", fields, { last });
        wire(from, out, n, 0);
        return n;
      };
      const when = (from, out, source, pin, value) => {
        const test = mk("equals", {}, { b: value });
        wire(source, pin, test, 0);
        const branch = mk("branch");
        wire(from, out, branch, 0);
        wire(test, 0, branch, 1);
        return branch;
      };
      const pair = (from, out) => { const n = mk("sequence"); wire(from, out, n, 0); return n; };

      const entry = mk("entry");
      const all = mk("sequence", { count: 8 });
      wire(entry, 0, all, 0);

      const broken = loop(all, "0", 10);
      const s1 = pair(broken, "body");
      wire(when(s1, "0", broken, "index", 2), "true", broken, "break");
      show(s1, "1", broken, "index");
      say(broken, "completed", "done");

      const closed = loop(all, "1", 3, { inclusive: true });
      wire(closed, "first", closed, "first");
      mainGraph.connections.pop();
      closed.inputDefaults.first = 1;
      show(closed, "body", closed, "index");

      const onceLoop = loop(all, "2", 3);
      const s2 = pair(onceLoop, "body");
      const once = mk("do_once");
      wire(s2, "0", once, 0);
      say(once, "", "once");
      wire(when(s2, "1", onceLoop, "index", 1), "true", once, "reset");

      const flipLoop = loop(all, "3", 3);
      const flip = mk("flip_flop");
      wire(flipLoop, "body", flip, 0);
      say(flip, "A", "A");
      say(flip, "B", "B");
      show(flipLoop, "completed", flip, "is A");

      const nLoop = loop(all, "4", 4);
      const s3 = pair(nLoop, "body");
      const times = mk("do_n", {}, { n: 2 });
      wire(s3, "0", times, "enter");
      say(times, "exit", "n");
      wire(when(s3, "1", nLoop, "index", 2), "true", times, "reset");

      const gateLoop = loop(all, "5", 4);
      const s4 = pair(gateLoop, "body");
      const gate = mk("gate_flow", {}, { "start closed": true });
      wire(s4, "0", gate, "enter");
      say(gate, "exit", "in");
      const picker = mk("switch", { count: 3 });
      wire(s4, "1", picker, 0);
      wire(gateLoop, "index", picker, 1);
      wire(picker, "0", gate, "open");
      wire(picker, "2", gate, "close");
      const s5 = pair(gateLoop, "completed");
      wire(s5, "0", gate, "toggle");
      wire(s5, "1", gate, "enter");

      const oneLoop = loop(all, "6", 5);
      const one = mk("multi_gate", { count: 3 });
      wire(oneLoop, "body", one, 0);
      ["m0", "m1", "m2"].forEach((text, i) => say(one, i, text));

      const ringLoop = loop(all, "7", 4);
      const ring = mk("multi_gate", { count: 3 }, { loop: true, start: 2 });
      wire(ringLoop, "body", ring, 0);
      ["k0", "k1", "k2"].forEach((text, i) => say(ring, i, text));
      const s6 = pair(ringLoop, "completed");
      wire(s6, "0", ring, "reset");
      wire(s6, "1", ring, 0);
    })()
  `);
  await parity(
    [
      "0", "1", "2", "done",
      "1", "2", "3",
      "once", "once",
      "A", "B", "A", "true",
      "n", "n", "n",
      "in", "in", "in",
      "m0", "m1", "m2",
      "k2", "k0", "k1", "k2", "k2",
    ],
    "flow control",
  );
  const code = run("generateCode('javascript')");
  ok(!code.includes("Cycle"), "flow control: break and reset wires are not reported as loops");
  ok(!run("generateCode('pseudocode')").includes("Unsupported"), "flow control: pseudocode generated");
  ok(
    JSON.parse(run(`
      (function () {
        const before = JSON.stringify(exportGraph().mainGraph);
        importGraph(exportGraph());
        return JSON.stringify(JSON.stringify(exportGraph().mainGraph) === before);
      })()
    `)),
    "flow control: save/load round-trip",
  );

  // Random MultiGate still fires every output once per cycle.
  run(`{
    const gate = new GNode("multi_gate", 0, 0);
    gate.fields.count = 4;
    gate.inputDefaults.random = true;
    gate.layout();
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    const entry = new GNode("entry", 0, 0);
    const loop = new GNode("forloop", 0, 0);
    loop.inputDefaults.last = 6;
    mainGraph.nodes.push(entry, loop, gate);
    mainGraph.connections.push(new GConnection(entry.id, 0, loop.id, 0), new GConnection(loop.id, 0, gate.id, 0));
    for (let i = 0; i < 4; i++) {
      const n = new GNode("print", 0, 0);
      n.inputDefaults.value = "r" + i;
      mainGraph.nodes.push(n);
      mainGraph.connections.push(new GConnection(gate.id, i, n.id, 0));
    }
  }`);
  const random = [];
  vm.runInContext(
    run("generateCode('javascript')"),
    vm.createContext({ console: { log: (a) => random.push(a) } }),
  );
  isSame(random.slice().sort(), ["r0", "r1", "r2", "r3"], "flow control: random MultiGate uses each output once");

  // Flow state is per function call.
  run(`{
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    functions.clear();
    const fn = createFunction("first");
    const once = new GNode("do_once", 0, 0);
    const hello = new GNode("print", 0, 0);
    hello.inputDefaults.value = "called";
    fn.graph.nodes.push(once, hello);
    fn.graph.connections.length = 0;
    fn.graph.connections.push(new GConnection(fn.inputNodeId, 0, once.id, 0), new GConnection(once.id, 0, hello.id, 0));
    const entry = new GNode("entry", 0, 0);
    const a = new GNode("function_call", 0, 0, { funcId: fn.id });
    const b = new GNode("function_call", 0, 0, { funcId: fn.id });
    mainGraph.nodes.push(entry, a, b);
    mainGraph.connections.push(new GConnection(entry.id, 0, a.id, 0), new GConnection(a.id, 0, b.id, 0));
  }`);
  await parity(["called", "called"], "flow state per call");
}

// ---- wires, variables and editor commands ----
{
  const got = JSON.parse(run(`
    (function () {
      variables.length = 0;
      functions.clear();
      mainGraph.nodes.length = 0;
      mainGraph.connections.length = 0;
      setCurrentGraph(mainGraph);
      variables.push({ id: 1, name: "speed", type: "number", container: "single", defaultValue: 4 });
      variables.push({ id: 2, name: "label", type: "string", container: "single", defaultValue: "go" });
      const at = (type, x, y) => addNode(type, x, y);
      const add = at("add", 0, 0);
      const a = at("print", 400, 0);
      const b = at("print", 400, 200);
      const num = at("number_literal", -300, 0);
      const wire = (f, fp, t, tp) => connections.push(new GConnection(f.id, fp, t.id, tp));
      wire(add, 0, a, 1);
      wire(add, 0, b, 1);
      wire(num, 0, add, 0);
      const pin = (n, side, index) => ({ nodeId: n.id, side, index });
      const into = (n) => connections.filter((c) => c.toNodeId === n.id).length;
      const from = (n) => connections.filter((c) => c.fromNodeId === n.id).length;
      const out = {};

      const add2 = at("add", 0, 300);
      out.moved = [movePinWires(pin(add, "out", 0), pin(add2, "out", 0)), from(add), from(add2)];
      out.refused = [movePinWires(pin(add2, "out", 0), pin(a, "out", 0)), movePinWires(pin(add2, "out", 0), pin(add2, "in", 0)), from(add2)];
      out.broke = [breakPinWires(pin(add2, "out", 0)), from(add2), into(add)];

      retargetVariableNode(add, 1); // not a variable node: pins stay
      const get = addNode("get_variable", -300, 200, { varId: 1 });
      wire(get, 0, add, 1);
      retargetVariableNode(get, 2);
      out.swap = [get.def().out[0].type, from(get)];

      const set = addNode("set_variable", 0, 500, { varId: 1 });
      set.inputDefaults[""] = 9;
      retargetVariableNode(set, 2);
      out.setValue = set.inputDefaults[""] === undefined;

      const key = (name, mods) => handleEditorKey(Object.assign({ key: name, preventDefault() {} }, mods));
      selectOnly(num.id);
      const x = num.x;
      key("ArrowRight");
      key("ArrowRight", { shiftKey: true });
      out.nudge = num.x - x;
      num.locked = true;
      key("ArrowRight");
      out.locked = num.x - x;
      key("F9");
      out.breakpoint = isBreakpoint(num.id);
      key("F9", { ctrlKey: true, shiftKey: true });
      out.cleared = TRACE.breakpoints.size;
      const comments = () => mainGraph.nodes.filter((n) => n.type === "comment").length;
      key("c");
      out.comment = comments();

      const fn = createFunction("helper");
      const call = addNode("function_call", 200, 700, { funcId: fn.id });
      selectOnly(call.id);
      key("PageDown");
      const inside = currentGraph === fn.graph;
      key("PageUp");
      out.pages = [inside, currentGraph === mainGraph];

      const hit = findNodes("helper (in)")[0];
      jumpToNode(hit.graph, hit.node);
      out.found = [currentGraph === fn.graph, selectedNodeIds.has(hit.node.id), graphStack.length];
      popGraphTo(0);
      out.spawn = [key("b"), heldSpawn && SPAWN_KEYS[heldSpawn.key], key("p")];
      heldSpawn = null;
      return JSON.stringify(out);
    })()
  `));
  isSame(got.moved, [true, 0, 2], "wires: Ctrl+drag moves every wire on a pin");
  isSame(got.refused, [false, false, 2], "wires: an unfit target moves nothing");
  isSame(got.broke, [2, 0, 1], "wires: Alt+click breaks only that pin");
  isSame(got.swap, ["string", 1], "variables: swapping keeps wires that still fit");
  ok(got.setValue, "variables: swapping drops the old type's value");
  isSame([got.nudge, got.locked], [17, 17], "keys: arrows nudge, locked nodes stay");
  isSame([got.breakpoint, got.cleared], [true, 0], "keys: F9 and Ctrl+Shift+F9");
  isSame(got.comment, 1, "keys: C comments the selection");
  isSame(got.pages, [true, true], "keys: PageDown and PageUp navigate graphs");
  isSame(got.found, [true, true, 2], "find: jumps into the graph holding the node");
  isSame(got.spawn, [true, "branch", false], "keys: spawn keys are held, others pass");
}

// ---- expression functions and Expand Node ----
{
  const setup = `
    variables.length = 0;
    functions.clear();
    mainGraph.nodes.length = 0;
    mainGraph.connections.length = 0;
    setCurrentGraph(mainGraph);
    const at = (type, opts) => addNode(type, 0, 0, opts);
    const wire = (f, fp, t, tp, g) => (g || mainGraph).connections.push(new GConnection(f.id, fp, t.id, tp));
    const lit = (v) => { const n = at("number_literal"); n.fields.value = v; return n; };
    const calls = () => mainGraph.nodes.filter((n) => n.type === "function_call");
  `;
  const scene = (body) => run("(function () {" + setup + body + "})()");

  const made = JSON.parse(scene(`
    variables.push({ id: 1, name: "b", type: "number", container: "single", defaultValue: 5 });
    document.getElementById("formula-input").value = "a*x^2 + b";
    insertFormulaAsFunction();
    const fn = [...functions.values()][0];
    const call = calls()[0];
    const entry = at("entry"), print = at("print");
    wire(lit(2), 0, call, 0);
    wire(lit(3), 0, call, 1);
    wire(entry, 0, print, 0);
    wire(call, 0, print, 1);
    return JSON.stringify([fn.inputPins.map((p) => p.name), isPureFunction(fn), fn.outputPins[0].name]);
  `));
  isSame(made, [["a", "x"], true, "result"], "expression: one input per unknown name, pure");
  await parity(["23"], "expression function");
  isSame(
    JSON.parse(run("JSON.stringify([expandFunctionCall(mainGraph, mainGraph.nodes.find((n) => n.type === 'function_call')).ok, mainGraph.nodes.some((n) => n.type === 'function_call')])")),
    [true, false],
    "expand: pure call replaced by its body",
  );
  await parity(["23"], "expanded expression");

  scene(`
    const fn = createExpressionFunction(parseFormula("x").ast);
    const entry = at("entry"), print = at("print"), call = at("function_call", { funcId: fn.id });
    call.inputDefaults.x = 7;
    wire(entry, 0, print, 0);
    wire(call, 0, print, 1);
    expandFunctionCall(mainGraph, call);
  `);
  await parity(["7"], "expand: passthrough keeps the call's value");

  scene(`
    const entry = at("entry"), one = at("print"), two = at("print"), three = at("print");
    one.inputDefaults.value = "a";
    two.inputDefaults.value = "b";
    three.inputDefaults.value = "c";
    wire(entry, 0, one, 0);
    wire(one, 0, two, 0);
    wire(two, 0, three, 0);
    collapseToFunction(mainGraph, new Set([two.id]), "middle");
  `);
  await parity(["a", "b", "c"], "collapsed chain");
  run("expandFunctionCall(mainGraph, mainGraph.nodes.find((n) => n.type === 'function_call'))");
  await parity(["a", "b", "c"], "expanded chain");

  scene(`
    const fn = createFunction("pick");
    fn.graph.connections.length = 0;
    const input = fn.graph.nodes[0], output = fn.graph.nodes[1];
    const branch = new GNode("branch", 200, 200), yes = new GNode("print", 300, 100), no = new GNode("print", 300, 300);
    yes.inputDefaults.value = "yes";
    no.inputDefaults.value = "no";
    fn.graph.nodes.push(branch, yes, no);
    const g = fn.graph;
    wire(input, 0, branch, 0, g);
    wire(branch, 0, yes, 0, g);
    wire(branch, 1, no, 0, g);
    wire(yes, 0, output, 0, g);
    wire(no, 0, output, 0, g);
    const entry = at("entry"), call = at("function_call", { funcId: fn.id }), done = at("print");
    done.inputDefaults.value = "done";
    wire(entry, 0, call, 0);
    wire(call, 0, done, 0);
    expandFunctionCall(mainGraph, call);
  `);
  await parity(["no", "done"], "expanded branch");

  // Each shape below must be refused and leave the graph untouched.
  const refused = (shape) => JSON.parse(scene(`
    const fn = createFunction("f");
    fn.graph.connections.length = 0;
    const input = fn.graph.nodes[0], output = fn.graph.nodes[1], g = fn.graph;
    const put = (type) => { const n = new GNode(type, 200, 200); g.nodes.push(n); return n; };
    ` + shape + `
    const call = at("function_call", { funcId: fn.id });
    const before = calls().length;
    const result = expandFunctionCall(mainGraph, call);
    return JSON.stringify([result.ok, calls().length === before]);
  `));
  for (const [label, shape] of [
    ["a dead-end branch arm", "const b = put('branch'); wire(input, 0, b, 0, g); wire(b, 0, output, 0, g);"],
    ["a gate that can close", "const gate = put('gate'); wire(input, 0, gate, 0, g); wire(gate, 0, output, 0, g);"],
    ["Do Once", "const d = put('do_once'); wire(input, 0, d, 0, g); wire(d, 0, output, 0, g);"],
    ["returning from a loop body", "const l = put('forloop'); wire(input, 0, l, 0, g); wire(l, 0, output, 0, g); wire(l, 2, output, 0, g);"],
    ["local variables", "variables.push({ id: 9, name: 'tmp', type: 'number', container: 'single', defaultValue: 0, scope: 'graph', graphId: g.id }); wire(input, 0, output, 0, g);"],
  ])
    isSame(refused(shape), [false, true], "expand refuses " + label);
  isSame(
    refused("const l = put('forloop'); wire(input, 0, l, 0, g); wire(l, 2, output, 0, g);"),
    [true, false],
    "expand allows a loop that returns when completed",
  );
}
}

console.log(
  failures === 0 ? "\nALL CHECKS PASSED" : "\n" + failures + " CHECK(S) FAILED",
);
process.exit(failures === 0 ? 0 : 1);
