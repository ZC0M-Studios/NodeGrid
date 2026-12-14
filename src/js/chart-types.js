// @anchor(arch) #32 feb19e2d-ed67-4e29-8041-266b6835d997 | Chart types | Statistical, financial and circular chart renderers.
// ============================================================
// CHART TYPES — histogram, box, heatmap, candlestick, pie,
// donut, radar and polar. Each registers in CHART_RENDERERS.
// ============================================================

function chartClip(ctx, area) {
  ctx.beginPath();
  ctx.rect(area.l, area.t, area.r - area.l, area.b - area.t);
  ctx.clip();
}

// Tooltip over rectangles: cells = [{ x, y, w, h, lines }].
function chartHoverCells(spec, area, cells) {
  return (px, py) => {
    if (spec.tooltip === "off") return null;
    const hit = cells.find((c) => px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h);
    return hit ? { crossX: null, area, dots: [], lines: hit.lines } : null;
  };
}

CHART_RENDERERS.histogram = function (env) {
  const { ctx, spec, chart } = env;
  const { edges, counts } = chartHistogram(env.series.map((s) => s.points.map((p) => p.y)), spec.bins);
  if (!edges.length) return {};
  const frame = chartFrame(env, {
    x: chartDomain([edges[0], edges[edges.length - 1]], spec, "x", chart.view, false),
    y: chartDomain(counts.flat(), spec, "y", chart.view, true),
  });
  const { area, sx, sy } = frame;
  const cells = [];
  ctx.save();
  chartClip(ctx, area);
  chartDrawRefs(env, frame, true);
  env.series.forEach((s, k) => {
    ctx.fillStyle = hexToRgba(s.color, spec.barOpacity);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.lineWidth;
    counts[k].forEach((count, i) => {
      const a = sx.to(edges[i]), b = sx.to(edges[i + 1]);
      const width = (b - a) / env.series.length;
      const left = a + width * k;
      const top = sy.to(count);
      const base = sy.log ? area.b : sy.to(0);
      if (!count || !Number.isFinite(left) || !Number.isFinite(top)) return;
      const rect = { x: Math.min(left, left + width), y: Math.min(top, base), w: Math.abs(width), h: Math.abs(base - top) };
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      cells.push(Object.assign(rect, {
        lines: [
          { text: chartValueText(spec, edges[i]) + " – " + chartValueText(spec, edges[i + 1]) },
          { text: s.label + ": " + count, color: s.color },
        ],
      }));
    });
  });
  ctx.restore();
  chartDrawRefs(env, frame, false);
  return { scales: { x: sx, y: sy }, hover: chartHoverCells(spec, area, cells) };
};

// Boxes per category when the data has categories, otherwise per series.
// Widens a data extent by 5% so end caps and outliers stay inside the frame.
function chartHeadroom(values, spec) {
  if (spec.yScale === "log") return values;
  let min = Infinity, max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const pad = (max - min) * 0.05;
  return max > min ? [min - pad, max + pad] : values;
}

