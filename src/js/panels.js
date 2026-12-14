// @anchor(arch) #13 9fea2936-f72b-4e0e-aa50-e244b27d1552 | Workbench & workspace | VS Code-style rendering of the layout model: sashes, drag and drop, menus, workspace JSON and autosave.
// ============================================================
// WORKBENCH — activity bar, two side bars and a tabbed panel
// around the editor. State and moves live in layout-model.js.
// ============================================================

const WORKSPACE_STORAGE_KEY = "nodegroid:workspace:v1";
const WB_TOPBAR = 32;
const WB_ACTIVITY = 40;
const WB_MIN_EDITOR = 120;
const WB_DRAG_THRESHOLD = 5;
const PANEL_SIDE_SIZE = 380;
const WB_PART_NAMES = { primary: "Primary Side Bar", secondary: "Secondary Side Bar", panel: "Panel" };

let panelLayout = layoutDefault();
let workbench = null; // DOM references, built once
const viewUi = {}; // viewId → { root, header, actions }
let workspaceSaveTimer = null;
let wbDrag = null;
let wbMenu = null;
let wbSuppressClick = false;

// Icons are 16×16 stroke paths.
const WB_ICONS = {
  library: "M2 3h5v5H2zM9 3h5v5H9zM2 10h5v4H2zM9 10h5v4H9z",
  "variables-panel": "M3 3l10 10M13 3L3 13",
  "local-variables-panel": "M5 2C3 5 3 11 5 14M11 2c2 3 2 9 0 12M6 6l4 4M10 6l-4 4",
  "functions-panel": "M11 2c-4 0-2 12-6 12M4 7h7",
  "selected-panel": "M3 2l10 6-5 1-2 5z",
  outputpanel: "M2 3h12v10H2zM4 6l3 2-3 2M8 11h4",
  graphpanel: "M2 2v12h12M4 11l3-4 2 2 4-5",
  codepanel: "M6 4L2 8l4 4M10 4l4 4-4 4",
  "tracetable-panel": "M2 3h12v10H2zM2 7h12M6 3v10",
  equationpanel: "M12 3H4l4 5-4 5h8",
  complexitypanel: "M2 14h12M4 14v-3M7 14V8M10 14V5M13 14V2",
  testpanel: "M6 2h4M7 2v5l-4 7h10L9 7V2",
};

