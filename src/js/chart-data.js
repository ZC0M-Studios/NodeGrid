// @anchor(arch) #28 62a3fda7-cbf2-4003-ac7a-974fbca56c37 | Chart data | Pure point normalisation and chart transforms.
// ============================================================
// CHART DATA — no DOM, no globals. A point is
// { x, y, cat?, r?, o?, h?, l?, c? }; cat is a category label.
// ============================================================

function chartNum(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return NaN;
  return Number(value);
}

// x may be numeric or a category string (positioned at `index`).
function chartMakePoint(x, y, index, extra) {
  const point = Object.assign({}, extra);
  const nx = chartNum(x);
  if (Number.isFinite(nx)) point.x = nx;
  else if (typeof x === "string" && x) {
    point.x = index;
    point.cat = x.slice(0, 100);
  } else return null;
  point.y = chartNum(y);
  return Number.isFinite(point.y) ? point : null;
}

function chartOHLCPoint(x, o, h, l, c, index) {
  const values = [o, h, l, c].map(chartNum);
  if (!values.every(Number.isFinite)) return null;
  return chartMakePoint(x, values[3], index, { o: values[0], h: values[1], l: values[2], c: values[3] });
}

function chartSizeExtra(value) {
  const r = chartNum(value);
  return Number.isFinite(r) ? { r } : {};
}

// One array item: number, [x,y], [x,y,size], [x,o,h,l,c] or an object.
function chartPointFromItem(item, index) {
  if (typeof item === "number") return chartMakePoint(index, item, index);
  if (Array.isArray(item)) {
    if (item.length >= 5) return chartOHLCPoint(item[0], item[1], item[2], item[3], item[4], index);
    if (item.length === 3) return chartMakePoint(item[0], item[1], index, chartSizeExtra(item[2]));
    return item.length === 2 ? chartMakePoint(item[0], item[1], index) : null;
  }
  if (!item || typeof item !== "object") return null;
  const pick = (...keys) => {
    for (const key of keys) if (item[key] !== undefined && item[key] !== null) return item[key];
    return undefined;
  };
  const x = pick("x", "time", "date", "label", "name");
  const at = x === undefined ? index : x;
  if (item.open !== undefined && item.close !== undefined)
    return chartOHLCPoint(at, item.open, item.high, item.low, item.close, index);
  const y = pick("y", "value");
  const size = item.y !== undefined ? pick("r", "size", "value") : pick("r", "size");
  return chartMakePoint(at, y, index, chartSizeExtra(size));
}

// Arrays give one point per item; objects map key → value (or → list of values).
function chartNormalizeData(data) {
  if (Array.isArray(data)) return data.map(chartPointFromItem).filter(Boolean);
  if (!data || typeof data !== "object") return [];
  const out = [];
  const entries = data instanceof Map ? Array.from(data) : Object.entries(data);
  entries.forEach(([key, value], index) => {
    for (const y of Array.isArray(value) ? value : [value]) {
      const point = chartMakePoint(key, y, index);
      if (point) out.push(point);
    }
  });
  return out;
}

// Trailing moving average over y; size 1 returns the input unchanged.
function chartMovingAverage(points, size) {
  if (!(size > 1)) return points;
  let sum = 0;
  return points.map((point, i) => {
    sum += point.y;
    if (i >= size) sum -= points[i - size].y;
    return Object.assign({}, point, { y: sum / Math.min(size, i + 1) });
  });
}

// Common bins over several value lists.
function chartHistogram(lists, bins) {
  let min = Infinity, max = -Infinity;
  for (const list of lists)
    for (const v of list) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  if (min === Infinity) return { edges: [], counts: lists.map(() => []) };
  if (min === max) {
    min -= 0.5;
    max += 0.5;
  }
  const n = Math.max(1, bins | 0);
  const width = (max - min) / n;
  const edges = Array.from({ length: n + 1 }, (_, i) => min + i * width);
  const counts = lists.map((list) => {
    const out = new Array(n).fill(0);
    for (const v of list) out[Math.min(n - 1, Math.floor((v - min) / width))]++;
    return out;
  });
  return { edges, counts };
}

