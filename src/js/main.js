// @anchor(arch) #9 7464779a-0fde-45a0-b386-5b6f32c5075f | Editor bootstrap & render loop | Canvas rendering, input, selection, menus, minimap and clipboard.
// ============================================================
// NODEGROID — visual algorithm editor (Unreal-Blueprint-style)
// ============================================================

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

let w = 0,
  h = 0;

function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  w = window.innerWidth;
  h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// ============================================================
// STATE
// ============================================================

// Multi-graph: a graph is { id, name, nodes[], connections[] }.
// `nodes` and `connections` always point to the *current* graph,
// re-bound by setCurrentGraph(). Other files (codegen, runtime)
// receive `graph` as a parameter and don't rely on these globals.
const mainGraph = { id: "main", name: "main", nodes: [], connections: [] };
let currentGraph = mainGraph;
const graphStack = [mainGraph];
let nodes = mainGraph.nodes;
let connections = mainGraph.connections;

const selectedNodeIds = new Set();
let primarySelectedNodeId = null; // last one clicked — drives the inspector

let hoveredNode = null;
let hoveredPin = null; // { nodeId, side, index }
let hoveredCommentResize = false;

const view = { x: 0, y: 0, zoom: 1 };

let mouse = { x: 0, y: 0 };
let mouseWorld = { x: 0, y: 0 };

let drag = null;
let spaceDown = false;

// Smart-alignment guides shown while dragging (world-space coordinates).
let dragGuides = { v: [], h: [] };

// ============================================================
// UNDO / REDO STATE
// ============================================================

const undoStack = [];
const redoStack = [];
let isUndoRedoAction = false;
let pendingSaveHistory = null;

function saveHistoryState() {
  if (isUndoRedoAction) return;
  const state = JSON.stringify(exportGraph());
  if (undoStack.length === 0 || undoStack[undoStack.length - 1] !== state) {
    undoStack.push(state);
    const limit =
      (typeof getSetting === "function" && getSetting("maxUndoStates")) || 50;
    while (undoStack.length > limit) undoStack.shift();
    redoStack.length = 0;
    if (typeof maybeAutosaveSession === "function") maybeAutosaveSession();
  }
}

function debouncedSaveHistory() {
  if (pendingSaveHistory) clearTimeout(pendingSaveHistory);
  pendingSaveHistory = setTimeout(saveHistoryState, 150);
}

function undo() {
  if (undoStack.length <= 1) return;
  isUndoRedoAction = true;
  const currentState = undoStack.pop();
  redoStack.push(currentState);
  const previousState = undoStack[undoStack.length - 1];
  try {
    importGraph(JSON.parse(previousState));
  } catch (e) {
    console.error("Undo failed", e);
  }
  isUndoRedoAction = false;
}

function redo() {
  if (redoStack.length === 0) return;
  isUndoRedoAction = true;
  const nextState = redoStack.pop();
  undoStack.push(nextState);
  try {
    importGraph(JSON.parse(nextState));
  } catch (e) {
    console.error("Redo failed", e);
  }
  isUndoRedoAction = false;
}

// ============================================================
// COORDINATE HELPERS
// ============================================================

function screenToWorld(sx, sy) {
  return { x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
}
function applyViewTransform() {
  ctx.translate(view.x, view.y);
  ctx.scale(view.zoom, view.zoom);
}

function hexToRgba(hex, alpha) {
  if (!hex || typeof hex !== 'string' || hex.charAt(0) !== '#') return `rgba(0,0,0,${alpha})`;
  const r = parseInt(hex.slice(1, 3), 16) || 0;
  const g = parseInt(hex.slice(3, 5), 16) || 0;
  const b = parseInt(hex.slice(5, 7), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Shared bridge from the CSS token table to canvas drawing. Explicit settings
// still win; these fallbacks are the hook a future token colour editor reuses.
function themeColor(token, fallback) {
  return typeof getThemeColor === "function"
    ? getThemeColor(token) || fallback
    : fallback;
}

// ============================================================
// GRAPH NAVIGATION
// ============================================================

function setCurrentGraph(graph) {
  currentGraph = graph;
  nodes = graph.nodes;
  connections = graph.connections;
  selectedNodeIds.clear();
  primarySelectedNodeId = null;
  hoveredNode = null;
  hoveredPin = null;
  drag = null;
  refreshNodeDetails();
  refreshBreadcrumb();
  refreshCollapseButton();
  if (typeof refreshVariablePanel === "function") refreshVariablePanel();
  updateCursor();
}

function enterFunctionGraph(funcId) {
  const fn = getFunctionById(funcId);
  if (!fn) return;
  graphStack.push(fn.graph);
  setCurrentGraph(fn.graph);
}

function popGraphTo(index) {
  while (graphStack.length > index + 1) graphStack.pop();
  setCurrentGraph(graphStack[graphStack.length - 1]);
}

function refreshBreadcrumb() {
  const el = document.getElementById("breadcrumb");
  if (!el) return;
  el.innerHTML = "";
  for (let i = 0; i < graphStack.length; i++) {
    if (i > 0) {
      const sep = document.createElement("span");
      sep.className = "breadcrumb-sep";
      sep.textContent = "›";
      el.appendChild(sep);
    }
    const span = document.createElement("span");
    const isActive = i === graphStack.length - 1;
    span.className = "breadcrumb-item" + (isActive ? " active" : "");
    span.textContent = graphStack[i].name;
    if (!isActive)
      span.onclick = (function (idx) {
        return function () {
          popGraphTo(idx);
        };
      })(i);
    el.appendChild(span);
  }
}

// ============================================================
// NODE / CONNECTION OPERATIONS (operate on current graph)
// ============================================================

function addNode(type, worldX, worldY, opts) {
  const node = new GNode(type, worldX, worldY, opts || {});
  nodes.push(node);
  return node;
}

function removeNode(nodeId) {
  const i = nodes.findIndex((n) => n.id === nodeId);
  if (i === -1) return;
  const node = nodes[i];

  // Deleting a reroute heals the wire it was inserted into (UE5-style).
  let healFrom = [];
  let healTo = [];
  if (
    node.type === "reroute" &&
    (typeof getSetting !== "function" || getSetting("rerouteHealing") !== false)
  ) {
    healFrom = connections.filter((c) => c.toNodeId === nodeId);
    healTo = connections.filter((c) => c.fromNodeId === nodeId);
  }

  nodes.splice(i, 1);
  for (let j = connections.length - 1; j >= 0; j--) {
    if (
      connections[j].fromNodeId === nodeId ||
      connections[j].toNodeId === nodeId
    ) {
      connections.splice(j, 1);
    }
  }
  // Exec reroutes are many-in/one-out and data reroutes one-in/many-out, so
  // pairing every source with every target restores the original wires.
  for (const src of healFrom) {
    for (const dst of healTo) {
      tryConnect(
        src.fromNodeId,
        "out",
        src.fromPin,
        dst.toNodeId,
        "in",
        dst.toPin,
      );
    }
  }
  selectedNodeIds.delete(nodeId);
  if (primarySelectedNodeId === nodeId) {
    primarySelectedNodeId = selectedNodeIds.size
      ? selectedNodeIds.values().next().value
      : null;
  }
}

// Helpers used by variables.js (multi-graph aware)
function removeNodesUsingVariableFromAllGraphs(varId) {
  const graphs = [mainGraph];
  for (const fn of functions.values()) graphs.push(fn.graph);
  for (const g of graphs) {
    for (let i = g.nodes.length - 1; i >= 0; i--) {
      if (g.nodes[i].varId === varId) {
        const n = g.nodes[i];
        for (let j = g.connections.length - 1; j >= 0; j--) {
          if (
            g.connections[j].fromNodeId === n.id ||
            g.connections[j].toNodeId === n.id
          ) {
            g.connections.splice(j, 1);
          }
        }
        g.nodes.splice(i, 1);
        selectedNodeIds.delete(n.id);
        if (primarySelectedNodeId === n.id) primarySelectedNodeId = null;
      }
    }
  }
  refreshNodeDetails();
  refreshCollapseButton();
}

function relayoutVariableNodesInAllGraphs(varId) {
  const graphs = [mainGraph];
  for (const fn of functions.values()) graphs.push(fn.graph);
  for (const g of graphs) {
    for (const n of g.nodes) if (n.varId === varId) n.layout();
  }
}

function allGraphs() {
  return [mainGraph].concat(Array.from(functions.values()).map((fn) => fn.graph));
}

// True when a stored connection still satisfies the *current* dynamic pin defs.
function connectionCompatibleInGraph(graph, conn) {
  const fromNode = graph.nodes.find((n) => n.id === conn.fromNodeId);
  const toNode = graph.nodes.find((n) => n.id === conn.toNodeId);
  if (!fromNode || !toNode) return false;
  const fromPin = fromNode.def().out[conn.fromPin];
  const toPin = toNode.def().in[conn.toPin];
  if (!fromPin || !toPin) return false;
  return pinTypesCompatible(fromPin, toPin);
}

// Propagate a variable's new type/container/name through every bound node:
// re-layout dynamic defs, reset stale unconnected input defaults, then drop
// wires that became incompatible. Returns stats for the caller to surface.
function syncVariableNodesForVariable(varId) {
  const report = { nodes: 0, severed: 0 };
  for (const g of allGraphs()) {
    const boundIds = new Set();
    for (const n of g.nodes) {
      if (n.varId === varId) boundIds.add(n.id);
    }
    if (boundIds.size === 0) continue;
    // Sever first so newly disconnected value pins get a container-correct
    // default below.
    for (let i = g.connections.length - 1; i >= 0; i--) {
      const conn = g.connections[i];
      if (!boundIds.has(conn.fromNodeId) && !boundIds.has(conn.toNodeId))
        continue;
      if (!connectionCompatibleInGraph(g, conn)) {
        g.connections.splice(i, 1);
        report.severed++;
      }
    }
    for (const n of g.nodes) {
      if (n.varId !== varId) continue;
      report.nodes++;
      const def = n.def();
      for (let i = 0; i < def.in.length; i++) {
        const pin = def.in[i];
        if (!pin || pin.type === PIN_EXEC) continue;
        const wired = g.connections.some(
          (c) => c.toNodeId === n.id && c.toPin === i,
        );
        if (!wired) n.inputDefaults[pin.name] = defaultForPin(pin);
      }
      n.layout();
    }
  }
  relayoutVariableNodesInAllGraphs(varId);
  return report;
}

// Drop every connection that no longer type-checks (used after imports or
// container edits). Returns the number of severed wires.
function revalidateGraphConnections(graph) {
  let severed = 0;
  for (let i = graph.connections.length - 1; i >= 0; i--) {
    if (!connectionCompatibleInGraph(graph, graph.connections[i])) {
      graph.connections.splice(i, 1);
      severed++;
    }
  }
  return severed;
}

function getNodeById(id) {
  for (const n of nodes) if (n.id === id) return n;
  return null;
}

function tryConnect(
  fromNodeId,
  fromSide,
  fromIndex,
  toNodeId,
  toSide,
  toIndex,
) {
  let from = { nodeId: fromNodeId, side: fromSide, index: fromIndex };
  let to = { nodeId: toNodeId, side: toSide, index: toIndex };
  if (from.side === "in" && to.side === "out") {
    const t = from;
    from = to;
    to = t;
  }
  if (from.side !== "out" || to.side !== "in") return false;
  if (from.nodeId === to.nodeId) return false;

  const fromNode = getNodeById(from.nodeId);
  const toNode = getNodeById(to.nodeId);
  if (!fromNode || !toNode) return false;

  const fromPin = fromNode.def().out[from.index];
  const toPin = toNode.def().in[to.index];
  if (!fromPin || !toPin) return false;
  // Accepts implicit conversions (number/string/boolean, array<->set); the wire
  // renders as a type gradient and runtime/codegen apply the same coercion.
  if (!pinTypesCompatible(fromPin, toPin)) return false;

  // UE5 rules: an exec output drives one target, but an exec input may be
  // reached from many places (merges, loop-backs). A data input has one source.
  if (fromPin.type === PIN_EXEC) removeConnectionsFrom(from.nodeId, from.index);
  else removeConnectionsTo(to.nodeId, to.index);

  connections.push(
    new GConnection(from.nodeId, from.index, to.nodeId, to.index),
  );
  return true;
}

function removeConnectionsTo(nodeId, pinIdx) {
  for (let i = connections.length - 1; i >= 0; i--) {
    if (connections[i].toNodeId === nodeId && connections[i].toPin === pinIdx)
      connections.splice(i, 1);
  }
}
function removeConnectionsFrom(nodeId, pinIdx) {
  for (let i = connections.length - 1; i >= 0; i--) {
    if (
      connections[i].fromNodeId === nodeId &&
      connections[i].fromPin === pinIdx
    )
      connections.splice(i, 1);
  }
}

// ============================================================
// HIT TESTING
// ============================================================

function nodeAt(wx, wy) {
  // Prefer real nodes over comment boxes (comments sit behind), so child nodes
  // inside a comment stay clickable.
  for (let i = nodes.length - 1; i >= 0; i--)
    if (nodes[i].type !== "comment" && nodes[i].hitBody(wx, wy)) return nodes[i];
  // Among comments, the selected one is rendered on top, so hit-test it first.
  for (let i = nodes.length - 1; i >= 0; i--)
    if (
      nodes[i].type === "comment" &&
      selectedNodeIds.has(nodes[i].id) &&
      nodes[i].hitBody(wx, wy)
    )
      return nodes[i];
  for (let i = nodes.length - 1; i >= 0; i--)
    if (nodes[i].type === "comment" && nodes[i].hitBody(wx, wy)) return nodes[i];
  return null;
}

function commentResizeHandleHit(n, wx, wy) {
  const hx = n.x + n.w,
    hy = n.y + n.h;
  return wx >= hx - 16 && wx <= hx + 4 && wy >= hy - 16 && wy <= hy + 4;
}

// Returns a comment node whose bottom-right resize handle is under the point.
// Selected comments win over overlapping unselected ones.
function commentResizeAt(wx, wy) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.type !== "comment" || !selectedNodeIds.has(n.id)) continue;
    if (commentResizeHandleHit(n, wx, wy)) return n;
  }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.type !== "comment") continue;
    if (commentResizeHandleHit(n, wx, wy)) return n;
  }
  return null;
}
function pinAt(wx, wy, includeReroute) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (includeReroute && n.type === "reroute") {
      const p = n.pinPos("in", 0);
      if (Math.hypot(wx - p.x, wy - p.y) <= 10)
        return { nodeId: n.id, side: "in", index: 0, isReroute: true };
      continue;
    }
    const hit = n.hitPin(wx, wy);
    if (hit) return { nodeId: n.id, side: hit.side, index: hit.index };
  }
  return null;
}

function commentResizeTargetAt(wx, wy) {
  const comment = commentResizeAt(wx, wy);
  if (!comment) return null;
  const topNode = nodeAt(wx, wy);
  return !topNode || topNode.type === "comment" ? comment : null;
}

// Wire drops may land on a reroute's centre, whose side depends on the source.
function wireTargetAt(wx, wy, fromSide) {
  const hit = pinAt(wx, wy);
  if (hit) return hit;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.type !== "reroute") continue;
    const p = n.pinPos("in", 0);
    if (Math.hypot(wx - p.x, wy - p.y) <= 10) {
      return {
        nodeId: n.id,
        side: fromSide === "out" ? "in" : "out",
        index: 0,
      };
    }
  }
  return null;
}

function connectionAt(wx, wy) {
  const STEPS = 32;
  let best = null;
  let bestDist = 8 / view.zoom; // 8 screen pixels at any zoom level
  for (const c of connections) {
    const fromNode = getNodeById(c.fromNodeId);
    const toNode = getNodeById(c.toNodeId);
    if (!fromNode || !toNode) continue;
    const a = fromNode.pinPos("out", c.fromPin);
    const b = toNode.pinPos("in", c.toPin);
    if (!a || !b) continue;

    // Same control points as drawWire(). Measuring to each chord (not just to
    // the sample points) leaves no dead gaps on long wires.
    const dx = Math.max(40, Math.abs(a.x - b.x) * 0.5);
    let prev = a;
    for (let i = 1; i <= STEPS; i++) {
      const p = bezierPoint(
        i / STEPS,
        a.x,
        a.y,
        a.x + dx,
        a.y,
        b.x - dx,
        b.y,
        b.x,
        b.y,
      );
      const d = distanceToSegment(wx, wy, prev, p);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
      prev = p;
    }
  }
  return best;
}

function distanceToSegment(px, py, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq
    ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq))
    : 0;
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

// Which part of a reroute is under the point: "wire" (centre: drag out a new
// connection), "move" (outer ring: drag the node) or null (miss).
function rerouteZoneAt(node, wx, wy) {
  const centre = node.pinPos("in", 0);
  const dist = Math.hypot(wx - centre.x, wy - centre.y);
  if (dist > node.w / 2) return null;
  return dist <= node.w / 4 ? "wire" : "move";
}

// Topmost reroute whose "wire" zone is under the point, or null.
function rerouteWireSourceAt(wx, wy) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.type === "reroute" && rerouteZoneAt(n, wx, wy) === "wire") return n;
  }
  return null;
}

// A comment box's body sits behind the wires drawn across it, so wire actions
// win there; its title bar still belongs to the comment.
function commentBodyAllowsWire(node, wx, wy) {
  return !!node && node.type === "comment" && !node.hitTitleBar(wx, wy);
}

function bezierPoint(t, x1, y1, cx1, cy1, cx2, cy2, x2, y2) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;

  const p = { x: 0, y: 0 };
  p.x = uuu * x1;
  p.y = uuu * y1;

  p.x += 3 * uu * t * cx1;
  p.y += 3 * uu * t * cy1;

  p.x += 3 * u * tt * cx2;
  p.y += 3 * u * tt * cy2;

  p.x += ttt * x2;
  p.y += ttt * y2;

  return p;
}

// ============================================================
// SELECTION
// ============================================================

function selectOnly(nodeId) {
  selectedNodeIds.clear();
  if (nodeId !== null && nodeId !== undefined) {
    selectedNodeIds.add(nodeId);
    primarySelectedNodeId = nodeId;
  } else {
    primarySelectedNodeId = null;
  }
  refreshNodeDetails();
  refreshCollapseButton();
}

function toggleSelect(nodeId) {
  if (selectedNodeIds.has(nodeId)) {
    selectedNodeIds.delete(nodeId);
    if (primarySelectedNodeId === nodeId) {
      primarySelectedNodeId = selectedNodeIds.size
        ? selectedNodeIds.values().next().value
        : null;
    }
  } else {
    selectedNodeIds.add(nodeId);
    primarySelectedNodeId = nodeId;
  }
  refreshNodeDetails();
  refreshCollapseButton();
}

function deleteSelected() {
  // Filter out protected nodes
  const removable = Array.from(selectedNodeIds).filter((id) => {
    const n = getNodeById(id);
    return (
      n &&
      !n.locked &&
      n.type !== "entry" &&
      n.type !== "function_input" &&
      n.type !== "function_output"
    );
  });
  for (const id of removable) removeNode(id);
  refreshNodeDetails();
  refreshCollapseButton();
}

// ============================================================
// CLIPBOARD (copy / paste / duplicate)
// ============================================================

let clipboard = null; // { nodes: [serialized], connections: [...], minX, minY }

const PROTECTED_NODE_TYPES = new Set([
  "entry",
  "function_input",
  "function_output",
]);

function copySelection() {
  const ids = Array.from(selectedNodeIds).filter((id) => {
    const n = getNodeById(id);
    return n && !PROTECTED_NODE_TYPES.has(n.type);
  });
  if (ids.length === 0) {
    clipboard = null;
    return;
  }
  const idSet = new Set(ids);
  let minX = Infinity,
    minY = Infinity;
  const sn = [];
  for (const id of ids) {
    const n = getNodeById(id);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    sn.push(serializeNode(n));
  }
  const conns = [];
  for (const c of connections) {
    if (idSet.has(c.fromNodeId) && idSet.has(c.toNodeId)) {
      conns.push({
        fromNodeId: c.fromNodeId,
        fromPin: c.fromPin,
        toNodeId: c.toNodeId,
        toPin: c.toPin,
      });
    }
  }
  clipboard = { nodes: sn, connections: conns, minX, minY };
}

// Instantiate the clipboard contents with fresh ids, anchored so the group's
// top-left lands at (atX, atY). Selects the pasted nodes.
function pasteFromClipboard(atX, atY) {
  if (!clipboard || clipboard.nodes.length === 0) return;
  const idMap = new Map();
  const newIds = [];
  let skipped = 0;
  for (const nd of clipboard.nodes) {
    // Local variables are graph-scoped: never paste a node that references a
    // local belonging to another graph (it would dangle).
    if (nd.varId) {
      const v = getVariableById(nd.varId);
      if (!v) {
        skipped++;
        continue;
      }
      if (isLocalVariable(v) && v.graphId !== currentGraph.id) {
        skipped++;
        continue;
      }
    }
    const nx = atX + (nd.x - clipboard.minX);
    const ny = atY + (nd.y - clipboard.minY);
    const node = addNode(nd.type, nx, ny, {
      varId: nd.varId || null,
      funcId: nd.funcId || null,
      pinType: nd.pinType,
      pinContainer: nd.pinContainer,
    });
    if (nd.fields) Object.assign(node.fields, nd.fields);
    if (nd.inputDefaults) Object.assign(node.inputDefaults, nd.inputDefaults);
    node.layout();
    idMap.set(nd.id, node.id);
    newIds.push(node.id);
  }
  for (const c of clipboard.connections) {
    const f = idMap.get(c.fromNodeId);
    const t = idMap.get(c.toNodeId);
    if (f && t) tryConnect(f, "out", c.fromPin, t, "in", c.toPin);
  }
  selectedNodeIds.clear();
  for (const id of newIds) selectedNodeIds.add(id);
  primarySelectedNodeId = newIds.length ? newIds[newIds.length - 1] : null;
  if (skipped > 0 && typeof toast === "function")
    toast(
      "Skipped " +
        skipped +
        " node(s): local variables are scoped to their own graph.",
    );
  refreshNodeDetails();
  refreshCollapseButton();
  debouncedSaveHistory();
}

function duplicateSelection() {
  copySelection();
  if (!clipboard) return;
  pasteFromClipboard(clipboard.minX + 30, clipboard.minY + 30);
}

// ============================================================
// RENDERING
// ============================================================

function render() {
  ctx.save();
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  drawBackground();

  ctx.save();
  applyViewTransform();

  // Comments render behind wires and nodes; the selected comment is drawn last
  // among comments so its body/title sit above overlapping comments.
  const comments = nodes.filter((n) => n.type === "comment");
  for (const n of comments)
    if (!selectedNodeIds.has(n.id)) drawComment(n);
  for (const n of comments)
    if (selectedNodeIds.has(n.id)) drawComment(n);

  // Even the selected comment outline stays behind graph nodes and wires.
  for (const n of comments)
    if (selectedNodeIds.has(n.id)) drawCommentSelectionOverlay(n);

  drawConnections();
  if (drag && drag.type === "wire") drawPendingWire();

  for (const n of nodes) if (n.type !== "comment") drawNode(n);

  if (hoveredNode && hoveredNode.__lastError) drawErrorTooltip(hoveredNode);

  if (drag && (drag.type === "node" || drag.type === "multi-node"))
    drawAlignmentGuides();

  // Rubber-band selection rect (world-space)
  if (drag && drag.type === "rubberband") drawRubberband();

  // Hover-to-Inspect Debug Tooltip
  if (
    hoveredPin &&
    typeof RUNTIME !== "undefined" &&
    RUNTIME.env &&
    hoveredPin.side === "out"
  ) {
    drawLiveTooltip(hoveredPin);
  }

  ctx.restore();

  drawZoomBadge();
  drawMinimap();

  ctx.restore();

  requestAnimationFrame(render);
}

