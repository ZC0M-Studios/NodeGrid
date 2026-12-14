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

// A variable private to one function: each recursive call gets its own copy.
function _localVar(b, fn, name, type, defaultValue) {
  const v = _var(b, name, type, defaultValue);
  v.scope = "graph";
  v.graphId = "fn_" + fn.id;
  return v;
}

// Node with its data inputs listed in pin order (the exec pin is skipped).
// A node or [node, outPin] is wired in; any other value is typed into the pin.
function _op(b, type, x, y, args, opts) {
  const n = _node(b, type, x, y, opts);
  // Variadic nodes only have their pins on an instantiated def.
  const def = NODE_DEFS[type].variadic
    ? getNodeDef({ type, fields: (opts && opts.fields) || {} })
    : NODE_DEFS[type];
  // Exec inputs can follow data ones (For Loop's break), so index by pin.
  const pins = def.in.filter((p) => p.type !== PIN_EXEC);
  args.forEach((arg, i) => {
    const index = def.in.indexOf(pins[i]);
    if (Array.isArray(arg)) _wire(b, arg[0], arg[1], n, index);
    else if (arg && typeof arg === "object") _wire(b, arg, 0, n, index);
    else {
      n.inputDefaults = n.inputDefaults || {};
      n.inputDefaults[pins[i].name] = arg;
    }
  });
  return n;
}

function _get(b, v, x, y) {
  return _node(b, "get_variable", x, y, { varId: v.id });
}

function _set(b, v, x, y, value) {
  return _op(b, "set_variable", x, y, [value], { varId: v.id });
}

