// @anchor(arch) #15 6ea44f19-306b-47a1-b71a-c2b23d72c9cb | Graph presets | Built-in and browser-stored custom graph presets.
// ============================================================
// PRESETS — example graphs the user can load to learn from.
// Each preset returns a save-file object identical to what
// exportGraph() produces, so it goes through importGraph().
// ============================================================
//
// Pin index reference (in order of NODE_DEFS):
//   entry            out: [exec]
//   print            in: [exec, value]                       out: [exec]
//   branch           in: [exec, condition]                   out: [true, false]
//   forloop          in: [exec, first, last]                 out: [body, index, completed]
//   whileloop        in: [exec, condition]                   out: [body, completed]
//   set_variable     in: [exec, value]                       out: [exec]
//   get_variable                                             out: [value]
//   number_literal / string_literal / bool_literal           out: [value]
//   add/sub/mul/div/mod/power/cmp/and/or  in: [a, b]         out: [result]
//   negate / not / to_string              in: [x]            out: [result]
//   concat                                in: [a, b]         out: [result]
//   return_                               in: [exec, value]
// ============================================================

// ----- builder DSL -----

function _builder() {
  const b = {
    nextId: 1,
    variables: [],
    functions: [],
    main: { nodes: [], connections: [] },
    _g: null,
  };
  b._g = b.main;
  return b;
}

function _var(b, name, type, defaultValue, container) {
  const v = {
    id: b.variables.length + 1,
    name,
    type,
    container: container || "single",
    defaultValue,
    scope: "global",
    graphId: null,
  };
  b.variables.push(v);
  return v;
}

function _node(b, type, x, y, opts) {
  opts = opts || {};
  const n = { id: b.nextId++, type, x, y };
  if (opts.fields) n.fields = opts.fields;
  if (opts.inputDefaults) n.inputDefaults = opts.inputDefaults;
  if (opts.varId) n.varId = opts.varId;
  if (opts.funcId) n.funcId = opts.funcId;
  b._g.nodes.push(n);
  return n;
}

function _wire(b, fromNode, fromPin, toNode, toPin) {
  b._g.connections.push({
    fromNodeId: fromNode.id,
    fromPin,
    toNodeId: toNode.id,
    toPin,
  });
}

function _startFn(b, name, inputPins, outputPins) {
  const fn = {
    id: b.functions.length + 1,
    name,
    inputPins: inputPins,
    outputPins: outputPins,
    inputNodeId: null,
    outputNodeId: null,
    graph: { nodes: [], connections: [] },
  };
  b.functions.push(fn);
  b._g = fn.graph;
  const fIn = _node(b, "function_input", 100, 240, { funcId: fn.id });
  const fOut = _node(b, "function_output", 880, 240, { funcId: fn.id });
  fn.inputNodeId = fIn.id;
  fn.outputNodeId = fOut.id;
  return { fn, fIn, fOut };
}

function _endFn(b) {
  b._g = b.main;
}

function _build(b) {
  return {
    version: 1,
    nextNodeId: b.nextId,
    nextVariableId: b.variables.length + 1,
    nextFunctionId: b.functions.length + 1,
    variables: b.variables,
    functions: b.functions,
    mainGraph: b.main,
  };
}

// ============================================================
// 1. HELLO WORLD — minimal smoke test
// ============================================================

function presetHelloWorld() {
  const b = _builder();
  const entry = _node(b, "entry", 120, 200);
  const pr = _node(b, "print", 360, 200, {
    inputDefaults: { value: "Hello, World!" },
  });
  _wire(b, entry, 0, pr, 0);
  return _build(b);
}

// ============================================================
// 2. SUM 1..N — variables + accumulator
// ============================================================

