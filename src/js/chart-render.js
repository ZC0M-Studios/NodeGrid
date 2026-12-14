// @anchor(arch) #30 38861f29-1042-4168-9b20-93855702b5c1 | Chart renderer | Theme-aware drawing core and X/Y chart types.
// ============================================================
// CHART RENDER — renderChart(ctx, w, h, chart, spec) draws one
// chart and returns a layout used for hover, zoom and legend
// clicks. Type renderers register in CHART_RENDERERS and return
// { scales?, hover?(px, py) }.
// ============================================================

const CHART_RENDERERS = {};

// ---- style helpers ----

function chartColors(spec) {
  return {
    bg: spec.background || themeColor("plot-bg", "#10131a"),
    grid: spec.gridColor || themeColor("plot-grid", "#1f4a38"),
    text: spec.textColor || themeColor("plot-text", "#b8c5d0"),
    title: spec.titleColor || themeColor("plot-title", "#e0e6eb"),
    legendBg: spec.legendBackground || themeColor("plot-legend-bg", "rgba(0, 0, 0, 0.45)"),
    legendText: spec.legendColor || spec.textColor || themeColor("plot-title", "#e0e6eb"),
    ref: spec.refColor || themeColor("plot-ref", "#ffbe50"),
    tooltipBg: themeColor("plot-tooltip-bg", "rgba(0, 0, 0, 0.85)"),
    tooltipFg: themeColor("plot-tooltip-fg", "#ffffff"),
    series: spec.seriesColor || themeColor("plot-series", "#00dc82"),
  };
}

function chartPaletteColor(spec, colors, index) {
  let list = CHART_PALETTES[spec.palette];
  if (spec.palette === "custom")
    list = String(spec.paletteColors).split(/[\s,;]+/).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (list && list.length) return list[index % list.length];
  return index === 0 ? colors.series : defaultPlotColor(index);
}

function chartFont(spec, size, bold) {
  return (bold ? "bold " : "") + size + "px " + spec.fontFamily;
}

function chartDashPattern(name) {
  return name === "dash" ? [6, 4] : name === "dot" ? [2, 3] : [];
}

function chartNumberText(value, format, decimals) {
  if (!Number.isFinite(value)) return "";
  if (format === "fixed") return value.toFixed(decimals);
  if (format === "scientific") return value.toExponential(decimals);
  if (format === "integer") return String(Math.round(value));
  if (format === "percent") return (value * 100).toFixed(decimals) + "%";
  if (format === "compact") {
    for (const [limit, suffix] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"]])
      if (Math.abs(value) >= limit) return Number((value / limit).toFixed(decimals)) + suffix;
    return String(Number(value.toPrecision(3)));
  }
  if (value !== 0 && (Math.abs(value) >= 1e5 || Math.abs(value) < 1e-3))
    return value.toExponential(2);
  return String(Number(value.toPrecision(3)));
}

function chartTickText(spec, axis, value) {
  return spec[axis + "Prefix"] +
    chartNumberText(value, spec[axis + "Format"], spec[axis + "Decimals"]) +
    spec[axis + "Suffix"];
}

function chartValueText(spec, value) {
  return Number.isFinite(value) ? String(Number(value.toFixed(spec.tooltipDecimals))) : "";
}

// ---- scales and domains ----

function chartScale(min, max, p0, p1, log, invert) {
  const t = (v) => (log ? Math.log10(v) : v);
  const lo = t(min), hi = t(max);
  const a = invert ? p1 : p0, b = invert ? p0 : p1;
  return {
    min, max, p0: a, p1: b, log,
    to: (v) => (log && v <= 0 ? NaN : a + ((t(v) - lo) / (hi - lo)) * (b - a)),
    from: (p) => {
      const value = lo + ((p - a) / (b - a)) * (hi - lo);
      return log ? Math.pow(10, value) : value;
    },
  };
}

// Data extent → spec limits → zoom/pan view, never empty or inverted.
function chartDomain(values, spec, axis, view, zero) {
  const log = spec[axis + "Scale"] === "log";
  let min = Infinity, max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v) || (log && v <= 0)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === Infinity) {
    min = log ? 1 : 0;
    max = log ? 10 : 1;
  }
  if (zero && !log) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  const usable = (v) => typeof v === "number" && Number.isFinite(v) && (!log || v > 0);
  if (usable(spec[axis + "Min"])) min = spec[axis + "Min"];
  if (usable(spec[axis + "Max"])) max = spec[axis + "Max"];
  if (view && usable(view[axis + "Min"])) min = view[axis + "Min"];
  if (view && usable(view[axis + "Max"])) max = view[axis + "Max"];
  if (!(max > min)) {
    if (log) {
      max = min * 10;
      min /= 10;
    } else {
      max = min + 1;
      min -= 1;
    }
  }
  return [min, max];
}