function commentStyle(node) {
  const accent = node.fields.color || "#00dc82";
  const widthRaw = Number(node.fields.borderWidth);
  return {
    accent,
    bg: node.fields.bgColor || accent,
    bgStyle: node.fields.bgStyle || "translucent",
    border: node.fields.borderColor || accent,
    borderStyle: node.fields.borderStyle || "dashed",
    borderWidth: clamp(Number.isFinite(widthRaw) ? widthRaw : 1.5, 0, 8),
    fontSize: commentFontSize(node),
    titleHeight: commentTitleHeight(node),
  };
}

// Draws a comment/group box (world-space). Behind wires and nodes.
function drawComment(node) {
  const x = node.x,
    y = node.y,
    nw = node.w,
    nh = node.h;
  const style = commentStyle(node);
  const titleH = Math.min(style.titleHeight, nh);

  ctx.save();

  if (style.bgStyle !== "none") {
    const bodyAlpha = style.bgStyle === "solid" ? 0.85 : 0.1;
    ctx.fillStyle = hexToRgba(style.bg, bodyAlpha);
    roundRectPath(x, y, nw, nh, 6);
    ctx.fill();

    const titleAlpha = style.bgStyle === "solid" ? 0.95 : 0.22;
    ctx.fillStyle = hexToRgba(style.bg, titleAlpha);
    roundRectPath(x, y, nw, titleH, 6, true, false);
    ctx.fill();
  }

  if (style.borderStyle !== "none" && style.borderWidth > 0) {
    ctx.strokeStyle = hexToRgba(style.border, 0.75);
    ctx.lineWidth = style.borderWidth;
    if (style.borderStyle === "dashed") ctx.setLineDash([6, 4]);
    else if (style.borderStyle === "dotted") ctx.setLineDash([2, 3]);
    roundRectPath(x, y, nw, nh, 6);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Title row: icon (optional) + text, clipped to the comment width.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, nw, titleH);
  ctx.clip();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  let textX = x + 10;
  const icon = node.fields.icon || "none";
  if (icon && icon !== "none") {
    ctx.font = style.fontSize + "px monospace";
    ctx.fillStyle = hexToRgba(style.accent, 0.95);
    ctx.fillText(icon, textX, y + titleH / 2);
    textX += ctx.measureText(icon).width + 6;
  }

  ctx.font = "bold " + style.fontSize + "px monospace";
  ctx.fillStyle = hexToRgba(style.accent, 0.95);
  ctx.fillText(node.fields.text || "Comment", textX, y + titleH / 2);
  ctx.restore();

  drawCommentResizeHandle(node, style.accent);
  ctx.restore();
}

function drawCommentResizeHandle(node, color) {
  const x = node.x,
    y = node.y,
    nw = node.w,
    nh = node.h;
  ctx.strokeStyle = hexToRgba(color, 0.8);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + nw - 4, y + nh - 12);
  ctx.lineTo(x + nw - 12, y + nh - 4);
  ctx.moveTo(x + nw - 4, y + nh - 7);
  ctx.lineTo(x + nw - 7, y + nh - 4);
  ctx.stroke();
}

// Drawn after nodes so a selected comment's outline and grab handle stay
// visible above any child nodes.
function drawCommentSelectionOverlay(node) {
  ctx.save();
  ctx.strokeStyle = "rgba(255,200,0,0.95)";
  ctx.lineWidth = 2;
  roundRectPath(node.x - 2, node.y - 2, node.w + 4, node.h + 4, 8);
  ctx.stroke();
  drawCommentResizeHandle(node, "#FFC800");
  ctx.restore();
}

function drawBackground() {
  const get = typeof getSetting === "function" ? getSetting : null;
  // An unset setting follows the active theme; an explicit colour overrides it.
  const bg =
    (get && get("canvasBackground")) || themeColor("canvas-bg", "#040609");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (get && get("showGrid") === false) return;

  const baseStep = (get && get("gridSize")) || 32;
  const step = baseStep * view.zoom;
  if (step < 6) return;

  const offsetX = ((view.x % step) + step) % step;
  const offsetY = ((view.y % step) + step) % step;
  const gridColor =
    (get && get("gridColor")) || themeColor("grid-color", "#00dc82");
  const opacity = (get && get("gridOpacity")) || 0.12;

  ctx.strokeStyle = hexToRgba(gridColor, opacity * 0.5);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offsetX; x < w; x += step) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
  }
  for (let y = offsetY; y < h; y += step) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
  }
  ctx.stroke();

  const majorEvery = Math.max(1, (get && get("gridMajorEvery")) || 4);
  const bigStep = step * majorEvery;
  if (bigStep > 12) {
    const bigOffsetX = ((view.x % bigStep) + bigStep) % bigStep;
    const bigOffsetY = ((view.y % bigStep) + bigStep) % bigStep;
    ctx.strokeStyle = hexToRgba(gridColor, opacity);
    ctx.beginPath();
    for (let x = bigOffsetX; x < w; x += bigStep) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = bigOffsetY; y < h; y += bigStep) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
  }
}

function drawConnections() {
  const now = performance.now();
  const animate =
    typeof getSetting !== "function" || getSetting("animateWires") !== false;
  for (const c of connections) {
    const fromNode = getNodeById(c.fromNodeId);
    const toNode = getNodeById(c.toNodeId);
    if (!fromNode || !toNode) continue;
    const a = fromNode.pinPos("out", c.fromPin);
    const b = toNode.pinPos("in", c.toPin);
    if (!a || !b) continue;
    const fromPin = fromNode.def().out[c.fromPin];
    const toPin = toNode.def().in[c.toPin];
    if (!fromPin || !toPin) continue;
    const isExec = fromPin.type === PIN_EXEC;
    const pulseRem = animate
      ? rtWirePulseRemaining(c.fromNodeId, c.fromPin, now)
      : 0;
    if (pulseRem > 0) {
      drawWire(
        a.x,
        a.y,
        b.x,
        b.y,
        "#FFEB6B",
        isExec,
        false,
        isExec ? 4.5 : 3.5,
      );
    } else {
      drawWire(
        a.x,
        a.y,
        b.x,
        b.y,
        wirePaintForPins(fromPin, toPin),
        isExec,
      );
    }
  }
}

// Solid color for same-type wires, or a {from,to} pair the renderer turns into
// a path gradient when a connection bridges two different data types.
function wirePaintForPins(fromPin, toPin) {
  const from = pinColorFor(fromPin);
  const to = pinColorFor(toPin);
  if (from === to) return from;
  const info = pinConnectionInfo(fromPin, toPin);
  if (!info.ok) return from;
  return { from: from, to: to };
}

function drawPendingWire() {
  const node = getNodeById(drag.fromNodeId);
  if (!node) return;
  const a = node.pinPos(drag.fromSide, drag.fromIndex);
  if (!a) return;
  const fromPin =
    drag.fromSide === "out"
      ? node.def().out[drag.fromIndex]
      : node.def().in[drag.fromIndex];
  if (!fromPin) return;
  const isExec = fromPin.type === PIN_EXEC;

  // Live preview: resolve the candidate target without mutating the graph.
  const target = wireTargetAt(mouseWorld.x, mouseWorld.y, drag.fromSide);
  let paint = pinColorFor(fromPin);
  let invalid = false;
  if (target && target.nodeId !== drag.fromNodeId) {
    const targetNode = getNodeById(target.nodeId);
    if (targetNode) {
      const targetPin =
        target.side === "out"
          ? targetNode.def().out[target.index]
          : targetNode.def().in[target.index];
      if (targetPin) {
        const info = pinConnectionInfo(fromPin, targetPin);
        if (!info.ok) invalid = true;
        else if (targetPin.type !== PIN_EXEC)
          paint = wirePaintForPins(fromPin, targetPin);
      }
    }
  }

  drawWire(
    a.x,
    a.y,
    mouseWorld.x,
    mouseWorld.y,
    invalid ? "#FF5252" : paint,
    isExec,
    true,
  );
}

// Resolve a wire paint value: plain color string or a gradient between the
// source and target data-type colors. Gradients are created per frame with no
// cached ids, so panning/zooming/re-rendering can never reuse a stale paint.
function resolveWirePaint(x1, y1, x2, y2, paint) {
  if (!paint) return "#888";
  if (typeof paint === "string") return paint;
  if (!paint.from && !paint.to) return "#888";
  if (paint.from === paint.to) return paint.from;
  if (typeof ctx.createLinearGradient !== "function") return paint.from;
  const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
  gradient.addColorStop(0, paint.from || "#888");
  gradient.addColorStop(1, paint.to || "#888");
  return gradient;
}

function drawWire(x1, y1, x2, y2, color, isExec, dashed, widthOverride) {
  const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
  ctx.strokeStyle = resolveWirePaint(x1, y1, x2, y2, color);
  const dataWidth =
    typeof getSetting === "function" ? Number(getSetting("wireWidth")) || 2 : 2;
  const execWidth =
    typeof getSetting === "function"
      ? Number(getSetting("execWireWidth")) || 3
      : 3;
  ctx.lineWidth = widthOverride || (isExec ? execWidth : dataWidth);
  if (dashed) ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.bezierCurveTo(x1 + dx, y1, x2 - dx, y2, x2, y2);
  ctx.stroke();
  if (dashed) ctx.setLineDash([]);
}

function drawRubberband() {
  const x1 = Math.min(drag.startWorld.x, mouseWorld.x);
  const y1 = Math.min(drag.startWorld.y, mouseWorld.y);
  const x2 = Math.max(drag.startWorld.x, mouseWorld.x);
  const y2 = Math.max(drag.startWorld.y, mouseWorld.y);
  // Highlight nodes that would be picked up if released now
  const additive = !!drag.additive;
  for (const n of nodes) {
    const inside = n.x + n.w >= x1 && n.x <= x2 && n.y + n.h >= y1 && n.y <= y2;
    if (inside) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 220, 80, 0.95)";
      ctx.lineWidth = 2 / view.zoom;
      ctx.setLineDash([]);
      ctx.strokeRect(n.x - 2, n.y - 2, n.w + 4, n.h + 4);
      ctx.restore();
    }
  }
  // Marquee rectangle
  ctx.save();
  ctx.fillStyle = additive
    ? "rgba(255, 220, 80, 0.10)"
    : themeColor("selection-bg", "rgba(0, 220, 130, 0.10)");
  ctx.strokeStyle = additive
    ? "rgba(255, 220, 80, 0.85)"
    : themeColor("selection-border", "rgba(0, 220, 130, 0.95)");
  ctx.lineWidth = 1.75 / view.zoom;
  ctx.setLineDash([6 / view.zoom, 4 / view.zoom]);
  ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
  ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
  ctx.restore();
}

function drawNode(node) {
  if (node.type === "reroute") {
    const def = node.def();
    const x = node.x,
      y = node.y,
      w = node.w,
      h = node.h;

    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    ctx.fill();

    const isSelected = selectedNodeIds.has(node.id);
    if (isSelected) {
      ctx.strokeStyle = "rgba(255,200,0,0.95)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (hoveredNode === node) {
      ctx.strokeStyle = "rgba(0,220,130,0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, w / 4, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  const def = node.def();
  const x = node.x,
    y = node.y,
    nw = node.w,
    nh = node.h;
  const titleH = 22;
  const radius = 5;

  const now = performance.now();
  const highlightActive =
    typeof getSetting !== "function" ||
    getSetting("highlightActiveNode") !== false;
  const pulseRem = highlightActive ? rtNodePulseRemaining(node.id, now) : 0;
  const isActive =
    highlightActive &&
    RUNTIME.activeNodeId === node.id &&
    (RUNTIME.running || (typeof TRACE !== "undefined" && TRACE.cursor >= 0));

  // Drop shadow + body fill
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  roundRectPath(x, y, nw, nh, radius);
  ctx.fillStyle = "#1a1d24";
  ctx.fill();
  const heat =
    typeof nodeHeatColor === "function" ? nodeHeatColor(node.id) : null;
  if (heat) {
    ctx.fillStyle = heat;
    ctx.fill();
  }
  ctx.restore();

  // Bypassed nodes are visually muted.
  if (node.fields && node.fields.disabled) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "#0b0d12";
    roundRectPath(x, y, nw, nh, radius);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.font = "9px monospace";
    ctx.textAlign = "center";
    ctx.fillText("BYPASSED", x + nw / 2, y + nh - 5);
  }

  // Runtime pulse glow
  if (pulseRem > 0 || isActive) {
    ctx.save();
    ctx.shadowColor = isActive
      ? "rgba(255,235,80,0.95)"
      : "rgba(255,235,80,0.85)";
    ctx.shadowBlur = isActive ? 28 : 18;
    roundRectPath(x - 1, y - 1, nw + 2, nh + 2, radius + 1);
    ctx.strokeStyle = "rgba(255,235,100,0.9)";
    ctx.lineWidth = isActive ? 3 : 2;
    ctx.stroke();
    ctx.restore();
  }

  // Title bar (colored per node category, configurable in Settings)
  ctx.save();
  roundRectPath(x, y, nw, titleH, radius, true, false);
  ctx.fillStyle =
    typeof categoryColor === "function" ? categoryColor(node) : def.color;
  ctx.fill();
  ctx.restore();

  // Title text
  ctx.fillStyle = "#fff";
  ctx.font = "bold 12px monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(node.displayTitle(), x + 10, y + titleH / 2);

  // Variable nodes expose their data-type color/shape (UE5-style type badge).
  if (def.isVariableNode) {
    const pin =
      def.out.find((p) => p.type !== PIN_EXEC) ||
      def.in.find((p) => p.type !== PIN_EXEC);
    if (pin) {
      const color = pinColorFor(pin);
      const shape = pinShapeFor(pin);
      const titleW = ctx.measureText(node.displayTitle()).width;
      const cx = Math.min(x + nw - 14, x + 14 + titleW + 9);
      const cy = y + titleH / 2;
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      if (shape === "square") {
        ctx.fillRect(cx - 3.5, cy - 3.5, 7, 7);
      } else if (shape === "diamond") {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 4.5);
        ctx.lineTo(cx + 4.5, cy);
        ctx.lineTo(cx, cy + 4.5);
        ctx.lineTo(cx - 4.5, cy);
        ctx.closePath();
        ctx.fill();
      } else if (shape === "hex") {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k + Math.PI / 6;
          const px = cx + Math.cos(a) * 4.5;
          const py = cy + Math.sin(a) * 4.5;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(cx, cy, 3.75, 0, Math.PI * 2);
        ctx.fill();
      }
      // Accent strip ties the variable node to its data type.
      ctx.fillRect(x, y + titleH, 3, Math.max(0, nh - titleH));
      ctx.restore();
    }
  }

  // Function-call hint / lock / breakpoint / error badges in the title bar
  if (typeof isBreakpoint === "function" && isBreakpoint(node.id)) {
    const bx = x + nw - 8;
    const by = y + titleH / 2;
    ctx.fillStyle = "#ff3b30";
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      const px = bx + Math.cos(a) * 5;
      const py = by + Math.sin(a) * 5;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  if (node.__lastError) {
    ctx.fillStyle = "#ffb300";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "right";
    ctx.fillText("!", x + nw - 20, y + titleH / 2 + 1);
  }
  if (node.locked) {
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "10px monospace";
    ctx.textAlign = "right";
    ctx.fillText("🔒", x + nw - 8, y + titleH / 2 + 1);
  } else if (node.type === "function_call") {
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = "10px monospace";
    ctx.textAlign = "right";
    ctx.fillText("dbl-click ↵", x + nw - 8, y + titleH / 2 + 1);
  }

  // Border
  const isSelected = selectedNodeIds.has(node.id);
  ctx.lineWidth = isSelected ? 2 : 1;
  ctx.strokeStyle = isSelected
    ? "rgba(255,200,0,0.95)"
    : "rgba(0,220,130,0.45)";
  if (hoveredNode === node && !isSelected)
    ctx.strokeStyle = "rgba(0,220,130,0.85)";
  roundRectPath(x, y, nw, nh, radius);
  ctx.stroke();

  // Pins
  drawPinRow(node, "in", def.in);
  drawPinRow(node, "out", def.out);

  // Field rows
  if (def.fields) {
    for (let i = 0; i < def.fields.length; i++) {
      const f = def.fields[i];
      const ry = node.fieldRowY(i);
      const valText = formatFieldText(node.fields[f.key], f.kind);
      ctx.fillStyle = "rgba(180,180,200,0.9)";
      ctx.font = "11px monospace";
      ctx.textAlign = "left";
      ctx.fillText(f.label, x + 10, ry + 11);
      ctx.fillStyle = "rgba(140,220,255,0.95)";
      ctx.textAlign = "right";
      ctx.fillText(valText, x + nw - 10, ry + 11);
    }
  }
}

function drawPinRow(node, side, pinList) {
  for (let i = 0; i < pinList.length; i++) {
    const pin = pinList[i];
    const p = node.pinPos(side, i);
    drawPin(
      p.x,
      p.y,
      pin.type,
      hasConnection(node.id, side, i),
      isHoveredPin(node.id, side, i),
      pin,
    );
    ctx.fillStyle = "rgba(220,220,230,0.85)";
    ctx.font = "11px monospace";
    ctx.textBaseline = "middle";
    if (side === "in") {
      ctx.textAlign = "left";
      ctx.fillText(
        pin.name || (pin.type === PIN_EXEC ? "" : pinTypeLabel(pin)),
        p.x + 10,
        p.y,
      );
    } else {
      ctx.textAlign = "right";
      ctx.fillText(
        pin.name || (pin.type === PIN_EXEC ? "" : pinTypeLabel(pin)),
        p.x - 10,
        p.y,
      );
    }
    if (
      side === "in" &&
      pin.type !== PIN_EXEC &&
      !hasConnection(node.id, side, i)
    ) {
      const dv = node.inputDefaults[pin.name];
      if (dv !== undefined && dv !== null && dv !== "") {
        ctx.fillStyle = "rgba(140,220,255,0.7)";
        ctx.font = "10px monospace";
        ctx.textAlign = "left";
        const labelW = ctx.measureText(pin.name || "").width;
        ctx.fillText(
          "= " + formatFieldText(dv, pinTypeToFieldKind(pin.type)),
          p.x + 14 + labelW,
          p.y,
        );
      }
    }
  }
}

function drawPin(x, y, type, connected, hovered, pinDef) {
  const pin = pinDef || { type: type };
  const color = pinColorFor(pin);
  const shape = pinShapeFor(pin);
  if (shape === "exec") {
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 6);
    ctx.lineTo(x + 6, y);
    ctx.lineTo(x - 5, y + 6);
    ctx.closePath();
    ctx.fillStyle = connected ? color : "transparent";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = hovered ? 2.5 : 1.5;
    ctx.stroke();
  } else if (shape === "square") {
    const s = 4.5;
    ctx.beginPath();
    ctx.rect(x - s, y - s, s * 2, s * 2);
    ctx.fillStyle = connected ? color : "#1a1d24";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = hovered ? 2.5 : 1.5;
    ctx.stroke();
  } else if (shape === "diamond") {
    const s = 6;
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s, y);
    ctx.closePath();
    ctx.fillStyle = connected ? color : "#1a1d24";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = hovered ? 2.5 : 1.5;
    ctx.stroke();
  } else if (shape === "hex") {
    const s = 6;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k + Math.PI / 6;
      const px = x + Math.cos(a) * s;
      const py = y + Math.sin(a) * s;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = connected ? color : "#1a1d24";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = hovered ? 2.5 : 1.5;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = connected ? color : "#1a1d24";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = hovered ? 2.5 : 1.5;
    ctx.stroke();
  }
}

function hasConnection(nodeId, side, idx) {
  for (const c of connections) {
    if (side === "out" && c.fromNodeId === nodeId && c.fromPin === idx)
      return true;
    if (side === "in" && c.toNodeId === nodeId && c.toPin === idx) return true;
  }
  return false;
}
function isHoveredPin(nodeId, side, idx) {
  return (
    hoveredPin &&
    hoveredPin.nodeId === nodeId &&
    hoveredPin.side === side &&
    hoveredPin.index === idx
  );
}
function pinTypeToFieldKind(t) {
  if (t === PIN_NUMBER) return "number";
  if (t === PIN_BOOLEAN) return "boolean";
  return "string";
}
function formatFieldText(v, kind) {
  if (v === null || v === undefined) return "—";
  if (kind === "boolean") return v ? "true" : "false";
  if (kind === "string") return '"' + String(v) + '"';
  return String(v);
}

function roundRectPath(x, y, w, h, r, topOnly) {
  ctx.beginPath();
  if (topOnly) {
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  } else {
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}

function drawZoomBadge() {
  if (typeof getSetting === "function" && getSetting("showZoomBadge") === false)
    return;
  const pct = Math.round(view.zoom * 100) + "%";
  const padX = 8;
  ctx.font = "10px monospace";
  const textW = ctx.measureText(pct).width;
  const boxW = textW + padX * 2;
  const boxH = 20;
  const x = w - 240 - boxW - 8;
  const y = h - boxH - 8;
  ctx.fillStyle = "rgba(10, 14, 20, 0.7)";
  ctx.strokeStyle = "rgba(0, 220, 130, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, boxW, boxH, 10);
  else ctx.rect(x, y, boxW, boxH);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(0, 220, 130, 0.95)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(pct, x + boxW / 2, y + boxH / 2 + 1);
}

// Minimap state (screen-space rect + content transform), set each frame and
// read by the click handler for click-to-navigate.
let minimapState = null;

function drawMinimap() {
  if (
    (typeof getSetting === "function" && getSetting("showMinimap") === false) ||
    nodes.length === 0
  ) {
    minimapState = null;
    return;
  }
  const mmW = 180,
    mmH = 120,
    margin = 14,
    pad = 8;
  // Bottom-right, left of the inspector (240px wide).
  const mmX = w - 240 - mmW - margin;
  const mmY = h - mmH - margin - 24;
  if (mmX < 210) {
    // Not enough room (narrow window) — skip.
    minimapState = null;
    return;
  }

  // Content bounds over all nodes in the current graph.
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }
  // Include current viewport so the indicator is always representable.
  const vTL = screenToWorld(0, 0);
  const vBR = screenToWorld(w, h);
  minX = Math.min(minX, vTL.x);
  minY = Math.min(minY, vTL.y);
  maxX = Math.max(maxX, vBR.x);
  maxY = Math.max(maxY, vBR.y);

  const cw = Math.max(1, maxX - minX);
  const ch = Math.max(1, maxY - minY);
  const scale = Math.min((mmW - pad * 2) / cw, (mmH - pad * 2) / ch);
  const offX = mmX + pad + ((mmW - pad * 2) - cw * scale) / 2;
  const offY = mmY + pad + ((mmH - pad * 2) - ch * scale) / 2;
  const toMM = (wx, wy) => ({
    x: offX + (wx - minX) * scale,
    y: offY + (wy - minY) * scale,
  });

  // Panel background
  ctx.save();
  ctx.fillStyle = "rgba(8, 12, 18, 0.82)";
  ctx.strokeStyle = "rgba(0, 220, 130, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(mmX, mmY, mmW, mmH, 6);
  else ctx.rect(mmX, mmY, mmW, mmH);
  ctx.fill();
  ctx.stroke();

  // Clip node dots to the panel.
  ctx.save();
  ctx.beginPath();
  ctx.rect(mmX, mmY, mmW, mmH);
  ctx.clip();
  for (const n of nodes) {
    const p = toMM(n.x, n.y);
    const wpx = Math.max(2, n.w * scale);
    const hpx = Math.max(2, n.h * scale);
    if (n.type === "comment") {
      ctx.fillStyle = hexToRgba(
        n.fields.bgColor || n.fields.color || "#00dc82",
        0.25,
      );
    } else {
      ctx.fillStyle = selectedNodeIds.has(n.id)
        ? "rgba(255,200,0,0.95)"
        : "rgba(0,220,130,0.75)";
    }
    ctx.fillRect(p.x, p.y, wpx, hpx);
  }
  // Viewport indicator
  const a = toMM(vTL.x, vTL.y);
  const b = toMM(vBR.x, vBR.y);
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 1;
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.restore();
  ctx.restore();

  minimapState = { mmX, mmY, mmW, mmH, minX, minY, scale, offX, offY };
}