function presetSumToN() {
  const b = _builder();
  const vSum = _var(b, "sum", "number", 0);
  const vN = _var(b, "n", "number", 10);

  const entry = _node(b, "entry", 80, 200);
  const setS0 = _node(b, "set_variable", 280, 200, {
    varId: vSum.id,
    inputDefaults: { value: 0 },
  });

  const getN = _node(b, "get_variable", 280, 360, { varId: vN.id });
  const num1 = _node(b, "number_literal", 280, 440, { fields: { value: 1 } });
  const addN1 = _node(b, "add", 480, 380);
  const fl = _node(b, "forloop", 720, 200, { inputDefaults: { first: 1 } });

  // body: sum += i
  const getS1 = _node(b, "get_variable", 720, 380, { varId: vSum.id });
  const addSI = _node(b, "add", 920, 400);
  const setS1 = _node(b, "set_variable", 1140, 360, { varId: vSum.id });

  // completed: print "Sum 1..N = " + sum
  const lbl = _node(b, "string_literal", 1140, 540, {
    fields: { value: "Sum 1..N = " },
  });
  const getS2 = _node(b, "get_variable", 1140, 600, { varId: vSum.id });
  const conc = _node(b, "concat", 1340, 560);
  const pr = _node(b, "print", 1540, 200);

  // exec
  _wire(b, entry, 0, setS0, 0);
  _wire(b, setS0, 0, fl, 0);
  _wire(b, fl, 0, setS1, 0); // body
  _wire(b, fl, 2, pr, 0); // completed

  // last = n + 1 (so range is inclusive 1..n)
  _wire(b, getN, 0, addN1, 0);
  _wire(b, num1, 0, addN1, 1);
  _wire(b, addN1, 0, fl, 2);

  // sum + index
  _wire(b, getS1, 0, addSI, 0);
  _wire(b, fl, 1, addSI, 1); // index
  _wire(b, addSI, 0, setS1, 1); // value

  // print message
  _wire(b, lbl, 0, conc, 0);
  _wire(b, getS2, 0, conc, 1);
  _wire(b, conc, 0, pr, 1);

  return _build(b);
}

// ============================================================
// 3. FIZZBUZZ — for loop + nested branches + modulo
// ============================================================

function presetFizzBuzz() {
  const b = _builder();
  const entry = _node(b, "entry", 100, 320);
  const fl = _node(b, "forloop", 320, 320, {
    inputDefaults: { first: 1, last: 16 },
  });

  // i % 15 == 0?
  const lit15 = _node(b, "number_literal", 540, 220, { fields: { value: 15 } });
  const lit0a = _node(b, "number_literal", 540, 280, { fields: { value: 0 } });
  const mod15 = _node(b, "modulo", 740, 240);
  const eq15 = _node(b, "equals", 940, 240);
  const br15 = _node(b, "branch", 1140, 240);
  const prFB = _node(b, "print", 1380, 200, {
    inputDefaults: { value: "FizzBuzz" },
  });

  // i % 3 == 0?
  const lit3 = _node(b, "number_literal", 540, 380, { fields: { value: 3 } });
  const lit0b = _node(b, "number_literal", 540, 440, { fields: { value: 0 } });
  const mod3 = _node(b, "modulo", 740, 400);
  const eq3 = _node(b, "equals", 940, 400);
  const br3 = _node(b, "branch", 1140, 400);
  const prF = _node(b, "print", 1380, 360, {
    inputDefaults: { value: "Fizz" },
  });

  // i % 5 == 0?
  const lit5 = _node(b, "number_literal", 540, 540, { fields: { value: 5 } });
  const lit0c = _node(b, "number_literal", 540, 600, { fields: { value: 0 } });
  const mod5 = _node(b, "modulo", 740, 560);
  const eq5 = _node(b, "equals", 940, 560);
  const br5 = _node(b, "branch", 1140, 560);
  const prB = _node(b, "print", 1380, 520, {
    inputDefaults: { value: "Buzz" },
  });
  const prI = _node(b, "print", 1380, 660);

  // exec
  _wire(b, entry, 0, fl, 0);
  _wire(b, fl, 0, br15, 0);

  // mod 15
  _wire(b, fl, 1, mod15, 0); // index
  _wire(b, lit15, 0, mod15, 1);
  _wire(b, mod15, 0, eq15, 0);
  _wire(b, lit0a, 0, eq15, 1);
  _wire(b, eq15, 0, br15, 1); // condition
  _wire(b, br15, 0, prFB, 0); // true
  _wire(b, br15, 1, br3, 0); // false → next branch

  // mod 3
  _wire(b, fl, 1, mod3, 0);
  _wire(b, lit3, 0, mod3, 1);
  _wire(b, mod3, 0, eq3, 0);
  _wire(b, lit0b, 0, eq3, 1);
  _wire(b, eq3, 0, br3, 1);
  _wire(b, br3, 0, prF, 0);
  _wire(b, br3, 1, br5, 0);

  // mod 5
  _wire(b, fl, 1, mod5, 0);
  _wire(b, lit5, 0, mod5, 1);
  _wire(b, mod5, 0, eq5, 0);
  _wire(b, lit0c, 0, eq5, 1);
  _wire(b, eq5, 0, br5, 1);
  _wire(b, br5, 0, prB, 0);
  _wire(b, br5, 1, prI, 0);
  _wire(b, fl, 1, prI, 1); // print the index value

  return _build(b);
}

