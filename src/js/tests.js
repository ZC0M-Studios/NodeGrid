// @anchor(arch) #18 22d48791-28f0-45be-86c5-dbefe43394f5 | Test Bench | Golden tests and fuzz runs for user-defined functions.
// ============================================================
// TEST BENCH — golden tests for user functions + fuzzing.
//
// Tests live on FunctionRec.tests and are persisted by persist.js:
//   { id, name, enabled, inputs:{pin:value}, expected:{pin:value}|scalar,
//     tolerance:null|number }
// Execution reuses rtInvokeFunction(), so tests run the real interpreter.
// ============================================================

const TEST_BENCH = { selectedFnId: null, results: [] };

function ensureTests(fn) {
  if (!Array.isArray(fn.tests)) fn.tests = [];
  return fn.tests;
}

function nextTestId(fn) {
  let id = 1;
  for (const t of ensureTests(fn)) if (t.id >= id) id = t.id + 1;
  return id;
}

function defaultTestFor(fn) {
  const tests = ensureTests(fn);
  const inputs = {};
  for (const p of fn.inputPins) {
    if (p.type === PIN_EXEC) continue;
    inputs[p.name] = p.type === PIN_BOOLEAN ? false : 0;
  }
  const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
  const expected = {};
  for (const p of outs) expected[p.name] = 0;
  return {
    id: nextTestId(fn),
    name: "case " + (tests.length + 1),
    enabled: true,
    inputs,
    expected,
    tolerance: null,
  };
}

function addTest(fn) {
  const t = defaultTestFor(fn);
  ensureTests(fn).push(t);
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
  return t;
}

function deleteTest(fn, id) {
  fn.tests = ensureTests(fn).filter((t) => t.id !== id);
  if (typeof refreshNodeDetails === "function") refreshNodeDetails();
  if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
}

function findFunctionForNode(node) {
  if (!node) return null;
  if (
    (node.type === "function_call" ||
      node.type === "function_input" ||
      node.type === "function_output") &&
    node.funcId
  )
    return getFunctionById(node.funcId);
  if (
    typeof currentGraph !== "undefined" &&
    typeof mainGraph !== "undefined" &&
    currentGraph !== mainGraph
  ) {
    for (const fn of functions.values()) {
      if (fn.graph === currentGraph || fn.graph.id === currentGraph.id)
        return fn;
    }
  }
  return null;
}

function testToleranceFor(test) {
  if (test && test.tolerance !== null && test.tolerance !== undefined)
    return Number(test.tolerance);
  return typeof getSetting === "function"
    ? Number(getSetting("testTolerance")) || 1e-9
    : 1e-9;
}

function testValueEquals(a, b, tol) {
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) && Number.isNaN(b)) return true;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b;
    return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    for (let i = 0; i < a.length; i++)
      if (!testValueEquals(a[i], b[i], tol)) return false;
    return true;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (const k of ak)
      if (!(k in b) || !testValueEquals(a[k], b[k], tol)) return false;
    return true;
  }
  return a === b;
}

function testValueToText(v) {
  if (v === undefined) return "undefined";
  try {
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  } catch {
    return String(v);
  }
}

function testHasNonFinite(v) {
  if (typeof v === "number") return !Number.isFinite(v);
  if (Array.isArray(v)) return v.some(testHasNonFinite);
  if (v && typeof v === "object")
    return Object.keys(v).some((k) => testHasNonFinite(v[k]));
  return false;
}