// Map a screen point inside the minimap to a world point, or null if outside.
function minimapWorldAt(sx, sy) {
  const s = minimapState;
  if (!s) return null;
  if (sx < s.mmX || sx > s.mmX + s.mmW || sy < s.mmY || sy > s.mmY + s.mmH)
    return null;
  return {
    x: s.minX + (sx - s.offX) / s.scale,
    y: s.minY + (sy - s.offY) / s.scale,
  };
}

function centerViewOnWorld(wx, wy) {
  view.x = w / 2 - wx * view.zoom;
  view.y = h / 2 - wy * view.zoom;
}

// Hovering a node that threw during the last run shows the error message.
function drawErrorTooltip(node) {
  const msg = String(node.__lastError);
  const px = node.x;
  const py = node.y + node.h + 6;
  ctx.font = "11px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const tw = Math.min(520, ctx.measureText(msg).width + 20);
  ctx.fillStyle = "rgba(60, 0, 0, 0.95)";
  ctx.strokeStyle = "rgba(255, 90, 90, 0.9)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(px, py, tw, 22, 4);
  else ctx.rect(px, py, tw, 22);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.rect(px + 6, py, tw - 12, 22);
  ctx.clip();
  ctx.fillStyle = "#ffd7d7";
  ctx.fillText(msg, px + 10, py + 11);
  ctx.restore();
}

function drawLiveTooltip(pinHit) {
  const node = getNodeById(pinHit.nodeId);
  if (!node) return;
  const def = node.def();
  const pinDef = def.out[pinHit.index];
  if (!pinDef || pinDef.type === PIN_EXEC) return;

  let val;
  try {
    // Resolve the graph that owns this node — not always mainGraph.
    const g =
      typeof graphOwningNode === "function"
        ? graphOwningNode(node.id)
        : window.mainGraph;
    if (!g) return;
    val = window.evalOutput(g, node, pinHit.index, RUNTIME.env);
  } catch (e) {
    val = "?";
  }

  // Format array/object better if they are pure js objects
  let str = "";
  if (val instanceof Set) {
    str = "{Set(" + val.size + ")}";
  } else if (val instanceof Map) {
    str = "{Map(" + val.size + ")}";
  } else if (Array.isArray(val)) {
    str = "[Array(" + val.length + ")]";
  } else if (val && typeof val === "object") {
    str = "{Object}";
  } else {
    str = formatFieldText(val, pinTypeToFieldKind(pinDef.type));
  }

  const px = node.x + node.w;
  const py = node.y + 35 + pinHit.index * 20;

  ctx.font = "12px monospace";
  const tw = ctx.measureText(str).width;
  ctx.fillStyle = "rgba(0, 0, 0, 0.9)";
  ctx.strokeStyle = pinColorFor(pinDef);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(px + 8, py - 10, tw + 16, 22, 4);
  else ctx.rect(px + 8, py - 10, tw + 16, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fff";
  ctx.textAlign = "left";
  ctx.fillText(str, px + 16, py + 5);
}

// ============================================================
// INPUT
// ============================================================

const DRAG_THRESHOLD = 4;

function clearDragGuides() {
  dragGuides.v.length = 0;
  dragGuides.h.length = 0;
}

// Grid snap + edge/centre alignment for a node at a proposed position.
// Returns the adjusted {x, y} and populates dragGuides for rendering.
function snapPointForNode(node, proposedX, proposedY, excludeIds) {
  let x = proposedX;
  let y = proposedY;
  clearDragGuides();

  const setting =
    typeof getSetting === "function"
      ? getSetting
      : function () {
          return undefined;
        };

  if (setting("snapToGrid")) {
    const grid = Number(setting("snapGridSize")) || 16;
    x = Math.round(x / grid) * grid;
    y = Math.round(y / grid) * grid;
  }

  if (setting("alignmentGuides") !== false) {
    const threshold =
      (Number(setting("alignmentThreshold")) || 6) / Math.max(0.01, view.zoom);
    const xs = [x, x + node.w / 2, x + node.w];
    const ys = [y, y + node.h / 2, y + node.h];
    let bestDx = threshold;
    let bestDy = threshold;
    let snapDx = null;
    let snapDy = null;
    let guideX = null;
    let guideY = null;

    for (const other of nodes) {
      if (other === node) continue;
      if (excludeIds && excludeIds.has(other.id)) continue;
      const oxs = [other.x, other.x + other.w / 2, other.x + other.w];
      const oys = [other.y, other.y + other.h / 2, other.y + other.h];
      for (const a of xs) {
        for (const b of oxs) {
          const d = Math.abs(a - b);
          if (d < bestDx) {
            bestDx = d;
            snapDx = b - a;
            guideX = b;
          }
        }
      }
      for (const a of ys) {
        for (const b of oys) {
          const d = Math.abs(a - b);
          if (d < bestDy) {
            bestDy = d;
            snapDy = b - a;
            guideY = b;
          }
        }
      }
    }

    if (snapDx !== null) {
      x += snapDx;
      dragGuides.v.push(guideX);
    }
    if (snapDy !== null) {
      y += snapDy;
      dragGuides.h.push(guideY);
    }
  }

  return { x, y };
}

function drawAlignmentGuides() {
  if (dragGuides.v.length === 0 && dragGuides.h.length === 0) return;
  const a = screenToWorld(0, 0);
  const b = screenToWorld(w, h);
  ctx.save();
  ctx.strokeStyle = "rgba(255, 210, 70, 0.85)";
  ctx.lineWidth = 1 / view.zoom;
  ctx.setLineDash([6 / view.zoom, 5 / view.zoom]);
  for (const gx of dragGuides.v) {
    ctx.beginPath();
    ctx.moveTo(gx, a.y);
    ctx.lineTo(gx, b.y);
    ctx.stroke();
  }
  for (const gy of dragGuides.h) {
    ctx.beginPath();
    ctx.moveTo(a.x, gy);
    ctx.lineTo(b.x, gy);
    ctx.stroke();
  }
  ctx.restore();
}

function setCursor(c) {
  if (canvas.style.cursor !== c) canvas.style.cursor = c;
}
function updateCursor() {
  if (drag) {
    if (
      drag.type === "pan" ||
      drag.type === "node" ||
      drag.type === "multi-node"
    )
      return setCursor("grabbing");
    if (drag.type === "wire") return setCursor("crosshair");
    if (drag.type === "rubberband") return setCursor("cell");
    if (drag.type === "resize-comment") return setCursor("nwse-resize");
  }
  if (hoveredCommentResize) return setCursor("nwse-resize");
  if (hoveredPin || rerouteWireSourceAt(mouseWorld.x, mouseWorld.y))
    return setCursor("crosshair");
  if (hoveredNode) return setCursor("grab");
  if (spaceDown) return setCursor("grab");
  setCursor("default");
}

canvas.addEventListener("mousemove", function (e) {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouseWorld = screenToWorld(mouse.x, mouse.y);

  if (drag && drag.startScreen) {
    const dx = e.clientX - drag.startScreen.x;
    const dy = e.clientY - drag.startScreen.y;
    if (!drag.moved && dx * dx + dy * dy > DRAG_THRESHOLD * DRAG_THRESHOLD)
      drag.moved = true;
  }

  if (!drag || (drag.type !== "pan" && drag.type !== "rubberband")) {
    hoveredPin = pinAt(mouseWorld.x, mouseWorld.y);
    hoveredNode = hoveredPin ? null : nodeAt(mouseWorld.x, mouseWorld.y);
    hoveredCommentResize =
      !hoveredPin && !!commentResizeAt(mouseWorld.x, mouseWorld.y);
  }

  if (drag) {
    if (drag.type === "node") {
      const n = getNodeById(drag.nodeId);
      if (n && !n.locked) {
        const snapped = snapPointForNode(
          n,
          mouseWorld.x - drag.offsetX,
          mouseWorld.y - drag.offsetY,
          null,
        );
        n.x = snapped.x;
        n.y = snapped.y;
      }
    } else if (drag.type === "multi-node") {
      const dx = mouseWorld.x - drag.startWorld.x;
      const dy = mouseWorld.y - drag.startWorld.y;
      const exclude = new Set(drag.startPositions.keys());
      let anchor = getNodeById(primarySelectedNodeId);
      if (!anchor || !drag.startPositions.has(anchor.id)) {
        const firstId = drag.startPositions.keys().next().value;
        anchor = getNodeById(firstId);
      }
      let extraX = 0;
      let extraY = 0;
      if (anchor) {
        const p0 = drag.startPositions.get(anchor.id);
        const snapped = snapPointForNode(
          anchor,
          p0.x + dx,
          p0.y + dy,
          exclude,
        );
        extraX = snapped.x - (p0.x + dx);
        extraY = snapped.y - (p0.y + dy);
      }
      for (const [id, p] of drag.startPositions) {
        const n = getNodeById(id);
        if (n && !n.locked) {
          n.x = p.x + dx + extraX;
          n.y = p.y + dy + extraY;
        }
      }
    } else if (drag.type === "resize-comment") {
      const n = getNodeById(drag.nodeId);
      if (n) {
        n.fields.w = Math.max(120, drag.startW + (mouseWorld.x - drag.startWorld.x));
        n.fields.h = Math.max(70, drag.startH + (mouseWorld.y - drag.startWorld.y));
        n.layout();
      }
    } else if (drag.type === "pan") {
      view.x = drag.startView.x + (mouse.x - drag.startScreen.x);
      view.y = drag.startView.y + (mouse.y - drag.startScreen.y);
    }
  }
  updateCursor();
});

canvas.addEventListener("mousedown", function (e) {
  hideContextMenu();

  // --- Pan triggers (MMB / Space+LMB / RMB) ---
  if (e.button === 1 || (e.button === 0 && spaceDown) || e.button === 2) {
    e.preventDefault();
    drag = {
      type: "pan",
      startView: { x: view.x, y: view.y },
      startScreen: { x: e.clientX, y: e.clientY },
      moved: false,
      isRMB: e.button === 2,
    };
    updateCursor();
    return;
  }
  if (e.button !== 0) return;

  // --- Minimap click-to-navigate ---
  const mmWorld = minimapWorldAt(e.clientX, e.clientY);
  if (mmWorld) {
    centerViewOnWorld(mmWorld.x, mmWorld.y);
    return;
  }

  // --- Comment resize handle ---
  const resizeComment = commentResizeTargetAt(mouseWorld.x, mouseWorld.y);
  if (resizeComment) {
    selectOnly(resizeComment.id);
    drag = {
      type: "resize-comment",
      nodeId: resizeComment.id,
      startW: resizeComment.w,
      startH: resizeComment.h,
      startWorld: { x: mouseWorld.x, y: mouseWorld.y },
      startScreen: { x: e.clientX, y: e.clientY },
      moved: false,
    };
    updateCursor();
    return;
  }

  const pinHit = pinAt(mouseWorld.x, mouseWorld.y);
  if (pinHit) {
    if (pinHit.side === "in") {
      const existing = connections.findIndex(
        (c) => c.toNodeId === pinHit.nodeId && c.toPin === pinHit.index,
      );
      if (existing !== -1) {
        const c = connections[existing];
        connections.splice(existing, 1);
        drag = {
          type: "wire",
          fromNodeId: c.fromNodeId,
          fromSide: "out",
          fromIndex: c.fromPin,
          startScreen: { x: e.clientX, y: e.clientY },
          moved: false,
        };
        updateCursor();
        return;
      }
    }
    drag = {
      type: "wire",
      fromNodeId: pinHit.nodeId,
      fromSide: pinHit.side,
      fromIndex: pinHit.index,
      startScreen: { x: e.clientX, y: e.clientY },
      moved: false,
    };
    updateCursor();
    return;
  }

  const knot = e.shiftKey
    ? null
    : rerouteWireSourceAt(mouseWorld.x, mouseWorld.y);
  if (knot) {
    selectOnly(knot.id); // a plain click still selects it (e.g. to delete)
    drag = {
      type: "wire",
      fromNodeId: knot.id,
      fromSide: "out",
      fromIndex: 0,
      startScreen: { x: e.clientX, y: e.clientY },
      moved: false,
    };
    updateCursor();
    return;
  }

  const node = nodeAt(mouseWorld.x, mouseWorld.y);
  if (node) {
    if (e.shiftKey) {
      toggleSelect(node.id);
    } else if (!selectedNodeIds.has(node.id)) {
      selectOnly(node.id);
    } else {
      // Already selected — keep selection; just promote to primary
      primarySelectedNodeId = node.id;
      refreshNodeDetails();
    }

    // Bring to front
    if (
      typeof getSetting !== "function" ||
      getSetting("bringToFrontOnSelect") !== false
    ) {
      const idx = nodes.indexOf(node);
      if (idx !== -1 && idx !== nodes.length - 1) {
        nodes.splice(idx, 1);
        nodes.push(node);
      }
    }

    if (node.locked) {
      updateCursor();
      return;
    }

    // Drag: if a multi-selection includes this node, drag all selected nodes;
    // otherwise drag just this one. Comments additionally pull in every node
    // they fully enclose (recursively), so group boxes move as a unit.
    const rootIds = new Set();
    if (selectedNodeIds.has(node.id) && selectedNodeIds.size > 1) {
      for (const id of selectedNodeIds) rootIds.add(id);
    } else {
      rootIds.add(node.id);
    }
    const moveIds = collectDragNodes(nodes, rootIds);

    if (moveIds.size > 1) {
      const startPositions = new Map();
      for (const id of moveIds) {
        const sn = getNodeById(id);
        if (sn) startPositions.set(id, { x: sn.x, y: sn.y });
      }
      drag = {
        type: "multi-node",
        startWorld: { x: mouseWorld.x, y: mouseWorld.y },
        startScreen: { x: e.clientX, y: e.clientY },
        startPositions,
        moved: false,
      };
    } else {
      drag = {
        type: "node",
        nodeId: node.id,
        offsetX: mouseWorld.x - node.x,
        offsetY: mouseWorld.y - node.y,
        startScreen: { x: e.clientX, y: e.clientY },
        moved: false,
      };
    }
    updateCursor();
    return;
  }

  // --- Empty canvas ---
  // Plain LMB drag = box-select (additive when Shift is held);
  // a click without drag deselects (or, with Shift, leaves selection alone).
  drag = {
    type: "rubberband",
    startWorld: { x: mouseWorld.x, y: mouseWorld.y },
    startScreen: { x: e.clientX, y: e.clientY },
    moved: false,
    additive: e.shiftKey,
  };
  updateCursor();
});

window.addEventListener("mouseup", function (e) {
  if (!drag) return;

  if (drag.type === "wire") {
    const target = wireTargetAt(mouseWorld.x, mouseWorld.y, drag.fromSide);
    if (target) {
      tryConnect(
        drag.fromNodeId,
        drag.fromSide,
        drag.fromIndex,
        target.nodeId,
        target.side,
        target.index,
      );
    } else if (drag.moved) {
      showAddNodeMenu(e.clientX, e.clientY, mouseWorld.x, mouseWorld.y, drag);
    }
  } else if (drag.type === "rubberband") {
    if (drag.moved) {
      const x1 = Math.min(drag.startWorld.x, mouseWorld.x);
      const y1 = Math.min(drag.startWorld.y, mouseWorld.y);
      const x2 = Math.max(drag.startWorld.x, mouseWorld.x);
      const y2 = Math.max(drag.startWorld.y, mouseWorld.y);
      if (!drag.additive) {
        selectedNodeIds.clear();
        primarySelectedNodeId = null;
      }
      for (const n of nodes) {
        if (n.x + n.w >= x1 && n.x <= x2 && n.y + n.h >= y1 && n.y <= y2) {
          selectedNodeIds.add(n.id);
          primarySelectedNodeId = n.id;
        }
      }
      refreshNodeDetails();
      refreshCollapseButton();
    } else if (!drag.additive) {
      // Plain click on empty canvas (no movement) → deselect
      selectOnly(null);
    }
  } else if (drag.type === "pan") {
    if (drag.isRMB && !drag.moved) {
      const pinHit = pinAt(mouseWorld.x, mouseWorld.y, true);
      const node = nodeAt(mouseWorld.x, mouseWorld.y);
      const wireFirst =
        !node || commentBodyAllowsWire(node, mouseWorld.x, mouseWorld.y);
      const conn = wireFirst ? connectionAt(mouseWorld.x, mouseWorld.y) : null;
      if (pinHit) {
        showPinContextMenu(e.clientX, e.clientY, pinHit);
      } else if (node && !conn) {
        showNodeContextMenu(e.clientX, e.clientY, node);
      } else if (conn) {
        showConnectionContextMenu(
          e.clientX,
          e.clientY,
          conn,
          mouseWorld.x,
          mouseWorld.y,
        );
      } else {
        showAddNodeMenu(e.clientX, e.clientY, mouseWorld.x, mouseWorld.y);
      }
    }
  }

  drag = null;
  clearDragGuides();
  updateCursor();
  debouncedSaveHistory();
});

// Suppress the browser's native context menu over the graph area and custom
// menu. Registered in the capture phase so the default menu cannot slip
// through when right-clicking the custom menu itself.
function isNativeContextMenuTarget(target) {
  if (!target || target.nodeType !== 1) return false;
  return (
    target === canvas ||
    target.id === "graph-canvas" ||
    !!target.closest("#context-menu, #graphpanel")
  );
}

document.addEventListener(
  "contextmenu",
  function (e) {
    if (isNativeContextMenuTarget(e.target)) e.preventDefault();
  },
  true,
);

// Double-click: enter function graph if on a function_call node
canvas.addEventListener("dblclick", function (e) {
  const wp = screenToWorld(e.clientX, e.clientY);
  const node = nodeAt(wp.x, wp.y);
  const overWire = commentBodyAllowsWire(node, wp.x, wp.y)
    ? connectionAt(wp.x, wp.y)
    : null;
  if (node && !overWire) {
    if (node.type === "function_call" && node.funcId) {
      enterFunctionGraph(node.funcId);
    } else if (node.type === "comment") {
      const t = prompt("Comment text:", node.fields.text || "");
      if (t !== null) {
        node.fields.text = t;
        refreshNodeDetails();
        debouncedSaveHistory();
      }
    }
    return;
  }

  const conn = connectionAt(wp.x, wp.y);
  if (conn) {
    if (
      typeof getSetting === "function" &&
      getSetting("doubleClickInsertReroute") === false
    )
      return;
    insertRerouteIntoConnection(conn, wp.x, wp.y);
  }
});

// ----- Wheel zoom -----
function zoomLimits() {
  if (typeof getSetting !== "function") return { min: 0.2, max: 3 };
  const min = Number(getSetting("zoomMin")) || 0.2;
  const max = Math.max(min + 0.05, Number(getSetting("zoomMax")) || 3);
  return { min, max };
}
const ZOOM_MIN = 0.2,
  ZOOM_MAX = 3.0;
canvas.addEventListener(
  "wheel",
  function (e) {
    e.preventDefault();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    if (e.deltaMode === 2) dy *= 100;
    const speed =
      typeof getSetting === "function"
        ? Number(getSetting("wheelZoomSpeed")) || 1
        : 1;
    const factor = Math.exp(-dy * 0.0015 * speed);

    const limits = zoomLimits();
    const beforeWorld = screenToWorld(e.clientX, e.clientY);
    view.zoom = Math.max(
      limits.min,
      Math.min(limits.max, view.zoom * factor),
    );
    const afterScreen = {
      x: beforeWorld.x * view.zoom + view.x,
      y: beforeWorld.y * view.zoom + view.y,
    };
    view.x += e.clientX - afterScreen.x;
    view.y += e.clientY - afterScreen.y;
  },
  { passive: false },
);

function resetView() {
  view.zoom = 1;
  view.x = 0;
  view.y = 0;
}

function fitToContent() {
  if (nodes.length === 0) {
    resetView();
    return;
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + n.w > maxX) maxX = n.x + n.w;
    if (n.y + n.h > maxY) maxY = n.y + n.h;
  }
  const pad = 40;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const boxW = maxX - minX,
    boxH = maxY - minY;

  const visX0 = 200;
  const visY0 = 32 + 24;
  const visW = Math.max(200, w - 200 - 240);
  const visH = Math.max(200, h - visY0);

  const limits = zoomLimits();
  const z = Math.min(visW / boxW, visH / boxH, limits.max);
  view.zoom = Math.max(limits.min, z);
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  view.x = visX0 + visW / 2 - cx * view.zoom;
  view.y = visY0 + visH / 2 - cy * view.zoom;
}

