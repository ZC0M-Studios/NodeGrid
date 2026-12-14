// @anchor(arch) #33 6c3ccc25-38fa-4389-a862-a902ffca7b8c | Layout model | Parts, view containers and views as VS Code arranges them; pure state and moves.
// ============================================================
// LAYOUT MODEL — no DOM. The workbench has three parts (primary
// side bar, secondary side bar, panel). A part holds view
// containers (activity-bar icon or tab); a container holds one or
// more views. Array order of `containers` is the tab order.
// ============================================================

const LAYOUT_VERSION = 2;
const LAYOUT_PARTS = ["primary", "secondary", "panel"];
const LAYOUT_PANEL_POSITIONS = ["bottom", "left", "right"];
const PART_LIMITS = {
  primary: { size: 220, min: 170 },
  secondary: { size: 260, min: 170 },
  panel: { size: 240, min: 120 },
};

// `group` puts views in one shared container; other views get their own.
const VIEW_DEFS = [
  { id: "library", title: "Node Library", part: "primary", open: true },
  { id: "variables-panel", title: "Variables", part: "secondary", group: "inspector", open: true },
  { id: "local-variables-panel", title: "Local Variables", part: "secondary", group: "inspector", open: true },
  { id: "functions-panel", title: "Functions", part: "secondary", group: "inspector", open: true },
  { id: "selected-panel", title: "Selected Node", part: "secondary", group: "inspector", open: true },
  { id: "outputpanel", title: "Terminal", part: "panel", open: true },
  { id: "graphpanel", title: "Plot", part: "panel", open: true },
  { id: "codepanel", title: "Generated Code", part: "panel", open: false },
  { id: "tracetable-panel", title: "Trace Table", part: "panel", open: false },
  { id: "equationpanel", title: "Equation", part: "panel", open: false },
  { id: "complexitypanel", title: "Complexity", part: "panel", open: false },
  { id: "testpanel", title: "Tests", part: "panel", open: false },
];
const VIEW_GROUP_TITLES = { inspector: "Inspector" };

function viewDef(id) {
  return VIEW_DEFS.find((def) => def.id === id) || null;
}

function layoutContainerById(state, id) {
  return state.containers.find((box) => box.id === id) || null;
}

function layoutContainerOf(state, viewId) {
  return state.containers.find((box) => box.views.includes(viewId)) || null;
}

function layoutOpenViews(state, box) {
  return box.views.filter((id) => state.views[id].open);
}

// Containers of a part that have something to show, in tab order.
function layoutContainers(state, part) {
  return state.containers.filter((box) => box.part === part && layoutOpenViews(state, box).length);
}

function layoutActiveContainer(state, part) {
  const list = layoutContainers(state, part);
  const box = list.find((item) => item.id === state.parts[part].active) || list[0] || null;
  if (box) state.parts[part].active = box.id;
  return box;
}

function layoutContainerTitle(state, box) {
  const open = layoutOpenViews(state, box);
  if (open.length > 1 && VIEW_GROUP_TITLES[box.id]) return VIEW_GROUP_TITLES[box.id];
  const def = viewDef(open[0] || box.views[0]);
  return def ? def.title : "";
}

function layoutNewContainerId(state, base) {
  let id = base;
  for (let n = 2; layoutContainerById(state, id); n++) id = base + "-" + n;
  return id;
}

function layoutInsertContainer(state, box, before) {
  const at = state.containers.findIndex((item) => item.id === before);
  state.containers.splice(at < 0 ? state.containers.length : at, 0, box);
}

function layoutPrune(state) {
  state.containers = state.containers.filter((box) => box.views.length);
  for (const part of LAYOUT_PARTS) layoutActiveContainer(state, part);
}

function layoutDefault() {
  const state = { version: LAYOUT_VERSION, panelPosition: "bottom", parts: {}, containers: [], views: {} };
  for (const part of LAYOUT_PARTS)
    state.parts[part] = { size: PART_LIMITS[part].size, visible: true, active: "" };
  state.parts.panel.maximized = false;
  for (const def of VIEW_DEFS) {
    state.views[def.id] = { open: def.open, collapsed: false, flex: 1 };
    const id = def.group || def.id;
    let box = layoutContainerById(state, id);
    if (!box) state.containers.push((box = { id, part: def.part, views: [] }));
    box.views.push(def.id);
  }
  for (const part of LAYOUT_PARTS) layoutActiveContainer(state, part);
  return state;
}

// ---- open / close / show ----

function layoutOpenView(state, viewId) {
  const box = layoutContainerOf(state, viewId);
  if (!box) return false;
  state.views[viewId].open = true;
  state.views[viewId].collapsed = false;
  state.parts[box.part].visible = true;
  state.parts[box.part].active = box.id;
  return true;
}

// Closing the last open view of a part hides the part.
function layoutCloseView(state, viewId) {
  const box = layoutContainerOf(state, viewId);
  if (!box) return false;
  state.views[viewId].open = false;
  if (layoutContainers(state, box.part).length) layoutActiveContainer(state, box.part);
  else layoutHidePart(state, box.part);
  return true;
}

function layoutHidePart(state, part) {
  state.parts[part].visible = false;
  if (part === "panel") state.parts.panel.maximized = false;
}