CHART_RENDERERS.box = function (env) {
  const { ctx, spec, chart, colors } = env;
  let groups;
  if (env.series.some((s) => s.points.some((p) => p.cat !== undefined))) {
    const byName = new Map();
    for (const s of env.series)
      for (const p of s.points) {
        const name = p.cat !== undefined ? p.cat : String(p.x);
        if (!byName.has(name)) byName.set(name, { name, color: s.color, values: [] });
        byName.get(name).values.push(p.y);
      }
    groups = Array.from(byName.values());
  } else {
    groups = env.series.map((s) => ({ name: s.label, color: s.color, values: s.points.map((p) => p.y) }));
  }
  const stats = groups.map((g) => Object.assign({ name: g.name, color: g.color }, chartQuartiles(g.values)));
  const extent = stats.flatMap((s) => [s.min, s.max].concat(spec.boxOutliers ? s.outliers : []));
  const frame = chartFrame(env, {
    x: [0, 1],
    y: chartDomain(chartHeadroom(extent, spec), spec, "y", chart.view, false),
    xCats: stats.map((s) => s.name),
  });
  const { area, sx, sy } = frame;
  const width = Math.max(4, Math.min(60, ((area.r - area.l) / stats.length) * 0.6));
  const cells = [];
  ctx.save();
  chartClip(ctx, area);
  chartDrawRefs(env, frame, true);
  stats.forEach((s, i) => {
    const x = sx.to(i);
    const y = (v) => sy.to(v);
    ctx.strokeStyle = s.color;
    ctx.fillStyle = hexToRgba(s.color, spec.barOpacity);
    ctx.lineWidth = spec.lineWidth;
    ctx.beginPath();
    ctx.moveTo(x, y(s.max));
    ctx.lineTo(x, y(s.q3));
    ctx.moveTo(x, y(s.q1));
    ctx.lineTo(x, y(s.min));
    ctx.moveTo(x - width / 4, y(s.max));
    ctx.lineTo(x + width / 4, y(s.max));
    ctx.moveTo(x - width / 4, y(s.min));
    ctx.lineTo(x + width / 4, y(s.min));
    ctx.stroke();
    ctx.fillRect(x - width / 2, Math.min(y(s.q1), y(s.q3)), width, Math.abs(y(s.q1) - y(s.q3)));
    ctx.strokeRect(x - width / 2, Math.min(y(s.q1), y(s.q3)), width, Math.abs(y(s.q1) - y(s.q3)));
    ctx.strokeStyle = colors.title;
    ctx.beginPath();
    ctx.moveTo(x - width / 2, y(s.median));
    ctx.lineTo(x + width / 2, y(s.median));
    ctx.stroke();
    if (spec.boxOutliers) {
      ctx.fillStyle = s.color;
      for (const v of s.outliers) chartMarker(ctx, x, y(v), "circle", spec.pointSize);
    }
    cells.push({
      x: x - width / 2, y: area.t, w: width, h: area.b - area.t,
      lines: [{ text: String(s.name), color: s.color }].concat(
        [["max", s.max], ["q3", s.q3], ["median", s.median], ["q1", s.q1], ["min", s.min]]
          .map(([name, v]) => ({ text: name + ": " + chartValueText(spec, v) })),
      ),
    });
  });
  ctx.restore();
  chartDrawRefs(env, frame, false);
  return { scales: { y: sy }, hover: chartHoverCells(spec, area, cells) };
};
CHART_RENDERERS.box.legendItems = () => [];

function chartMix(a, b, t) {
  const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2]
    .map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, "0"))
    .join("");
}

CHART_RENDERERS.heatmap = function (env) {
  const { ctx, spec } = env;
  const matrix = chartHeatmapMatrix(env.series.flatMap((s) => s.points));
  if (!matrix.cells.size) return {};
  const label = (v) => (typeof v === "number" ? chartNumberText(v, "auto", 2) : String(v));
  // Low y sits at the bottom, matching the other X/Y charts.
  const frame = chartFrame(env, {
    x: [0, 1],
    y: [0, 1],
    xCats: matrix.xs.map(label),
    yCats: matrix.ys.map(label).reverse(),
  });
  const { area } = frame;
  const cw = (area.r - area.l) / matrix.xs.length;
  const ch = (area.b - area.t) / matrix.ys.length;
  const span = matrix.max - matrix.min || 1;
  const low = spec.heatLow || "#0e3d7e", high = spec.heatHigh || "#cce3fd";
  const cells = [];
  for (const [key, value] of matrix.cells) {
    const [i, j] = key.split(",").map(Number);
    const x = area.l + i * cw;
    const y = area.t + (matrix.ys.length - 1 - j) * ch;
    const share = (value - matrix.min) / span;
    ctx.fillStyle = chartMix(low, high, share);
    ctx.fillRect(x + 1, y + 1, Math.max(1, cw - 2), Math.max(1, ch - 2));
    if (spec.heatLabels && cw > 22 && ch > 12) {
      ctx.fillStyle = share > 0.5 ? "#000000" : "#ffffff";
      ctx.font = chartFont(spec, spec.fontSize);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(chartNumberText(value, "auto", 2), x + cw / 2, y + ch / 2);
    }
    cells.push({
      x, y, w: cw, h: ch,
      lines: [{ text: label(matrix.xs[i]) + ", " + label(matrix.ys[j]) }, { text: "value: " + chartValueText(spec, value) }],
    });
  }
  return { hover: chartHoverCells(spec, area, cells) };
};
CHART_RENDERERS.heatmap.legendItems = () => [];