// ----- Keyboard -----
window.addEventListener("keydown", function (e) {
  if (e.code === "Space") {
    spaceDown = true;
    updateCursor();
  }
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  const settingsModal = document.getElementById("settings-modal");
  if (settingsModal && !settingsModal.classList.contains("hidden")) return;

  // View / organisation shortcuts (Alt-based so they do not clash with typing).
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    const key = e.key.toLowerCase();
    if (key === "g") {
      toggleSnapToGrid();
      e.preventDefault();
      return;
    }
    if (key === "l") {
      toggleLockSelection();
      e.preventDefault();
      return;
    }
    const alignMap = {
      arrowleft: "left",
      arrowright: "right",
      arrowup: "top",
      arrowdown: "bottom",
      h: "center-h",
      v: "center-v",
    };
    if (e.shiftKey && (key === "h" || key === "v")) {
      distributeSelection(key === "h" ? "h" : "v");
      e.preventDefault();
      return;
    }
    if (alignMap[key]) {
      alignSelection(alignMap[key]);
      e.preventDefault();
      return;
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
    autoArrangeSelection();
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "e") {
    if (typeof toggleEquationPanel === "function") toggleEquationPanel();
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "t") {
    if (typeof runAllTests === "function") runAllTests();
    e.preventDefault();
    return;
  }
  if (e.key === "F10") {
    if (typeof traceResume === "function") traceResume("stepOver");
    e.preventDefault();
    return;
  }
  if (e.key === "F11") {
    if (typeof traceResume === "function") traceResume("stepInto");
    e.preventDefault();
    return;
  }
  if (e.key === "F5") {
    if (typeof traceResume === "function") traceResume("continue");
    e.preventDefault();
    return;
  }

  if (e.ctrlKey && e.key.toLowerCase() === "z") {
    if (e.shiftKey) redo();
    else undo();
    e.preventDefault();
    return;
  }
  if (e.ctrlKey && e.key.toLowerCase() === "y") {
    redo();
    e.preventDefault();
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
    copySelection();
    if (selectedNodeIds.size) {
      deleteSelected();
      debouncedSaveHistory();
    }
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
    copySelection();
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
    pasteFromClipboard(mouseWorld.x, mouseWorld.y);
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
    duplicateSelection();
    e.preventDefault();
    return;
  }

  if (e.key === "Delete" || e.key === "Backspace") {
    if (selectedNodeIds.size > 0) {
      deleteSelected();
      debouncedSaveHistory();
    }
  }
  if (e.key === "Escape") {
    hideContextMenu();
    drag = null;
    clearDragGuides();
    updateCursor();
  }
  if (e.key === "f" || e.key === "F" || e.key === "Home") {
    e.preventDefault();
    fitToContent();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "0") {
    e.preventDefault();
    resetView();
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === "a" || e.key === "A")) {
    e.preventDefault();
    selectedNodeIds.clear();
    for (const n of nodes) selectedNodeIds.add(n.id);
    primarySelectedNodeId = nodes.length ? nodes[nodes.length - 1].id : null;
    refreshNodeDetails();
    refreshCollapseButton();
  }
});
window.addEventListener("keyup", function (e) {
  if (e.code === "Space") {
    spaceDown = false;
    updateCursor();
  }
});

// ============================================================
// CONTEXT MENU
// ============================================================

function showAddNodeMenu(screenX, screenY, worldX, worldY, dragContext) {
  const menu = document.getElementById("context-menu");
  menu.innerHTML = "";

  let filterPinType = null;
  let filterPinDef = null;
  let filterPinSide = null; // the side on the *new* node we are looking to connect to

  if (dragContext && dragContext.type === "wire") {
    const fromNode = getNodeById(dragContext.fromNodeId);
    if (fromNode) {
      const fromDef = fromNode.def();
      const pinDef = fromDef[dragContext.fromSide][dragContext.fromIndex];
      if (pinDef) {
        filterPinType = pinDef.type;
        filterPinDef = pinDef;
        filterPinSide = dragContext.fromSide === "out" ? "in" : "out";
      }
    }
  }

  const search = document.createElement("input");
  search.type = "text";
  search.className = "context-search";
  search.placeholder = filterPinType ? "Search compatible nodes..." : "Search…";
  menu.appendChild(search);

  const listEl = document.createElement("div");
  listEl.className = "context-list";
  menu.appendChild(listEl);

  function renderList(filter) {
    listEl.innerHTML = "";

    // Pin-scoped actions (drag a data pin into empty space).
    if (
      dragContext &&
      dragContext.type === "wire" &&
      filterPinType &&
      filterPinType !== PIN_EXEC
    ) {
      const header = document.createElement("div");
      header.className = "context-cat";
      header.textContent = "Pin";
      listEl.appendChild(header);

      const promoteRow = document.createElement("div");
      promoteRow.className = "context-item";
      promoteRow.textContent = "Promote to Variable";
      promoteRow.onclick = function () {
        hideContextMenu();
        promotePinToVariable({
          nodeId: dragContext.fromNodeId,
          side: dragContext.fromSide,
          index: dragContext.fromIndex,
        });
      };
      listEl.appendChild(promoteRow);
    }

    // Top actions for the current selection (if any)
    if (!dragContext && selectedNodeIds.size >= 1) {
      const header = document.createElement("div");
      header.className = "context-cat";
      header.textContent = "Selection";
      listEl.appendChild(header);

      const commentRow = document.createElement("div");
      commentRow.className = "context-item";
      commentRow.textContent =
        "Comment Selection (" + selectedNodeIds.size + " nodes)";
      commentRow.onclick = function () {
        hideContextMenu();
        commentSelection();
      };
      listEl.appendChild(commentRow);

      if (selectedNodeIds.size >= 2) {
        const row = document.createElement("div");
        row.className = "context-item";
        row.textContent =
          "Collapse to Function (" + selectedNodeIds.size + " nodes)";
        row.onclick = function () {
          hideContextMenu();
          promptCollapseToFunction();
        };
        listEl.appendChild(row);
      }
    }

    const cats = getNodeCategories();
    const q = (filter || "").toLowerCase();
    for (const [catName, items] of Object.entries(cats)) {
      const filtered = items.filter((it) => {
        if (
          q &&
          !it.title.toLowerCase().includes(q) &&
          !catName.toLowerCase().includes(q)
        )
          return false;
        if (filterPinType && filterPinSide) {
          const def = NODE_DEFS[it.type];
          if (!def || !def[filterPinSide]) return false;
          let hasCompatible = false;
          for (const p of def[filterPinSide]) {
            if (pinTypesCompatible(filterPinDef || filterPinType, p)) {
              hasCompatible = true;
              break;
            }
          }
          if (!hasCompatible) return false;
        }
        return true;
      });
      if (filtered.length === 0) continue;
      const header = document.createElement("div");
      header.className = "context-cat";
      header.textContent = catName;
      header.style.color = categoryColorForName(catName);
      listEl.appendChild(header);
      for (const it of filtered) {
        const row = document.createElement("div");
        row.className = "context-item";
        row.textContent = it.title;
        row.onclick = function () {
          const node = addNode(it.type, worldX - 90, worldY - 20);
          if (filterPinType && filterPinSide) {
            const def = node.def();
            let targetIndex = -1;
            for (let i = 0; i < def[filterPinSide].length; i++) {
              if (pinTypesCompatible(filterPinDef || filterPinType, def[filterPinSide][i])) {
                targetIndex = i;
                break;
              }
            }
            if (targetIndex !== -1) {
              if (dragContext.fromSide === "out") {
                tryConnect(
                  dragContext.fromNodeId,
                  "out",
                  dragContext.fromIndex,
                  node.id,
                  "in",
                  targetIndex,
                );
              } else {
                tryConnect(
                  node.id,
                  "out",
                  targetIndex,
                  dragContext.fromNodeId,
                  "in",
                  dragContext.fromIndex,
                );
              }
            }
          }
          hideContextMenu();
          debouncedSaveHistory();
        };
        listEl.appendChild(row);
      }
    }
    // Variables
    if (variables.length > 0) {
      let vHeaderAdded = false;
      for (const v of variables) {
        for (const kind of ["get", "set", "validated"]) {
          const label =
            (kind === "get"
              ? "Get "
              : kind === "set"
                ? "Set "
                : "Validated Get ") + v.name;
          if (q && !label.toLowerCase().includes(q)) continue;

          if (filterPinType && filterPinSide) {
            const varPin = {
              type: VAR_TYPE_PIN[v.type] || PIN_ANY,
              container: normalizeContainer(v.container),
            };
            if (kind === "get") {
              if (filterPinSide !== "out") continue;
              if (!pinTypesCompatible(filterPinDef || filterPinType, varPin))
                continue;
            } else if (kind === "validated") {
              if (filterPinSide !== "out") continue;
              if (
                !pinTypesCompatible(filterPinDef || filterPinType, varPin) &&
                !pinTypesCompatible(filterPinDef || filterPinType, PIN_BOOLEAN)
              )
                continue;
            } else {
              if (filterPinSide !== "in") continue;
              if (
                filterPinType !== PIN_EXEC &&
                !pinTypesCompatible(filterPinDef || filterPinType, varPin)
              )
                continue;
            }
          }

          if (!vHeaderAdded) {
            const header = document.createElement("div");
            header.className = "context-cat";
            header.textContent = "Variables";
            header.style.color = categoryColorForName("Variables");
            listEl.appendChild(header);
            vHeaderAdded = true;
          }

          const row = document.createElement("div");
          row.className = "context-item";
          row.textContent = label;
          row.onclick = function () {
            const node = addNode(
              kind === "get"
                ? "get_variable"
                : kind === "validated"
                  ? "get_variable_validated"
                  : "set_variable",
              worldX - 90,
              worldY - 20,
              { varId: v.id },
            );
            if (filterPinType && filterPinSide) {
              const def = node.def();
              let targetIndex = -1;
              for (let i = 0; i < def[filterPinSide].length; i++) {
                if (
                  pinTypesCompatible(
                    filterPinDef || filterPinType,
                    def[filterPinSide][i],
                  )
                ) {
                  targetIndex = i;
                  break;
                }
              }
              if (targetIndex !== -1) {
                if (dragContext.fromSide === "out") {
                  tryConnect(
                    dragContext.fromNodeId,
                    "out",
                    dragContext.fromIndex,
                    node.id,
                    "in",
                    targetIndex,
                  );
                } else {
                  tryConnect(
                    node.id,
                    "out",
                    targetIndex,
                    dragContext.fromNodeId,
                    "in",
                    dragContext.fromIndex,
                  );
                }
              }
            }
            hideContextMenu();
            debouncedSaveHistory();
          };
          listEl.appendChild(row);
        }
      }
    }
    // Functions
    if (functions.size > 0) {
      let fHeaderAdded = false;
      for (const fn of functions.values()) {
        const label = "Call " + fn.name;
        if (q && !label.toLowerCase().includes(q)) continue;

        if (filterPinType && filterPinSide) {
          let hasCompatible = false;
          const pins = filterPinSide === "in" ? fn.inputPins : fn.outputPins;
          for (const p of pins) {
            if (pinTypesCompatible(filterPinDef || filterPinType, p)) {
              hasCompatible = true;
              break;
            }
          }
          if (!hasCompatible && filterPinType === PIN_EXEC)
            hasCompatible = true;
          if (!hasCompatible) continue;
        }

        if (!fHeaderAdded) {
          const header = document.createElement("div");
          header.className = "context-cat";
          header.textContent = "Functions";
          header.style.color = categoryColorForName("Functions");
          listEl.appendChild(header);
          fHeaderAdded = true;
        }

        const row = document.createElement("div");
        row.className = "context-item";
        row.textContent = label;
        row.onclick = function () {
          const node = addNode("function_call", worldX - 90, worldY - 20, {
            funcId: fn.id,
          });
          if (filterPinType && filterPinSide) {
            const def = node.def();
            let targetIndex = -1;
            for (let i = 0; i < def[filterPinSide].length; i++) {
              if (
                pinTypesCompatible(
                  filterPinDef || filterPinType,
                  def[filterPinSide][i],
                )
              ) {
                targetIndex = i;
                break;
              }
            }
            if (targetIndex !== -1) {
              if (dragContext.fromSide === "out") {
                tryConnect(
                  dragContext.fromNodeId,
                  "out",
                  dragContext.fromIndex,
                  node.id,
                  "in",
                  targetIndex,
                );
              } else {
                tryConnect(
                  node.id,
                  "out",
                  targetIndex,
                  dragContext.fromNodeId,
                  "in",
                  dragContext.fromIndex,
                );
              }
            }
          }
          hideContextMenu();
          debouncedSaveHistory();
        };
        listEl.appendChild(row);
      }
    }
  }
  renderList("");
  search.addEventListener("input", () => renderList(search.value));

  showContextMenuAt(menu, screenX, screenY);
  setTimeout(() => search.focus(), 10);
}

function showNodeContextMenu(screenX, screenY, node) {
  const menu = document.getElementById("context-menu");
  menu.innerHTML = "";
  const listEl = document.createElement("div");
  listEl.className = "context-list";
  menu.appendChild(listEl);

  const items = [];
  if (selectedNodeIds.size >= 1 && selectedNodeIds.has(node.id)) {
    items.push({
      label: "Comment Selection (" + selectedNodeIds.size + " nodes)",
      action: commentSelection,
    });
  }
  if (selectedNodeIds.size >= 2 && selectedNodeIds.has(node.id)) {
    items.push({
      label: "Collapse to Function (" + selectedNodeIds.size + " nodes)",
      action: promptCollapseToFunction,
    });
  }
  if (node.type === "comment") {
    items.push({
      label: "Edit Text…",
      action: () => {
        const t = prompt("Comment text:", node.fields.text || "");
        if (t !== null) {
          node.fields.text = t;
          refreshNodeDetails();
          debouncedSaveHistory();
        }
      },
    });
  }
  if (node.type === "function_call") {
    items.push({
      label: "Edit Function (open)",
      action: () => enterFunctionGraph(node.funcId),
    });
  }
  if (node.type === "get_variable" || node.type === "get_variable_validated") {
    items.push({
      label:
        node.type === "get_variable_validated"
          ? "Convert to Plain Get"
          : "Convert to Validated Get",
      action: () => toggleValidatedGet(node),
    });
  }
  items.push({
    label: node.locked ? "Unlock Node" : "Lock Node",
    action: () => toggleNodeLock(node),
  });
  items.push({
    label:
      node.fields && node.fields.disabled
        ? "Enable Node (remove bypass)"
        : "Bypass Node",
    action: () => {
      if (node.fields && node.fields.disabled) delete node.fields.disabled;
      else node.fields.disabled = true;
      debouncedSaveHistory();
    },
  });
  if (typeof addTraceMenuItems === "function") addTraceMenuItems(items, node);
  if (
    !node.locked &&
    node.type !== "entry" &&
    node.type !== "function_input" &&
    node.type !== "function_output"
  ) {
    items.push({
      label:
        node.type === "reroute" ? "Delete Reroute (heal wire)" : "Delete",
      action: () => {
        removeNode(node.id);
        refreshNodeDetails();
        refreshCollapseButton();
      },
    });
  }
  items.push({
    label: "Duplicate",
    action: () => {
      const copy = addNode(node.type, node.x + 30, node.y + 30, {
        varId: node.varId,
        funcId: node.funcId,
      });
      Object.assign(copy.fields, node.fields);
      Object.assign(copy.inputDefaults, node.inputDefaults);
      copy.layout();
    },
  });
  items.push({
    label: "Disconnect All",
    action: () => {
      for (let i = connections.length - 1; i >= 0; i--) {
        if (
          connections[i].fromNodeId === node.id ||
          connections[i].toNodeId === node.id
        )
          connections.splice(i, 1);
      }
    },
  });

  for (const it of items) {
    const row = document.createElement("div");
    row.className = "context-item";
    row.textContent = it.label;
    row.onclick = function () {
      it.action();
      hideContextMenu();
    };
    listEl.appendChild(row);
  }

  showContextMenuAt(menu, screenX, screenY);
}

function showPinContextMenu(screenX, screenY, pinHit) {
  const node = getNodeById(pinHit.nodeId);
  if (!node) return;
  if (node.type === "reroute") {
    showNodeContextMenu(screenX, screenY, node);
    return;
  }
  const def = node.def();
  const pin = def[pinHit.side] && def[pinHit.side][pinHit.index];
  if (!pin) {
    showNodeContextMenu(screenX, screenY, node);
    return;
  }

  const menu = document.getElementById("context-menu");
  menu.innerHTML = "";
  const listEl = document.createElement("div");
  listEl.className = "context-list";
  menu.appendChild(listEl);

  const header = document.createElement("div");
  header.className = "context-cat";
  header.textContent =
    (pinHit.side === "in" ? "Input" : "Output") +
    " pin: " +
    (pin.name || pinTypeLabel(pin)) +
    " · " +
    pinTypeLabel(pin);
  listEl.appendChild(header);

  const items = [];
  if (pin.type !== PIN_EXEC && !node.locked) {
    items.push({
      label: "Promote to Variable",
      action: () => promotePinToVariable(pinHit),
    });
  }
  items.push({
    label: "Disconnect Pin",
    action: () => {
      if (pinHit.side === "out")
        removeConnectionsFrom(pinHit.nodeId, pinHit.index);
      else removeConnectionsTo(pinHit.nodeId, pinHit.index);
      debouncedSaveHistory();
    },
  });
  items.push({
    label: node.locked ? "Unlock Node" : "Lock Node",
    action: () => toggleNodeLock(node),
  });

  for (const it of items) {
    const row = document.createElement("div");
    row.className = "context-item";
    row.textContent = it.label;
    row.onclick = function () {
      it.action();
      hideContextMenu();
    };
    listEl.appendChild(row);
  }

  showContextMenuAt(menu, screenX, screenY);
}

function showConnectionContextMenu(screenX, screenY, conn, worldX, worldY) {
  const menu = document.getElementById("context-menu");
  menu.innerHTML = "";
  const listEl = document.createElement("div");
  listEl.className = "context-list";
  menu.appendChild(listEl);

  const header = document.createElement("div");
  header.className = "context-cat";
  header.textContent = "Connection";
  listEl.appendChild(header);

  const fromNode = getNodeById(conn.fromNodeId);
  const toNode = getNodeById(conn.toNodeId);
  const fromPin = fromNode && fromNode.def().out[conn.fromPin];
  const toPin = toNode && toNode.def().in[conn.toPin];
  if (fromPin && toPin) {
    const info = pinConnectionInfo(fromPin, toPin);
    const summary = document.createElement("div");
    summary.className = "empty-msg";
    summary.textContent =
      pinTypeLabel(fromPin) +
      " → " +
      pinTypeLabel(toPin) +
      (info.conversion ? "  (auto-convert)" : "");
    listEl.appendChild(summary);
  }

  const items = [
    {
      label: "Add Reroute / Joint Here",
      action: () => insertRerouteIntoConnection(conn, worldX, worldY),
    },
    {
      label: "Delete Connection",
      action: () => {
        const idx = connections.indexOf(conn);
        if (idx !== -1) connections.splice(idx, 1);
        debouncedSaveHistory();
      },
    },
  ];

  for (const it of items) {
    const row = document.createElement("div");
    row.className = "context-item";
    row.textContent = it.label;
    row.onclick = function () {
      it.action();
      hideContextMenu();
    };
    listEl.appendChild(row);
  }

  showContextMenuAt(menu, screenX, screenY);
}

// Insert a reroute node onto an existing wire at a world-space point.
function insertRerouteIntoConnection(conn, wx, wy) {
  const fromNode = getNodeById(conn.fromNodeId);
  const toNode = getNodeById(conn.toNodeId);
  if (!fromNode || !toNode) return null;
  const fromPinDef = fromNode.def().out[conn.fromPin];
  if (!fromPinDef) return null;

  const rerouteNode = addNode("reroute", wx - 8, wy - 8, {
    pinType: fromPinDef.type,
    pinContainer: canonicalPinDescriptor(fromPinDef).container,
  });
  const connIdx = connections.indexOf(conn);
  if (connIdx !== -1) connections.splice(connIdx, 1);
  tryConnect(conn.fromNodeId, "out", conn.fromPin, rerouteNode.id, "in", 0);
  tryConnect(rerouteNode.id, "out", 0, conn.toNodeId, "in", conn.toPin);
  selectOnly(rerouteNode.id);
  debouncedSaveHistory();
  return rerouteNode;
}

// ============================================================
// VARIABLES FROM PINS / VALIDATED GET / LOCKING
// ============================================================

function pinTypeToVariableType(t) {
  if (t === PIN_NUMBER) return VAR_TYPE_NUMBER;
  if (t === PIN_STRING) return VAR_TYPE_STRING;
  if (t === PIN_BOOLEAN) return VAR_TYPE_BOOLEAN;
  return VAR_TYPE_ANY;
}

function promotedVariableBaseName(node, pin) {
  const base = node.type === "reroute" ? "joint" : node.displayTitle();
  const suffix = pin.name ? "_" + pin.name : "";
  return String(base)
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "") + suffix;
}

// UE5-style "Promote to Variable":
//  • from a data input pin → insert a Get wired into that pin.
//  • from a data output pin → insert a Set fed by the pin (exec re-routed
//    through it) and redirect existing consumers to a new Get.
function promotePinToVariable(pinHit) {
  const node = getNodeById(pinHit.nodeId);
  if (!node || node.type === "reroute" || node.locked) {
    if (node && node.locked) toast("Unlock the node before promoting its pins");
    return null;
  }
  const def = node.def();
  const pin = def[pinHit.side] && def[pinHit.side][pinHit.index];
  if (!pin || pin.type === PIN_EXEC) return null;

  const varType = pinTypeToVariableType(pin.type);
  const spec = variableSpecFromPin(pin) || {
    type: varType,
    container: "single",
  };
  // Promoting inside a function graph creates a local variable (UE5 parity).
  const inFunctionGraph =
    typeof currentGraph !== "undefined" &&
    currentGraph &&
    currentGraph !== mainGraph;
  const variable = createVariableOfType(
    spec.type,
    promotedVariableBaseName(node, pin),
    spec.container,
    inFunctionGraph ? VAR_SCOPE_GRAPH : VAR_SCOPE_GLOBAL,
    inFunctionGraph ? currentGraph.id : null,
  );

  if (pinHit.side === "in") {
    const pinPos = node.pinPos("in", pinHit.index);
    const getNode = addNode(
      "get_variable",
      node.x - 220,
      pinPos.y - 11,
      { varId: variable.id },
    );
    getNode.layout();
    tryConnect(getNode.id, "out", 0, node.id, "in", pinHit.index);
    selectOnly(getNode.id);
  } else {
    const pinPos = node.pinPos("out", pinHit.index);
    // Snapshot consumers before wiring the Set node into this same pin.
    const consumers = connections.filter(
      (c) => c.fromNodeId === node.id && c.fromPin === pinHit.index,
    );
    const setNode = addNode(
      "set_variable",
      node.x + node.w + 70,
      pinPos.y - 11,
      { varId: variable.id },
    );
    setNode.layout();

    const setDef = setNode.def();
    const valueIdx = setDef.in.findIndex((p) => p.name === "value");
    if (valueIdx !== -1)
      tryConnect(node.id, "out", pinHit.index, setNode.id, "in", valueIdx);

    // Re-route the owning node's exec output through the Set node, if any.
    const execOutIdx = def.out.findIndex((p) => p.type === PIN_EXEC);
    if (execOutIdx !== -1) {
      const existingExec = connections.find(
        (c) => c.fromNodeId === node.id && c.fromPin === execOutIdx,
      );
      if (existingExec) {
        const targetNodeId = existingExec.toNodeId;
        const targetPin = existingExec.toPin;
        const existingIdx = connections.indexOf(existingExec);
        if (existingIdx !== -1) connections.splice(existingIdx, 1);
        tryConnect(node.id, "out", execOutIdx, setNode.id, "in", 0);
        tryConnect(setNode.id, "out", 0, targetNodeId, "in", targetPin);
      } else {
        tryConnect(node.id, "out", execOutIdx, setNode.id, "in", 0);
      }
    }

    // Redirect consumers of the original output pin to a fresh Get.
    const getNode = addNode(
      "get_variable",
      setNode.x + setNode.w + 70,
      pinPos.y - 11,
      { varId: variable.id },
    );
    getNode.layout();
    for (const c of consumers) {
      const idx = connections.indexOf(c);
      if (idx !== -1) connections.splice(idx, 1);
      tryConnect(getNode.id, "out", 0, c.toNodeId, "in", c.toPin);
    }
    selectOnly(getNode.id);
  }

  refreshVariablePanel();
  refreshNodeDetails();
  debouncedSaveHistory();
  toast('Promoted to variable "' + variable.name + '"');
  return variable;
}