function _comment(b, x, y, w, h, text, color) {
  return _node(b, "comment", x, y, {
    fields: {
      text,
      w,
      h,
      color,
      bgColor: color,
      borderColor: color,
    },
  });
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
// 6. BINARY SEARCH (beginner) — halve a sorted list until found
// ============================================================

function presetBinarySearch() {
  const b = _builder();
  const data = _var(b, "data", "number", [3, 8, 12, 19, 23, 31, 42, 56, 64, 77], "array");
  const target = _var(b, "target", "number", 42);
  const lo = _var(b, "lo", "number", 0);
  const hi = _var(b, "hi", "number", 0);
  const mid = _var(b, "mid", "number", 0);
  const found = _var(b, "found", "number", -1);

  // ---- setup ----
  _comment(b, 20, 90, 1420, 700, "1. Search the whole list: lo = first index, hi = last index", "#4CAF50");
  const entry = _node(b, "entry", 60, 180);
  const list = _op(b, "array_join", 60, 340, [_get(b, data, 60, 260), ", "]);
  const title = _op(b, "concat", 280, 340, ["Sorted list: ", list]);
  const prList = _op(b, "print", 300, 180, [title]);
  const setLo = _set(b, lo, 540, 180, 0);
  const len = _op(b, "array_length", 500, 460, [_get(b, data, 280, 460)]);
  const last = _op(b, "subtract", 720, 440, [len, 1]);
  const setHi = _set(b, hi, 780, 180, last);
  const setFound = _set(b, found, 1020, 180, -1);

  // ---- while (lo <= hi AND found == -1) ----
  const loop = _node(b, "whileloop", 1260, 180);
  const inRange = _op(b, "less_eq", 780, 560, [_get(b, lo, 560, 560), _get(b, hi, 560, 640)]);
  const unfound = _op(b, "equals", 780, 680, [_get(b, found, 560, 720), -1]);
  const keepGoing = _op(b, "and", 1020, 620, [inRange, unfound]);
  _wire(b, keepGoing, 0, loop, 1);

  // ---- loop body ----
  _comment(b, 1480, 90, 2400, 700, "2. Look at the middle item, then throw away the half that cannot hold the target", "#2196F3");
  const sum = _op(b, "add", 1520, 420, [_get(b, lo, 1520, 320), _get(b, hi, 1520, 540)]);
  const half = _op(b, "divide", 1720, 420, [sum, 2]);
  const floor = _op(b, "floor", 1920, 420, [half]);
  const setMid = _set(b, mid, 2120, 180, floor);

  const item = _op(b, "array_get", 2120, 420, [_get(b, data, 1920, 540), _get(b, mid, 1920, 620)]);
  const left = _op(b, "concat", 2120, 560, ["  checking index ", _get(b, mid, 1920, 700)]);
  const right = _op(b, "concat", 2340, 460, [": ", item]);
  const line = _op(b, "concat", 2340, 320, [left, right]);
  const prStep = _op(b, "print", 2380, 180, [line]);

  const isHit = _op(b, "equals", 2580, 420, [item, _get(b, target, 2340, 580)]);
  const brHit = _op(b, "branch", 2780, 180, [isHit]);
  const setFoundMid = _set(b, found, 3060, 140, _get(b, mid, 2860, 320));

  const tooSmall = _op(b, "less", 2900, 520, [item, _get(b, target, 2700, 600)]);
  const brSmall = _op(b, "branch", 3100, 380, [tooSmall]);
  const up = _op(b, "add", 3500, 300, [_get(b, mid, 3300, 280), 1]);
  const setLoUp = _set(b, lo, 3720, 300, up);
  const down = _op(b, "subtract", 3500, 580, [_get(b, mid, 3300, 580), 1]);
  const setHiDown = _set(b, hi, 3720, 540, down);

  // ---- report ----
  _comment(b, 1480, 850, 1340, 440, "3. Report the result (found stays -1 if the target is missing)", "#FF9800");
  const wasFound = _op(b, "greater_eq", 1520, 1080, [_get(b, found, 1520, 980), 0]);
  const brDone = _op(b, "branch", 1760, 950, [wasFound]);
  const hitHead = _op(b, "concat", 1760, 1180, ["Found ", _get(b, target, 1520, 1180)]);
  const hitTail = _op(b, "concat", 2040, 1180, [" at index ", _get(b, found, 1800, 1100)]);
  const hitText = _op(b, "concat", 2280, 1100, [hitHead, hitTail]);
  const prHit = _op(b, "print", 2560, 920, [hitText]);
  const missText = _op(b, "concat", 2280, 980, [_get(b, target, 2040, 1060), " is not in the list"]);
  const prMiss = _op(b, "print", 2560, 1060, [missText]);

  _wire(b, entry, 0, prList, 0);
  _wire(b, prList, 0, setLo, 0);
  _wire(b, setLo, 0, setHi, 0);
  _wire(b, setHi, 0, setFound, 0);
  _wire(b, setFound, 0, loop, 0);
  _wire(b, loop, 0, setMid, 0); // body
  _wire(b, setMid, 0, prStep, 0);
  _wire(b, prStep, 0, brHit, 0);
  _wire(b, brHit, 0, setFoundMid, 0);
  _wire(b, brHit, 1, brSmall, 0);
  _wire(b, brSmall, 0, setLoUp, 0);
  _wire(b, brSmall, 1, setHiDown, 0);
  _wire(b, loop, 1, brDone, 0); // completed
  _wire(b, brDone, 0, prHit, 0);
  _wire(b, brDone, 1, prMiss, 0);

  return _build(b);
}

// ============================================================
// 7. QUICKSORT (advanced) — recursive function, in-place partition
// ============================================================

// @anchor(risk) #27 1bc16d3c-dfb4-459d-90ca-168dc32b0a05 | Recursive presets avoid two codegen gaps | Python/C++ targets emit no `global` for functions that assign globals, and repeat a call for each read of its result; keep preset functions to locals, array writes and no data outputs until fixed.
function presetQuicksort() {
  const b = _builder();
  const data = _var(b, "data", "number", [33, 10, 55, 71, 29, 3, 90, 14, 62, 47], "array");

  // ---- function quickSort(lo, hi) — sorts data[lo..hi] in place ----
  const { fn, fIn, fOut } = _startFn(
    b,
    "quickSort",
    [
      { name: "exec", type: "exec" },
      { name: "lo", type: "number" },
      { name: "hi", type: "number" },
    ],
    [{ name: "exec", type: "exec" }],
  );
  // fIn out indices: 0=exec, 1=lo, 2=hi
  const LO = [fIn, 1];
  const HI = [fIn, 2];
  Object.assign(fIn, { x: 60, y: 200 });
  Object.assign(fOut, { x: 4400, y: 1160 });

  const pivot = _localVar(b, fn, "pivot", "number", 0);
  const store = _localVar(b, fn, "store", "number", 0);
  const tmp = _localVar(b, fn, "tmp", "number", 0);
  // Copies of lo/hi, so each use can sit beside a Get instead of a long wire.
  const low = _localVar(b, fn, "low", "number", 0);
  const high = _localVar(b, fn, "high", "number", 0);

  _comment(b, 20, 90, 2000, 700, "1. A range of 0 or 1 items is already sorted. Otherwise the last item is the pivot", "#4CAF50");
  const needsSort = _op(b, "less", 280, 360, [LO, HI]);
  const brRange = _op(b, "branch", 500, 200, [needsSort]);
  const setLow = _set(b, low, 740, 200, LO);
  const setHigh = _set(b, high, 980, 200, HI);
  const lastItem = _op(b, "array_get", 1040, 420, [_get(b, data, 820, 420), _get(b, high, 820, 500)]);
  const setPivot = _set(b, pivot, 1240, 200, lastItem);
  const setStore = _set(b, store, 1480, 200, _get(b, low, 1280, 340));
  const loop = _op(b, "forloop", 1780, 200, [_get(b, low, 1540, 340), _get(b, high, 1540, 420)]);
  const J = [loop, 1];

  _comment(b, 2080, 90, 2380, 800, "2. Partition: swap every item smaller than the pivot to the front", "#2196F3");
  const itemJ = _op(b, "array_get", 2320, 460, [_get(b, data, 2100, 460), J]);
  const smaller = _op(b, "less", 2540, 500, [itemJ, _get(b, pivot, 2320, 580)]);
  const brSmaller = _op(b, "branch", 2760, 280, [smaller]);
  const atStore = _op(b, "array_get", 2980, 500, [_get(b, data, 2760, 460), _get(b, store, 2760, 560)]);
  const setTmp = _set(b, tmp, 3060, 280, atStore);
  const atJ = _op(b, "array_get", 3260, 500, [_get(b, data, 3040, 640), J]);
  const putStore = _op(b, "array_set", 3400, 280, [_get(b, data, 3200, 160), _get(b, store, 3200, 400), atJ]);
  const putJ = _op(b, "array_set", 3780, 280, [_get(b, data, 3560, 160), J, _get(b, tmp, 3560, 440)]);
  const bump = _op(b, "add", 4020, 440, [_get(b, store, 3820, 440), 1]);
  const setBump = _set(b, store, 4220, 280, bump);

  _comment(b, 2080, 950, 2540, 640, "3. Drop the pivot between the two groups, then quickSort each side", "#9C27B0");
  const atStore2 = _op(b, "array_get", 2320, 1240, [_get(b, data, 2100, 1240), _get(b, store, 2100, 1320)]);
  const setTmp2 = _set(b, tmp, 2340, 1060, atStore2);
  const atHi = _op(b, "array_get", 2580, 1400, [_get(b, data, 2360, 1400), _get(b, high, 2360, 1480)]);
  const putStore2 = _op(b, "array_set", 2700, 1060, [_get(b, data, 2500, 1180), _get(b, store, 2500, 1260), atHi]);
  const putHi = _op(b, "array_set", 3040, 1060, [_get(b, data, 2840, 1240), _get(b, high, 2840, 1400), _get(b, tmp, 2840, 1320)]);
  const msgHead = _op(b, "concat", 3060, 1420, ["pivot ", _get(b, pivot, 2860, 1460)]);
  const msgTail = _op(b, "concat", 3280, 1420, [" lands at index ", _get(b, store, 3080, 1520)]);
  const msg = _op(b, "concat", 3300, 1280, [msgHead, msgTail]);
  const prPivot = _op(b, "print", 3380, 1060, [msg]);

  const below = _op(b, "subtract", 3600, 1280, [_get(b, store, 3520, 1420), 1]);
  const above = _op(b, "add", 3900, 1280, [_get(b, store, 3820, 1420), 1]);
  const sortLeft = _node(b, "function_call", 3720, 1060, { funcId: fn.id });
  const sortRight = _node(b, "function_call", 4040, 1060, { funcId: fn.id });
  // function_call pins: in 0=exec, 1=lo, 2=hi; out 0=exec
  _wire(b, _get(b, low, 3540, 1160), 0, sortLeft, 1);
  _wire(b, below, 0, sortLeft, 2);
  _wire(b, above, 0, sortRight, 1);
  _wire(b, _get(b, high, 3880, 1160), 0, sortRight, 2);

  _wire(b, fIn, 0, brRange, 0);
  _wire(b, brRange, 0, setLow, 0);
  _wire(b, setLow, 0, setHigh, 0);
  _wire(b, setHigh, 0, setPivot, 0);
  _wire(b, setPivot, 0, setStore, 0);
  _wire(b, setStore, 0, loop, 0);
  _wire(b, loop, 0, brSmaller, 0); // body
  _wire(b, brSmaller, 0, setTmp, 0);
  _wire(b, setTmp, 0, putStore, 0);
  _wire(b, putStore, 0, putJ, 0);
  _wire(b, putJ, 0, setBump, 0);
  _wire(b, loop, 2, setTmp2, 0); // completed
  _wire(b, setTmp2, 0, putStore2, 0);
  _wire(b, putStore2, 0, putHi, 0);
  _wire(b, putHi, 0, prPivot, 0);
  _wire(b, prPivot, 0, sortLeft, 0);
  _wire(b, sortLeft, 0, sortRight, 0);
  _wire(b, sortRight, 0, fOut, 0);

  _endFn(b);

  // ---- main: print, sort, print ----
  _comment(b, 20, 90, 1520, 520, "Double-click the quickSort node to see the recursion inside", "#FF9800");
  const entry = _node(b, "entry", 60, 180);
  const before = _op(b, "array_join", 60, 420, [_get(b, data, 60, 320), ", "]);
  const beforeText = _op(b, "concat", 280, 360, ["Unsorted: ", before]);
  const prBefore = _op(b, "print", 400, 180, [beforeText]);
  const len = _op(b, "array_length", 500, 440, [_get(b, data, 300, 500)]);
  const top = _op(b, "subtract", 700, 420, [len, 1]);
  const call = _node(b, "function_call", 780, 180, {
    funcId: fn.id,
    inputDefaults: { lo: 0 },
  });
  _wire(b, top, 0, call, 2);
  const after = _op(b, "array_join", 920, 420, [_get(b, data, 920, 320), ", "]);
  const afterText = _op(b, "concat", 1120, 360, ["Sorted: ", after]);
  const prAfter = _op(b, "print", 1320, 180, [afterText]);

  _wire(b, entry, 0, prBefore, 0);
  _wire(b, prBefore, 0, call, 0);
  _wire(b, call, 0, prAfter, 0);

  return _build(b);
}

// ============================================================
// 8. DIJKSTRA (expert) — shortest paths over a weighted graph
// ============================================================

function presetDijkstra() {
  const b = _builder();
  const INF = 999999;

  // Vertices are 0..5 (A..F). Edge i runs edgeFrom[i] → edgeTo[i].
  const names = _var(b, "names", "string", ["A", "B", "C", "D", "E", "F"], "array");
  const edgeFrom = _var(b, "edgeFrom", "number", [0, 0, 2, 1, 2, 2, 3, 3, 4], "array");
  const edgeTo = _var(b, "edgeTo", "number", [1, 2, 1, 3, 3, 4, 4, 5, 5], "array");
  const edgeWeight = _var(b, "edgeWeight", "number", [4, 2, 1, 5, 8, 10, 2, 6, 2], "array");
  const dist = _var(b, "dist", "number", [0, INF, INF, INF, INF, INF], "array");
  const visited = _var(b, "visited", "number", [0, 0, 0, 0, 0, 0], "array");
  const prev = _var(b, "prev", "number", [-1, -1, -1, -1, -1, -1], "array");
  const u = _var(b, "u", "number", -1);
  const best = _var(b, "best", "number", INF);
  const alt = _var(b, "alt", "number", 0);
  const cur = _var(b, "cur", "number", 0);
  const path = _var(b, "path", "string", "");

  const entry = _node(b, "entry", 60, 200);
  const phases = _node(b, "sequence", 300, 200, { fields: { count: 3 } });

  // ---- phase 1: settle one vertex per round ----
  _comment(b, 560, 90, 2500, 760, "1. Each round, pick the closest vertex u that is not yet visited", "#4CAF50");
  const count = _op(b, "array_length", 600, 440, [_get(b, names, 600, 340)]);
  const rounds = _op(b, "forloop", 800, 200, [0, count]);
  const resetU = _set(b, u, 1080, 200, -1);
  const resetBest = _set(b, best, 1320, 200, INF);
  const scanCount = _op(b, "array_length", 1340, 440, [_get(b, names, 1340, 340)]);
  const scan = _op(b, "forloop", 1560, 200, [0, scanCount]);
  const V = [scan, 1];

  const seen = _op(b, "array_get", 1560, 520, [_get(b, visited, 1340, 520), V]);
  const open = _op(b, "equals", 1780, 520, [seen, 0]);
  const distV = _op(b, "array_get", 1560, 660, [_get(b, dist, 1340, 660), V]);
  const closer = _op(b, "less", 1780, 660, [distV, _get(b, best, 1560, 760)]);
  const pick = _op(b, "and", 1980, 580, [open, closer]);
  const brPick = _op(b, "branch", 2200, 400, [pick]);
  const setU = _set(b, u, 2480, 400, V);
  const setBest = _set(b, best, 2720, 400, distV);

  _comment(b, 1600, 910, 3660, 760, "2. Relax every edge leaving u: keep a route through u if it is shorter", "#2196F3");
  const hasU = _op(b, "greater_eq", 1640, 1180, [_get(b, u, 1640, 1280), 0]);
  const brHasU = _op(b, "branch", 1860, 1020, [hasU]);
  const mark = _op(b, "array_set", 2120, 1020, [_get(b, visited, 1900, 1200), _get(b, u, 1900, 1280), 1]);
  const edgeCount = _op(b, "array_length", 2240, 1300, [_get(b, edgeFrom, 2040, 1360)]);
  const edges = _op(b, "forloop", 2440, 1020, [0, edgeCount]);
  const E = [edges, 1];

  const fromE = _op(b, "array_get", 2640, 1360, [_get(b, edgeFrom, 2440, 1360), E]);
  const leaves = _op(b, "equals", 2860, 1380, [fromE, _get(b, u, 2640, 1480)]);
  const brLeaves = _op(b, "branch", 3040, 1200, [leaves]);
  const distU = _op(b, "array_get", 3240, 1360, [_get(b, dist, 3040, 1360), _get(b, u, 3040, 1440)]);
  const weight = _op(b, "array_get", 3240, 1500, [_get(b, edgeWeight, 2960, 1520), E]);
  const through = _op(b, "add", 3460, 1400, [distU, weight]);
  const setAlt = _set(b, alt, 3640, 1200, through);
  const toE = _op(b, "array_get", 3700, 1400, [_get(b, edgeTo, 3500, 1540), E]);
  const oldDist = _op(b, "array_get", 3900, 1420, [_get(b, dist, 3700, 1540), toE]);
  const shorter = _op(b, "less", 4100, 1400, [_get(b, alt, 3900, 1340), oldDist]);
  const brShorter = _op(b, "branch", 4280, 1200, [shorter]);
  const putDist = _op(b, "array_set", 4560, 1200, [_get(b, dist, 4360, 1360), toE, _get(b, alt, 4360, 1440)]);
  const putPrev = _op(b, "array_set", 4940, 1200, [_get(b, prev, 4740, 1360), toE, _get(b, u, 4740, 1440)]);

  // ---- phase 2: print every distance ----
  _comment(b, 560, 1760, 1800, 460, "3. Print the shortest distance from A to every vertex", "#FF9800");
  const listCount = _op(b, "array_length", 620, 2060, [_get(b, names, 620, 1980)]);
  const list = _op(b, "forloop", 860, 1860, [0, listCount]);
  const I = [list, 1];
  const nameI = _op(b, "array_get", 1180, 1980, [_get(b, names, 960, 1980), I]);
  const distI = _op(b, "array_get", 1180, 2100, [_get(b, dist, 960, 2100), I]);
  const head = _op(b, "concat", 1400, 1980, ["distance to ", nameI]);
  const tail = _op(b, "concat", 1620, 2100, [" = ", distI]);
  const row = _op(b, "concat", 1840, 2040, [head, tail]);
  const prRow = _op(b, "print", 2100, 1860, [row]);

  // ---- phase 3: walk prev[] backwards from F ----
  _comment(b, 560, 2310, 2800, 800, "4. Rebuild the route to F by following prev[] back to A", "#9C27B0");
  const lastCount = _op(b, "array_length", 620, 2640, [_get(b, names, 620, 2540)]);
  const lastIdx = _op(b, "subtract", 820, 2620, [lastCount, 1]);
  const setCur = _set(b, cur, 900, 2420, lastIdx);
  const endName = _op(b, "array_get", 1120, 2620, [_get(b, names, 920, 2760), _get(b, cur, 920, 2840)]);
  const setPath = _set(b, path, 1200, 2420, endName);
  const parent = _op(b, "array_get", 1360, 2620, [_get(b, prev, 1160, 2760), _get(b, cur, 1160, 2840)]);
  const hasParent = _op(b, "greater_eq", 1560, 2620, [parent, 0]);
  const walk = _op(b, "whileloop", 1760, 2420, [hasParent]);
  const step = _op(b, "array_get", 1820, 2760, [_get(b, prev, 1660, 2840), _get(b, cur, 1660, 2940)]);
  const setStep = _set(b, cur, 2080, 2420, step);
  const stepName = _op(b, "array_get", 2200, 2660, [_get(b, names, 2000, 2760), _get(b, cur, 2000, 2840)]);
  const rest = _op(b, "concat", 2200, 2780, [" → ", _get(b, path, 2000, 2960)]);
  const joined = _op(b, "concat", 2420, 2700, [stepName, rest]);
  const setJoined = _set(b, path, 2640, 2420, joined);
  const answer = _op(b, "concat", 2880, 2940, ["Shortest path: ", _get(b, path, 2660, 2980)]);
  const prPath = _op(b, "print", 3100, 2840, [answer]);

  _wire(b, entry, 0, phases, 0);
  _wire(b, phases, 0, rounds, 0);
  _wire(b, rounds, 0, resetU, 0); // body
  _wire(b, resetU, 0, resetBest, 0);
  _wire(b, resetBest, 0, scan, 0);
  _wire(b, scan, 0, brPick, 0); // body
  _wire(b, brPick, 0, setU, 0);
  _wire(b, setU, 0, setBest, 0);
  _wire(b, scan, 2, brHasU, 0); // completed
  _wire(b, brHasU, 0, mark, 0);
  _wire(b, mark, 0, edges, 0);
  _wire(b, edges, 0, brLeaves, 0); // body
  _wire(b, brLeaves, 0, setAlt, 0);
  _wire(b, setAlt, 0, brShorter, 0);
  _wire(b, brShorter, 0, putDist, 0);
  _wire(b, putDist, 0, putPrev, 0);

  _wire(b, phases, 1, list, 0);
  _wire(b, list, 0, prRow, 0);

  _wire(b, phases, 2, setCur, 0);
  _wire(b, setCur, 0, setPath, 0);
  _wire(b, setPath, 0, walk, 0);
  _wire(b, walk, 0, setStep, 0); // body
  _wire(b, setStep, 0, setJoined, 0);
  _wire(b, walk, 1, prPath, 0); // completed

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
  {
    id: "binarysearch",
    name: "Binary Search (Beginner)",
    description: "Halve a sorted list with a while loop until the target is found",
    build: presetBinarySearch,
  },
  {
    id: "quicksort",
    name: "Quicksort (Advanced)",
    description: "Recursive function with an in-place partition",
    build: presetQuicksort,
  },
  {
    id: "dijkstra",
    name: "Dijkstra Shortest Path (Expert)",
    description: "Weighted graph, edge relaxation and path reconstruction",
    build: presetDijkstra,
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