// ============================================================
// 4. QUADRATIC FORMULA — variables a, b, c → roots of ax² + bx + c
// ============================================================

function presetQuadratic() {
  const b = _builder();
  const va = _var(b, "a", "number", 1);
  const vb = _var(b, "b", "number", -3);
  const vc = _var(b, "c", "number", 2);

  const entry = _node(b, "entry", 80, 100);
  const prHdr = _node(b, "print", 280, 100, {
    inputDefaults: { value: "ax² + bx + c = 0" },
  });

  // discriminant = b*b - 4*a*c
  const getB1 = _node(b, "get_variable", 80, 280, { varId: vb.id });
  const getB2 = _node(b, "get_variable", 80, 340, { varId: vb.id });
  const mulBB = _node(b, "multiply", 280, 300);
  const lit4 = _node(b, "number_literal", 80, 420, { fields: { value: 4 } });
  const getA1 = _node(b, "get_variable", 80, 480, { varId: va.id });
  const getC = _node(b, "get_variable", 80, 540, { varId: vc.id });
  const mul4a = _node(b, "multiply", 280, 440);
  const mul4ac = _node(b, "multiply", 480, 480);
  const subD = _node(b, "subtract", 680, 380);

  // print "discriminant = " + d
  const lblD = _node(b, "string_literal", 680, 280, {
    fields: { value: "discriminant = " },
  });
  const concD = _node(b, "concat", 880, 300);
  const prD = _node(b, "print", 480, 100);

  // sqrt_d = d^0.5
  const lit05 = _node(b, "number_literal", 680, 480, {
    fields: { value: 0.5 },
  });
  const sqrtD = _node(b, "power", 880, 440);

  // -b
  const getB3 = _node(b, "get_variable", 880, 580, { varId: vb.id });
  const negB = _node(b, "negate", 1080, 580);

  // 2*a
  const lit2 = _node(b, "number_literal", 880, 700, { fields: { value: 2 } });
  const getA2 = _node(b, "get_variable", 880, 760, { varId: va.id });
  const mul2a = _node(b, "multiply", 1080, 720);

  // root1 = (-b + sqrt_d) / (2a)
  const addNum = _node(b, "add", 1280, 480);
  const r1 = _node(b, "divide", 1480, 540);
  const lblR1 = _node(b, "string_literal", 1480, 380, {
    fields: { value: "root1 = " },
  });
  const concR1 = _node(b, "concat", 1680, 400);
  const prR1 = _node(b, "print", 680, 100);

  // root2 = (-b - sqrt_d) / (2a)
  const subNum = _node(b, "subtract", 1280, 720);
  const r2 = _node(b, "divide", 1480, 780);
  const lblR2 = _node(b, "string_literal", 1480, 880, {
    fields: { value: "root2 = " },
  });
  const concR2 = _node(b, "concat", 1680, 900);
  const prR2 = _node(b, "print", 880, 100);

  // exec chain
  _wire(b, entry, 0, prHdr, 0);
  _wire(b, prHdr, 0, prD, 0);
  _wire(b, prD, 0, prR1, 0);
  _wire(b, prR1, 0, prR2, 0);

  // discriminant
  _wire(b, getB1, 0, mulBB, 0);
  _wire(b, getB2, 0, mulBB, 1);
  _wire(b, lit4, 0, mul4a, 0);
  _wire(b, getA1, 0, mul4a, 1);
  _wire(b, mul4a, 0, mul4ac, 0);
  _wire(b, getC, 0, mul4ac, 1);
  _wire(b, mulBB, 0, subD, 0);
  _wire(b, mul4ac, 0, subD, 1);

  // print discriminant
  _wire(b, lblD, 0, concD, 0);
  _wire(b, subD, 0, concD, 1);
  _wire(b, concD, 0, prD, 1);

  // sqrt_d
  _wire(b, subD, 0, sqrtD, 0);
  _wire(b, lit05, 0, sqrtD, 1);

  // -b, 2a
  _wire(b, getB3, 0, negB, 0);
  _wire(b, lit2, 0, mul2a, 0);
  _wire(b, getA2, 0, mul2a, 1);

  // root1 = (-b + sqrt) / (2a)
  _wire(b, negB, 0, addNum, 0);
  _wire(b, sqrtD, 0, addNum, 1);
  _wire(b, addNum, 0, r1, 0);
  _wire(b, mul2a, 0, r1, 1);
  _wire(b, lblR1, 0, concR1, 0);
  _wire(b, r1, 0, concR1, 1);
  _wire(b, concR1, 0, prR1, 1);

  // root2 = (-b - sqrt) / (2a)
  _wire(b, negB, 0, subNum, 0);
  _wire(b, sqrtD, 0, subNum, 1);
  _wire(b, subNum, 0, r2, 0);
  _wire(b, mul2a, 0, r2, 1);
  _wire(b, lblR2, 0, concR2, 0);
  _wire(b, r2, 0, concR2, 1);
  _wire(b, concR2, 0, prR2, 1);

  return _build(b);
}