// ---- runner ----
async function runTest(fn, test) {
  const started =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  const tol = testToleranceFor(test);
  const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);

  const prev = {
    silent: RUNTIME.silent,
    abort: RUNTIME.abortRequested,
    iterations: RUNTIME.iterations,
    maxIter: RUNTIME.maxIterations,
    maxDepth: RUNTIME.maxCallDepth,
  };
  RUNTIME.silent = true;
  RUNTIME.abortRequested = false;
  RUNTIME.iterations = 0;
  if (typeof getSetting === "function") {
    RUNTIME.maxIterations = getSetting("maxIterations") || 100000;
    RUNTIME.maxCallDepth = getSetting("maxCallDepth") || 64;
  }

  let actual = {};
  let status = "pass";
  let message = "";
  try {
    const env = {
      vars: Object.create(null),
      forIndex: Object.create(null),
      returnValue: undefined,
    };
    for (const v of variables)
      if (!(typeof isLocalVariable === "function" && isLocalVariable(v)))
        env.vars[v.name] = deepCloneValue(v.defaultValue);

    const res = await rtInvokeFunction(fn, test.inputs || {}, env, {
      animate: false,
    });
    const value = res.value;

    if (outs.length === 1) actual = { [outs[0].name]: value };
    else if (outs.length === 0) actual = {};
    else actual = value && typeof value === "object" ? value : {};

    // Normalise expected: object keyed by output pin, or a scalar for 1 output.
    let expectedMap = test.expected;
    if (expectedMap && typeof expectedMap === "object") {
      const keys = Object.keys(expectedMap);
      const isPinMap = keys.some((k) => outs.some((p) => p.name === k));
      if (!isPinMap && outs.length === 1) {
        expectedMap = { [outs[0].name]: test.expected };
      } else if (!isPinMap && outs.length !== 1) {
        expectedMap = {};
      }
    } else if (outs.length === 1) {
      expectedMap = { [outs[0].name]: test.expected };
    } else {
      expectedMap = {};
    }

    const mismatches = [];
    for (const k of Object.keys(expectedMap || {})) {
      if (!testValueEquals(actual[k], expectedMap[k], tol)) {
        mismatches.push(
          k +
            ": expected " +
            testValueToText(expectedMap[k]) +
            ", got " +
            testValueToText(actual[k]),
        );
      }
    }
    if (mismatches.length) {
      status = "fail";
      message = mismatches.join("; ");
    }
    test.expected = expectedMap;
  } catch (err) {
    status = "error";
    message = err && err.message ? err.message : String(err);
  } finally {
    RUNTIME.silent = prev.silent;
    RUNTIME.abortRequested = prev.abort;
    RUNTIME.iterations = prev.iterations;
    RUNTIME.maxIterations = prev.maxIter;
    RUNTIME.maxCallDepth = prev.maxDepth;
  }

  return {
    status,
    actual,
    expected: test.expected,
    message,
    ms: (typeof performance !== "undefined" ? performance.now() : Date.now()) - started,
    fnId: fn.id,
    fnName: fn.name,
    testId: test.id,
    testName: test.name,
  };
}

async function runFunctionTests(fn) {
  const out = [];
  for (const t of ensureTests(fn)) {
    if (t.enabled === false) continue;
    out.push(await runTest(fn, t));
  }
  return out;
}

async function runAllTests(filterFnId) {
  const results = [];
  for (const fn of functions.values()) {
    if (filterFnId != null && fn.id !== filterFnId) continue;
    results.push(...(await runFunctionTests(fn)));
  }
  TEST_BENCH.results = results;

  const panel = document.getElementById("testpanel");
  if (panel) panel.classList.remove("hidden");
  renderTestResults(results);

  const passed = results.filter((r) => r.status === "pass").length;
  const failed = results.filter((r) => r.status === "fail").length;
  const errors = results.filter((r) => r.status === "error").length;
  if (typeof toast === "function") {
    toast(
      results.length === 0
        ? "No tests defined yet"
        : "Tests: " + passed + " passed, " + failed + " failed, " + errors + " error(s)",
    );
  }
  if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
  return { passed, failed, errors, results };
}

function testSummaryFor(fn) {
  const tests = fn.tests || [];
  if (!tests.length) return "";
  const relevant = TEST_BENCH.results.filter((r) => r.fnId === fn.id);
  if (!relevant.length) return tests.length + " test" + (tests.length === 1 ? "" : "s");
  const passed = relevant.filter((r) => r.status === "pass").length;
  return passed + "/" + relevant.length;
}

function openTestBenchFor(fnId) {
  TEST_BENCH.selectedFnId = fnId;
  const panel = document.getElementById("testpanel");
  if (panel) panel.classList.remove("hidden");
  const fn = getFunctionById(fnId);
  const results = TEST_BENCH.results.filter((r) => r.fnId === fnId);
  if (results.length) renderTestResults(results);
  else renderTestBench(fn);
}

function renderTestBench(fn) {
  const el = document.getElementById("test-results");
  if (!el) return;
  el.innerHTML = "";
  if (!fn) {
    el.textContent = "Select a function in the inspector to edit its tests.";
    return;
  }
  ensureTests(fn);
  const head = document.createElement("div");
  head.className = "details-heading";
  head.textContent = fn.name + " — " + fn.tests.length + " test(s)";
  el.appendChild(head);
  for (const t of fn.tests) {
    const row = document.createElement("div");
    row.className = "test-result-row";
    row.textContent =
      (t.enabled === false ? "○ " : "• ") +
      t.name +
      "  in " +
      JSON.stringify(t.inputs) +
      "  → " +
      JSON.stringify(t.expected);
    el.appendChild(row);
  }
  const btn = document.createElement("button");
  btn.className = "mini-btn";
  btn.textContent = "Run All Tests";
  btn.onclick = () => runAllTests();
  el.appendChild(btn);
}