function chartQuantile(sorted, q) {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

// Five-number summary with 1.5 × IQR whiskers.
function chartQuartiles(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const q1 = chartQuantile(sorted, 0.25);
  const median = chartQuantile(sorted, 0.5);
  const q3 = chartQuantile(sorted, 0.75);
  const low = q1 - 1.5 * (q3 - q1);
  const high = q3 + 1.5 * (q3 - q1);
  const inside = sorted.filter((v) => v >= low && v <= high);
  return {
    q1,
    median,
    q3,
    min: inside[0],
    max: inside[inside.length - 1],
    outliers: sorted.filter((v) => v < low || v > high),
  };
}

function chartAxisKeys(points, key, maxSide) {
  const seen = new Set();
  for (const p of points) seen.add(key === "x" && p.cat !== undefined ? p.cat : p[key]);
  const keys = Array.from(seen);
  const numeric = keys.every((k) => typeof k === "number");
  if (numeric) keys.sort((a, b) => a - b);
  if (keys.length <= maxSide || !numeric) {
    const labels = keys.slice(0, maxSide);
    return { labels, index: (v) => labels.indexOf(v) };
  }
  // Too many distinct values: fall back to equal-width numeric bins.
  const min = keys[0];
  const width = (keys[keys.length - 1] - min) / maxSide || 1;
  return {
    labels: Array.from({ length: maxSide }, (_, i) => Number((min + i * width).toPrecision(3))),
    index: (v) => Math.min(maxSide - 1, Math.floor((v - min) / width)),
  };
}

// Cell value is r when given (last one wins), otherwise the number of hits.
function chartHeatmapMatrix(points, maxSide) {
  const side = maxSide || 60;
  const xs = chartAxisKeys(points, "x", side);
  const ys = chartAxisKeys(points, "y", side);
  const cells = new Map();
  for (const p of points) {
    const i = xs.index(p.cat !== undefined ? p.cat : p.x);
    const j = ys.index(p.y);
    if (i < 0 || j < 0) continue;
    const key = i + "," + j;
    cells.set(key, p.r !== undefined ? p.r : (cells.get(key) || 0) + 1);
  }
  let min = Infinity, max = -Infinity;
  for (const v of cells.values()) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { xs: xs.labels, ys: ys.labels, cells, min, max };
}

// Running totals per x, positives and negatives stacked separately.
function chartStack(totals, key, value) {
  const slot = (value < 0 ? "-" : "+") + key;
  const base = totals.get(slot) || 0;
  totals.set(slot, base + value);
  return { base, top: base + value };
}

// Keeps the first, last, lowest and highest point of each bucket.
function chartDecimate(points, max) {
  if (points.length <= max || max < 8) return points;
  const size = Math.ceil(points.length / Math.floor(max / 4));
  const out = [];
  for (let start = 0; start < points.length; start += size) {
    const end = Math.min(points.length, start + size) - 1;
    let low = start, high = start;
    for (let i = start + 1; i <= end; i++) {
      if (points[i].y < points[low].y) low = i;
      if (points[i].y > points[high].y) high = i;
    }
    for (const i of Array.from(new Set([start, low, high, end])).sort((a, b) => a - b))
      out.push(points[i]);
  }
  return out;
}

// Points without OHLC become candles from the previous value to this one.
function chartCandles(points) {
  let previous = null;
  return points.map((p) => {
    const open = p.o !== undefined ? p.o : previous === null ? p.y : previous;
    const close = p.c !== undefined ? p.c : p.y;
    previous = close;
    return Object.assign({}, p, {
      o: open,
      c: close,
      h: p.h !== undefined ? p.h : Math.max(open, close),
      l: p.l !== undefined ? p.l : Math.min(open, close),
    });
  });
}