function wbIcon(path) {
  return (
    '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="' +
    path +
    '" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  );
}

function wbElement(tag, className, text) {
  const element = document.createElement(tag);
  for (const name of String(className || "").split(" ")) if (name) element.classList.add(name);
  if (text !== undefined) element.textContent = text;
  return element;
}

function wbButton(className, label, title, onClick) {
  const button = wbElement("button", className, label);
  button.type = "button";
  button.title = title;
  button.setAttribute("aria-label", title);
  button.onclick = (event) => {
    if (!wbSuppressClick) onClick(event);
  };
  return button;
}

function wbSetVar(element, name, value) {
  if (element && element.style && element.style.setProperty) element.style.setProperty(name, value);
}

// Moves only what is out of place, so focus and scroll positions survive.
function wbPlace(container, desired, park) {
  for (const child of Array.from(container.children)) {
    if (desired.includes(child)) continue;
    if (child.classList.contains("wb-view") && park) park.appendChild(child);
    else child.remove();
  }
  desired.forEach((element, index) => {
    if (container.children[index] !== element)
      container.insertBefore(element, container.children[index] || null);
  });
}

// ---- construction ----

function initPanelSystem() {
  workbench = buildWorkbench();
  for (const def of VIEW_DEFS) {
    const root = document.getElementById(def.id);
    if (root) viewUi[def.id] = prepareView(def, root);
  }
  renderWorkbench();
  observeViewVisibility();
  document.addEventListener("keydown", onLayoutKey);
  window.addEventListener("resize", renderWorkbench);
  window.addEventListener("nodegroid:settings-changed", scheduleWorkspaceSave);
}

function buildWorkbench() {
  const root = wbElement("div");
  root.id = "workbench";
  const activity = wbElement("nav", "wb-activity");
  activity.setAttribute("aria-label", "Activity bar");
  root.appendChild(activity);

  const parts = {};
  for (const part of LAYOUT_PARTS) {
    const section = wbElement("section", "wb-part wb-" + part);
    section.setAttribute("aria-label", WB_PART_NAMES[part]);
    const title = wbElement("header", "wb-title");
    const tabs = wbElement("div", "wb-tabs");
    const actions = wbElement("div", "wb-actions");
    const controls = wbElement("div", "wb-controls");
    title.append(tabs, actions, controls);
    const content = wbElement("div", "wb-content");
    tabs.addEventListener("wheel", (event) => (tabs.scrollLeft += event.deltaY), { passive: true });
    section.append(title, content);
    root.appendChild(section);

    const sash = wbElement("div", "wb-sash wb-sash-" + part);
    sash.setAttribute("role", "separator");
    root.appendChild(sash);
    bindPartSash(sash, part);
    title.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      wbShowMenu(event.clientX, event.clientY, wbViewListItems());
    });
    parts[part] = { section, title, tabs, actions, controls, content };
  }

  const maximize = wbButton("wb-control", "⌃", "Maximize Panel", () => {
    panelLayout.parts.panel.maximized = !panelLayout.parts.panel.maximized;
    commitLayout();
  });
  parts.panel.controls.append(
    maximize,
    wbButton("wb-control", "×", "Hide Panel (Ctrl+J)", () => togglePart("panel")),
  );
  parts.secondary.controls.append(
    wbButton("wb-control", "×", "Hide Secondary Side Bar (Ctrl+Alt+B)", () => togglePart("secondary")),
  );

  const drop = wbElement("div", "wb-drop hidden");
  root.appendChild(drop);
  document.body.appendChild(root);
  return { root, activity, parts, drop, maximize, park: document.getElementById("wb-park") };
}

function prepareView(def, root) {
  root.classList.add("wb-view");
  const found = (selector) => (root.querySelector ? root.querySelector(selector) : null);
  let header = found(":scope > .wb-view-header");
  if (!header) {
    header = wbElement("header", "wb-view-header");
    root.insertBefore(header, root.firstChild);
  }
  let actions = found(":scope > .wb-view-header > .wb-view-actions");
  if (!actions) {
    actions = wbElement("div", "wb-view-actions");
    header.appendChild(actions);
  }
  header.insertBefore(wbElement("span", "wb-view-title", def.title), header.firstChild);

  header.addEventListener("click", (event) => {
    if (wbSuppressClick || event.target.closest("button, input, select, label")) return;
    panelCollapse(def.id, !panelLayout.views[def.id].collapsed);
  });
  header.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    wbShowMenu(event.clientX, event.clientY, wbViewItems([def.id], { view: def.id }));
  });
  bindDrag(header, () => ({ view: def.id, label: def.title }));
  return { root, header, actions };
}

// ---- rendering ----

// Part sizes clamped to the window; the stored sizes are left alone.
function wbSizes() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const clamp = (part, max) => {
    const state = panelLayout.parts[part];
    if (!state.visible) return 0;
    return Math.max(PART_LIMITS[part].min, Math.min(Math.max(PART_LIMITS[part].min, max), state.size));
  };
  return {
    primary: clamp("primary", width * 0.4),
    secondary: clamp("secondary", width * 0.4),
    panel: clamp(
      "panel",
      panelLayout.panelPosition === "bottom" ? height - WB_TOPBAR - WB_MIN_EDITOR : width * 0.5,
    ),
  };
}

// The part of the window the graph canvas is actually visible in.
function editorRect() {
  const size = wbSizes();
  const position = panelLayout.panelPosition;
  return {
    left: WB_ACTIVITY + size.primary + (position === "left" ? size.panel : 0),
    top: WB_TOPBAR,
    right: window.innerWidth - size.secondary - (position === "right" ? size.panel : 0),
    bottom: window.innerHeight - (position === "bottom" ? size.panel : 0),
  };
}