function renderTestResults(results) {
  const el = document.getElementById("test-results");
  if (!el) return;
  el.innerHTML = "";
  if (!results.length) {
    el.textContent = "No tests ran. Add tests from a function's inspector section.";
    return;
  }
  const groups = new Map();
  for (const r of results) {
    if (!groups.has(r.fnId)) groups.set(r.fnId, []);
    groups.get(r.fnId).push(r);
  }
  for (const [fnId, rows] of groups) {
    const head = document.createElement("div");
    head.className = "details-heading";
    const passed = rows.filter((r) => r.status === "pass").length;
    head.textContent =
      rows[0].fnName + " — " + passed + "/" + rows.length + " passed";
    el.appendChild(head);
    for (const r of rows) {
      const row = document.createElement("div");
      row.className = "test-result-row " + r.status;
      const chip = document.createElement("span");
      chip.className =
        r.status === "pass"
          ? "test-pass"
          : r.status === "fail"
            ? "test-fail"
            : "test-error";
      chip.textContent =
        r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : "ERROR";
      row.appendChild(chip);
      row.appendChild(document.createTextNode(" " + r.testName + " "));
      if (r.status !== "pass" && r.message) {
        const msg = document.createElement("span");
        msg.textContent = r.message;
        row.appendChild(msg);
      }
      el.appendChild(row);
    }
  }
}

// ---- fuzzing ----
function fuzzValueForType(type, rng) {
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  if (type === PIN_BOOLEAN) return rng() < 0.5;
  if (type === PIN_STRING)
    return pick(["", "a", "hello", "ñ✓", "x".repeat(20), "12"]);
  if (type === PIN_ARRAY)
    return Array.from({ length: Math.floor(rng() * 6) }, () =>
      Math.round((rng() * 20 - 10) * 100) / 100,
    );
  if (type === PIN_OBJECT) {
    const o = {};
    for (let i = 0; i < Math.floor(rng() * 4); i++) o["k" + i] = rng() < 0.5 ? i : "v";
    return o;
  }
  return pick([0, 1, -1, 2, 10, -10, 0.5, 1e6, -1e6, Math.round(rng() * 200 - 100)]);
}

async function fuzzFunction(fn, count) {
  count = Math.max(1, Math.min(50, count || 10));
  ensureTests(fn);
  const issues = [];
  let seed = (Date.now() & 0x7fffffff) || 1;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const inputs = {};
    for (const p of fn.inputPins) {
      if (p.type === PIN_EXEC) continue;
      inputs[p.name] = fuzzValueForType(p.type, rng);
    }
    const r = await runTest(fn, { inputs, expected: {}, tolerance: null, id: -1, name: "fuzz" });
    const bad = testHasNonFinite(r.actual);
    if (r.status === "error" || bad) {
      issues.push({
        inputs,
        message: r.status === "error" ? r.message : "non-finite output",
        actual: r.actual,
      });
    }
  }
  const el = document.getElementById("test-results");
  const panel = document.getElementById("testpanel");
  if (panel) panel.classList.remove("hidden");
  if (el) {
    el.innerHTML = "";
    const head = document.createElement("div");
    head.className = "details-heading";
    head.textContent =
      "Fuzz " + fn.name + ": " + issues.length + " issue(s) in " + count + " runs";
    el.appendChild(head);
    for (const it of issues) {
      const row = document.createElement("div");
      row.className = "test-result-row error";
      row.textContent =
        JSON.stringify(it.inputs) + " → " + it.message + " " + JSON.stringify(it.actual);
      el.appendChild(row);
    }
    if (!issues.length) {
      const okRow = document.createElement("div");
      okRow.className = "test-result-row pass";
      okRow.textContent = "No exceptions or non-finite outputs found.";
      el.appendChild(okRow);
    }
  }
  if (typeof toast === "function")
    toast("Fuzz: " + issues.length + " issue(s) in " + count + " runs");
  return issues;
}