CHART_RENDERERS.candlestick = function (env) {
  const { ctx, spec, chart } = env;
  const cats = chartCategories(spec, env.series);
  const list = env.series.map((s) => ({
    s,
    candles: chartCandles(s.points.map((p) => Object.assign({}, p, { x: cats ? cats.of(p) : p.x }))),
  }));
  const all = list.flatMap((e) => e.candles);
  const xs = Array.from(new Set(all.map((p) => p.x))).sort((a, b) => a - b);
  let gap = Infinity;
  for (let i = 1; i < xs.length; i++) gap = Math.min(gap, xs[i] - xs[i - 1]);
  if (!Number.isFinite(gap)) gap = 1;
  let xDomain = chartDomain(xs, spec, "x", chart.view, false);
  if (chart.view.xMin === null && spec.xScale !== "log") xDomain = [xDomain[0] - gap / 2, xDomain[1] + gap / 2];
  const frame = chartFrame(env, {
    x: xDomain,
    y: chartDomain(chartHeadroom(all.flatMap((p) => [p.h, p.l]), spec), spec, "y", chart.view, false),
    xCats: cats && cats.labels,
  });
  const { area, sx, sy } = frame;
  const width = spec.barWidth > 0
    ? spec.barWidth
    : Math.max(2, Math.min(24, Math.abs(sx.to(sx.min + gap) - sx.to(sx.min)) * 0.7));
  const cells = [];
  ctx.save();
  chartClip(ctx, area);
  chartDrawRefs(env, frame, true);
  for (const { s, candles } of list) {
    for (const p of candles) {
      const x = sx.to(p.x);
      if (!Number.isFinite(x) || !Number.isFinite(sy.to(p.l))) continue;
      const color = p.c >= p.o ? spec.candleUp || "#0aac23" : spec.candleDown || "#eb6263";
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, sy.to(p.h));
      ctx.lineTo(x, sy.to(Math.max(p.o, p.c)));
      ctx.moveTo(x, sy.to(Math.min(p.o, p.c)));
      ctx.lineTo(x, sy.to(p.l));
      ctx.stroke();
      const top = Math.min(sy.to(p.o), sy.to(p.c));
      const height = Math.max(1, Math.abs(sy.to(p.o) - sy.to(p.c)));
      // Hollow up / solid down, so direction does not rely on colour alone.
      if (p.c >= p.o) ctx.strokeRect(x - width / 2, top, width, height);
      else ctx.fillRect(x - width / 2, top, width, height);
      cells.push({
        x: x - width / 2, y: area.t, w: width, h: area.b - area.t,
        lines: [{ text: s.label + " @ " + (cats ? cats.labels[p.x] : chartValueText(spec, p.x)) }].concat(
          [["open", p.o], ["high", p.h], ["low", p.l], ["close", p.c]]
            .map(([name, v]) => ({ text: name + ": " + chartValueText(spec, v) })),
        ),
      });
    }
  }
  ctx.restore();
  chartDrawRefs(env, frame, false);
  return { scales: { x: cats ? null : sx, y: sy }, hover: chartHoverCells(spec, area, cells) };
};

// ---- circular types ----

// One series with many points → a slice per point; several → a slice each.
function chartSlices(env) {
  const { spec, colors, series, chart } = env;
  const visible = series.filter((s) => !s.hidden && s.points.length);
  let slices;
  if (visible.length === 1) {
    const byName = new Map();
    for (const p of visible[0].points)
      byName.set(p.cat !== undefined ? p.cat : chartNumberText(p.x, "auto", 2), p.y);
    slices = Array.from(byName, ([label, value], i) => ({ label, value, color: chartPaletteColor(spec, colors, i) }));
  } else {
    slices = visible.map((s) => ({ label: s.label, value: s.points[s.points.length - 1].y, color: s.color }));
  }
  return slices.map((slice) => Object.assign(slice, { hidden: chart.hiddenSlices.has(slice.label) }));
}