// ============================================================
// 5. DISTANCE FORMULA — exec function with 4 inputs, sqrt via power(.,0.5)
// ============================================================

function presetDistance() {
  const b = _builder();

  // ---- function distance(x1, y1, x2, y2) → value ----
  const inputPins = [
    { name: "exec", type: "exec" },
    { name: "x1", type: "number" },
    { name: "y1", type: "number" },
    { name: "x2", type: "number" },
    { name: "y2", type: "number" },
  ];
  const outputPins = [
    { name: "exec", type: "exec" },
    { name: "value", type: "number" },
  ];
  const { fn, fIn, fOut } = _startFn(b, "distance", inputPins, outputPins);

  // body: ((x2-x1)^2 + (y2-y1)^2)^0.5
  const subX = _node(b, "subtract", 280, 220);
  const subY = _node(b, "subtract", 280, 360);
  const lit2 = _node(b, "number_literal", 280, 100, { fields: { value: 2 } });
  const sqX = _node(b, "power", 460, 240);
  const sqY = _node(b, "power", 460, 380);
  const sumSq = _node(b, "add", 640, 320);
  const lit05 = _node(b, "number_literal", 460, 500, {
    fields: { value: 0.5 },
  });
  const sqrt = _node(b, "power", 800, 320);

  // fIn out indices: 0=exec, 1=x1, 2=y1, 3=x2, 4=y2
  _wire(b, fIn, 3, subX, 0); // x2
  _wire(b, fIn, 1, subX, 1); // x1
  _wire(b, fIn, 4, subY, 0); // y2
  _wire(b, fIn, 2, subY, 1); // y1
  _wire(b, subX, 0, sqX, 0);
  _wire(b, lit2, 0, sqX, 1);
  _wire(b, subY, 0, sqY, 0);
  _wire(b, lit2, 0, sqY, 1);
  _wire(b, sqX, 0, sumSq, 0);
  _wire(b, sqY, 0, sumSq, 1);
  _wire(b, sumSq, 0, sqrt, 0);
  _wire(b, lit05, 0, sqrt, 1);

  // fOut in indices: 0=exec, 1=value
  _wire(b, fIn, 0, fOut, 0); // exec passthrough
  _wire(b, sqrt, 0, fOut, 1); // value

  _endFn(b);

  // ---- main: print "distance(0,0,3,4) = " + distance(0,0,3,4) ----
  const entry = _node(b, "entry", 100, 200);
  const fc = _node(b, "function_call", 320, 200, {
    funcId: fn.id,
    inputDefaults: { x1: 0, y1: 0, x2: 3, y2: 4 },
  });
  const lbl = _node(b, "string_literal", 320, 360, {
    fields: { value: "distance((0,0)→(3,4)) = " },
  });
  const conc = _node(b, "concat", 540, 340);
  const pr = _node(b, "print", 760, 200);

  // function_call pin indices: in 0=exec, 1=x1, 2=y1, 3=x2, 4=y2; out 0=exec, 1=value
  _wire(b, entry, 0, fc, 0);
  _wire(b, fc, 0, pr, 0);
  _wire(b, lbl, 0, conc, 0);
  _wire(b, fc, 1, conc, 1); // value
  _wire(b, conc, 0, pr, 1);

  return _build(b);
}