function renderWorkbench() {
  if (!workbench) return;
  const size = wbSizes();
  const { root, parts } = workbench;
  for (const part of LAYOUT_PARTS) wbSetVar(root, "--wb-" + part, size[part] + "px");
  wbSetVar(root, "--wb-activity", WB_ACTIVITY + "px");
  for (const position of LAYOUT_PANEL_POSITIONS)
    root.classList.toggle("wb-panel-" + position, panelLayout.panelPosition === position);
  const maximized = panelLayout.parts.panel.visible && !!panelLayout.parts.panel.maximized;
  root.classList.toggle("wb-maximized", maximized);
  workbench.maximize.textContent = maximized ? "⌄" : "⌃";
  workbench.maximize.title = maximized ? "Restore Panel Size" : "Maximize Panel";

  const editor = editorRect();
  const page = document.documentElement;
  wbSetVar(page, "--editor-left", editor.left + "px");
  wbSetVar(page, "--editor-right", window.innerWidth - editor.right + "px");
  wbSetVar(page, "--editor-bottom", window.innerHeight - editor.bottom + "px");

  renderActivityBar();
  const shown = {}; // viewId → true when the view is alone in its part
  const content = {};
  for (const part of LAYOUT_PARTS) content[part] = renderPartTitle(part, shown);

  // Actions first: a view leaving a title bar must get its buttons back.
  for (const [id, ui] of Object.entries(viewUi)) {
    const box = layoutContainerOf(panelLayout, id);
    const home = shown[id] && box ? parts[box.part].actions : ui.header;
    if (ui.actions.parentElement !== home) home.appendChild(ui.actions);
  }
  for (const part of LAYOUT_PARTS) wbPlace(parts[part].content, content[part], workbench.park);
  for (const [id, ui] of Object.entries(viewUi)) {
    const open = panelLayout.views[id].open;
    const wasClosed = ui.root.classList.contains("hidden");
    ui.root.classList.toggle("hidden", !open);
    if (open && wasClosed) onViewOpened(id);
  }
}

// Views that skip updates while closed rebuild when they open.
function onViewOpened(id) {
  if (id === "equationpanel" && typeof refreshEquationPanel === "function") refreshEquationPanel();
  else if (id === "complexitypanel" && typeof refreshComplexityPanel === "function") refreshComplexityPanel();
  else if (id === "tracetable-panel" && typeof traceBuildTable === "function") traceBuildTable();
}

function renderActivityBar() {
  const activity = workbench.activity;
  activity.innerHTML = "";
  const state = panelLayout.parts.primary;
  for (const box of layoutContainers(panelLayout, "primary")) {
    const views = layoutOpenViews(panelLayout, box);
    const title = layoutContainerTitle(panelLayout, box);
    const item = wbButton("wb-activity-item", undefined, title, () => {
      if (state.visible && state.active === box.id) state.visible = false;
      else {
        state.active = box.id;
        state.visible = true;
      }
      commitLayout();
    });
    item.innerHTML = wbIcon(WB_ICONS[views[0]] || "");
    item.dataset.container = box.id;
    item.classList.toggle("active", state.visible && state.active === box.id);
    bindContainerSource(item, box.id, title);
    activity.appendChild(item);
  }
}

// Draws a part's title bar and returns the elements its content should hold.
function renderPartTitle(part, shown) {
  const ui = workbench.parts[part];
  const state = panelLayout.parts[part];
  ui.section.classList.toggle("hidden", !state.visible);
  const scrolled = ui.tabs.scrollLeft || 0;
  ui.tabs.innerHTML = "";
  const active = layoutActiveContainer(panelLayout, part);
  const boxes = part === "primary" ? (active ? [active] : []) : layoutContainers(panelLayout, part);
  for (const box of boxes) {
    const title = layoutContainerTitle(panelLayout, box);
    const tab = wbButton("wb-tab", title, title, () => {
      state.active = box.id;
      commitLayout();
    });
    tab.dataset.container = box.id;
    tab.classList.toggle("active", box === active);
    bindContainerSource(tab, box.id, title);
    ui.tabs.appendChild(tab);
  }
  wbKeepTabInView(ui.tabs, scrolled);
  if (!active) return [wbElement("div", "wb-empty", "Drag a view here to display it.")];

  const open = layoutOpenViews(panelLayout, active).filter((id) => viewUi[id]);
  const single = open.length === 1;
  const horizontal = part === "panel" && panelLayout.panelPosition === "bottom";
  const elements = [];
  let previous = null; // last expanded view, which a sash can resize
  for (const id of open) {
    const view = viewUi[id];
    const meta = panelLayout.views[id];
    const collapsed = !single && !horizontal && meta.collapsed;
    view.header.classList.toggle("hidden", single);
    view.root.classList.toggle("collapsed", collapsed);
    view.root.style.flex = collapsed ? "0 0 auto" : (single ? 1 : meta.flex) + " 1 0px";
    if (!collapsed && previous) {
      const sash = wbElement("div", "wb-view-sash");
      bindViewSash(sash, previous, id, open, horizontal);
      elements.push(sash);
    }
    if (!collapsed) previous = id;
    if (single) shown[id] = true;
    elements.push(view.root);
  }
  return elements;
}