function toggleValidatedGet(node) {
  if (!node) return;
  if (node.locked) {
    toast("Unlock the node before converting it");
    return;
  }
  if (node.type === "get_variable") {
    // The value pin stays at index 0, so existing wires remain valid.
    node.type = "get_variable_validated";
  } else if (node.type === "get_variable_validated") {
    removeConnectionsFrom(node.id, 1);
    node.type = "get_variable";
  } else {
    return;
  }
  node.layout();
  refreshNodeDetails();
  debouncedSaveHistory();
  toast(
    node.type === "get_variable_validated"
      ? "Converted to Validated Get"
      : "Converted to plain Get",
  );
}

function toggleNodeLock(node) {
  if (!node) return;
  node.locked = !node.locked;
  refreshNodeDetails();
  debouncedSaveHistory();
  toast(node.locked ? "Node locked" : "Node unlocked");
}

function toggleLockSelection() {
  const selected = Array.from(selectedNodeIds)
    .map(getNodeById)
    .filter(Boolean);
  if (selected.length === 0) return;
  const lock = !selected.every((n) => n.locked);
  for (const n of selected) n.locked = lock;
  refreshNodeDetails();
  debouncedSaveHistory();
  toast(lock ? "Locked " + selected.length + " node(s)" : "Unlocked selection");
}

// ============================================================
// ALIGNMENT / DISTRIBUTION / AUTO-ARRANGE
// ============================================================

function alignmentTargets() {
  return Array.from(selectedNodeIds)
    .map(getNodeById)
    .filter((n) => n && !n.locked);
}

function alignSelection(mode) {
  const sel = alignmentTargets();
  if (sel.length < 2) {
    toast("Select at least two unlocked nodes to align");
    return;
  }
  const minX = Math.min(...sel.map((n) => n.x));
  const maxX = Math.max(...sel.map((n) => n.x + n.w));
  const minY = Math.min(...sel.map((n) => n.y));
  const maxY = Math.max(...sel.map((n) => n.y + n.h));
  for (const n of sel) {
    if (mode === "left") n.x = minX;
    else if (mode === "right") n.x = maxX - n.w;
    else if (mode === "center-h") n.x = (minX + maxX) / 2 - n.w / 2;
    else if (mode === "top") n.y = minY;
    else if (mode === "bottom") n.y = maxY - n.h;
    else if (mode === "center-v") n.y = (minY + maxY) / 2 - n.h / 2;
  }
  debouncedSaveHistory();
}

function distributeSelection(axis) {
  const sel = alignmentTargets();
  if (sel.length < 3) {
    toast("Select at least three unlocked nodes to distribute");
    return;
  }
  if (axis === "h") {
    sel.sort((a, b) => a.x - b.x);
    const first = sel[0];
    const last = sel[sel.length - 1];
    const span = last.x + last.w - first.x;
    const total = sel.reduce((sum, n) => sum + n.w, 0);
    const gap = (span - total) / (sel.length - 1);
    let cursor = first.x;
    for (const n of sel) {
      n.x = cursor;
      cursor += n.w + gap;
    }
  } else {
    sel.sort((a, b) => a.y - b.y);
    const first = sel[0];
    const last = sel[sel.length - 1];
    const span = last.y + last.h - first.y;
    const total = sel.reduce((sum, n) => sum + n.h, 0);
    const gap = (span - total) / (sel.length - 1);
    let cursor = first.y;
    for (const n of sel) {
      n.y = cursor;
      cursor += n.h + gap;
    }
  }
  debouncedSaveHistory();
}

// Layered left-to-right auto-layout based on connection dependencies.
function autoArrangeSelection() {
  const useSelection = selectedNodeIds.size > 0;
  const subset = (useSelection ? Array.from(selectedNodeIds).map(getNodeById) : nodes)
    .filter((n) => n && n.type !== "comment" && !n.locked);
  if (subset.length === 0) return;

  const ids = new Set(subset.map((n) => n.id));
  const incoming = new Map();
  const outgoing = new Map();
  for (const n of subset) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const c of connections) {
    if (!ids.has(c.fromNodeId) || !ids.has(c.toNodeId)) continue;
    if (c.fromNodeId === c.toNodeId) continue;
    outgoing.get(c.fromNodeId).push(c.toNodeId);
    incoming.get(c.toNodeId).push(c.fromNodeId);
  }

  // Kahn topological pass to assign longest-path layers.
  const depth = new Map();
  const indegree = new Map();
  for (const n of subset) {
    indegree.set(n.id, incoming.get(n.id).length);
    depth.set(n.id, 0);
  }
  const queue = subset
    .filter((n) => indegree.get(n.id) === 0)
    .map((n) => n.id);
  let processed = 0;
  while (queue.length) {
    const id = queue.shift();
    processed++;
    for (const next of outgoing.get(id)) {
      depth.set(next, Math.max(depth.get(next), depth.get(id) + 1));
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  if (processed < subset.length) {
    // Cycle leftovers: attach them after everything else.
    const maxDepth = Math.max(0, ...Array.from(depth.values()));
    for (const n of subset)
      if (indegree.get(n.id) > 0 && depth.get(n.id) === 0)
        depth.set(n.id, maxDepth + 1);
  }

  const layers = [];
  for (const n of subset) {
    const d = depth.get(n.id) || 0;
    if (!layers[d]) layers[d] = [];
    layers[d].push(n);
  }
  for (let i = 0; i < layers.length; i++) {
    if (!layers[i]) layers[i] = [];
    layers[i].sort((a, b) => a.y - b.y);
  }

  const startX = Math.min(...subset.map((n) => n.x));
  const startY = Math.min(...subset.map((n) => n.y));
  const colGap = 80;
  const rowGap = 26;
  let cursorX = startX;
  for (const layer of layers) {
    let maxW = 0;
    let cursorY = startY;
    for (const n of layer) {
      n.x = cursorX;
      n.y = cursorY;
      cursorY += n.h + rowGap;
      maxW = Math.max(maxW, n.w);
    }
    cursorX += maxW + colGap;
  }

  debouncedSaveHistory();
  toast(
    "Auto arranged " + subset.length + " node(s) in " + layers.length + " layers",
  );
}

function toggleSnapToGrid() {
  const next = !getSetting("snapToGrid");
  setSetting("snapToGrid", next);
  toast("Snap to grid " + (next ? "enabled" : "disabled"));
}

// Un-hides the menu, measures it after layout, then clamps it inside the
// viewport so it can never be cut off at the right/bottom edges.
function showContextMenuAt(menu, screenX, screenY) {
  menu.classList.remove("hidden");
  const margin = 8;
  const rect = menu.getBoundingClientRect();
  const left = Math.max(
    margin,
    Math.min(screenX, window.innerWidth - rect.width - margin),
  );
  const top = Math.max(
    margin,
    Math.min(screenY, window.innerHeight - rect.height - margin),
  );
  menu.style.left = left + "px";
  menu.style.top = top + "px";
}

function hideContextMenu() {
  const menu = document.getElementById("context-menu");
  if (menu) menu.classList.add("hidden");
}

document.addEventListener("mousedown", function (e) {
  const menu = document.getElementById("context-menu");
  if (!menu || menu.classList.contains("hidden")) return;
  if (!menu.contains(e.target)) hideContextMenu();
});

// ============================================================
// COLLAPSE TO FUNCTION (UI wrapper)
// ============================================================

function promptCollapseToFunction() {
  if (selectedNodeIds.size < 1) return;
  const suggested = "Func" + (functions.size + 1);
  const name = prompt("Function name:", suggested);
  if (name === null) return;
  const result = collapseToFunction(
    currentGraph,
    selectedNodeIds,
    name || suggested,
  );
  if (!result.ok) {
    alert(result.error);
    return;
  }
  selectedNodeIds.clear();
  selectedNodeIds.add(result.callNodeId);
  primarySelectedNodeId = result.callNodeId;
  refreshNodeDetails();
  refreshCollapseButton();
  refreshFunctionPanel();
}

// Creates a comment box sized around the current selection. Contained nodes
// are adopted geometrically, so the new box can immediately drag them around.
function commentSelection() {
  if (selectedNodeIds.size === 0) return;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const id of selectedNodeIds) {
    const n = getNodeById(id);
    if (!n) continue;
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  if (!Number.isFinite(minX)) return;

  const padX = 28;
  const padTop = 34;
  const padBottom = 24;
  const comment = addNode("comment", minX - padX, minY - padTop);
  comment.fields.w = Math.max(120, maxX - minX + padX * 2);
  comment.fields.h = Math.max(70, maxY - minY + padTop + padBottom);
  comment.layout();

  selectOnly(comment.id);
  debouncedSaveHistory();
}

// Removes selected comment boxes without touching the nodes they enclosed.
function ungroupSelection() {
  const comments = Array.from(selectedNodeIds)
    .map(getNodeById)
    .filter((n) => n && n.type === "comment");
  if (comments.length === 0) {
    toast("Select one or more comment boxes to ungroup");
    return;
  }
  for (const c of comments) removeNode(c.id);
  refreshNodeDetails();
  refreshCollapseButton();
  debouncedSaveHistory();
  toast("Ungrouped " + comments.length + " comment box(es)");
}

function refreshCollapseButton() {
  const btn = document.getElementById("btn-collapse");
  if (!btn) return;
  btn.disabled = selectedNodeIds.size < 1;
  btn.textContent =
    selectedNodeIds.size > 0
      ? "Collapse (" + selectedNodeIds.size + ")"
      : "Collapse";
}

// ============================================================
// LIBRARY PANEL
// ============================================================

let libraryRefreshFn = null;

function initLibraryPanel() {
  const list = document.getElementById("library-list");
  const search = document.getElementById("library-search");
  function refresh() {
    const q = (search.value || "").toLowerCase();
    list.innerHTML = "";
    const cats = getNodeCategories();
    for (const [catName, items] of Object.entries(cats)) {
      const filtered = items.filter(
        (it) =>
          !q ||
          it.title.toLowerCase().includes(q) ||
          catName.toLowerCase().includes(q),
      );
      if (filtered.length === 0) continue;
      const header = document.createElement("div");
      header.className = "lib-cat";
      header.textContent = catName;
      header.style.color = categoryColorForName(catName);
      list.appendChild(header);
      for (const it of filtered) {
        const row = document.createElement("div");
        row.className = "lib-item";
        row.textContent = it.title;
        row.onclick = function () {
          const center = screenToWorld(w / 2, h / 2);
          const node = addNode(it.type, center.x - 90, center.y - 20);
          selectOnly(node.id);
        };
        list.appendChild(row);
      }
    }
  }
  search.addEventListener("input", refresh);
  libraryRefreshFn = refresh;
  refresh();
}

function placeVariableNode(kind, varId) {
  const center = screenToWorld(w / 2, h / 2);
  const node = addNode(
    kind === "get" ? "get_variable" : "set_variable",
    center.x - 90,
    center.y - 20,
    { varId },
  );
  selectOnly(node.id);
}

function placeFunctionCall(funcId) {
  const center = screenToWorld(w / 2, h / 2);
  const node = addNode("function_call", center.x - 90, center.y - 30, {
    funcId,
  });
  selectOnly(node.id);
}

// ============================================================
// NODE DETAILS PANEL
// ============================================================

function refreshNodeDetails() {
  const panel = document.getElementById("node-details");
  if (!panel) return;
  panel.innerHTML = "";

  if (typeof onEditorSelectionChanged === "function")
    onEditorSelectionChanged();

  if (selectedNodeIds.size === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-msg";
    empty.textContent = "Nothing selected.";
    panel.appendChild(empty);
    return;
  }

  if (selectedNodeIds.size > 1) {
    const heading = document.createElement("div");
    heading.className = "details-heading";
    heading.textContent = selectedNodeIds.size + " nodes selected";
    panel.appendChild(heading);

    const hint = document.createElement("div");
    hint.className = "empty-msg";
    hint.textContent = "Click Collapse to wrap them into a function.";
    panel.appendChild(hint);
    return;
  }

  const id =
    primarySelectedNodeId !== null
      ? primarySelectedNodeId
      : selectedNodeIds.values().next().value;
  const node = getNodeById(id);
  if (!node) return;

  const def = node.def();

  const heading = document.createElement("div");
  heading.className = "details-heading";
  heading.textContent = node.displayTitle();
  panel.appendChild(heading);

  // Variable picker
  if (NODE_DEFS[node.type] && NODE_DEFS[node.type].isVariableNode) {
    const wrap = document.createElement("div");
    wrap.className = "field-row";
    const label = document.createElement("span");
    label.className = "field-label";
    label.textContent = "variable";
    const sel = document.createElement("select");
    sel.className = "field-input";
    if (variables.length === 0) {
      const opt = document.createElement("option");
      opt.textContent = "(no variables)";
      opt.disabled = true;
      sel.appendChild(opt);
      sel.disabled = true;
    } else {
      for (const v of variables) {
        const opt = document.createElement("option");
        opt.value = String(v.id);
        opt.textContent = v.name;
        if (v.id === node.varId) opt.selected = true;
        sel.appendChild(opt);
      }
    }
    sel.onchange = () => {
      node.varId = parseInt(sel.value, 10);
      node.layout();
      refreshNodeDetails();
    };
    wrap.appendChild(label);
    wrap.appendChild(sel);
    panel.appendChild(wrap);

    // Editing the referenced variable here propagates everywhere (UE5 parity).
    const v = getVariableById(node.varId);
    if (v) {
      panel.appendChild(
        makeFieldRow(
          "type",
          { kind: "select", options: variableTypeOptions() },
          v.type,
          (next) => setVariableType(v.id, next),
        ),
      );
      panel.appendChild(
        makeFieldRow(
          "container",
          {
            kind: "select",
            options: CONTAINER_TYPES.map((c) => ({
              value: c.id,
              label: c.label,
            })),
          },
          normalizeContainer(v.container),
          (next) => setVariableContainer(v.id, next),
        ),
      );
      const scopeRow = document.createElement("div");
      scopeRow.className = "field-row";
      const scopeLbl = document.createElement("span");
      scopeLbl.className = "field-label";
      scopeLbl.textContent = "scope";
      const scopeVal = document.createElement("span");
      scopeVal.className = "scope-chip";
      scopeVal.style.marginLeft = "0";
      scopeVal.textContent = isLocalVariable(v)
        ? "local → " + v.graphId
        : "global";
      scopeRow.appendChild(scopeLbl);
      scopeRow.appendChild(scopeVal);
      panel.appendChild(scopeRow);
    }
  }

  if (node.type === "enum_literal")
    panel.appendChild(makeDataTypePicker(node, "enum"));
  if (node.type === "make_struct" || node.type === "break_struct")
    panel.appendChild(makeDataTypePicker(node, "struct"));
  if (node.type === "switch") panel.appendChild(makeSwitchControls(node));

  // Function picker
  if (NODE_DEFS[node.type] && NODE_DEFS[node.type].isFunctionNode === "call") {
    const wrap = document.createElement("div");
    wrap.className = "field-row";
    const label = document.createElement("span");
    label.className = "field-label";
    label.textContent = "function";
    const sel = document.createElement("select");
    sel.className = "field-input";
    if (functions.size === 0) {
      const opt = document.createElement("option");
      opt.textContent = "(no functions)";
      opt.disabled = true;
      sel.appendChild(opt);
      sel.disabled = true;
    } else {
      for (const fn of functions.values()) {
        const opt = document.createElement("option");
        opt.value = String(fn.id);
        opt.textContent = fn.name;
        if (fn.id === node.funcId) opt.selected = true;
        sel.appendChild(opt);
      }
    }
    sel.onchange = () => {
      node.funcId = parseInt(sel.value, 10);
      node.layout();
      refreshNodeDetails();
    };
    wrap.appendChild(label);
    wrap.appendChild(sel);
    panel.appendChild(wrap);

    const editBtn = document.createElement("button");
    editBtn.className = "mini-btn";
    editBtn.textContent = "Open Function";
    editBtn.onclick = () => enterFunctionGraph(node.funcId);
    panel.appendChild(editBtn);
  }

  // plot_graph: series count controls (rendered before per-series fields)
  if (node.type === "plot_graph") {
    panel.appendChild(makePlotSeriesControl(node));
  }
  // Dynamic exec-out count controls
  if (node.type === "sequence") {
    panel.appendChild(makeCountControl(node, "Outputs", 2, 10));
  }
  if (node.type === "switch") {
    panel.appendChild(
      makeCountControl(node, "Cases", 1, switchCaseLimit(node)),
    );
  }

  // Files nodes: the file bound to this node for the session.
  if (FILE_READ_NODES[node.type]) panel.appendChild(makeFileBindingControl(node));

  // Field editors
  if (def.fields) {
    for (const f of def.fields) {
      if (f.hidden) continue;
      panel.appendChild(
        makeFieldRow(f.label, f, node.fields[f.key], (newVal) => {
          node.fields[f.key] = newVal;
        }),
      );
    }
  }

  // Default value editors for unconnected data input pins
  const dataInputs = def.in
    .map((p, idx) => ({ pin: p, idx }))
    .filter((o) => o.pin.type !== PIN_EXEC);
  if (dataInputs.length > 0) {
    const sectionLabel = document.createElement("div");
    sectionLabel.className = "details-subheading";
    sectionLabel.textContent = "Input defaults";
    panel.appendChild(sectionLabel);
    for (const o of dataInputs) {
      const connected = hasConnection(node.id, "in", o.idx);
      const row = makeFieldRow(
        o.pin.name || "(value)",
        pinTypeToFieldKind(o.pin.type),
        node.inputDefaults[o.pin.name],
        (newVal) => {
          node.inputDefaults[o.pin.name] = newVal;
        },
        connected,
      );
      panel.appendChild(row);
    }
  }

  // Math notation — the graph rendered as an equation (see mathnotation.js).
  appendMathNotation(panel, node);

  // Feature-panel sections (implemented by the analysis modules).
  if (typeof appendAnalysisSections === "function")
    appendAnalysisSections(panel, node);
  if (typeof appendTestsSection === "function") appendTestsSection(panel, node);
}

// Renders the selected node's expression as real mathematical notation.
// Purely additive: if the node has no expressible math, nothing is shown.
function appendMathNotation(panel, node) {
  let mml = null;
  try {
    mml = mathNotationForNode(node, currentGraph);
  } catch (e) {
    mml = null; // never let the notation view break the inspector
  }
  if (!mml) return;

  const heading = document.createElement("div");
  heading.className = "details-subheading";
  heading.textContent = "Math notation";
  panel.appendChild(heading);

  const box = document.createElement("div");
  box.className = "math-notation";
  box.style.cssText =
    "overflow-x:auto;padding:8px 4px;font-size:17px;line-height:1.4;";
  box.innerHTML = mml;
  panel.appendChild(box);
}

function makeFileBindingControl(node) {
  const wrap = document.createElement("div");
  wrap.className = "field-row";
  const lbl = document.createElement("span");
  lbl.className = "field-label";
  const file = FILE_STORE.get(node.id);
  lbl.textContent = file ? file.name + " (" + file.size + " bytes)" : "No file chosen";
  wrap.appendChild(lbl);

  const choose = document.createElement("button");
  choose.className = "mini-btn";
  choose.textContent = "Choose File…";
  choose.onclick = async () => {
    const picked = await pickTextFile();
    if (!picked.file) return;
    FILE_STORE.set(node.id, picked.file);
    refreshNodeDetails();
  };
  wrap.appendChild(choose);

  if (file) {
    const clear = document.createElement("button");
    clear.className = "mini-btn";
    clear.textContent = "Clear";
    clear.onclick = () => {
      FILE_STORE.delete(node.id);
      refreshNodeDetails();
    };
    wrap.appendChild(clear);
  }
  return wrap;
}

function makeFieldRow(label, f, value, onChange, disabled) {
  const wrap = document.createElement("div");
  wrap.className = "field-row";
  const lbl = document.createElement("span");
  lbl.className = "field-label";
  lbl.textContent = label;
  wrap.appendChild(lbl);

  let input;
  if (f.kind === "boolean") {
    input = document.createElement("input");
    input.type = "checkbox";
    input.className = "field-input";
    input.checked = !!value;
    input.onchange = () => {
      onChange(input.checked);
      debouncedSaveHistory();
    };
  } else if (f.kind === "number") {
    input = document.createElement("input");
    input.type = "number";
    input.className = "field-input";
    if (f.min !== undefined) input.min = String(f.min);
    if (f.max !== undefined) input.max = String(f.max);
    if (f.step !== undefined) input.step = String(f.step);
    input.value = value === null || value === undefined ? 0 : value;
    input.onchange = () => {
      let next = parseFloat(input.value);
      if (!Number.isFinite(next)) {
        next = f.default !== undefined ? Number(f.default) : 0;
        if (!Number.isFinite(next)) next = 0;
      }
      if (f.min !== undefined) next = Math.max(Number(f.min), next);
      if (f.max !== undefined) next = Math.min(Number(f.max), next);
      input.value = String(next);
      onChange(next);
      debouncedSaveHistory();
    };
  } else if (f.kind === "color") {
    input = document.createElement("input");
    input.type = "color";
    input.className = "field-input";
    input.value = value === null || value === undefined ? "#000000" : value;
    input.onchange = () => {
      onChange(input.value);
      debouncedSaveHistory();
    };
  } else if (f.kind === "select") {
    input = document.createElement("select");
    input.className = "field-input";
    for (const opt of f.options || []) {
      const isObj = opt !== null && typeof opt === "object";
      const optValue = isObj ? opt.value : opt;
      const optLabel = isObj ? opt.label : opt;
      const option = document.createElement("option");
      option.value = String(optValue);
      option.textContent = String(optLabel);
      if (optValue === value) option.selected = true;
      input.appendChild(option);
    }
    input.onchange = () => {
      onChange(input.value);
      debouncedSaveHistory();
    };
  } else {
    input = document.createElement("input");
    input.type = "text";
    input.className = "field-input";
    input.value = value === null || value === undefined ? "" : value;
    input.onchange = () => {
      onChange(input.value);
      debouncedSaveHistory();
    };
  }
  if (disabled) {
    input.disabled = true;
    input.title = "Pin is connected — disconnect to edit.";
  }
  wrap.appendChild(input);
  return wrap;
}

function makePlotSeriesControl(node) {
  const wrap = document.createElement("div");
  wrap.className = "field-row";
  const lbl = document.createElement("span");
  lbl.className = "field-label";
  lbl.textContent = "Series";
  wrap.appendChild(lbl);

  const btnMinus = document.createElement("button");
  btnMinus.className = "mini-btn";
  btnMinus.textContent = "−";
  btnMinus.title = "Remove last series";
  const count = document.createElement("span");
  count.style.cssText = "min-width:24px;text-align:center;padding:0 6px;";
  count.textContent = String(getPlotSeriesCount(node));
  const btnPlus = document.createElement("button");
  btnPlus.className = "mini-btn";
  btnPlus.textContent = "+";
  btnPlus.title = "Add a series";

  const setCount = (n) => {
    const oldDef = node.def();
    const old = getPlotSeriesCount(node);
    const next = Math.max(1, Math.min(16, n));
    if (next === old) return;

    // If shrinking, drop any connections going to seriesN where N > next.
    if (next < old) {
      for (let i = next + 1; i <= old; i++) {
        const pinIdx = oldDef.in.findIndex((p) => p.name === "series" + i);
        if (pinIdx >= 0) removeConnectionsTo(node.id, pinIdx);
      }
    }

    node.fields.seriesCount = next;

    // Seed defaults for any newly-exposed series fields.
    if (next > old) {
      const newDef = node.def();
      for (const f of newDef.fields) {
        if (node.fields[f.key] === undefined) node.fields[f.key] = f.default;
      }
    }

    node.layout();
    refreshNodeDetails();
    saveHistoryState();
  };

  btnMinus.onclick = () => setCount(getPlotSeriesCount(node) - 1);
  btnPlus.onclick  = () => setCount(getPlotSeriesCount(node) + 1);

  wrap.appendChild(btnMinus);
  wrap.appendChild(count);
  wrap.appendChild(btnPlus);
  return wrap;
}

// +/- control for dynamic exec-out counts (sequence / switch). Changing the
// count invalidates out-pin indices, so all outgoing connections are dropped.
function makeCountControl(node, label, min, max) {
  const wrap = document.createElement("div");
  wrap.className = "field-row";
  const lbl = document.createElement("span");
  lbl.className = "field-label";
  lbl.textContent = label;
  wrap.appendChild(lbl);

  const cur = () => getDynCount(node, min, max, min);

  const btnMinus = document.createElement("button");
  btnMinus.className = "mini-btn";
  btnMinus.textContent = "−";
  const count = document.createElement("span");
  count.style.cssText = "min-width:24px;text-align:center;padding:0 6px;";
  count.textContent = String(cur());
  const btnPlus = document.createElement("button");
  btnPlus.className = "mini-btn";
  btnPlus.textContent = "+";

  const setCount = (n) => {
    const next = Math.max(min, Math.min(max, n));
    if (next === cur()) return;
    for (let i = connections.length - 1; i >= 0; i--) {
      if (connections[i].fromNodeId === node.id) connections.splice(i, 1);
    }

    function makeDataTypePicker(node, kind) {
      const list = kind === "enum" ? enumDefinitions : structDefinitions;
      const field = kind === "enum" ? "enumId" : "structId";
      const wrap = document.createElement("div");
      wrap.className = "field-row";
      const label = document.createElement("span");
      label.className = "field-label";
      label.textContent = kind;
      const select = document.createElement("select");
      select.className = "field-input";
      for (const definition of list) {
        const option = document.createElement("option");
        option.value = String(definition.id);
        option.textContent = definition.name;
        option.selected = definition.id === Number(node.fields[field]);
        select.appendChild(option);
      }
      select.disabled = list.length === 0;
      select.onchange = () => {
        node.fields[field] = Number(select.value);
        if (kind === "enum") {
          const definition = getDataTypeDefinition("enum:" + node.fields[field]);
          node.fields.value = definition ? definition.values[0] : "";
        }
        node.layout();
        refreshNodeDetails();
        saveHistoryState();
      };
      wrap.appendChild(label);
      wrap.appendChild(select);
      return wrap;
    }

    function switchCaseLimit(node) {
      const type = node.fields.switchType || PIN_NUMBER;
      if (type === PIN_BOOLEAN) return 2;
      const definition = getDataTypeDefinition(type);
      if (definition && type.startsWith("enum:"))
        return Math.max(1, Math.min(10, definition.values.length));
      return 10;
    }

    function makeSwitchControls(node) {
      const section = document.createElement("div");
      section.className = "switch-controls";
      section.appendChild(
        makeFieldRow(
          "Switch type",
          { kind: "select", options: switchTypeOptions() },
          node.fields.switchType || PIN_NUMBER,
          (next) => {
            node.fields.switchType = next;
            node.fields.caseValues = [];
            const limit = switchCaseLimit(node);
            if (getDynCount(node, 1, 10, 3) > limit) node.fields.count = limit;
            node.inputDefaults.value = defaultSwitchValue(next);
            removeIncompatibleNodeConnections(node);
            node.layout();
            refreshNodeDetails();
            saveHistoryState();
          },
        ),
      );
      const heading = document.createElement("div");
      heading.className = "details-subheading";
      heading.textContent = "Case values";
      section.appendChild(heading);
      const values = switchCaseValues(
        node,
        getDynCount(node, 1, switchCaseLimit(node), 3),
      );
      for (let i = 0; i < values.length; i++) {
        const type = node.fields.switchType || PIN_NUMBER;
        const definition = getDataTypeDefinition(type);
        const kind = type === PIN_NUMBER ? "number"
          : type === PIN_BOOLEAN ? "boolean"
            : definition && type.startsWith("enum:") ? "select"
              : definition && type.startsWith("struct:") || type === PIN_ARRAY || type === PIN_OBJECT || type === PIN_ANY || type === PIN_SERIES
                ? "string"
                : "string";
        const options = definition && type.startsWith("enum:") ? definition.values : [];
        const field = { kind, options, default: values[i] };
        const valueIndex = i;
        section.appendChild(
          makeFieldRow(
            "Case " + (i + 1),
            field,
            kind === "string" && (type === PIN_ARRAY || type === PIN_OBJECT || type === PIN_ANY || type === PIN_SERIES || (definition && type.startsWith("struct:")))
              ? JSON.stringify(values[i])
              : values[i],
            (raw) => {
              let value;
              try {
                value = parseSwitchCaseValue(raw, type);
                const next = values.slice();
                next[valueIndex] = value;
                if (next.some((entry, index) => index !== valueIndex && switchValuesEqual(entry, value)))
                  throw new Error("Switch case values must be unique.");
                node.fields.caseValues = next;
                node.layout();
                refreshNodeDetails();
                saveHistoryState();
              } catch (error) {
                if (typeof toast === "function") toast(error.message || String(error));
              }
            },
          ),
        );
      }
      return section;
    }

    function parseSwitchCaseValue(raw, type) {
      if (type === PIN_NUMBER) {
        const value = Number(raw);
        if (!Number.isFinite(value)) throw new Error("Enter a finite number.");
        return value;
      }
      if (type === PIN_BOOLEAN) return !!raw;
      if (type === PIN_STRING) return String(raw);
      if (type.startsWith("enum:")) {
        const definition = getDataTypeDefinition(type);
        if (!definition || !definition.values.includes(String(raw)))
          throw new Error("Choose a value from the selected enum.");
        return String(raw);
      }
      let value;
      try {
        value = JSON.parse(String(raw));
      } catch (error) {
        if (type === PIN_ANY) return String(raw);
        throw new Error("Enter valid JSON for this case value.");
      }
      if (type === PIN_ARRAY && !Array.isArray(value))
        throw new Error("Array case values must be JSON arrays.");
      if ((type === PIN_OBJECT || type.startsWith("struct:")) && (!value || Array.isArray(value) || typeof value !== "object"))
        throw new Error("Object and structure case values must be JSON objects.");
      if (type.startsWith("struct:"))
        return normalizeVariableDefault(value, type, "single");
      return value;
    }

    function removeIncompatibleNodeConnections(node) {
      let removed = 0;
      for (let i = currentGraph.connections.length - 1; i >= 0; i--) {
        const connection = currentGraph.connections[i];
        if (
          (connection.fromNodeId === node.id || connection.toNodeId === node.id) &&
          !connectionCompatibleInGraph(currentGraph, connection)
        ) {
          currentGraph.connections.splice(i, 1);
          removed++;
        }
      }
      if (removed && typeof toast === "function")
        toast(removed + " incompatible connection(s) removed after changing the node type.");
    }
    node.fields.count = next;
    node.layout();
    refreshNodeDetails();
    saveHistoryState();
  };

  btnMinus.onclick = () => setCount(cur() - 1);
  btnPlus.onclick = () => setCount(cur() + 1);

  wrap.appendChild(btnMinus);
  wrap.appendChild(count);
  wrap.appendChild(btnPlus);
  return wrap;
}

// ============================================================
// CODE PANEL
// ============================================================

function initCodePanel() {
  document.getElementById("btn-generate").onclick = openCodePanel;
  document.getElementById("btn-fit").onclick = fitToContent;
  document.getElementById("btn-reset-view").onclick = resetView;
  document.getElementById("btn-close-code").onclick = () => {
    document.getElementById("codepanel").classList.add("hidden");
  };
  document.getElementById("btn-copy").onclick = function () {
    const out = document.getElementById("code-output").textContent;
    navigator.clipboard.writeText(out).then(() => {
      const btn = document.getElementById("btn-copy");
      const old = btn.textContent;
      btn.textContent = "Copied!";
      setTimeout(() => {
        btn.textContent = old;
      }, 1200);
    });
  };
  document.getElementById("btn-undo").onclick = undo;
  document.getElementById("btn-redo").onclick = redo;

  const langSel = document.getElementById("lang-select");
  if (langSel) {
    if (typeof CODEGEN_TARGETS !== "undefined") {
      const langs = [{ id: "javascript", label: "JavaScript" }].concat(
        typeof codegenTargetList === "function" ? codegenTargetList() : [],
      );
      langSel.innerHTML = "";
      for (const l of langs) {
        const opt = document.createElement("option");
        opt.value = l.id;
        opt.textContent = l.label;
        langSel.appendChild(opt);
      }
    }
    langSel.value = getSetting("defaultExportLanguage") || "javascript";
    langSel.onchange = () => setSetting("defaultExportLanguage", langSel.value);
  }

  document.getElementById("btn-clear").onclick = function () {
    if (
      getSetting("confirmDestructive") &&
      !confirm(
        "Clear all nodes and connections in the current graph? Variables and functions are kept.",
      )
    )
      return;
    nodes.length = 0;
    connections.length = 0;
    selectedNodeIds.clear();
    primarySelectedNodeId = null;
    if (currentGraph === mainGraph) addNode("entry", 100, 100);
    refreshNodeDetails();
    refreshCollapseButton();
    debouncedSaveHistory();
  };
  document.getElementById("btn-help").onclick = function () {
    alert(
      "NODEGROID — Visual Algorithm Editor\n\n" +
        "Camera:\n" +
        "  • RMB drag / MMB drag / Space+drag — pan\n" +
        "  • Wheel — zoom around cursor\n" +
        "  • F or Home — fit all nodes\n" +
        "  • Ctrl+0 — reset view\n\n" +
        "Selection:\n" +
        "  • Click a node — select\n" +
        "  • Drag empty canvas — box-select (replaces selection)\n" +
        "  • Shift+Drag empty — box-select (adds to selection)\n" +
        "  • Shift+Click a node — toggle in selection\n" +
        "  • Click empty (no drag) — deselect\n" +
        "  • Ctrl+A — select all\n\n" +
        "Editing:\n" +
        "  • Right-click — menu\n" +
        "  • Drag from a pin — connect; release on empty space to add a node\n" +
        "  • Drag connected input pin — pull off the wire\n" +
        "  • Drag node — move (drags whole selection if multi-selected)\n" +
        "  • Ctrl+C / Ctrl+V — copy / paste nodes (paste at cursor)\n" +
        "  • Ctrl+D — duplicate selection\n" +
        "  • Delete / Backspace — remove selected (locked nodes are skipped)\n" +
        "  • Esc — cancel\n" +
        "  • Right-click a data pin — Promote to Variable / disconnect / lock\n" +
        "  • Right-click a Get Variable — Convert to Validated Get\n" +
        "  • Double-click a wire (or right-click it) — add a reroute/joint\n" +
        "  • Delete a reroute — the wire heals automatically\n" +
        "  • Drag a reroute's centre for a new wire, its rim to move it\n" +
        "  • White (exec) inputs accept many wires, e.g. to loop back\n" +
        "  • Alt+G — snap to grid; Alt+L — lock/unlock selection\n" +
        "  • Alt+Arrows — align; Alt+H / Alt+V — centre; Alt+Shift+H/V — distribute\n" +
        "  • Ctrl+Shift+L — auto arrange\n\n" +
        "Menu bar:\n" +
        "  • File — new/open/save/export/import, presets, Settings…\n" +
        "  • Edit — undo/redo, clipboard, select all, lock, clear\n" +
        "  • View — fit/zoom, minimap, grid, hints, panels\n" +
        "  • Graph — comments, collapse, align/distribute, auto arrange, snap\n" +
        "  • Run — play/stop, generate code, clear output\n" +
        "  • Help — controls, shortcuts, about\n" +
        "  • File → Settings… — tabbed options and config import/export\n\n" +
        "Comments:\n" +
        "  • Add a Comment node (Layout category) to group work\n" +
        "  • Right-click → Comment Selection wraps the current selection\n" +
        "  • Drag a comment — fully enclosed nodes move with it\n" +
        "  • Drag its bottom-right corner — resize (expanding adopts nodes)\n" +
        "  • Double-click a comment — edit its text\n" +
        "  • Select a comment — edit font size, icon and colors/styles\n\n" +
        "Minimap:\n" +
        "  • Bottom-right overview — click to jump the camera\n\n" +
        "Functions:\n" +
        "  • Select 2+ nodes → Collapse to wrap them into a function\n" +
        "  • Double-click a function-call node — enter the function graph\n" +
        "  • Use the breadcrumb to navigate back\n\n" +
        "Run:\n" +
        "  • Click Play to execute the graph with animation\n" +
        "  • Adjust step delay with the speed slider\n" +
        "  • Click Generate Code to export as JavaScript",
    );
  };
}

function openCodePanel() {
  const panel = document.getElementById("codepanel");
  const out = document.getElementById("code-output");
  const lang = document.getElementById("lang-select").value;
  out.textContent = generateCode(lang);
  if (typeof panelShow === "function") panelShow("codepanel");
  else panel.classList.remove("hidden");
  // If output panel is visible, stack code panel above
  const outputPanel = document.getElementById("outputpanel");
  if (outputPanel && !outputPanel.classList.contains("hidden")) {
    panel.classList.add("with-output");
  } else {
    panel.classList.remove("with-output");
  }
}

// ============================================================
// PLAY / OUTPUT WIRING
// ============================================================

function initRuntimePanel() {
  const playBtn = document.getElementById("btn-play");
  const stopBtn = document.getElementById("btn-stop");
  const slider = document.getElementById("speed-slider");
  const number = document.getElementById("speed-number");
  const readout = document.getElementById("speed-readout");

  playBtn.onclick = () => rtPlay();
  stopBtn.onclick = () => rtStop();

  // Slider, number input and readout are one logical control. `persist` is
  // false while applying a loaded setting so we do not re-enter setSetting().
  const applySpeedUi = (rawValue, persist, normalizeInput) => {
    let v = Number(rawValue);
    if (!Number.isFinite(v)) v = 200;
    v = Math.max(0, Math.min(800, Math.round(v)));
    if (slider) slider.value = String(v);
    if (number && normalizeInput !== false) number.value = String(v);
    if (readout) readout.textContent = v + "ms";
    rtSetSpeed(v);
    if (persist) setSetting("playSpeed", v);
    return v;
  };
  window.applySpeedUi = applySpeedUi;

  applySpeedUi(
    slider ? parseInt(slider.value, 10) : getSetting("playSpeed") || 200,
    false,
  );
  if (slider) slider.oninput = () => applySpeedUi(slider.value, true);
  if (number) {
    number.oninput = () => {
      if (number.value !== "") applySpeedUi(number.value, true, false);
    };
    number.onchange = () => applySpeedUi(number.value, true, true);
    number.onblur = () => applySpeedUi(number.value, false, true);
    number.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        applySpeedUi(number.value, true, true);
        number.blur();
      }
    };
  }

  document.getElementById("btn-close-output").onclick = () => {
    if (typeof panelHide === "function") panelHide("outputpanel");
    else document.getElementById("outputpanel").classList.add("hidden");
    document.getElementById("codepanel").classList.remove("with-output");
  };
  document.getElementById("btn-clear-output").onclick = rtClearOutput;

  document.getElementById("btn-collapse").onclick = promptCollapseToFunction;
}