// Showing a part with nothing open opens its first container's views.
function layoutShowPart(state, part) {
  state.parts[part].visible = true;
  if (layoutContainers(state, part).length) return;
  const box = state.containers.find((item) => item.part === part);
  if (!box) return;
  for (const id of box.views) state.views[id].open = true;
  state.parts[part].active = box.id;
}

function layoutTogglePart(state, part) {
  if (state.parts[part].visible) layoutHidePart(state, part);
  else layoutShowPart(state, part);
}

// ---- moving ----
// target = { part, before }  → a new tab/icon in `part`, before container `before`
// target = { into, before }  → join container `into`, before view `before`
// A missing `before` means "at the end".

function layoutRevealContainer(state, box) {
  state.parts[box.part].visible = true;
  state.parts[box.part].active = box.id;
}

function layoutJoin(state, to, viewIds, before) {
  const at = before ? to.views.indexOf(before) : -1;
  to.views.splice(at < 0 ? to.views.length : at, 0, ...viewIds);
  // Old weights are pixel sizes from another stack; share the space again.
  for (const id of to.views) state.views[id].flex = 1;
  layoutPrune(state);
  layoutRevealContainer(state, to);
}

function layoutMoveContainer(state, containerId, target) {
  const box = layoutContainerById(state, containerId);
  if (!box || !target) return false;
  if (target.into) {
    const to = layoutContainerById(state, target.into);
    if (!to || to === box) return false;
    const moving = box.views.splice(0, box.views.length);
    layoutJoin(state, to, moving, target.before);
    return true;
  }
  if (!LAYOUT_PARTS.includes(target.part) || target.before === containerId) return false;
  state.containers.splice(state.containers.indexOf(box), 1);
  box.part = target.part;
  layoutInsertContainer(state, box, target.before);
  layoutPrune(state);
  layoutRevealContainer(state, box);
  return true;
}

function layoutMoveView(state, viewId, target) {
  const from = layoutContainerOf(state, viewId);
  if (!from || !target) return false;
  if (target.into) {
    const to = layoutContainerById(state, target.into);
    if (!to || target.before === viewId || (to === from && from.views.length === 1)) return false;
    from.views.splice(from.views.indexOf(viewId), 1);
    layoutJoin(state, to, [viewId], target.before);
    return true;
  }
  if (from.views.length === 1) return layoutMoveContainer(state, from.id, target);
  if (!LAYOUT_PARTS.includes(target.part)) return false;
  from.views.splice(from.views.indexOf(viewId), 1);
  const box = { id: layoutNewContainerId(state, viewId), part: target.part, views: [viewId] };
  layoutInsertContainer(state, box, target.before);
  layoutPrune(state);
  layoutRevealContainer(state, box);
  return true;
}

// Puts a view back into its default part and group.
function layoutResetView(state, viewId) {
  const def = viewDef(viewId);
  if (!def) return false;
  const homeId = def.group || def.id;
  const home = state.containers.find((box) => box.id === homeId && box.part === def.part);
  if (!home) return layoutMoveView(state, viewId, { part: def.part });
  if (home === layoutContainerOf(state, viewId)) return false;
  const later = VIEW_DEFS.slice(VIEW_DEFS.indexOf(def) + 1).find((item) => home.views.includes(item.id));
  return layoutMoveView(state, viewId, { into: home.id, before: later ? later.id : null });
}

// ---- persisted data ----

// Returns a clean state, or null when the data is not a current layout.
function layoutSanitize(data) {
  if (!data || data.version !== LAYOUT_VERSION || !data.parts || !Array.isArray(data.containers))
    return null;
  const state = layoutDefault();
  if (LAYOUT_PANEL_POSITIONS.includes(data.panelPosition)) state.panelPosition = data.panelPosition;

  const seen = new Set();
  const containers = [];
  for (const item of data.containers) {
    if (!item || typeof item.id !== "string" || !LAYOUT_PARTS.includes(item.part) || !Array.isArray(item.views))
      continue;
    if (containers.some((box) => box.id === item.id)) continue;
    const views = item.views.filter((id) => viewDef(id) && !seen.has(id) && seen.add(id));
    if (views.length) containers.push({ id: item.id, part: item.part, views });
  }
  state.containers = containers;
  // Views the file does not place go back to their default spot.
  for (const def of VIEW_DEFS) {
    if (seen.has(def.id)) continue;
    const homeId = def.group || def.id;
    const home = state.containers.find((box) => box.id === homeId && box.part === def.part);
    if (home) home.views.push(def.id);
    else state.containers.push({ id: layoutNewContainerId(state, homeId), part: def.part, views: [def.id] });
  }

  for (const def of VIEW_DEFS) {
    const view = data.views && data.views[def.id];
    if (!view) continue;
    const flex = Number(view.flex);
    state.views[def.id] = {
      open: !!view.open,
      collapsed: !!view.collapsed,
      flex: flex > 0 && flex < 100000 ? flex : 1,
    };
  }
  for (const part of LAYOUT_PARTS) {
    const source = data.parts[part];
    if (!source) continue;
    const size = Number(source.size);
    if (Number.isFinite(size))
      state.parts[part].size = Math.max(PART_LIMITS[part].min, Math.min(4000, size));
    state.parts[part].visible = !!source.visible;
    state.parts[part].active = typeof source.active === "string" ? source.active : "";
  }
  state.parts.panel.maximized = !!(data.parts.panel && data.parts.panel.maximized);
  for (const part of LAYOUT_PARTS) layoutActiveContainer(state, part);
  return state;
}