// Rebuilding the strip resets its scroll; restore it and keep the active tab visible.
function wbKeepTabInView(strip, scrolled) {
  strip.scrollLeft = scrolled;
  const tab = Array.from(strip.children).find((item) => item.classList.contains("active"));
  if (!tab) return;
  const left = tab.offsetLeft - strip.offsetLeft;
  const right = left + tab.offsetWidth - strip.clientWidth;
  if (left < strip.scrollLeft) strip.scrollLeft = left;
  else if (right > strip.scrollLeft) strip.scrollLeft = right;
}

function commitLayout() {
  renderWorkbench();
  scheduleWorkspaceSave();
}

// ---- public panel API ----

function panelShow(id) {
  if (!layoutOpenView(panelLayout, id)) return false;
  commitLayout();
  return true;
}

function panelHide(id) {
  if (!layoutCloseView(panelLayout, id)) return false;
  commitLayout();
  return true;
}

// View commands reveal a view that is not on screen, and close one that is.
function panelToggle(id) {
  return panelNeedsReveal(id) ? panelShow(id) : panelHide(id);
}

function panelIsVisible(id) {
  return !!(panelLayout.views[id] && panelLayout.views[id].open);
}

// True when a view is closed.
function panelIsClosed(id) {
  return !panelIsVisible(id);
}

// True when the view is closed or its whole part is hidden.
function panelNeedsOpen(id) {
  if (panelIsClosed(id)) return true;
  const box = layoutContainerOf(panelLayout, id);
  return !!box && !panelLayout.parts[box.part].visible;
}

// True when the view is not on screen: also another tab in front, or collapsed.
function panelNeedsReveal(id) {
  if (panelNeedsOpen(id)) return true;
  const box = layoutContainerOf(panelLayout, id);
  if (!box) return false;
  if (layoutActiveContainer(panelLayout, box.part) !== box) return true;
  return panelLayout.views[id].collapsed && layoutOpenViews(panelLayout, box).length > 1;
}

function panelCollapse(id, collapsed) {
  if (!panelLayout.views[id]) return;
  panelLayout.views[id].collapsed = !!collapsed;
  commitLayout();
}

function togglePart(part) {
  layoutTogglePart(panelLayout, part);
  commitLayout();
}

function toggleBottomPanel() {
  togglePart("panel");
}

function toggleTerminal() {
  const input = document.getElementById("terminal-input");
  if (!panelNeedsReveal("outputpanel") && document.activeElement === input) {
    togglePart("panel");
    return;
  }
  panelShow("outputpanel");
  if (input) input.focus();
}

function onLayoutKey(event) {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey) return;
  const key = String(event.key || "").toLowerCase();
  if (event.altKey && event.code === "KeyB") togglePart("secondary");
  else if (!event.altKey && key === "b") togglePart("primary");
  else if (!event.altKey && key === "j") togglePart("panel");
  else if (!event.altKey && event.code === "Backquote") toggleTerminal();
  else return;
  event.preventDefault();
}