// ============================================================
// SAVE / LOAD / PRESETS
// ============================================================
// GRAPH PANEL
// ============================================================

// Map<seriesId, { id, label, color, style, points: [{x,y}, ...] }>
// Keyed by the upstream plot_series node id so each Plot Series owns a stable
// bucket even when other series are added/removed.
let graphSeries = new Map();
let graphStartTime = 0;
let graphAnimationFrame = null;
let graphConfig = {
  showAxes: true,
  showLabels: true,
  gridScale: 40,
  type: "line",
  backgroundColor: "#10131a",
  gridColor: "rgba(0, 220, 130, 0.1)",
  seriesColor: "#00dc82",
  lineWidth: 1.5,
  pointSize: 2,
  title: "",
  xLabel: "X",
  yLabel: "Y",
  y2Label: "",
  showLegend: true,
  legendPos: "top-right",
  tickFormat: "auto",
  logX: false,
  logY: false,
  refLines: "",
  barOpacity: 0.45,
  areaOpacity: 0.25,
};
// null entries = "auto" (compute from data). Set by zoom/pan to lock viewport.
let graphView = { xMin: null, xMax: null, yMin: null, yMax: null, y2Min: null, y2Max: null };
// {px, py} canvas coords of hover; null = no hover overlay.
let graphMouse = null;
// State from the last renderGraph(), used by the overlay/zoom/pan.
let graphLastRender = null;

function initGraphPanel() {
  const panel = document.getElementById("graphpanel");
  const header = document.getElementById("graphpanel-header");
  const btnClose = document.getElementById("btn-close-graph");
  const btnClear = document.getElementById("btn-clear-graph");
  const canvas = document.getElementById("graph-canvas");
  const pngButton = document.getElementById("btn-export-graph-png");
  const csvButton = document.getElementById("btn-export-graph-csv");
  const resetButton = document.getElementById("btn-reset-graph-view");

  if (!panel || !header) return;

  btnClose.onclick = () => {
    if (typeof panelHide === "function") panelHide("graphpanel");
    else panel.classList.add("hidden");
  };
  btnClear.onclick = () => {
    graphSeries.clear();
    graphView = { xMin: null, xMax: null, yMin: null, yMax: null, y2Min: null, y2Max: null };
    renderGraph();
  };
  if (pngButton) pngButton.onclick = exportGraphPNG;
  if (csvButton) csvButton.onclick = exportGraphCSV;
  if (resetButton) resetButton.onclick = () => {
    graphView = { xMin: null, xMax: null, yMin: null, yMax: null, y2Min: null, y2Max: null };
    renderGraph();
  };

  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      if (!panel.classList.contains("hidden")) renderGraph();
    }).observe(panel);
  }

  initGraphInteractions(canvas);
}

// Mouse/wheel handlers on the graph canvas: tooltip on hover, wheel zoom
// around cursor, drag pan, double-click reset.
function initGraphInteractions(canvas) {
  if (!canvas) return;

  function getMouse(e) {
    const rect = canvas.getBoundingClientRect();
    // Scale client coords -> canvas pixel coords (canvas width is set in render).
    const sx = canvas.width / rect.width;
    const sy = canvas.height / rect.height;
    return {
      px: (e.clientX - rect.left) * sx,
      py: (e.clientY - rect.top) * sy,
    };
  }

  // Lock the view, falling back to current auto-range if axis is still "auto".
  // After this, modifications to graphView take effect.
  function lockViewToCurrent() {
    if (!graphLastRender) return;
    const r = graphLastRender;
    if (graphView.xMin === null) graphView.xMin = r.minX;
    if (graphView.xMax === null) graphView.xMax = r.maxX;
    if (graphView.yMin === null) graphView.yMin = r.minY;
    if (graphView.yMax === null) graphView.yMax = r.maxY;
    if (graphView.y2Min === null) graphView.y2Min = r.minY2;
    if (graphView.y2Max === null) graphView.y2Max = r.maxY2;
  }

  // --- Hover ---
  canvas.addEventListener("mousemove", (e) => {
    graphMouse = getMouse(e);
    renderGraph();
  });
  canvas.addEventListener("mouseleave", () => {
    graphMouse = null;
    renderGraph();
  });

  // --- Wheel zoom around the cursor ---
  canvas.addEventListener("wheel", (e) => {
    if (!graphLastRender) return;
    e.preventDefault();
    lockViewToCurrent();
    const r = graphLastRender;
    const m = getMouse(e);
    // Data coords under cursor (using current locked view, not r.minX which
    // matches it after lockViewToCurrent).
    const dx = graphView.xMin + ((m.px - r.pad) / (r.w - 2 * r.pad)) * (graphView.xMax - graphView.xMin);
    const dy = graphView.yMin + ((r.h - r.pad - m.py) / (r.h - 2 * r.pad)) * (graphView.yMax - graphView.yMin);
    const dy2 = graphView.y2Min + ((r.h - r.pad - m.py) / (r.h - 2 * r.pad)) * (graphView.y2Max - graphView.y2Min);

    const factor = e.deltaY < 0 ? 1 / 1.15 : 1.15;
    graphView.xMin = dx + (graphView.xMin - dx) * factor;
    graphView.xMax = dx + (graphView.xMax - dx) * factor;
    graphView.yMin = dy + (graphView.yMin - dy) * factor;
    graphView.yMax = dy + (graphView.yMax - dy) * factor;
    if (r.hasRightAxis) {
      graphView.y2Min = dy2 + (graphView.y2Min - dy2) * factor;
      graphView.y2Max = dy2 + (graphView.y2Max - dy2) * factor;
    }
    renderGraph();
  }, { passive: false });

  // --- Drag pan (right or middle click, or shift+left) ---
  let panState = null;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("mousedown", (e) => {
    const isPanButton = e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey);
    if (!isPanButton) return;
    if (!graphLastRender) return;
    e.preventDefault();
    lockViewToCurrent();
    panState = {
      startMouse: getMouse(e),
      startView: { ...graphView },
    };
  });
  window.addEventListener("mousemove", (e) => {
    if (!panState || !graphLastRender) return;
    const r = graphLastRender;
    const m = getMouse(e);
    const dxData = ((m.px - panState.startMouse.px) / (r.w - 2 * r.pad)) * (panState.startView.xMax - panState.startView.xMin);
    const dyData = ((m.py - panState.startMouse.py) / (r.h - 2 * r.pad)) * (panState.startView.yMax - panState.startView.yMin);
    graphView.xMin = panState.startView.xMin - dxData;
    graphView.xMax = panState.startView.xMax - dxData;
    // Screen-y increases downward; pan in opposite direction in data space.
    graphView.yMin = panState.startView.yMin + dyData;
    graphView.yMax = panState.startView.yMax + dyData;
    if (r.hasRightAxis) {
      const dy2Data = ((m.py - panState.startMouse.py) / (r.h - 2 * r.pad)) * (panState.startView.y2Max - panState.startView.y2Min);
      graphView.y2Min = panState.startView.y2Min + dy2Data;
      graphView.y2Max = panState.startView.y2Max + dy2Data;
    }
    renderGraph();
  });
  window.addEventListener("mouseup", () => { panState = null; });

  // --- Double-click resets the view ---
  canvas.addEventListener("dblclick", (e) => {
    e.preventDefault();
    graphView = { xMin: null, xMax: null, yMin: null, yMax: null, y2Min: null, y2Max: null };
    renderGraph();
  });
}