function chartCircle(box, padding) {
  return {
    x: (box.l + box.r) / 2,
    y: (box.t + box.b) / 2,
    r: Math.max(8, Math.min(box.r - box.l, box.b - box.t) / 2 - padding - 8),
  };
}

CHART_RENDERERS.pie = function (env) {
  const { ctx, spec, colors, box } = env;
  const slices = chartSlices(env).filter((s) => !s.hidden && s.value > 0);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  if (!total) return {};
  const c = chartCircle(box, spec.padding);
  const hole = spec.type === "donut" ? c.r * spec.donutHole : 0;
  const start = (spec.startAngle * Math.PI) / 180;
  let angle = start;
  for (const slice of slices) {
    slice.from = angle;
    angle += (slice.value / total) * Math.PI * 2;
    slice.to = angle;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, slice.from, slice.to);
    if (hole) ctx.arc(c.x, c.y, hole, slice.to, slice.from, true);
    else ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.fillStyle = slice.color;
    ctx.fill();
    ctx.strokeStyle = colors.bg;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (spec.sliceLabels !== "none") {
    ctx.font = chartFont(spec, spec.fontSize, true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const slice of slices) {
      if (slice.value / total < 0.05) continue;
      const middle = (slice.from + slice.to) / 2;
      const radius = hole ? (c.r + hole) / 2 : c.r * 0.65;
      const text = spec.sliceLabels === "percent" ? Math.round((slice.value / total) * 100) + "%"
        : spec.sliceLabels === "value" ? chartTickText(spec, "y", slice.value) : String(slice.label);
      const x = c.x + Math.cos(middle) * radius, y = c.y + Math.sin(middle) * radius;
      // A dark plate keeps the label readable on any slice colour.
      const width = ctx.measureText(text).width + 6;
      ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
      ctx.fillRect(x - width / 2, y - spec.fontSize / 2 - 2, width, spec.fontSize + 4);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x, y);
    }
  }
  return {
    hover: (px, py) => {
      const d = Math.hypot(px - c.x, py - c.y);
      if (spec.tooltip === "off" || d > c.r || d < hole) return null;
      const turn = Math.PI * 2;
      const a = (((Math.atan2(py - c.y, px - c.x) - start) % turn) + turn) % turn;
      const hit = slices.find((s) => a >= s.from - start && a < s.to - start);
      if (!hit) return null;
      const share = ((hit.value / total) * 100).toFixed(1) + "%";
      return {
        crossX: null,
        area: box,
        dots: [],
        lines: [{ text: hit.label + ": " + chartValueText(spec, hit.value) + " (" + share + ")", color: hit.color }],
      };
    },
  };
};
CHART_RENDERERS.pie.legendItems = (env) =>
  chartSlices(env).map((s) => ({ kind: "slice", id: s.label, label: String(s.label), color: s.color, hidden: s.hidden }));
CHART_RENDERERS.donut = CHART_RENDERERS.pie;

function chartRings(env, c, count, max, spokes) {
  const { ctx, spec, colors } = env;
  ctx.save();
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = spec.gridWidth;
  ctx.setLineDash(chartDashPattern(spec.gridDash));
  for (let i = 1; i <= count; i++) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, (c.r * i) / count, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  for (const angle of spokes) {
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x + Math.cos(angle) * c.r, c.y + Math.sin(angle) * c.r);
  }
  ctx.stroke();
  ctx.restore();
  if (!spec.showLabels) return;
  ctx.fillStyle = colors.text;
  ctx.font = chartFont(spec, spec.fontSize);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  // Ring values sit between the first two spokes so they never cover an axis name.
  const at = spokes[0] + Math.PI / spokes.length;
  for (let i = 1; i <= count; i++) {
    const r = (c.r * i) / count;
    ctx.fillText(chartTickText(spec, "y", (max * i) / count), c.x + Math.cos(at) * r + 3, c.y + Math.sin(at) * r);
  }
}