function chartTicks(scale, count) {
  const out = [];
  const lo = scale.log ? Math.log10(scale.min) : scale.min;
  const hi = scale.log ? Math.log10(scale.max) : scale.max;
  const n = Math.max(2, count) - 1;
  for (let i = 0; i <= n; i++) {
    const v = lo + ((hi - lo) * i) / n;
    out.push(scale.log ? Math.pow(10, v) : v);
  }
  return out;
}

// ---- reference lines and bands ----

// "x=2; y=10:Limit:#ff0000:dot; y=1..5:Band"
function chartParseRefs(text) {
  const number = "(-?(?:\\d+\\.?\\d*|\\.\\d+))";
  const pattern = new RegExp("^(x|y)\\s*=\\s*" + number + "(?:\\s*\\.\\.\\s*" + number + ")?(?:\\s*:(.*))?$", "i");
  const out = [];
  for (const raw of String(text || "").split(/[;,]/)) {
    const match = raw.trim().match(pattern);
    if (!match) continue;
    const ref = {
      axis: match[1].toLowerCase(),
      from: Number(match[2]),
      to: match[3] === undefined ? null : Number(match[3]),
      label: "",
      color: "",
      dash: "",
    };
    const label = [];
    for (const part of (match[4] || "").split(":").map((s) => s.trim())) {
      if (/^#[0-9a-f]{6}$/i.test(part)) ref.color = part;
      else if (part === "solid" || part === "dash" || part === "dot") ref.dash = part;
      else if (part) label.push(part);
    }
    ref.label = label.join(":");
    out.push(ref);
  }
  return out;
}

// bands=true draws the shaded ranges (under the data), false draws the lines.
function chartDrawRefs(env, frame, bands) {
  const { ctx, spec, colors } = env;
  const { area } = frame;
  for (const ref of chartParseRefs(spec.refLines)) {
    if ((ref.to !== null) !== bands) continue;
    const scale = ref.axis === "x" ? frame.sx : frame.sy;
    if (!scale) continue;
    const a = scale.to(ref.from);
    const b = bands ? scale.to(ref.to) : a;
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const color = ref.color || colors.ref;
    const vertical = ref.axis === "x";
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.l, area.t, area.r - area.l, area.b - area.t);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    if (bands) {
      ctx.globalAlpha = 0.18;
      if (vertical) ctx.fillRect(Math.min(a, b), area.t, Math.abs(b - a), area.b - area.t);
      else ctx.fillRect(area.l, Math.min(a, b), area.r - area.l, Math.abs(b - a));
      ctx.globalAlpha = 1;
    } else {
      ctx.setLineDash(chartDashPattern(ref.dash || spec.refDash));
      ctx.beginPath();
      if (vertical) {
        ctx.moveTo(a, area.t);
        ctx.lineTo(a, area.b);
      } else {
        ctx.moveTo(area.l, a);
        ctx.lineTo(area.r, a);
      }
      ctx.stroke();
    }
    if (ref.label) {
      ctx.font = chartFont(spec, spec.fontSize);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      if (vertical) ctx.fillText(ref.label, Math.min(a, b) + 3, area.t + 12);
      else ctx.fillText(ref.label, area.l + 4, Math.min(a, b) - 3);
    }
    ctx.restore();
  }
}

// ---- X/Y frame: margins, grid, axes and labels ----

/**
 * options: x/y/y2 = [min, max]; xCats/yCats = category labels (axis spans
 * -0.5 … n-0.5); xTitle/yTitle override the spec labels; xTickValues places
 * the numeric x ticks at exact positions.
 */