function rtShowGraphPanel() {
  if (typeof RUNTIME !== "undefined" && RUNTIME.silent) return;
  const panel = document.getElementById("graphpanel");
  if (!panel) return;
  if (typeof getSetting === "function" && getSetting("autoOpenPlot") === false) return;

  const hidden = panel.classList.contains("hidden");
  const needsReveal =
    typeof panelNeedsReveal === "function"
      ? panelNeedsReveal("graphpanel")
      : hidden || panel.classList.contains("bottom-inactive");
  if (!needsReveal) return;

  if (hidden) {
    graphSeries.clear();
    graphStartTime = performance.now();
  }
  let shown = false;
  if (typeof panelShow === "function") shown = panelShow("graphpanel") !== false;
  if (!shown) {
    // Panel system unavailable — fall back to the plain floating popup.
    panel.classList.remove("hidden");
    if (typeof panelLayout !== "undefined" && panelLayout.panels && panelLayout.panels["graphpanel"])
      panelLayout.panels["graphpanel"].visible = true;
  }
  renderGraph();
}

// seriesData = [{ seriesId, y, label, color, style }, ...]
function rtPlotPoint(x, seriesData) {
  if (typeof tracePlotPoint === "function") tracePlotPoint(x, seriesData);
  if (typeof RUNTIME !== "undefined" && RUNTIME.silent) return;
  rtShowGraphPanel();

  for (const s of seriesData) {
    if (s.y === null || s.y === undefined) continue;
    let series = graphSeries.get(s.seriesId);
    if (!series) {
      series = {
        id: s.seriesId,
        label: s.label,
        color: s.color || graphConfig.seriesColor || "#00dc82",
        style: s.style || "line",
        lineWidth: s.lineWidth || graphConfig.lineWidth,
        dash: s.dash || "solid",
        marker: s.marker || "circle",
        opacity: s.opacity === undefined ? 0.8 : s.opacity,
        axis: s.axis || "left",
        stack: !!s.stack,
        points: [],
      };
      graphSeries.set(s.seriesId, series);
    } else {
      // Refresh metadata in case the user edited the Plot Series node.
      if (s.label) series.label = s.label;
      if (s.color) series.color = s.color;
      if (s.style) series.style = s.style;
      if (s.lineWidth) series.lineWidth = s.lineWidth;
      if (s.dash) series.dash = s.dash;
      if (s.marker) series.marker = s.marker;
      if (s.opacity !== undefined) series.opacity = s.opacity;
      if (s.axis) series.axis = s.axis;
      if (s.stack !== undefined) series.stack = !!s.stack;
    }
    series.points.push({ x: Number.isFinite(Number(s.x)) ? Number(s.x) : x, y: s.y });
    if (series.points.length > 5000) series.points.shift();
  }

  if (!graphAnimationFrame) {
    graphAnimationFrame = requestAnimationFrame(() => {
      renderGraph();
      graphAnimationFrame = null;
    });
  }
}

function rtApplyPlotConfig(fields) {
  for (const key of ["title", "xLabel", "yLabel", "y2Label", "legendPos", "tickFormat", "refLines"]) {
    if (fields[key] !== undefined) graphConfig[key] = fields[key];
  }
  for (const key of ["logX", "logY", "showLegend"]) {
    if (fields[key] !== undefined) graphConfig[key] = !!fields[key];
  }
  renderGraph();
}

function exportGraphPNG() {
  const canvas = document.getElementById("graph-canvas");
  if (!canvas) return;
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = "nodegroid-plot.png";
  link.click();
}

function exportGraphCSV() {
  const rows = [["series", "x", "y"]];
  for (const series of graphSeries.values())
    for (const point of series.points)
      rows.push([series.label || "Series", point.x, point.y]);
  const csv = rows.map((row) => row.map((value) =>
    '"' + String(value).replace(/"/g, '""') + '"'
  ).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "nodegroid-plot.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function formatPlotTick(value) {
  if (graphConfig.tickFormat === "fixed") return value.toFixed(2);
  if (graphConfig.tickFormat === "scientific") return value.toExponential(2);
  if (value !== 0 && (Math.abs(value) >= 1e5 || Math.abs(value) < 1e-3))
    return value.toExponential(2);
  return Number(value.toPrecision(3)).toString();
}

function renderGraph() {
  // Invalidate prior render state; reset by the renderer below if data exists.
  graphLastRender = null;
  const canvas = document.getElementById("graph-canvas");
  if (!canvas || !canvas.parentElement) return;
  const parent = canvas.parentElement;
  canvas.width = parent.clientWidth;
  canvas.height = parent.clientHeight;

  const ctx = canvas.getContext("2d");
  const w = canvas.width,
    h = canvas.height;

  ctx.fillStyle = graphConfig.backgroundColor;
  ctx.fillRect(0, 0, w, h);

  // Draw 2D Grid Background
  if (graphConfig.gridScale > 0) {
    ctx.strokeStyle = graphConfig.gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const step = graphConfig.gridScale;
    for (let x = 0; x < w; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = 0; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
  }

  const activeSeries = [];
  for (const s of graphSeries.values()) {
    if (s && s.points.length > 0) activeSeries.push(s);
  }
  if (activeSeries.length === 0) return;

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minY2 = Infinity, maxY2 = -Infinity;
  for (const s of activeSeries) {
    for (const p of s.points) {
      if (!graphConfig.logX || p.x > 0) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
      }
      if (graphConfig.logX && p.x <= 0) continue;
      if (graphConfig.logY && p.y <= 0) continue;
      if (s.axis === "right") {
        if (p.y < minY2) minY2 = p.y;
        if (p.y > maxY2) maxY2 = p.y;
      } else {
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
  }

  const stackedDomain = new Map();
  for (const series of activeSeries) {
    if (graphConfig.logY || !series.stack || (series.style !== "bar" && series.style !== "area")) continue;
    for (const point of series.points) {
      const key = (series.axis || "left") + ":" + point.x;
      const base = stackedDomain.get(key) || 0;
      const top = base + point.y;
      stackedDomain.set(key, top);
      if (series.axis === "right") {
        minY2 = Math.min(minY2, base, top);
        maxY2 = Math.max(maxY2, base, top);
      } else {
        minY = Math.min(minY, base, top);
        maxY = Math.max(maxY, base, top);
      }
    }
  }

  const hasRightAxis = activeSeries.some((s) => s.axis === "right");
  if (minX === Infinity) { minX = graphConfig.logX ? 1 : 0; maxX = graphConfig.logX ? 10 : 1; }
  if (minY === Infinity) { minY = graphConfig.logY ? 1 : 0; maxY = graphConfig.logY ? 10 : 1; }
  if (minY2 === Infinity) { minY2 = graphConfig.logY ? 1 : 0; maxY2 = graphConfig.logY ? 10 : 1; }
  const pad = 34;
  if (minX === maxX) {
    if (graphConfig.logX && minX > 0) { minX /= 10; maxX *= 10; }
    else { minX -= 1; maxX += 1; }
  }
  if (minY === maxY) {
    if (graphConfig.logY && minY > 0) { minY /= 10; maxY *= 10; }
    else { minY -= 1; maxY += 1; }
  }
  if (minY2 === maxY2) {
    if (graphConfig.logY && minY2 > 0) { minY2 /= 10; maxY2 *= 10; }
    else { minY2 -= 1; maxY2 += 1; }
  }

  // Apply user zoom/pan overrides (null = stay on auto for that axis).
  if (graphView.xMin !== null) minX = graphView.xMin;
  if (graphView.xMax !== null) maxX = graphView.xMax;
  if (graphView.yMin !== null) minY = graphView.yMin;
  if (graphView.yMax !== null) maxY = graphView.yMax;
  if (graphView.y2Min !== null) minY2 = graphView.y2Min;
  if (graphView.y2Max !== null) maxY2 = graphView.y2Max;

  function map(v, min, max, screenMin, screenMax, axis, series) {
    let value = v, lo = min, hi = max;
    if (axis === "x" && graphConfig.logX) {
      if (value <= 0 || lo <= 0 || hi <= 0) return NaN;
      value = Math.log10(value); lo = Math.log10(lo); hi = Math.log10(hi);
    } else if (axis === "y") {
      if (series && series.axis === "right") { lo = minY2; hi = maxY2; }
      if (graphConfig.logY) {
        if (value <= 0 || lo <= 0 || hi <= 0) return NaN;
        value = Math.log10(value); lo = Math.log10(lo); hi = Math.log10(hi);
      }
    }
    return screenMin + ((value - lo) / (hi - lo)) * (screenMax - screenMin);
  }

  // An explicit chart type overrides every series' own style ("auto" keeps them).
  const overrideStyle =
    graphConfig.type && graphConfig.type !== "auto" ? graphConfig.type : null;
  const renderSeries = overrideStyle
    ? activeSeries.map((s) => ({ ...s, style: overrideStyle }))
    : activeSeries;

  graphLastRender = {
    activeSeries: renderSeries, minX, maxX, minY, maxY, minY2, maxY2,
    hasRightAxis, logX: graphConfig.logX, logY: graphConfig.logY, pad, w, h,
  };

  // Bar series share slots so they don't overlap; index them within the bar group.
  const barSeries = renderSeries.filter((s) => s.style === "bar");
  const barWidth = Math.max(2, 6 / Math.max(1, barSeries.length));
  const groupOffsetStart = -((barSeries.length - 1) * barWidth) / 2;
  const yZero = graphConfig.logY ? h - pad : map(0, minY, maxY, h - pad, pad, "y");
  const stackedRenderTotals = new Map();
  function drawMarker(x, y, marker, size) {
    ctx.beginPath();
    if (marker === "square") ctx.rect(x - size, y - size, size * 2, size * 2);
    else if (marker === "triangle") {
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size, y + size);
      ctx.lineTo(x - size, y + size);
      ctx.closePath();
    } else ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clip data drawing to the plot area so zoomed-out points don't bleed
  // over the axes labels / legend.
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, w - 2 * pad, h - 2 * pad);
  ctx.clip();

  for (const series of renderSeries) {
    const color = series.color || graphConfig.seriesColor || "#00dc82";
    const style = series.style || "line";
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, Number(series.opacity) || 0.8));
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Number(series.lineWidth) || graphConfig.lineWidth;
    ctx.setLineDash(series.dash === "dash" ? [6, 4] : series.dash === "dot" ? [2, 3] : []);

    if (style === "line" || style === "step") {
      ctx.beginPath();
      let started = false;
      let previousY = null;
      for (let i = 0; i < series.points.length; i++) {
        const p = series.points[i];
        const sx = map(p.x, minX, maxX, pad, w - pad, "x");
        const sy = map(p.y, minY, maxY, h - pad, pad, "y", series);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        if (!started) { ctx.moveTo(sx, sy); started = true; }
        else if (style === "step") { ctx.lineTo(sx, previousY); ctx.lineTo(sx, sy); }
        else ctx.lineTo(sx, sy);
        previousY = sy;
      }
      ctx.stroke();
      if (series.marker && series.marker !== "none") {
        for (const p of series.points) {
          const sx = map(p.x, minX, maxX, pad, w - pad, "x");
          const sy = map(p.y, minY, maxY, h - pad, pad, "y", series);
          if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
          drawMarker(sx, sy, series.marker, graphConfig.pointSize);
        }
      }
    } else if (style === "scatter") {
      for (const p of series.points) {
        const sx = map(p.x, minX, maxX, pad, w - pad, "x");
        const sy = map(p.y, minY, maxY, h - pad, pad, "y", series);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        const size = graphConfig.pointSize;
        drawMarker(sx, sy, series.marker || "circle", size);
      }
    } else if (style === "bar") {
      const barIdx = barSeries.indexOf(series);
      const isStacked = series.stack && !graphConfig.logY;
      const xOffset = isStacked ? 0 : groupOffsetStart + barIdx * barWidth;
      ctx.fillStyle = hexToRgba(color, graphConfig.barOpacity);
      ctx.strokeStyle = color;
      for (const p of series.points) {
        const key = (series.axis || "left") + ":" + p.x;
        const base = isStacked ? (stackedRenderTotals.get(key) || 0) : 0;
        const top = base + p.y;
        if (isStacked) stackedRenderTotals.set(key, top);
        const sx = map(p.x, minX, maxX, pad, w - pad, "x") + xOffset;
        const sy = map(top, minY, maxY, h - pad, pad, "y", series);
        const baseY = graphConfig.logY && base <= 0 ? h - pad
          : map(isStacked ? base : 0, minY, maxY, h - pad, pad, "y", series);
        if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
        ctx.fillRect(sx - barWidth / 2, Math.min(sy, baseY), barWidth, Math.abs(baseY - sy));
        ctx.strokeRect(sx - barWidth / 2, Math.min(sy, baseY), barWidth, Math.abs(baseY - sy));
      }
    } else if (style === "area") {
      // Stacked areas use the previous series as their lower boundary.
      const isStacked = series.stack && !graphConfig.logY;
      ctx.fillStyle = hexToRgba(color, graphConfig.areaOpacity);
      ctx.beginPath();
      const upper = [];
      const lower = [];
      for (let i = 0; i < series.points.length; i++) {
        const p = series.points[i];
        const key = (series.axis || "left") + ":" + p.x;
        const base = isStacked ? (stackedRenderTotals.get(key) || 0) : 0;
        const top = base + p.y;
        if (isStacked) stackedRenderTotals.set(key, top);
        const sx = map(p.x, minX, maxX, pad, w - pad, "x");
        const sy = map(top, minY, maxY, h - pad, pad, "y", series);
        const baseY = graphConfig.logY && base <= 0 ? h - pad
          : map(isStacked ? base : 0, minY, maxY, h - pad, pad, "y", series);
        if (Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(baseY)) {
          upper.push([sx, sy]);
          lower.push([sx, baseY]);
        }
      }
      if (upper.length) {
        ctx.moveTo(lower[0][0], lower[0][1]);
        for (const point of upper) ctx.lineTo(point[0], point[1]);
        for (let i = lower.length - 1; i >= 0; i--) ctx.lineTo(lower[i][0], lower[i][1]);
      }
      ctx.closePath();
      ctx.fill();
      // Outline
      ctx.strokeStyle = color;
      ctx.beginPath();
      upper.forEach((point, index) => index ? ctx.lineTo(point[0], point[1]) : ctx.moveTo(point[0], point[1]));
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  if (graphConfig.showAxes) {
    ctx.strokeStyle = graphConfig.gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (!graphConfig.logX && minX <= 0 && maxX >= 0) {
      const zx = map(0, minX, maxX, pad, w - pad, "x");
      ctx.moveTo(zx, 0); ctx.lineTo(zx, h);
    }
    if (!graphConfig.logY && minY <= 0 && maxY >= 0) {
      ctx.moveTo(0, yZero); ctx.lineTo(w, yZero);
    }
    if (hasRightAxis) {
      ctx.moveTo(w - pad, pad);
      ctx.lineTo(w - pad, h - pad);
    }
    ctx.stroke();
  }

  if (graphConfig.showLabels) {
    ctx.fillStyle = "#b8c5d0";
    ctx.font = "10px monospace";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const xValue = graphConfig.logX
        ? Math.pow(10, Math.log10(minX) + (Math.log10(maxX) - Math.log10(minX)) * i / 4)
        : minX + (maxX - minX) * i / 4;
      const x = map(xValue, minX, maxX, pad, w - pad, "x");
      ctx.textAlign = "center";
      ctx.fillText(formatPlotTick(xValue), x, h - pad + 12);
      const yValue = graphConfig.logY
        ? Math.pow(10, Math.log10(minY) + (Math.log10(maxY) - Math.log10(minY)) * i / 4)
        : minY + (maxY - minY) * i / 4;
      const y = map(yValue, minY, maxY, h - pad, pad, "y");
      ctx.textAlign = "right";
      ctx.fillText(formatPlotTick(yValue), pad - 5, y);
      if (hasRightAxis) {
        const rightValue = graphConfig.logY
          ? Math.pow(10, Math.log10(minY2) + (Math.log10(maxY2) - Math.log10(minY2)) * i / 4)
          : minY2 + (maxY2 - minY2) * i / 4;
        const ry = map(rightValue, minY2, maxY2, h - pad, pad, "y", { axis: "right" });
        ctx.textAlign = "left";
        ctx.fillText(formatPlotTick(rightValue), w - pad + 5, ry);
      }
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    if (graphConfig.xLabel) ctx.fillText(graphConfig.xLabel, w / 2, h - 4);
    if (graphConfig.yLabel) {
      ctx.save();
      ctx.translate(10, h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(graphConfig.yLabel, 0, 0);
      ctx.restore();
    }
    if (hasRightAxis && graphConfig.y2Label) {
      ctx.save();
      ctx.translate(w - 8, h / 2);
      ctx.rotate(Math.PI / 2);
      ctx.fillText(graphConfig.y2Label, 0, 0);
      ctx.restore();
    }
  }
  if (graphConfig.title) {
    ctx.fillStyle = "#e0e6eb";
    ctx.font = "bold 13px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(graphConfig.title, w / 2, 5);
  }

  if (graphConfig.refLines) {
    for (const rawLine of String(graphConfig.refLines).split(/[;,]/)) {
      const match = rawLine.trim().match(/^([xy])\s*=\s*(-?(?:\d+\.?\d*|\.\d+))(?:\s*:\s*(.*))?$/i);
      if (!match) continue;
      const value = Number(match[2]);
      ctx.save();
      ctx.strokeStyle = "rgba(255, 190, 80, 0.85)";
      ctx.fillStyle = "rgba(255, 210, 130, 0.95)";
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (match[1].toLowerCase() === "x") {
        const x = map(value, minX, maxX, pad, w - pad, "x");
        if (!Number.isFinite(x)) { ctx.restore(); continue; }
        ctx.moveTo(x, pad); ctx.lineTo(x, h - pad);
        if (match[3]) ctx.fillText(match[3], x + 3, pad + 12);
      } else {
        const y = map(value, minY, maxY, h - pad, pad, "y");
        if (!Number.isFinite(y)) { ctx.restore(); continue; }
        ctx.moveTo(pad, y); ctx.lineTo(w - pad, y);
        if (match[3]) ctx.fillText(match[3], pad + 4, y - 3);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  // Legend
  if (activeSeries.length > 0 && graphConfig.showLegend) {
    ctx.font = "11px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const swatch = 10;
    const gap = 6;
    const rowH = 16;
    let maxLabel = 0;
    for (const s of activeSeries) {
      const lbl = s.label || "Series";
      maxLabel = Math.max(maxLabel, ctx.measureText(lbl).width);
    }
    const boxW = swatch + gap + maxLabel + 12;
    const boxH = activeSeries.length * rowH + 8;
    const position = graphConfig.legendPos || "top-right";
    const bx = position.indexOf("left") >= 0 ? 8 : w - boxW - 8;
    const by = position.indexOf("bottom") >= 0 ? h - boxH - 8 : 8;
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = graphConfig.gridColor;
    ctx.strokeRect(bx + 0.5, by + 0.5, boxW, boxH);
    for (let i = 0; i < activeSeries.length; i++) {
      const s = activeSeries[i];
      const ry = by + 4 + i * rowH + rowH / 2;
      ctx.fillStyle = s.color || graphConfig.seriesColor || "#00dc82";
      ctx.fillRect(bx + 6, ry - swatch / 2, swatch, swatch);
      ctx.fillStyle = "#e0e0e0";
      ctx.fillText(s.label || ("Series " + (i + 1)), bx + 6 + swatch + gap, ry);
    }
  }

  // "Zoomed — dbl-click to reset" hint, when any view override is active.
  if (graphView.xMin !== null || graphView.xMax !== null ||
      graphView.yMin !== null || graphView.yMax !== null ||
      graphView.y2Min !== null || graphView.y2Max !== null) {
    ctx.fillStyle = "rgba(255, 200, 80, 0.85)";
    ctx.font = "10px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("zoomed — double-click to reset", 10, h - 8);
  }

  drawGraphOverlay(ctx);
}

// Hover crosshair + per-series nearest-point markers + tooltip box.
function drawGraphOverlay(ctx) {
  if (!graphMouse || !graphLastRender) return;
  const r = graphLastRender;
  const { pad, w, h, minX, maxX, minY, maxY, activeSeries } = r;
  const { px, py } = graphMouse;
  if (px < pad || px > w - pad || py < pad || py > h - pad) return;

  function smap(v, min, max, sMin, sMax, logarithmic) {
    let value = v, lo = min, hi = max;
    if (logarithmic) {
      if (value <= 0 || lo <= 0 || hi <= 0) return NaN;
      value = Math.log10(value); lo = Math.log10(lo); hi = Math.log10(hi);
    }
    return sMin + ((value - lo) / (hi - lo)) * (sMax - sMin);
  }
  function inv(s, sMin, sMax, min, max, logarithmic) {
    const ratio = (s - sMin) / (sMax - sMin);
    if (logarithmic) return Math.pow(10, Math.log10(min) + ratio * (Math.log10(max) - Math.log10(min)));
    return min + ratio * (max - min);
  }
  const dataX = inv(px, pad, w - pad, minX, maxX, r.logX);

  // Vertical crosshair
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px + 0.5, pad);
  ctx.lineTo(px + 0.5, h - pad);
  ctx.stroke();

  // For each series, find point with x closest to dataX (linear scan; data is
  // typically time-ordered so cheap enough for 5k points).
  const hits = [];
  for (const s of activeSeries) {
    let best = null;
    let bestDist = Infinity;
    for (const p of s.points) {
      const d = Math.abs(p.x - dataX);
      if (d < bestDist) { bestDist = d; best = p; }
    }
    if (best) hits.push({ series: s, point: best });
  }
  if (hits.length === 0) return;

  // Draw markers
  for (const h0 of hits) {
    const sx = smap(h0.point.x, minX, maxX, pad, w - pad, r.logX);
    const yMin = h0.series.axis === "right" ? r.minY2 : minY;
    const yMax = h0.series.axis === "right" ? r.maxY2 : maxY;
    const sy = smap(h0.point.y, yMin, yMax, h - pad, pad, r.logY);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
    ctx.fillStyle = h0.series.color || graphConfig.seriesColor || "#00dc82";
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Tooltip box (use the x of the first hit as the "snapped" x)
  const snapX = hits[0].point.x;
  const lines = [];
  lines.push("x: " + snapX.toFixed(3));
  for (const h0 of hits) {
    lines.push((h0.series.label || "Series") + ": " + h0.point.y.toFixed(3));
  }
  ctx.font = "11px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  let tw = 0;
  for (const ln of lines) tw = Math.max(tw, ctx.measureText(ln).width);
  const tpad = 6;
  const lineH = 14;
  const boxW = tw + tpad * 2;
  const boxH = lines.length * lineH + tpad * 2;
  let tx = px + 12;
  let ty = py + 12;
  if (tx + boxW > w - 4) tx = px - 12 - boxW;
  if (ty + boxH > h - 4) ty = py - 12 - boxH;
  if (tx < 4) tx = 4;
  if (ty < 4) ty = 4;
  ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
  ctx.fillRect(tx, ty, boxW, boxH);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
  ctx.strokeRect(tx + 0.5, ty + 0.5, boxW, boxH);
  for (let i = 0; i < lines.length; i++) {
    // First line (x:) in white; series lines in the series color.
    if (i === 0) ctx.fillStyle = "#fff";
    else ctx.fillStyle = hits[i - 1].series.color || "#fff";
    ctx.fillText(lines[i], tx + tpad, ty + tpad + i * lineH);
  }
}

// ============================================================
// APP MENU
// ============================================================

function syncGraphConfigFromSettings() {
  if (typeof getSetting !== "function") return;
  graphConfig.showAxes = getSetting("plotShowAxes") !== false;
  graphConfig.showLabels = getSetting("plotShowLabels") !== false;
  graphConfig.gridScale = Number(getSetting("plotGridScale")) || 40;
  graphConfig.type = getSetting("plotType") || "auto";
  // Plot colours follow the active theme until the user picks a custom value.
  // Compare against the settings defaults so an explicit override always wins.
  const plotOverride = function (key, token, fallback) {
    const value = getSetting(key);
    return value && value !== fallback ? value : themeColor(token, fallback);
  };
  graphConfig.backgroundColor = plotOverride("plotBackground", "plot-bg", "#10131a");
  graphConfig.gridColor = plotOverride("plotGridColor", "plot-grid", "#1f4a38");
  graphConfig.seriesColor = plotOverride("plotSeriesColor", "plot-series", "#00dc82");
  graphConfig.lineWidth = Number(getSetting("plotLineWidth")) || 1.5;
  graphConfig.pointSize = Number(getSetting("plotPointSize")) || 2;
  graphConfig.title = getSetting("plotTitle") || "";
  graphConfig.xLabel = getSetting("plotXLabel") || "X";
  graphConfig.yLabel = getSetting("plotYLabel") || "Y";
  graphConfig.y2Label = getSetting("plotY2Label") || "";
  graphConfig.showLegend = getSetting("plotShowLegend") !== false;
  graphConfig.legendPos = getSetting("plotLegendPosition") || "top-right";
  graphConfig.tickFormat = getSetting("plotTickFormat") || "auto";
  graphConfig.logX = getSetting("plotLogX") === true;
  graphConfig.logY = getSetting("plotLogY") === true;
  graphConfig.refLines = getSetting("plotRefLines") || "";
  graphConfig.barOpacity = Number(getSetting("plotBarOpacity")) || 0.45;
  graphConfig.areaOpacity = Number(getSetting("plotAreaOpacity")) || 0.25;
  if (typeof renderGraph === "function") renderGraph();
}

function initMenuBar() {
  const tabs = Array.from(document.querySelectorAll(".menu-tab"));
  let openTab = null;

  function closeMenus() {
    for (const tab of tabs) tab.classList.remove("open");
    openTab = null;
  }

  for (const tab of tabs) {
    tab.addEventListener("click", (e) => {
      if (e.target.closest(".menu-dropdown")) return;
      e.preventDefault();
      e.stopPropagation();
      const wasOpen = tab.classList.contains("open");
      closeMenus();
      if (!wasOpen) {
        tab.classList.add("open");
        openTab = tab;
      }
    });
    tab.addEventListener("mouseenter", () => {
      if (openTab && openTab !== tab) {
        closeMenus();
        tab.classList.add("open");
        openTab = tab;
      }
    });
  }

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("#topbar")) closeMenus();
  });
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cmd]");
    if (btn) {
      runMenuCommand(btn.dataset.cmd);
      closeMenus();
      return;
    }
    // Close after any regular menu item (including items bound by id).
    if (e.target.closest(".menu-item-btn")) closeMenus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenus();
  });
}

function runMenuCommand(cmd) {
  switch (cmd) {
    case "new":
      newGraphDocument();
      break;
    case "save":
      saveGraphToBrowser();
      break;
    case "export-graph":
      downloadGraphJSON();
      break;
    case "import-graph":
      openLoadPicker();
      break;
    case "preset-save": {
      const name = prompt("Preset name:");
      if (name === null) break;
      const description = prompt("Description (optional):", "") || "";
      try {
        const preset = saveCustomPreset(name, description, exportGraph());
        selectedPresetId = preset.id;
        populatePresetSelect();
        toast('Saved preset "' + preset.name + '"');
      } catch (error) {
        alert("Could not save preset: " + (error.message || error));
      }
      break;
    }
    case "preset-rename": {
      const preset = getPresetById(selectedPresetId);
      if (!preset || !String(selectedPresetId).startsWith("custom-")) {
        alert("Select a custom preset first.");
        break;
      }
      const name = prompt("New preset name:", preset.name);
      if (name === null) break;
      try {
        renameCustomPreset(selectedPresetId, name);
        populatePresetSelect();
      } catch (error) {
        alert("Could not rename preset: " + (error.message || error));
      }
      break;
    }
    case "preset-delete":
      if (String(selectedPresetId || "").startsWith("custom-") && confirm("Delete this custom preset?")) {
        deleteCustomPreset(selectedPresetId);
        selectedPresetId = "";
        populatePresetSelect();
      }
      break;
    case "preset-load-file":
      openPresetFilePicker();
      break;
    case "preset-export":
      downloadJSONFile(exportCustomPresetsJSON(), "nodegroid-custom-presets.json");
      break;
    case "preset-import":
      openCustomPresetImportPicker();
      break;
    case "workspace-save":
      downloadWorkspaceJSON();
      toast("Workspace exported");
      break;
    case "workspace-load":
      openWorkspacePicker();
      break;
    case "workspace-reset":
      resetWorkspaceLayout();
      break;
    case "workspace-export":
      downloadWorkspaceJSON();
      break;
    case "workspace-import":
      openWorkspacePicker();
      break;
    case "settings":
      openSettingsModal();
      break;
    case "cut":
      if (selectedNodeIds.size) {
        copySelection();
        deleteSelected();
        debouncedSaveHistory();
      }
      break;
    case "copy":
      copySelection();
      if (clipboard) toast("Copied " + clipboard.nodes.length + " node(s)");
      break;
    case "paste":
      pasteFromClipboard(mouseWorld.x, mouseWorld.y);
      break;
    case "duplicate":
      duplicateSelection();
      break;
    case "delete":
      if (selectedNodeIds.size) {
        deleteSelected();
        debouncedSaveHistory();
      }
      break;
    case "select-all":
      selectedNodeIds.clear();
      for (const n of nodes) selectedNodeIds.add(n.id);
      primarySelectedNodeId = nodes.length ? nodes[nodes.length - 1].id : null;
      refreshNodeDetails();
      refreshCollapseButton();
      break;
    case "toggle-lock":
      toggleLockSelection();
      break;
    case "zoom-in":
      zoomBy(1.2);
      break;
    case "zoom-out":
      zoomBy(1 / 1.2);
      break;
    case "toggle-minimap":
      setSetting("showMinimap", !getSetting("showMinimap"));
      toast("Minimap " + (getSetting("showMinimap") ? "shown" : "hidden"));
      break;
    case "toggle-grid":
      setSetting("showGrid", !getSetting("showGrid"));
      toast("Grid " + (getSetting("showGrid") ? "shown" : "hidden"));
      break;
    case "toggle-hints":
      setSetting("showHints", !getSetting("showHints"));
      break;
    case "toggle-library": {
      if (typeof panelToggle === "function") panelToggle("library");
      else {
        const el = document.getElementById("library");
        if (el) el.classList.toggle("hidden");
      }
      break;
    }
    case "toggle-inspector": {
      if (typeof panelToggle === "function") {
        const ids = ["variables-panel", "functions-panel", "selected-panel"];
        const show = ids.some((id) => !panelIsVisible(id));
        for (const id of ids) show ? panelShow(id) : panelHide(id);
      }
      else {
        const el = document.getElementById("inspector");
        if (el) el.classList.toggle("hidden");
      }
      break;
    }
    case "toggle-bottom":
      if (typeof toggleBottomPanel === "function") toggleBottomPanel();
      break;
    case "toggle-code":
      if (typeof panelToggle === "function") panelToggle("codepanel");
      break;
    case "panel-variables":
      panelToggle("variables-panel");
      break;
    case "panel-local-variables":
      panelToggle("local-variables-panel");
      break;
    case "panel-functions":
      panelToggle("functions-panel");
      break;
    case "panel-selected":
      panelToggle("selected-panel");
      break;
    case "panel-equation":
      panelToggle("equationpanel");
      break;
    case "panel-complexity":
      panelToggle("complexitypanel");
      break;
    case "panel-tests":
      panelToggle("testpanel");
      break;
    case "panel-trace-table":
      panelToggle("tracetable-panel");
      break;
    case "show-output":
      if (typeof showBottomPanel === "function") showBottomPanel("outputpanel");
      else if (typeof panelShow === "function") panelShow("outputpanel");
      else document.getElementById("outputpanel").classList.remove("hidden");
      break;
    case "show-plot": {
      const el = document.getElementById("graphpanel");
      if (typeof panelShow === "function") panelShow("graphpanel");
      else if (el) el.classList.remove("hidden");
      renderGraph();
      break;
    }
    case "comment":
    case "group":
      commentSelection();
      break;
    case "ungroup":
      ungroupSelection();
      break;
    case "collapse":
      promptCollapseToFunction();
      break;
    case "align-left":
      alignSelection("left");
      break;
    case "align-right":
      alignSelection("right");
      break;
    case "align-top":
      alignSelection("top");
      break;
    case "align-bottom":
      alignSelection("bottom");
      break;
    case "align-center-h":
      alignSelection("center-h");
      break;
    case "align-center-v":
      alignSelection("center-v");
      break;
    case "distribute-h":
      distributeSelection("h");
      break;
    case "distribute-v":
      distributeSelection("v");
      break;
    case "auto-arrange":
      autoArrangeSelection();
      break;
    case "toggle-snap":
      toggleSnapToGrid();
      break;
    case "play":
      rtPlay();
      break;
    case "stop":
      rtStop();
      break;
    case "clear-output":
      rtClearOutput();
      break;
    case "show-equation":
      if (typeof toggleEquationPanel === "function") toggleEquationPanel();
      break;
    case "toggle-heatmap":
      setSetting("showHeatmap", !getSetting("showHeatmap"));
      if (typeof toast === "function")
        toast("Heatmap " + (getSetting("showHeatmap") ? "on" : "off"));
      break;
    case "show-trace-table": {
      const panel = document.getElementById("tracetable-panel");
      if (typeof panelShow === "function") panelShow("tracetable-panel");
      else if (panel) panel.classList.remove("hidden");
      if (typeof traceBuildTable === "function") traceBuildTable();
      break;
    }
    case "step-over":
      if (typeof traceResume === "function") traceResume("stepOver");
      break;
    case "step-into":
      if (typeof traceResume === "function") traceResume("stepInto");
      break;
    case "continue":
      if (typeof traceResume === "function") traceResume("continue");
      break;
    case "complexity-scan": {
      const panel = document.getElementById("complexitypanel");
      if (typeof panelShow === "function") panelShow("complexitypanel");
      else if (panel) panel.classList.remove("hidden");
      if (typeof refreshComplexityPanel === "function")
        refreshComplexityPanel();
      break;
    }
    case "run-tests":
      if (typeof runAllTests === "function") runAllTests();
      break;
    case "export-node-reference":
      downloadNodeReferenceJSON();
      toast("Exported node reference (JSON)");
      break;
    case "export-node-reference-md":
      downloadNodeReferenceMarkdown();
      toast("Exported node reference (Markdown)");
      break;
    case "shortcuts":
      openSettingsModal("config");
      break;
    case "about":
      alert(
        "NODEGROID — Visual Algorithm Editor\n\n" +
          "Unreal-Blueprint-style node editor built with vanilla JS and Canvas 2D.\n" +
          "No frameworks, no build step.",
      );
      break;
    default:
      break;
  }
}

function zoomBy(factor) {
  const limits = zoomLimits();
  const center = screenToWorld(w / 2, h / 2);
  view.zoom = Math.max(
    limits.min,
    Math.min(limits.max, view.zoom * factor),
  );
  // Keep the viewport centre stable while zooming.
  view.x = w / 2 - center.x * view.zoom;
  view.y = h / 2 - center.y * view.zoom;
}

function newGraphDocument() {
  if (
    getSetting("confirmDestructive") &&
    !confirm("Start a new graph? Unsaved changes will be lost.")
  )
    return;
  clearPickedFiles();
  variables.length = 0;
  functions.clear();
  mainGraph.nodes.length = 0;
  mainGraph.connections.length = 0;
  graphStack.length = 0;
  graphStack.push(mainGraph);
  setCurrentGraph(mainGraph);
  setNextNodeId(1);
  setNextVariableId(1);
  setNextFunctionId(1);
  addNode("entry", 120, 160);
  resetView();
  refreshVariablePanel();
  refreshFunctionPanel();
  refreshBreadcrumb();
  refreshNodeDetails();
  refreshCollapseButton();
  saveHistoryState();
  toast("New graph created");
}

// ============================================================
// SESSION (browser storage)
// ============================================================

const SESSION_STORAGE_KEY = "nodegroid:session:v1";

function saveSessionToBrowser(showToast) {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(exportGraph()));
    if (showToast) toast("Session saved to browser");
  } catch (e) {
    alert("Could not save session: " + (e && e.message ? e.message : e));
  }
}