// Feature modules may still add or remove "hidden" on a view root.
function observeViewVisibility() {
  if (!window.MutationObserver) return;
  const observer = new MutationObserver((records) => {
    let changed = false;
    for (const record of records) {
      const id = record.target.id;
      const meta = panelLayout.views[id];
      if (!meta) continue;
      const visible = !record.target.classList.contains("hidden");
      if (visible === meta.open) continue;
      if (visible) layoutOpenView(panelLayout, id);
      else layoutCloseView(panelLayout, id);
      changed = true;
    }
    if (changed) commitLayout();
  });
  for (const ui of Object.values(viewUi))
    observer.observe(ui.root, { attributes: true, attributeFilter: ["class"] });
}

// ---- sashes ----

function wbTrackPointer(event, move, cursor) {
  event.preventDefault();
  const body = document.body;
  if (body.style) body.style.cursor = cursor;
  body.classList.add("wb-resizing");
  const end = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", end);
    if (body.style) body.style.cursor = "";
    body.classList.remove("wb-resizing");
    scheduleWorkspaceSave();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", end);
}

function bindPartSash(sash, part) {
  sash.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    const horizontal = part === "panel" && panelLayout.panelPosition === "bottom";
    const resize = (e) => {
      const sizes = wbSizes();
      const position = panelLayout.panelPosition;
      let size;
      if (part === "primary") size = e.clientX - WB_ACTIVITY;
      else if (part === "secondary") size = window.innerWidth - e.clientX;
      else if (position === "left") size = e.clientX - WB_ACTIVITY - sizes.primary;
      else if (position === "right") size = window.innerWidth - sizes.secondary - e.clientX;
      else size = window.innerHeight - e.clientY;
      // Dragging well past the minimum closes the part; dragging back reopens it.
      if (size < PART_LIMITS[part].min / 2) layoutHidePart(panelLayout, part);
      else {
        layoutShowPart(panelLayout, part);
        panelLayout.parts[part].size = Math.max(PART_LIMITS[part].min, size);
        panelLayout.parts.panel.maximized = false;
      }
      renderWorkbench();
    };
    wbTrackPointer(event, resize, horizontal ? "ns-resize" : "ew-resize");
  });
  sash.addEventListener("dblclick", () => {
    panelLayout.parts[part].size = PART_LIMITS[part].size;
    commitLayout();
  });
}

function bindViewSash(sash, beforeId, afterId, open, horizontal) {
  sash.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    const measure = (id) => {
      const rect = viewUi[id].root.getBoundingClientRect();
      return horizontal ? rect.width : rect.height;
    };
    // Freeze every expanded view at its current size, then trade space between two.
    const expanded = open.filter((id) => horizontal || !panelLayout.views[id].collapsed);
    const sizes = new Map(expanded.map((id) => [id, measure(id)]));
    const apply = () => {
      for (const [id, value] of sizes) {
        panelLayout.views[id].flex = Math.max(1, value);
        viewUi[id].root.style.flex = panelLayout.views[id].flex + " 1 0px";
      }
    };
    const start = horizontal ? event.clientX : event.clientY;
    const before = sizes.get(beforeId);
    const total = before + sizes.get(afterId);
    const resize = (e) => {
      const delta = (horizontal ? e.clientX : e.clientY) - start;
      const next = Math.max(60, Math.min(total - 60, before + delta));
      sizes.set(beforeId, next);
      sizes.set(afterId, total - next);
      apply();
    };
    wbTrackPointer(event, resize, horizontal ? "ew-resize" : "ns-resize");
  });
  sash.addEventListener("dblclick", () => {
    for (const id of open) panelLayout.views[id].flex = 1;
    commitLayout();
  });
}

// ---- drag and drop ----

function bindContainerSource(element, containerId, label) {
  bindDrag(element, () => ({ container: containerId, label }));
  element.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const box = layoutContainerById(panelLayout, containerId);
    if (!box) return;
    const items = wbViewItems(layoutOpenViews(panelLayout, box), { container: containerId });
    wbShowMenu(event.clientX, event.clientY, items);
  });
}

function bindDrag(element, getSource) {
  element.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    const control = event.target.closest("button, input, select, textarea, label");
    if (control && control !== element) return;
    event.preventDefault();
    wbDrag = { source: getSource(), x: event.clientX, y: event.clientY, ghost: null, target: null };
    window.addEventListener("mousemove", onDragMove);
    window.addEventListener("mouseup", onDragEnd);
    document.addEventListener("keydown", onDragKey, true);
  });
}