// ---- inspector section ----
function appendTestsSection(panel, node) {
  const fn = findFunctionForNode(node);
  if (!fn) return;
  ensureTests(fn);

  const heading = document.createElement("div");
  heading.className = "details-subheading";
  heading.textContent = "Tests";
  panel.appendChild(heading);

  const hint = document.createElement("div");
  hint.className = "empty-msg";
  hint.textContent =
    fn.tests.length === 0
      ? "No tests yet. Add one to pin this function's behaviour."
      : fn.tests.length + " test(s) attached.";
  panel.appendChild(hint);

  const outs = fn.outputPins.filter((p) => p.type !== PIN_EXEC);
  const ins = fn.inputPins.filter((p) => p.type !== PIN_EXEC);

  for (const t of fn.tests) {
    const box = document.createElement("div");
    box.className = "test-case";

    const row1 = document.createElement("div");
    row1.className = "field-row";
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.checked = t.enabled !== false;
    enabled.onchange = () => {
      t.enabled = enabled.checked;
      if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
    };
    row1.appendChild(enabled);
    const nameInp = document.createElement("input");
    nameInp.className = "field-input";
    nameInp.value = t.name || "";
    nameInp.onchange = () => {
      t.name = nameInp.value;
    };
    row1.appendChild(nameInp);
    const runBtn = document.createElement("button");
    runBtn.className = "mini-btn";
    runBtn.textContent = "Run";
    runBtn.onclick = async () => {
      const r = await runTest(fn, t);
      TEST_BENCH.results = TEST_BENCH.results
        .filter((x) => !(x.fnId === fn.id && x.testId === t.id))
        .concat([r]);
      const panelEl = document.getElementById("testpanel");
      if (panelEl) panelEl.classList.remove("hidden");
      renderTestResults(TEST_BENCH.results);
      if (typeof refreshFunctionPanel === "function") refreshFunctionPanel();
    };
    row1.appendChild(runBtn);
    const delBtn = document.createElement("button");
    delBtn.className = "mini-btn danger";
    delBtn.textContent = "×";
    delBtn.title = "Delete this test";
    delBtn.onclick = () => deleteTest(fn, t.id);
    row1.appendChild(delBtn);
    box.appendChild(row1);

    const row2 = document.createElement("div");
    row2.className = "test-fields";
    for (const p of ins) {
      row2.appendChild(
        testValueField(
          p.name,
          p.type,
          t.inputs ? t.inputs[p.name] : undefined,
          (v) => {
            if (!t.inputs) t.inputs = {};
            t.inputs[p.name] = v;
          },
        ),
      );
    }
    row2.appendChild(arrowSpan());
    for (const p of outs) {
      row2.appendChild(
        testValueField(
          p.name,
          p.type,
          t.expected ? t.expected[p.name] : undefined,
          (v) => {
            if (!t.expected || typeof t.expected !== "object")
              t.expected = {};
            t.expected[p.name] = v;
          },
          true,
        ),
      );
    }
    box.appendChild(row2);
    panel.appendChild(box);
  }

  const actions = document.createElement("div");
  actions.className = "field-row";
  const addBtn = document.createElement("button");
  addBtn.className = "mini-btn";
  addBtn.textContent = "+ Test";
  addBtn.onclick = () => addTest(fn);
  actions.appendChild(addBtn);
  const runAllBtn = document.createElement("button");
  runAllBtn.className = "mini-btn";
  runAllBtn.textContent = "Run All";
  runAllBtn.onclick = () => runAllTests(fn.id);
  actions.appendChild(runAllBtn);
  const fuzzBtn = document.createElement("button");
  fuzzBtn.className = "mini-btn";
  fuzzBtn.textContent = "Fuzz 10";
  fuzzBtn.onclick = () => fuzzFunction(fn, 10);
  actions.appendChild(fuzzBtn);
  panel.appendChild(actions);
}

function arrowSpan() {
  const s = document.createElement("span");
  s.className = "test-arrow";
  s.textContent = "→";
  return s;
}

function testValueField(label, type, value, onChange, isExpected) {
  const wrap = document.createElement("label");
  wrap.className = "test-field";
  wrap.title = label + (isExpected ? " (expected)" : "");
  const span = document.createElement("span");
  span.textContent = label + (isExpected ? ":" : "=");
  wrap.appendChild(span);
  const input = document.createElement("input");
  input.className = "field-input";
  if (type === PIN_NUMBER) {
    input.type = "number";
    input.value = value === undefined || value === null ? "0" : String(value);
    input.onchange = () => {
      const n = parseFloat(input.value);
      onChange(Number.isFinite(n) ? n : 0);
    };
  } else if (type === PIN_BOOLEAN) {
    input.type = "checkbox";
    input.checked = !!value;
    input.onchange = () => onChange(input.checked);
  } else {
    input.type = "text";
    input.value = value === undefined || value === null ? "" : String(value);
    input.onchange = () => onChange(input.value);
  }
  wrap.appendChild(input);
  return wrap;
}

function initTestPanel() {
  const run = document.getElementById("btn-tests-run-all");
  if (run) run.onclick = () => runAllTests();
  const close = document.getElementById("btn-close-tests");
  if (close)
    close.onclick = () => {
      const panel = document.getElementById("testpanel");
      if (panel) panel.classList.add("hidden");
    };
}