function maybeAutosaveSession() {
  if (typeof getSetting !== "function" || !getSetting("autosaveSession")) return;
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(exportGraph()));
  } catch (e) {
    /* ignore quota errors */
  }
}

function restoreSessionFromBrowser() {
  let raw = null;
  try {
    raw = localStorage.getItem(SESSION_STORAGE_KEY);
  } catch (e) {
    raw = null;
  }
  if (!raw) {
    toast("No saved session found");
    return;
  }
  if (
    getSetting("confirmDestructive") &&
    !confirm("Restore the session saved in this browser?")
  )
    return;
  try {
    importGraph(JSON.parse(raw));
    toast("Session restored");
  } catch (e) {
    alert("Could not restore session: " + (e && e.message ? e.message : e));
  }
}

function initAppMenu() {
  syncGraphConfigFromSettings();

  const themeBtn = document.getElementById("btn-theme");
  if (themeBtn) {
    themeBtn.title = "Toggle theme";
    themeBtn.addEventListener("click", () => {
      const active = getSetting("theme");
      const base =
        typeof getThemeBaseId === "function" ? getThemeBaseId(active) : active;
      setSetting("theme", base === "light" ? "dark" : "light");
    });
  }

  initMenuBar();

  window.addEventListener("nodegroid:settings-changed", (e) => {
    const key = e.detail && e.detail.key;
    if (
      !key ||
      key === "*" ||
      key === "theme" ||
      key.indexOf("plot") === 0
    )
      syncGraphConfigFromSettings();
    if (key === "defaultExportLanguage" || key === "*") {
      const langSel = document.getElementById("lang-select");
      if (langSel)
        langSel.value = getSetting("defaultExportLanguage") || "javascript";
    }
    if ((key === "categoryColors" || key === "*") && libraryRefreshFn)
      libraryRefreshFn();
  });

  window.addEventListener("beforeunload", () => {
    maybeAutosaveSession();
  });
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.key.toLowerCase() === "j") {
      event.preventDefault();
      toggleBottomPanel();
    }
  });
}

// ============================================================
function initPersistAndPresets() {
  // Save / Load
  document.getElementById("btn-save").onclick = function () {
    try {
      downloadGraphJSON();
    } catch (err) {
      alert("Save failed: " + (err && err.message ? err.message : err));
    }
  };
  document.getElementById("btn-load").onclick = openLoadPicker;

  // Presets dropdown
  const sel = document.getElementById("preset-select");
  if (sel) {
    populatePresetSelect();
    sel.addEventListener("change", function () {
      const id = sel.value;
      sel.value = ""; // reset display so the same preset can be re-loaded later
      if (!id) return;
      selectedPresetId = id;
      const preset = getPresetById(id);
      if (!preset) return;
      const isEmpty =
        mainGraph.nodes.length <= 1 &&
        mainGraph.connections.length === 0 &&
        variables.length === 0 &&
        functions.size === 0;
      if (
        getSetting("confirmDestructive") &&
        !isEmpty &&
        !confirm(
          'Load preset "' + preset.name + '"? This replaces the current graph.',
        )
      )
        return;
      try {
        loadPresetById(id);
      } catch (err) {
        alert(
          "Failed to load preset: " + (err && err.message ? err.message : err),
        );
      }
    });
  }
}

let selectedPresetId = "";

function populatePresetSelect() {
  const sel = document.getElementById("preset-select");
  if (!sel) return;
  sel.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Load Preset…";
  sel.appendChild(placeholder);
  const builtInGroup = document.createElement("optgroup");
  builtInGroup.label = "Built-in";
  for (const preset of PRESETS) {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.name;
    option.title = preset.description;
    builtInGroup.appendChild(option);
  }
  sel.appendChild(builtInGroup);
  try {
    const customGroup = document.createElement("optgroup");
    customGroup.label = "Custom";
    for (const preset of getCustomPresets()) {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = preset.name;
      option.title = preset.description || "";
      customGroup.appendChild(option);
    }
    if (customGroup.children.length) sel.appendChild(customGroup);
  } catch (error) {
    console.error("Could not load custom presets:", error);
    toast("Custom presets could not be loaded");
  }
}

function openPresetFilePicker() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.style.display = "none";
  input.onchange = () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || !data.mainGraph) throw new Error("Selected file is not a graph preset.");
        importGraph(data);
        toast("Preset loaded from file");
      } catch (error) {
        alert("Could not load preset: " + (error.message || error));
      }
      input.remove();
    };
    reader.onerror = () => alert("Could not read the selected preset file.");
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
}

function openCustomPresetImportPicker() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.style.display = "none";
  input.onchange = () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const count = importCustomPresetsData(JSON.parse(reader.result));
        populatePresetSelect();
        toast("Imported " + count + " custom preset(s)");
      } catch (error) {
        alert("Could not import presets: " + (error.message || error));
      }
      input.remove();
    };
    reader.onerror = () => alert("Could not read the selected preset file.");
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
}

function initTerminal() {
  const input = document.getElementById("terminal-input");
  if (!input) return;
  let history = [];
  let historyIndex = 0;
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const line = input.value.trim();
      if (!line) return;
      history.push(line);
      historyIndex = history.length;
      rtLog("› " + line, "sys");
      input.value = "";
      runTerminalCommand(line);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      historyIndex = Math.max(0, historyIndex - 1);
      input.value = history[historyIndex] || "";
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      historyIndex = Math.min(history.length, historyIndex + 1);
      input.value = history[historyIndex] || "";
    }
  });
}

function runTerminalCommand(line) {
  const command = String(line || "").trim();
  const split = command.indexOf(" ");
  const name = (split < 0 ? command : command.slice(0, split)).toLowerCase();
  const arg = split < 0 ? "" : command.slice(split + 1).trim();
  switch (name) {
    case "help":
      rtLog("Commands: help, clear, run, stop, vars [name], set <name> <value>, speed <ms>, nodes, plot, fit, echo <text>", "sys");
      break;
    case "clear":
    case "cls":
      rtClearOutput();
      break;
    case "run":
    case "play":
      rtPlay();
      break;
    case "stop":
      rtStop();
      break;
    case "vars": {
      const found = arg ? variables.filter((item) => item.name === arg) : variables;
      if (!found.length) rtLog(arg ? "Unknown variable: " + arg : "No variables defined.", "warn");
      else for (const variable of found) rtLog(variable.name + " (" + variable.type + ") = " + JSON.stringify(variable.defaultValue));
      break;
    }
    case "set": {
      const match = arg.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+([\s\S]+)$/);
      if (!match) { rtLog("Usage: set <variable> <value>", "err"); break; }
      const variable = variables.find((item) => item.name === match[1]);
      if (!variable) { rtLog("Unknown variable: " + match[1], "err"); break; }
      let value = match[2];
      if (variable.type === VAR_TYPE_NUMBER) {
        value = Number(value);
        if (!Number.isFinite(value)) { rtLog("Expected a finite number.", "err"); break; }
      } else if (variable.type === VAR_TYPE_BOOLEAN) {
        if (!/^(true|false)$/i.test(value)) { rtLog("Expected true or false.", "err"); break; }
        value = value.toLowerCase() === "true";
      } else if (variable.type === VAR_TYPE_ANY) {
        try { value = JSON.parse(value); } catch { /* retain plain text */ }
      } else if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      variable.defaultValue = value;
      refreshVariablePanel();
      rtLog(variable.name + " = " + JSON.stringify(value), "sys");
      break;
    }
    case "speed": {
      const speed = Number(arg);
      if (!Number.isFinite(speed)) { rtLog("Usage: speed <0-800 ms>", "err"); break; }
      applySpeedUi(Math.max(0, Math.min(800, speed)), true);
      rtLog("Speed set to " + getSetting("playSpeed") + "ms", "sys");
      break;
    }
    case "nodes":
      rtLog(nodes.length + " node(s) in current graph.", "sys");
      break;
    case "plot":
      panelShow("graphpanel");
      renderGraph();
      break;
    case "fit":
      fitToContent();
      break;
    case "echo":
      rtLog(arg);
      break;
    default:
      rtLog("Unknown command: " + name + " (type help)", "err");
  }
  const log = document.getElementById("output-log");
  const limit = Math.max(100, Number(getSetting("terminalMaxLines")) || 2000);
  while (log && log.children.length > limit) log.removeChild(log.firstChild);
}

// ============================================================
// INIT
// ============================================================

(function init() {
  initPanelSystem();
  addNode("entry", 120, 160);
  initLibraryPanel();
  initVariablesPanel();
  refreshFunctionPanel();
  initCodePanel();
  initRuntimePanel();
  initGraphPanel();
  initEquationPanel();
  initTracePanel();
  initComplexityPanel();
  initTestPanel();
  initAppMenu();
  initPersistAndPresets();
  initTerminal();

  // Apply persisted settings after the menu/plot panels exist.
  applyAllSettings();
  restoreWorkspaceIfAvailable();

  // Optionally resume the last session saved in this browser.
  if (getSetting("autosaveSession")) {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) importGraph(JSON.parse(raw));
    } catch (e) {
      /* ignore corrupt session data */
    }
  }

  refreshNodeDetails();
  refreshCollapseButton();
  refreshBreadcrumb();
  render();

  // Push initial state to history stack
  setTimeout(saveHistoryState, 100);
})();