function chartFrame(env, options) {
  const { ctx, spec, colors, box } = env;
  const size = spec.fontSize;
  const show = spec.showLabels;
  const xCats = options.xCats || null;
  const yCats = options.yCats || null;
  const xDomain = xCats ? [-0.5, xCats.length - 0.5] : options.x;
  const yDomain = yCats ? [-0.5, yCats.length - 0.5] : options.y;
  const xTitle = options.xTitle !== undefined ? options.xTitle : spec.xLabel;
  const yTitle = options.yTitle !== undefined ? options.yTitle : spec.yLabel;

  ctx.font = chartFont(spec, size);
  const widest = (labels) => labels.reduce((m, s) => Math.max(m, ctx.measureText(String(s)).width), 0);
  const tickLabels = (axis, domain) =>
    chartTicks(chartScale(domain[0], domain[1], 0, 1, spec[axis + "Scale"] === "log"), spec[axis + "Ticks"])
      .map((v) => chartTickText(spec, axis, v));

  let left = spec.padding, right = spec.padding + 8, bottom = spec.padding;
  if (show) {
    left += widest(yCats || tickLabels("y", yDomain)) + 8;
    if (yTitle) left += size + 6;
    const rotate = Math.abs((spec.xLabelRotate * Math.PI) / 180);
    bottom += size + 8 + (rotate ? Math.sin(rotate) * widest(xCats || tickLabels("x", xDomain)) : 0);
    if (xTitle) bottom += size + 6;
    if (options.y2) {
      right += widest(tickLabels("y2", options.y2));
      if (spec.y2Label) right += size + 6;
    }
  }
  const area = {
    l: box.l + left,
    t: box.t + 6,
    r: Math.max(box.l + left + 10, box.r - right),
    b: Math.max(box.t + 16, box.b - bottom),
  };

  const sx = chartScale(xDomain[0], xDomain[1], area.l, area.r, !xCats && spec.xScale === "log", spec.xInvert);
  // Category y axes read top to bottom.
  const sy = yCats
    ? chartScale(yDomain[0], yDomain[1], area.t, area.b, false, spec.yInvert)
    : chartScale(yDomain[0], yDomain[1], area.b, area.t, spec.yScale === "log", spec.yInvert);
  const sy2 = options.y2
    ? chartScale(options.y2[0], options.y2[1], area.b, area.t, spec.y2Scale === "log", spec.y2Invert)
    : null;
  const frame = { area, sx, sy, sy2 };

  if (spec.plotBackground) {
    ctx.fillStyle = spec.plotBackground;
    ctx.fillRect(area.l, area.t, area.r - area.l, area.b - area.t);
  }

  const xTicks = xCats ? xCats.map((_, i) => i) : options.xTickValues || chartTicks(sx, spec.xTicks);
  const yTicks = yCats ? yCats.map((_, i) => i) : chartTicks(sy, spec.yTicks);

  if (spec.gridShow && spec.gridMode === "ticks") {
    ctx.save();
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = spec.gridWidth;
    ctx.setLineDash(chartDashPattern(spec.gridDash));
    ctx.beginPath();
    if (spec.xGrid && !xCats)
      for (const v of xTicks) {
        const x = sx.to(v);
        ctx.moveTo(x, area.t);
        ctx.lineTo(x, area.b);
      }
    if (spec.yGrid && !yCats)
      for (const v of yTicks) {
        const y = sy.to(v);
        ctx.moveTo(area.l, y);
        ctx.lineTo(area.r, y);
      }
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const vline = (x) => {
    ctx.moveTo(x, area.t);
    ctx.lineTo(x, area.b);
  };
  const hline = (y) => {
    ctx.moveTo(area.l, y);
    ctx.lineTo(area.r, y);
  };
  if (spec.showAxes) {
    if (!xCats && !sx.log && sx.min <= 0 && sx.max >= 0) vline(sx.to(0));
    if (!yCats && !sy.log && sy.min <= 0 && sy.max >= 0) hline(sy.to(0));
    if (sy2) vline(area.r);
  }
  if (spec.xLine) hline(area.b);
  if (spec.yLine) vline(area.l);
  if (spec.y2Line && sy2) vline(area.r);
  ctx.stroke();
  ctx.restore();

  if (!show) return frame;

  ctx.font = chartFont(spec, size);
  // Skip category labels that would overlap.
  const step = xCats && !spec.xLabelRotate
    ? Math.max(1, Math.ceil((widest(xCats) + 6) / Math.max(1, (area.r - area.l) / xCats.length)))
    : 1;
  ctx.fillStyle = spec.xColor || colors.text;
  xTicks.forEach((v, i) => {
    if (i % step) return;
    const text = xCats ? String(xCats[v]) : chartTickText(spec, "x", v);
    ctx.save();
    ctx.translate(sx.to(v), area.b + 4);
    ctx.rotate((spec.xLabelRotate * Math.PI) / 180);
    ctx.textAlign = !spec.xLabelRotate ? "center" : spec.xLabelRotate > 0 ? "left" : "right";
    ctx.textBaseline = "top";
    ctx.fillText(text, 0, 0);
    ctx.restore();
  });
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillStyle = spec.yColor || colors.text;
  for (const v of yTicks)
    ctx.fillText(yCats ? String(yCats[v]) : chartTickText(spec, "y", v), area.l - 5, sy.to(v));
  if (sy2) {
    ctx.textAlign = "left";
    ctx.fillStyle = spec.y2Color || colors.text;
    for (const v of chartTicks(sy2, spec.y2Ticks))
      ctx.fillText(chartTickText(spec, "y2", v), area.r + 5, sy2.to(v));
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = colors.text;
  if (xTitle) ctx.fillText(xTitle, (area.l + area.r) / 2, box.b - spec.padding - 2);
  const sideways = (text, x, angle) => {
    ctx.save();
    ctx.translate(x, (area.t + area.b) / 2);
    ctx.rotate(angle);
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  if (yTitle) sideways(yTitle, box.l + spec.padding + size / 2, -Math.PI / 2);
  if (sy2 && spec.y2Label) sideways(spec.y2Label, box.r - spec.padding - size / 2, Math.PI / 2);
  return frame;
}

function chartMarker(ctx, x, y, marker, size) {
  ctx.beginPath();
  if (marker === "square") ctx.rect(x - size, y - size, size * 2, size * 2);
  else if (marker === "triangle") {
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size, y + size);
    ctx.lineTo(x - size, y + size);
    ctx.closePath();
  } else if (marker === "diamond") {
    ctx.moveTo(x, y - size * 1.3);
    ctx.lineTo(x + size * 1.3, y);
    ctx.lineTo(x, y + size * 1.3);
    ctx.lineTo(x - size * 1.3, y);
    ctx.closePath();
  } else ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
}

// Draws one path through [x, y] pairs as straight, stepped or smooth segments.
function chartPath(ctx, xy, style, tension) {
  if (!xy.length) return;
  ctx.moveTo(xy[0][0], xy[0][1]);
  for (let i = 1; i < xy.length; i++) {
    if (style === "step") {
      ctx.lineTo(xy[i][0], xy[i - 1][1]);
      ctx.lineTo(xy[i][0], xy[i][1]);
    } else if (style === "spline") {
      const p0 = xy[i - 2] || xy[i - 1], p1 = xy[i - 1], p2 = xy[i], p3 = xy[i + 1] || xy[i];
      const k = tension / 3;
      ctx.bezierCurveTo(
        p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k,
        p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k,
        p2[0], p2[1],
      );
    } else ctx.lineTo(xy[i][0], xy[i][1]);
  }
}

// Category labels for series that carry string x values.
function chartCategories(spec, series) {
  const useCats = spec.xScale === "category" || series.some((s) => s.points.some((p) => p.cat !== undefined));
  if (!useCats) return null;
  const index = new Map();
  const key = (p) => (p.cat !== undefined ? p.cat : String(p.x));
  for (const s of series)
    for (const p of s.points) if (!index.has(key(p))) index.set(key(p), index.size);
  return { labels: Array.from(index.keys()), of: (p) => index.get(key(p)) };
}

// Hover over X/Y data: hits = [{ s, x, px, py, text }].
function chartHoverXY(env, frame, hits, header) {
  const { spec } = env;
  const { area } = frame;
  return (px, py) => {
    if (spec.tooltip === "off") return null;
    if (px < area.l || px > area.r || py < area.t || py > area.b) return null;
    let found = [];
    if (spec.tooltip === "nearest") {
      let best = null, dist = Infinity;
      for (const hit of hits) {
        const d = Math.hypot(hit.px - px, hit.py - py);
        if (d < dist) {
          dist = d;
          best = hit;
        }
      }
      if (best) found = [best];
    } else {
      const best = new Map();
      for (const hit of hits) {
        const current = best.get(hit.s);
        if (!current || Math.abs(hit.px - px) < Math.abs(current.px - px)) best.set(hit.s, hit);
      }
      found = Array.from(best.values());
    }
    if (!found.length) return null;
    return {
      crossX: spec.crosshair ? px : null,
      area,
      dots: found.map((hit) => ({ x: hit.px, y: hit.py, color: hit.s.color })),
      lines: [{ text: header(found[0]) }].concat(
        found.map((hit) => ({ text: hit.s.label + ": " + hit.text, color: hit.s.color })),
      ),
    };
  };
}

// ---- line / step / spline / area / scatter / bubble / bar ----

CHART_RENDERERS.xy = function (env) {
  const { ctx, spec, chart, colors } = env;
  const cats = chartCategories(spec, env.series);

  const totals = new Map();
  const list = env.series.map((s) => {
    let pts = s.points.map((p) => ({ x: cats ? cats.of(p) : p.x, y: p.y, r: p.r }));
    if (spec.sortX) pts.sort((a, b) => a.x - b.x);
    pts = chartMovingAverage(pts, s.smoothing);
    const linear = spec[s.axis === "right" ? "y2Scale" : "yScale"] !== "log";
    const stacks = !!s.stack && (s.style === "bar" || s.style === "area") && linear;
    for (const p of pts) {
      const at = stacks ? chartStack(totals, s.style + ":" + s.axis + ":" + p.x, p.y) : { base: 0, top: p.y };
      p.base = at.base;
      p.top = at.top;
    }
    return { s, pts, stacks };
  });

  const bars = list.filter((e) => e.s.style === "bar");
  const xs = [];
  const left = [], right = [];
  let leftZero = false, rightZero = false;
  for (const e of list) {
    const onRight = e.s.axis === "right";
    const target = onRight ? right : left;
    if (e.s.style === "bar" || e.s.style === "area") {
      if (onRight) rightZero = true;
      else leftZero = true;
    }
    for (const p of e.pts) {
      if (spec.xScale !== "log" || p.x > 0) xs.push(p.x);
      target.push(p.top);
      if (e.stacks) target.push(p.base);
    }
  }

  const uniqueX = Array.from(new Set(xs)).sort((a, b) => a - b);
  let gap = Infinity;
  for (let i = 1; i < uniqueX.length; i++) gap = Math.min(gap, uniqueX[i] - uniqueX[i - 1]);
  if (!Number.isFinite(gap)) gap = 1;

  const view = chart.view;
  let xDomain = chartDomain(xs, spec, "x", view, false);
  // Keep the outer bars inside the plot.
  if (bars.length && !cats && spec.xScale !== "log" && view.xMin === null && spec.xMin === "" && spec.xMax === "")
    xDomain = [xDomain[0] - gap / 2, xDomain[1] + gap / 2];
  const hasRight = list.some((e) => e.s.axis === "right");
  // Bars are labelled where they stand, thinned to about the requested tick count.
  const every = Math.ceil(uniqueX.length / Math.max(2, spec.xTicks * 2));
  const barTicks = bars.length && !cats && spec.xScale !== "log" && view.xMin === null && view.xMax === null
    ? uniqueX.filter((x, i) => i % every === 0 && x >= xDomain[0] && x <= xDomain[1])
    : null;
  const frame = chartFrame(env, {
    x: xDomain,
    xTickValues: barTicks,
    y: chartDomain(left, spec, "y", view, leftZero),
    y2: hasRight ? chartDomain(right, spec, "y2", view, rightZero) : null,
    xCats: cats && cats.labels,
  });
  const { area, sx } = frame;
  chartDrawRefs(env, frame, true);

  const slot = Math.abs(sx.to(sx.min + gap) - sx.to(sx.min)) || (area.r - area.l) / Math.max(1, uniqueX.length);
  const barGroups = bars.filter((e) => !e.stacks).length + (bars.some((e) => e.stacks) ? 1 : 0);
  const barWidth = spec.barWidth > 0
    ? spec.barWidth
    : Math.max(2, Math.min(48, (slot * 0.8) / Math.max(1, barGroups)));
  let rMax = 0;
  for (const e of list) for (const p of e.pts) if (p.r > rMax) rMax = p.r;

  const hits = [];
  let group = 0;
  let stackedGroup = null;
  ctx.save();
  ctx.beginPath();
  ctx.rect(area.l, area.t, area.r - area.l, area.b - area.t);
  ctx.clip();

  for (const { s, pts, stacks } of list) {
    const sy = s.axis === "right" ? frame.sy2 : frame.sy;
    const floor = sy.log ? area.b : sy.to(0);
    let offset = 0;
    if (s.style === "bar") {
      let index;
      if (stacks) index = stackedGroup === null ? (stackedGroup = group++) : stackedGroup;
      else index = group++;
      offset = (index - (barGroups - 1) / 2) * barWidth;
    }
    const screen = [];
    for (const p of pts) {
      const px = sx.to(p.x) + offset;
      const py = sy.to(p.top);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      const base = stacks ? sy.to(p.base) : floor;
      screen.push({ p, x: px, y: py, base: Number.isFinite(base) ? base : area.b });
      hits.push({ s, x: p.x, px, py, text: chartValueText(spec, p.y) });
    }

    ctx.save();
    ctx.globalAlpha = s.opacity;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.lineWidth;
    ctx.setLineDash(chartDashPattern(s.dash));
    const line = screen.map((q) => [q.x, q.y]);

    if (s.style === "bar") {
      ctx.fillStyle = hexToRgba(s.color, spec.barOpacity);
      for (const q of screen) {
        const top = Math.min(q.y, q.base), height = Math.abs(q.base - q.y);
        ctx.fillRect(q.x - barWidth / 2, top, barWidth, height);
        ctx.strokeRect(q.x - barWidth / 2, top, barWidth, height);
      }
    } else if (s.style === "area") {
      if (screen.length) {
        ctx.fillStyle = hexToRgba(s.color, spec.areaOpacity);
        ctx.beginPath();
        chartPath(ctx, line, "line", spec.tension);
        for (let i = screen.length - 1; i >= 0; i--) ctx.lineTo(screen[i].x, screen[i].base);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        chartPath(ctx, line, "line", spec.tension);
        ctx.stroke();
      }
    } else if (s.style === "scatter" || s.style === "bubble") {
      for (const q of screen) {
        let radius = s.pointSize;
        if (s.style === "bubble") {
          const share = q.p.r > 0 && rMax > 0 ? Math.sqrt(q.p.r / rMax) : 0.3;
          radius = s.pointSize + share * s.pointSize * 6;
          ctx.globalAlpha = s.opacity * 0.6;
        }
        chartMarker(ctx, q.x, q.y, s.marker === "none" ? "circle" : s.marker, radius);
      }
    } else {
      const plotWidth = Math.max(8, Math.floor(area.r - area.l));
      ctx.beginPath();
      chartPath(ctx, chartDecimate(screen, plotWidth * 4).map((q) => [q.x, q.y]), s.style, spec.tension);
      ctx.stroke();
      // Markers only while they can still be told apart.
      if (s.marker !== "none" && screen.length <= plotWidth)
        for (const q of screen) chartMarker(ctx, q.x, q.y, s.marker, s.pointSize);
    }

    if (s.valueLabels && screen.length <= 60) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.text;
      ctx.font = chartFont(spec, spec.fontSize);
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      for (const q of screen) ctx.fillText(chartTickText(spec, "y", q.p.y), q.x, q.y - 4);
    }
    ctx.restore();
  }
  ctx.restore();
  chartDrawRefs(env, frame, false);

  return {
    scales: { x: cats ? null : sx, y: frame.sy, y2: frame.sy2 },
    hover: chartHoverXY(env, frame, hits, (hit) =>
      cats ? String(cats.labels[hit.x]) : "x: " + chartValueText(spec, hit.x)),
  };
};

// ---- horizontal bar: categories down the side, values across ----

CHART_RENDERERS.hbar = function (env) {
  const { ctx, spec, chart, colors } = env;
  const cats = chartCategories(Object.assign({}, spec, { xScale: "category" }), env.series);
  const totals = new Map();
  const values = [];
  const list = env.series.map((s) => ({
    s,
    rows: s.points.map((p) => {
      const i = cats.of(p);
      const at = s.stack ? chartStack(totals, String(i), p.y) : { base: 0, top: p.y };
      values.push(at.base, at.top);
      return { i, y: p.y, base: at.base, top: at.top };
    }),
  }));
  // The value axis takes the Y axis settings, drawn horizontally.
  const flipped = Object.assign({}, spec, {
    xScale: "linear", xInvert: spec.yInvert, xTicks: spec.yTicks, xFormat: spec.yFormat,
    xDecimals: spec.yDecimals, xPrefix: spec.yPrefix, xSuffix: spec.ySuffix, xGrid: spec.yGrid,
    yInvert: spec.xInvert,
  });
  const domain = chartDomain(values, Object.assign({}, spec, { yScale: "linear" }), "y",
    { yMin: chart.view.xMin, yMax: chart.view.xMax }, true);
  const frame = chartFrame(Object.assign({}, env, { spec: flipped }), {
    x: domain,
    y: [0, 1],
    yCats: cats.labels,
    xTitle: spec.yLabel,
    yTitle: spec.xLabel,
  });
  const { area, sx, sy } = frame;
  const slot = (area.b - area.t) / cats.labels.length;
  const stacked = list.some((e) => e.s.stack);
  const groups = list.filter((e) => !e.s.stack).length + (stacked ? 1 : 0);
  const thickness = spec.barWidth > 0 ? spec.barWidth : Math.max(2, (slot * 0.8) / Math.max(1, groups));
  const hits = [];
  let group = 0;
  let stackedGroup = null;
  ctx.save();
  ctx.beginPath();
  ctx.rect(area.l, area.t, area.r - area.l, area.b - area.t);
  ctx.clip();
  for (const { s, rows } of list) {
    let index;
    if (s.stack) index = stackedGroup === null ? (stackedGroup = group++) : stackedGroup;
    else index = group++;
    const offset = (index - (groups - 1) / 2) * thickness;
    ctx.save();
    ctx.globalAlpha = s.opacity;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.lineWidth;
    for (const row of rows) {
      const y = sy.to(row.i) + offset;
      const a = sx.to(row.base), b = sx.to(row.top);
      ctx.fillStyle = hexToRgba(s.color, spec.barOpacity);
      ctx.fillRect(Math.min(a, b), y - thickness / 2, Math.abs(b - a), thickness);
      ctx.strokeRect(Math.min(a, b), y - thickness / 2, Math.abs(b - a), thickness);
      hits.push({ s, i: row.i, text: chartValueText(spec, row.y) });
      if (s.valueLabels) {
        ctx.fillStyle = colors.text;
        ctx.font = chartFont(spec, spec.fontSize);
        ctx.textAlign = row.y < 0 ? "right" : "left";
        ctx.textBaseline = "middle";
        ctx.fillText(chartTickText(spec, "y", row.y), b + (row.y < 0 ? -4 : 4), y);
      }
    }
    ctx.restore();
  }
  ctx.restore();

  return {
    scales: { x: sx },
    hover: (px, py) => {
      if (spec.tooltip === "off" || px < area.l || px > area.r || py < area.t || py > area.b) return null;
      const i = Math.max(0, Math.min(cats.labels.length - 1, Math.floor((py - area.t) / slot)));
      const row = spec.xInvert ? cats.labels.length - 1 - i : i;
      const found = hits.filter((hit) => hit.i === row);
      return {
        crossX: null,
        area,
        dots: [],
        lines: [{ text: String(cats.labels[row]) }].concat(
          found.map((hit) => ({ text: hit.s.label + ": " + hit.text, color: hit.s.color })),
        ),
      };
    },
  };
};

// ---- series, legend, titles ----

// Merge the chart defaults, node styling and drawer overrides for each series.
function chartSeriesList(chart, spec, colors) {
  const out = [];
  for (const series of chart.series.values()) {
    const node = series.node || {};
    const own = spec.series[String(series.id)] || {};
    const pick = (key, fallback) =>
      own[key] !== undefined ? own[key] : node[key] !== undefined ? node[key] : fallback;
    const style = spec.type !== "auto" ? spec.type : pick("style", "line");
    out.push({
      id: series.id,
      label: own.label || series.label || "Series " + (series.index + 1),
      color: pick("color", chartPaletteColor(spec, colors, series.index)),
      style: CHART_SERIES_TYPES.includes(style) ? style : "line",
      lineWidth: pick("lineWidth", spec.lineWidth),
      dash: pick("dash", spec.lineDash),
      marker: pick("marker", spec.marker),
      pointSize: pick("pointSize", spec.pointSize),
      opacity: Math.max(0.05, Math.min(1, pick("opacity", spec.opacity))),
      axis: pick("axis", "left"),
      stack: pick("stack", spec.stack),
      smoothing: pick("smoothing", spec.smoothing),
      valueLabels: pick("valueLabels", spec.valueLabels),
      hidden: !!own.hidden,
      points: spec.window > 0 ? series.points.slice(-spec.window) : series.points,
    });
  }
  return out;
}

// Returns the space left for the plot and a function that draws the legend.
function chartLegend(env, box, items) {
  const { ctx, spec, colors } = env;
  if (!spec.showLegend || !items.length) return { box, draw: () => [] };
  ctx.font = chartFont(spec, spec.legendSize);
  const swatch = spec.legendSize - 1;
  const row = spec.legendSize + 5;
  const widths = items.map((item) => ctx.measureText(item.label).width + swatch + 18);
  const position = spec.legendPos;
  const inner = Object.assign({}, box);
  const spots = [];
  let x, y, width, height;

  if (position === "top" || position === "bottom") {
    const limit = box.r - box.l - 12;
    let used = 0, line = 0, longest = 0;
    widths.forEach((w) => {
      if (used && used + w > limit) {
        line++;
        used = 0;
      }
      spots.push({ dx: used, dy: line * row, w });
      used += w;
      longest = Math.max(longest, used);
    });
    width = longest + 6;
    height = (line + 1) * row + 6;
    x = Math.max(box.l, box.l + (box.r - box.l - width) / 2);
    y = position === "top" ? box.t + 2 : box.b - height - 2;
    if (position === "top") inner.t += height + 4;
    else inner.b -= height + 4;
  } else {
    width = Math.max(...widths) + 6;
    height = items.length * row + 6;
    items.forEach((_, i) => spots.push({ dx: 0, dy: i * row, w: width - 6 }));
    if (position === "right") {
      x = box.r - width - 6;
      y = box.t + 6;
      inner.r -= width + 10;
    } else {
      x = position.includes("left") ? box.l + 8 : box.r - width - 8;
      y = position.includes("bottom") ? box.b - height - 8 : box.t + 8;
    }
  }

  const draw = () => {
    const hits = [];
    ctx.save();
    ctx.font = chartFont(spec, spec.legendSize);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = colors.legendBg;
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, width, height);
    items.forEach((item, i) => {
      const left = x + 6 + spots[i].dx;
      const middle = y + 3 + spots[i].dy + row / 2;
      ctx.globalAlpha = item.hidden ? 0.4 : 1;
      ctx.fillStyle = item.color;
      ctx.fillRect(left, middle - swatch / 2, swatch, swatch);
      ctx.fillStyle = colors.legendText;
      ctx.fillText(item.label, left + swatch + 6, middle);
      hits.push({ x: left, y: middle - row / 2, w: spots[i].w, h: row, item });
    });
    ctx.restore();
    return hits;
  };
  return { box: inner, draw };
}