// ============================================================
// REGISTRY
// ============================================================

const PRESETS = [
  {
    id: "hello",
    name: "Hello World",
    description: "Minimal Print",
    build: presetHelloWorld,
  },
  {
    id: "sum",
    name: "Sum 1..N",
    description: "For-loop accumulator with variables",
    build: presetSumToN,
  },
  {
    id: "fizzbuzz",
    name: "FizzBuzz (1..15)",
    description: "Nested branches + modulo",
    build: presetFizzBuzz,
  },
  {
    id: "quadratic",
    name: "Quadratic Formula",
    description: "Roots of ax² + bx + c via discriminant",
    build: presetQuadratic,
  },
  {
    id: "distance",
    name: "Distance Formula",
    description: "User-defined function distance(x1,y1,x2,y2)",
    build: presetDistance,
  },
];

const CUSTOM_PRESETS_KEY = "nodegroid:custom-presets:v1";

function getCustomPresets() {
  const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Custom preset storage is invalid.");
  return parsed.filter((preset) =>
    preset && typeof preset.id === "string" && typeof preset.name === "string" &&
    preset.data && typeof preset.data === "object"
  );
}

function saveCustomPreset(name, description, data) {
  const presetName = String(name || "").trim();
  if (!presetName) throw new Error("Preset name cannot be empty.");
  if (!data || typeof data !== "object" || !data.mainGraph)
    throw new Error("Preset graph data is invalid.");
  const presets = getCustomPresets();
  const preset = {
    id: "custom-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
    name: presetName,
    description: String(description || "").trim(),
    createdAt: new Date().toISOString(),
    data: JSON.parse(JSON.stringify(data)),
  };
  presets.push(preset);
  localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  return preset;
}

function renameCustomPreset(id, name) {
  const preset = getCustomPresets().find((item) => item.id === id);
  if (!preset) throw new Error("Custom preset not found.");
  const nextName = String(name || "").trim();
  if (!nextName) throw new Error("Preset name cannot be empty.");
  preset.name = nextName;
  localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(getCustomPresets().map((item) =>
    item.id === id ? preset : item
  )));
}

function deleteCustomPreset(id) {
  const presets = getCustomPresets();
  if (!presets.some((item) => item.id === id)) throw new Error("Custom preset not found.");
  localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets.filter((item) => item.id !== id)));
}

function exportCustomPresetsJSON() {
  return { version: 1, app: "nodegroid-custom-presets", presets: getCustomPresets() };
}

function importCustomPresetsData(data) {
  if (!data || data.app !== "nodegroid-custom-presets" || data.version !== 1 || !Array.isArray(data.presets))
    throw new Error("Unsupported custom preset file.");
  const current = getCustomPresets();
  const ids = new Set(current.map((item) => item.id));
  const imported = [];
  for (const item of data.presets) {
    if (!item || typeof item.name !== "string" || !item.data || !item.data.mainGraph)
      throw new Error("Custom preset file contains an invalid entry.");
    let id = String(item.id || "");
    if (!id.startsWith("custom-") || ids.has(id))
      id = "custom-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    ids.add(id);
    imported.push({
      id,
      name: item.name.trim() || "Imported preset",
      description: String(item.description || ""),
      createdAt: String(item.createdAt || new Date().toISOString()),
      data: item.data,
    });
  }
  localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(current.concat(imported)));
  return imported.length;
}

function getPresetById(id) {
  return PRESETS.find((p) => p.id === id) || getCustomPresets().find((p) => p.id === id) || null;
}

function loadPresetById(id) {
  const preset = getPresetById(id);
  if (!preset) return false;
  const data = preset.build ? preset.build() : preset.data;
  if (typeof importGraph === "function") importGraph(data);
  return true;
}