// Radar: one spoke per category. Polar: category rose, or x = angle in degrees.
function chartRadial(env, closed) {
  const { ctx, spec, colors, box } = env;
  const cats = closed || env.series.some((s) => s.points.some((p) => p.cat !== undefined))
    ? chartCategories(Object.assign({}, spec, { xScale: "category" }), env.series)
    : null;
  const c = chartCircle(box, spec.padding + (cats ? spec.fontSize + 6 : 0));
  let max = 1e-9;
  if (typeof spec.yMax === "number" && spec.yMax > 0) max = spec.yMax;
  else for (const s of env.series) for (const p of s.points) if (p.y > max) max = p.y;
  const start = (spec.startAngle * Math.PI) / 180;
  const angleOf = (p) => cats
    ? start + (cats.of(p) / cats.labels.length) * Math.PI * 2
    : start + (p.x * Math.PI) / 180;
  const count = cats ? cats.labels.length : 12;
  const spokes = Array.from({ length: count }, (_, i) => start + (i / count) * Math.PI * 2);
  chartRings(env, c, Math.max(2, spec.yTicks - 1), max, spokes);

  if (cats && spec.showLabels) {
    ctx.fillStyle = colors.text;
    ctx.font = chartFont(spec, spec.fontSize);
    ctx.textBaseline = "middle";
    spokes.forEach((angle, i) => {
      const x = c.x + Math.cos(angle) * (c.r + 8), y = c.y + Math.sin(angle) * (c.r + 8);
      ctx.textAlign = Math.cos(angle) > 0.3 ? "left" : Math.cos(angle) < -0.3 ? "right" : "center";
      ctx.fillText(String(cats.labels[i]), x, y);
    });
  }

  const hits = [];
  for (const s of env.series) {
    const points = cats
      ? Array.from(new Map(s.points.map((p) => [cats.of(p), p])).values()).sort((a, b) => cats.of(a) - cats.of(b))
      : s.points;
    const xy = points.map((p) => {
      const angle = angleOf(p);
      const radius = (Math.max(0, Math.min(max, p.y)) / max) * c.r;
      const out = [c.x + Math.cos(angle) * radius, c.y + Math.sin(angle) * radius];
      hits.push({ s, p, px: out[0], py: out[1] });
      return out;
    });
    ctx.save();
    ctx.globalAlpha = s.opacity;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.lineWidth;
    ctx.setLineDash(chartDashPattern(s.dash));
    ctx.beginPath();
    chartPath(ctx, xy, "line", spec.tension);
    if (closed && xy.length > 2) {
      ctx.closePath();
      ctx.fillStyle = hexToRgba(s.color, spec.radarFill);
      ctx.fill();
      ctx.fillStyle = s.color;
    }
    ctx.stroke();
    if (s.marker !== "none" && xy.length <= 360)
      for (const [x, y] of xy) chartMarker(ctx, x, y, s.marker, s.pointSize);
    ctx.restore();
  }

  return {
    hover: (px, py) => {
      if (spec.tooltip === "off") return null;
      let best = null, dist = 24;
      for (const hit of hits) {
        const d = Math.hypot(hit.px - px, hit.py - py);
        if (d < dist) {
          dist = d;
          best = hit;
        }
      }
      if (!best) return null;
      return {
        crossX: null,
        area: box,
        dots: [{ x: best.px, y: best.py, color: best.s.color }],
        lines: [
          { text: cats ? String(cats.labels[cats.of(best.p)]) : "angle: " + chartValueText(spec, best.p.x) },
          { text: best.s.label + ": " + chartValueText(spec, best.p.y), color: best.s.color },
        ],
      };
    },
  };
}

CHART_RENDERERS.radar = (env) => chartRadial(env, true);
CHART_RENDERERS.polar = (env) => chartRadial(env, false);