function onDragMove(event) {
  if (!wbDrag) return;
  if (!wbDrag.ghost) {
    if (Math.hypot(event.clientX - wbDrag.x, event.clientY - wbDrag.y) < WB_DRAG_THRESHOLD) return;
    wbDrag.ghost = wbElement("div", "wb-ghost", wbDrag.source.label);
    document.body.appendChild(wbDrag.ghost);
    document.body.classList.add("wb-dragging");
  }
  wbDrag.ghost.style.left = event.clientX + 12 + "px";
  wbDrag.ghost.style.top = event.clientY + 10 + "px";
  wbDrag.target = dropTargetAt(event.clientX, event.clientY);
  showDropMark(wbDrag.target);
}

function onDragKey(event) {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  finishDrag(false);
}

function onDragEnd() {
  finishDrag(true);
}

function finishDrag(apply) {
  window.removeEventListener("mousemove", onDragMove);
  window.removeEventListener("mouseup", onDragEnd);
  document.removeEventListener("keydown", onDragKey, true);
  const drag = wbDrag;
  wbDrag = null;
  if (!drag || !drag.ghost) return;
  drag.ghost.remove();
  document.body.classList.remove("wb-dragging");
  showDropMark(null);
  // The mouseup that ends a drag must not also click the tab under it.
  wbSuppressClick = true;
  setTimeout(() => (wbSuppressClick = false), 0);
  if (apply && drag.target) applyDrop(drag.source, drag.target);
}

function applyDrop(source, target) {
  const moved = source.view
    ? layoutMoveView(panelLayout, source.view, target)
    : layoutMoveContainer(panelLayout, source.container, target);
  if (moved) commitLayout();
}

function showDropMark(target) {
  const mark = workbench.drop;
  mark.classList.toggle("hidden", !target);
  if (!target) return;
  for (const key of ["left", "top", "width", "height"]) mark.style[key] = target.mark[key] + "px";
}

function wbInside(rect, x, y) {
  return x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height;
}

function wbBox(left, top, width, height) {
  return { left, top, width, height };
}

// Where a tab or icon would be inserted among `items`, and the line to draw there.
function wbInsertion(items, x, y, vertical, bounds) {
  let before = null;
  let at = null;
  for (const item of items) {
    const rect = item.getBoundingClientRect();
    if (vertical ? y < rect.top + rect.height / 2 : x < rect.left + rect.width / 2) {
      before = item.dataset.container;
      at = vertical ? rect.top : rect.left;
      break;
    }
  }
  if (at === null) {
    const last = items.length ? items[items.length - 1].getBoundingClientRect() : null;
    if (vertical) at = last ? last.top + last.height : bounds.top;
    else at = last ? last.left + last.width : bounds.left;
  }
  return {
    before,
    mark: vertical ? wbBox(bounds.left, at - 1, bounds.width, 2) : wbBox(at - 1, bounds.top, 2, bounds.height),
  };
}

// Dropping on a view joins its container, before or after that view.
function wbViewTarget(box, x, y, horizontal, fallback) {
  const open = layoutOpenViews(panelLayout, box);
  for (let i = 0; i < open.length; i++) {
    const rect = viewUi[open[i]].root.getBoundingClientRect();
    if (!wbInside(rect, x, y)) continue;
    const first = horizontal ? x < rect.left + rect.width / 2 : y < rect.top + rect.height / 2;
    const halfWidth = rect.width / 2;
    const halfHeight = rect.height / 2;
    const mark = horizontal
      ? wbBox(rect.left + (first ? 0 : halfWidth), rect.top, halfWidth, rect.height)
      : wbBox(rect.left, rect.top + (first ? 0 : halfHeight), rect.width, halfHeight);
    return { into: box.id, before: first ? open[i] : open[i + 1] || null, mark };
  }
  return { into: box.id, before: null, mark: fallback };
}