function chartTitles(env, box) {
  const { ctx, spec, colors } = env;
  let top = box.t;
  const x = spec.titleAlign === "left" ? box.l + 8 : spec.titleAlign === "right" ? box.r - 8 : (box.l + box.r) / 2;
  const line = (text, size, color, bold) => {
    if (!text) return;
    ctx.font = chartFont(spec, size, bold);
    ctx.fillStyle = color;
    ctx.textAlign = spec.titleAlign;
    ctx.textBaseline = "top";
    ctx.fillText(text, x, top + 5);
    top += size + 5;
  };
  line(spec.title, spec.titleSize, colors.title, true);
  line(spec.subtitle, spec.subtitleSize, colors.text, false);
  return Object.assign({}, box, { t: top === box.t ? box.t : top + 4 });
}

function chartPixelGrid(env, w, h) {
  const { ctx, spec, colors } = env;
  ctx.save();
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = spec.gridWidth;
  ctx.setLineDash(chartDashPattern(spec.gridDash));
  ctx.beginPath();
  for (let x = 0; x < w; x += spec.gridScale) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = 0; y < h; y += spec.gridScale) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

function renderChart(ctx, w, h, chart, spec) {
  const colors = chartColors(spec);
  ctx.save();
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, w, h);

  const env = { ctx, chart, spec, colors, series: [] };
  if (spec.gridShow && spec.gridMode === "pixel") chartPixelGrid(env, w, h);

  const titled = chartTitles(env, { l: 0, t: 0, r: w, b: h });
  const all = chartSeriesList(chart, spec, colors);
  env.series = all.filter((s) => !s.hidden && s.points.length);

  const renderer = CHART_RENDERERS[spec.type] || CHART_RENDERERS.xy;
  // Slice-based types list categories in the legend instead of series.
  const items = renderer.legendItems
    ? renderer.legendItems(env)
    : all.filter((s) => s.points.length)
      .map((s) => ({ kind: "series", id: s.id, label: s.label, color: s.color, hidden: s.hidden }));
  const legend = chartLegend(env, titled, items);
  env.box = legend.box;

  const result = env.series.length ? renderer(env) : {};
  if (spec.borderWidth > 0) {
    ctx.strokeStyle = spec.borderColor || colors.grid;
    ctx.lineWidth = spec.borderWidth;
    ctx.strokeRect(spec.borderWidth / 2, spec.borderWidth / 2, w - spec.borderWidth, h - spec.borderWidth);
  }
  const legendHits = legend.draw();
  ctx.restore();
  return { spec, scales: result.scales || {}, hover: result.hover || null, legendHits };
}