// Hidden parts can be opened by dropping near the matching editor edge.
function wbEdgeTarget(x, y) {
  const editor = editorRect();
  const width = editor.right - editor.left;
  const height = editor.bottom - editor.top;
  if (!wbInside(wbBox(editor.left, editor.top, width, height), x, y)) return null;
  const edge = 60;
  const position = panelLayout.panelPosition;
  const hidden = (part) => !panelLayout.parts[part].visible;
  const strip = (part, mark) => ({ part, before: null, mark });
  const left = wbBox(editor.left, editor.top, edge, height);
  const right = wbBox(editor.right - edge, editor.top, edge, height);
  if (hidden("panel")) {
    const bottom = wbBox(editor.left, editor.bottom - edge, width, edge);
    if (position === "bottom" && wbInside(bottom, x, y)) return strip("panel", bottom);
    if (position === "left" && wbInside(left, x, y)) return strip("panel", left);
    if (position === "right" && wbInside(right, x, y)) return strip("panel", right);
  }
  if (hidden("primary") && wbInside(left, x, y)) return strip("primary", left);
  if (hidden("secondary") && wbInside(right, x, y)) return strip("secondary", right);
  return null;
}

function dropTargetAt(x, y) {
  const activity = workbench.activity.getBoundingClientRect();
  if (wbInside(activity, x, y)) {
    const items = Array.from(workbench.activity.children);
    return { part: "primary", ...wbInsertion(items, x, y, true, activity) };
  }
  for (const part of LAYOUT_PARTS) {
    if (!panelLayout.parts[part].visible) continue;
    const ui = workbench.parts[part];
    const title = ui.title.getBoundingClientRect();
    if (wbInside(title, x, y)) {
      // The primary side bar's tabs are the activity bar, so its title adds at the end.
      if (part === "primary") return { part, before: null, mark: title };
      return { part, ...wbInsertion(Array.from(ui.tabs.children), x, y, false, title) };
    }
    const content = ui.content.getBoundingClientRect();
    if (!wbInside(content, x, y)) continue;
    const box = layoutActiveContainer(panelLayout, part);
    if (!box) return { part, before: null, mark: content };
    const horizontal = part === "panel" && panelLayout.panelPosition === "bottom";
    return wbViewTarget(box, x, y, horizontal, content);
  }
  return wbEdgeTarget(x, y);
}

// ---- context menus ----

function wbViewListItems() {
  const items = VIEW_DEFS.map((def) => ({
    label: def.title,
    checked: panelIsVisible(def.id),
    run: () => (panelIsVisible(def.id) ? panelHide(def.id) : panelShow(def.id)),
  }));
  items.push("-", { label: "Reset Layout", run: resetWorkspaceLayout });
  return items;
}

// `source` says whether a move takes one view or a whole tab.
function wbViewItems(viewIds, source) {
  const box = layoutContainerOf(panelLayout, viewIds[0]);
  if (!box) return [];
  const name = source.view ? viewDef(source.view).title : layoutContainerTitle(panelLayout, box);
  const items = [{ label: "Hide '" + name + "'", run: () => viewIds.forEach(panelHide) }, "-"];
  for (const part of LAYOUT_PARTS) {
    if (part === box.part) continue;
    items.push({ label: "Move to " + WB_PART_NAMES[part], run: () => applyDrop(source, { part }) });
  }
  items.push({
    label: "Reset Location",
    run: () => {
      for (const id of viewIds) layoutResetView(panelLayout, id);
      commitLayout();
    },
  });
  if (box.part === "panel") {
    items.push("-");
    for (const position of LAYOUT_PANEL_POSITIONS)
      items.push({
        label: "Panel Position: " + position[0].toUpperCase() + position.slice(1),
        checked: panelLayout.panelPosition === position,
        run: () => setPanelPosition(position),
      });
  }
  items.push("-", ...wbViewListItems());
  return items;
}

function setPanelPosition(position) {
  if (!LAYOUT_PANEL_POSITIONS.includes(position)) return;
  // A height makes a poor width, so changing orientation starts from a fitting size.
  if ((position === "bottom") !== (panelLayout.panelPosition === "bottom"))
    panelLayout.parts.panel.size = position === "bottom" ? PART_LIMITS.panel.size : PANEL_SIDE_SIZE;
  panelLayout.panelPosition = position;
  panelLayout.parts.panel.maximized = false;
  commitLayout();
}

function wbHideMenu() {
  if (!wbMenu) return;
  wbMenu.remove();
  wbMenu = null;
  document.removeEventListener("mousedown", wbMenuOutside, true);
  document.removeEventListener("keydown", wbMenuKey, true);
}

function wbMenuOutside(event) {
  if (wbMenu && !wbMenu.contains(event.target)) wbHideMenu();
}

function wbMenuKey(event) {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  wbHideMenu();
}

function wbShowMenu(x, y, items) {
  wbHideMenu();
  if (!items.length) return;
  wbMenu = wbElement("div", "wb-menu");
  wbMenu.setAttribute("role", "menu");
  for (const item of items) {
    if (item === "-") {
      wbMenu.appendChild(wbElement("div", "wb-menu-divider"));
      continue;
    }
    const button = wbButton("wb-menu-item", (item.checked ? "✓ " : "") + item.label, item.label, () => {
      wbHideMenu();
      item.run();
    });
    button.setAttribute("role", "menuitem");
    wbMenu.appendChild(button);
  }
  document.body.appendChild(wbMenu);
  const rect = wbMenu.getBoundingClientRect();
  wbMenu.style.left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4)) + "px";
  wbMenu.style.top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4)) + "px";
  document.addEventListener("mousedown", wbMenuOutside, true);
  document.addEventListener("keydown", wbMenuKey, true);
}

// ---- workspace files and autosave ----

function serializePanelLayout() {
  return JSON.parse(JSON.stringify(panelLayout));
}

// Returns false for data this version cannot read (e.g. the old dock layout).
function applyPanelLayout(layout) {
  const next = layoutSanitize(layout);
  if (!next) return false;
  panelLayout = next;
  commitLayout();
  return true;
}

function collectWorkspace() {
  return {
    version: 1,
    app: "nodegroid",
    settings: typeof exportSettingsData === "function" ? exportSettingsData().settings : {},
    panelLayout: serializePanelLayout(),
    plotConfig: typeof chartWorkspaceState === "function" ? chartWorkspaceState() : {},
  };
}

function applyWorkspace(data, options) {
  if (!data || data.app !== "nodegroid" || data.version !== 1) throw new Error("Unsupported workspace file.");
  const silent = !!(options && options.silent);
  if (data.settings && typeof importSettingsData === "function")
    importSettingsData({ version: 1, settings: data.settings }, { silent });
  if (data.panelLayout && !applyPanelLayout(data.panelLayout) && !silent && typeof toast === "function")
    toast("Panel layout from an older version was skipped");
  // Chart styling lives in Settings and the graph file, not the workspace.
  if (data.plotConfig && typeof chartApplyWorkspace === "function") chartApplyWorkspace(data.plotConfig);
}

function scheduleWorkspaceSave() {
  if (workspaceSaveTimer) clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = setTimeout(() => {
    if (typeof getSetting === "function" && getSetting("autosaveWorkspace") === false) return;
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(collectWorkspace()));
    } catch (error) {
      console.error("Could not autosave workspace:", error);
    }
  }, 250);
}

function restoreWorkspaceIfAvailable() {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) applyWorkspace(JSON.parse(raw), { silent: true });
  } catch (error) {
    console.warn("Could not restore workspace:", error);
  }
}

function downloadWorkspaceJSON() {
  downloadJSONFile(collectWorkspace(), "nodegroid-workspace-" + timestampSlug() + ".json");
}

function openWorkspacePicker() {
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
        applyWorkspace(JSON.parse(reader.result));
        toast("Workspace loaded");
      } catch (error) {
        alert("Could not load workspace: " + (error.message || error));
      }
      input.remove();
    };
    reader.onerror = () => alert("Could not read the selected workspace file.");
    reader.readAsText(file);
  };
  document.body.appendChild(input);
  input.click();
}

function resetWorkspaceLayout() {
  panelLayout = layoutDefault();
  commitLayout();
}