function drawChartHover(ctx, w, h, layout, px, py) {
  const info = layout.hover && layout.hover(px, py);
  if (!info) return;
  const { spec } = layout;
  const colors = chartColors(spec);
  ctx.save();
  if (info.crossX !== null) {
    ctx.strokeStyle = colors.text;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(info.crossX + 0.5, info.area.t);
    ctx.lineTo(info.crossX + 0.5, info.area.b);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const dot of info.dots) {
    ctx.fillStyle = dot.color;
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colors.tooltipFg;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.font = chartFont(spec, 11);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const pad = 6, lineHeight = 14;
  const width = info.lines.reduce((m, l) => Math.max(m, ctx.measureText(l.text).width), 0) + pad * 2 + 10;
  const height = info.lines.length * lineHeight + pad * 2;
  let x = px + 12, y = py + 12;
  if (x + width > w - 4) x = px - 12 - width;
  if (y + height > h - 4) y = py - 12 - height;
  x = Math.max(4, x);
  y = Math.max(4, y);
  ctx.fillStyle = colors.tooltipBg;
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = colors.grid;
  ctx.strokeRect(x + 0.5, y + 0.5, width, height);
  info.lines.forEach((line, i) => {
    const top = y + pad + i * lineHeight;
    // A swatch carries the series identity; text stays in one ink.
    if (line.color) {
      ctx.fillStyle = line.color;
      ctx.fillRect(x + pad, top + 2, 6, 6);
    }
    ctx.fillStyle = colors.tooltipFg;
    ctx.fillText(line.text, x + pad + (line.color ? 10 : 0), top);
  });
  ctx.restore();
}
