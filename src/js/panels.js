// @anchor(arch) #13 9fea2936-f72b-4e0e-aa50-e244b27d1552 | Panel & workspace system | Dock/float geometry, visibility, workspace JSON and autosave.
// ============================================================
// DOCKABLE PANELS AND WORKSPACE LAYOUT
// ============================================================

const WORKSPACE_STORAGE_KEY = "nodegroid:workspace:v1";
const PANEL_DEFS = [
  { id: "library", title: "Node Library", dock: "left", visible: true },
  { id: "variables-panel", title: "Variables", dock: "right", visible: true },
  { id: "local-variables-panel", title: "Local Variables", dock: "right", visible: true },
  { id: "functions-panel", title: "Functions", dock: "right", visible: true },
  { id: "selected-panel", title: "Selected Node", dock: "right", visible: true },
  { id: "outputpanel", title: "Terminal", dock: "bottom", visible: false },
  { id: "codepanel", title: "Generated Code", dock: "bottom", visible: false },
  { id: "graphpanel", title: "Plot", dock: "bottom", visible: false },
  { id: "tracetable-panel", title: "Trace Table", dock: "bottom", visible: false },
  { id: "equationpanel", title: "Equation", dock: "float", visible: false },
  { id: "complexitypanel", title: "Complexity", dock: "float", visible: false },
  { id: "testpanel", title: "Tests", dock: "float", visible: false },
];
let panelLayout = {
  version: 1,
  docks: { left: { size: 200 }, right: { size: 240 }, bottom: { size: 230, collapsed: true, active: "outputpanel" } },
  panels: {},
};
let panelRoots = {};
let panelDocks = {};
let workspaceSaveTimer = null;

function initPanelSystem() {
  const workbench = document.createElement("div");
  workbench.id = "panel-workbench";
  workbench.innerHTML =
    '<aside class="dock-side dock-left" data-dock="left"><div class="dock-stack"></div></aside>' +
    '<aside class="dock-side dock-right" data-dock="right"><div class="dock-stack"></div></aside>' +
    '<section class="dock-bottom" data-dock="bottom"><div class="dock-bottom-bar"><div class="dock-tabs"></div><button class="mini-btn dock-bottom-toggle" type="button" title="Collapse bottom panel">⌄</button></div><div class="dock-content"></div></section>';
  document.body.appendChild(workbench);
  const bottomToggle = workbench.querySelector(".dock-bottom-toggle");
  panelDocks = {
    left: workbench.querySelector(".dock-left .dock-stack"),
    right: workbench.querySelector(".dock-right .dock-stack"),
    bottom: workbench.querySelector(".dock-bottom .dock-content"),
  };
  if (!panelDocks.left || !panelDocks.right || !panelDocks.bottom) return;
  if (bottomToggle) bottomToggle.onclick = toggleBottomPanel;
  splitInspectorPanels();

  for (const def of PANEL_DEFS) {
    const root = document.getElementById(def.id);
    if (!root) continue;
    panelRoots[def.id] = root;
    root.classList.add("dock-panel");
    const state = panelLayout.panels[def.id] || {
      dock: def.dock,
      visible: def.visible,
      collapsed: false,
      float: null,
    };
    panelLayout.panels[def.id] = state;
    const oldHeader = root.querySelector(":scope > .codepanel-header");
    const header = oldHeader || document.createElement("div");
    header.classList.add("dock-panel-header");
    header.setAttribute("data-panel-header", "");
    if (!oldHeader) {
      const title = document.createElement("span");
      title.className = "panel-title";
      title.textContent = def.title;
      header.appendChild(title);
    }
    let body = root.querySelector(":scope > .dock-panel-body");
    if (!body) {
      body = document.createElement("div");
      body.className = "dock-panel-body";
      for (const child of Array.from(root.childNodes)) {
        if (child !== header) {
          if (def.id === "library" && child.nodeType === 1 && child.classList.contains("panel-title")) {
            child.remove();
            continue;
          }
          body.appendChild(child);
        }
      }
    }
    if (header.parentNode !== root) root.insertBefore(header, root.firstChild);
    if (body.parentNode !== root) root.appendChild(body);
    addPanelControls(def.id, header);
    root.classList.toggle("panel-collapsed", !!state.collapsed);
    root.classList.toggle("hidden", !state.visible);
    placePanel(def.id, state.dock, false);
    bindPanelDrag(def.id, header);
  }
  buildPanelResizers(workbench);
  refreshStackResizers();
  renderBottomTabs();
  setBottomCollapsed(!!panelLayout.docks.bottom.collapsed, false);
  observeExternalVisibility();
  window.addEventListener("nodegroid:settings-changed", scheduleWorkspaceSave);
}

function splitInspectorPanels() {
  const inspector = document.getElementById("inspector");
  if (!inspector) return;
  const sections = Array.from(inspector.querySelectorAll(":scope > .inspector-section"));
  const ids = [
    "variables-panel",
    "local-variables-panel",
    "functions-panel",
    "selected-panel",
  ];
  for (let i = 0; i < Math.min(sections.length, ids.length); i++) {
    const oldTitle = sections[i].querySelector(".panel-title");
    if (oldTitle) oldTitle.remove();
    const root = document.createElement("section");
    root.id = ids[i];
    root.className = "dock-panel";
    root.appendChild(sections[i]);
    document.body.appendChild(root);
  }
  if (sections.length) inspector.remove();
}

function addPanelControls(id, header) {
  const controls = document.createElement("div");
  controls.className = "panel-dock-controls";
  const collapse = document.createElement("button");
  collapse.className = "mini-btn";
  collapse.type = "button";
  collapse.title = "Collapse panel";
  collapse.textContent = "−";
  collapse.onclick = (event) => {
    event.stopPropagation();
    panelCollapse(id, !panelLayout.panels[id].collapsed);
  };
  const float = document.createElement("button");
  float.className = "mini-btn";
  float.type = "button";
  float.title = "Float or dock panel";
  float.textContent = "□";
  float.onclick = (event) => {
    event.stopPropagation();
    if (panelLayout.panels[id].dock === "float") panelDock(id, "right");
    else panelFloat(id);
  };
  const close = document.createElement("button");
  close.className = "mini-btn";
  close.type = "button";
  close.title = "Close panel";
  close.textContent = "×";
  close.onclick = (event) => {
    event.stopPropagation();
    panelHide(id);
  };
  controls.append(collapse, float, close);
  header.appendChild(controls);
}

function placePanel(id, dock, save) {
  const root = panelRoots[id];
  if (!root || (dock !== "float" && !panelDocks[dock])) return;
  const state = panelLayout.panels[id];
  state.dock = dock;
  root.classList.toggle("is-floating", dock === "float");
  if (dock === "float") {
    const rect = state.float || { x: 300, y: 100, w: 480, h: 320 };
    setFloatGeometry(root, state, rect);
    ensureFloatResizeHandle(root, id);
    document.body.appendChild(root);
  } else {
    root.style.left = "";
    root.style.top = "";
    root.style.width = "";
    root.style.height = "";
    for (const property of ["--panel-float-x", "--panel-float-y", "--panel-float-width", "--panel-float-height"])
      root.style.removeProperty(property);
    const resizeHandle = root.querySelector(":scope > .panel-float-resizer");
    if (resizeHandle) resizeHandle.remove();
    panelDocks[dock].appendChild(root);
  }
  if (dock === "left" || dock === "right") {
    const height = state.height;
    root.style.flex = Number.isFinite(height) && height >= 110 ? "0 0 " + height + "px" : "";
  } else {
    root.style.flex = "";
  }
  refreshStackResizers();
  if (save) {
    renderBottomTabs();
    scheduleWorkspaceSave();
  }
}

function setFloatGeometry(root, state, geometry) {
  const width = Math.max(260, Math.min(window.innerWidth, Number(geometry.w) || 420));
  const height = Math.max(160, Math.min(window.innerHeight - 50, Number(geometry.h) || 280));
  state.float = {
    x: Math.max(0, Math.min(window.innerWidth - 80, Number(geometry.x) || 0)),
    y: Math.max(50, Math.min(window.innerHeight - 60, Number(geometry.y) || 50)),
    w: width,
    h: height,
  };
  root.style.setProperty("--panel-float-x", state.float.x + "px");
  root.style.setProperty("--panel-float-y", state.float.y + "px");
  root.style.setProperty("--panel-float-width", state.float.w + "px");
  root.style.setProperty("--panel-float-height", state.float.h + "px");
}

function ensureFloatResizeHandle(root, id) {
  if (!root.dataset.floatResizeBound) {
    root.dataset.floatResizeBound = "true";
    root.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      const state = panelLayout.panels[id];
      if (!state || state.dock !== "float" || !state.float) return;
      const rect = root.getBoundingClientRect();
      if (event.clientX < rect.right - 18 || event.clientY < rect.bottom - 18) return;
      event.preventDefault();
      event.stopPropagation();
      const start = { x: event.clientX, y: event.clientY, w: state.float.w, h: state.float.h };
      const move = (e) => {
        setFloatGeometry(root, state, {
          x: state.float.x,
          y: state.float.y,
          w: start.w + e.clientX - start.x,
          h: start.h + e.clientY - start.y,
        });
      };
      const end = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", end);
        scheduleWorkspaceSave();
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", end);
    });
  }
  if (root.querySelector(":scope > .panel-float-resizer")) return;
  const handle = document.createElement("div");
  handle.className = "panel-float-resizer";
  handle.title = "Resize panel";
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-orientation", "diagonal");
  root.appendChild(handle);
}

function showBottomPanel(id) {
  const state = panelLayout.panels[id];
  if (!panelRoots[id] || !state) return false;
  if (state.dock !== "bottom") placePanel(id, "bottom", false);
  return panelShow(id);
}

function panelShow(id) {
  const root = panelRoots[id];
  if (!root) return false;
  const state = panelLayout.panels[id];
  state.visible = true;
  root.classList.remove("hidden");
  if (state.dock === "bottom") {
    panelLayout.docks.bottom.active = id;
    setBottomCollapsed(false, false);
  }
  renderBottomTabs();
  refreshStackResizers();
  scheduleWorkspaceSave();
  return true;
}

function panelHide(id) {
  const root = panelRoots[id];
  if (!root) return false;
  panelLayout.panels[id].visible = false;
  root.classList.add("hidden");
  renderBottomTabs();
  refreshStackResizers();
  scheduleWorkspaceSave();
  return true;
}

function panelToggle(id) {
  return panelLayout.panels[id] && panelLayout.panels[id].visible
    ? panelHide(id)
    : panelShow(id);
}

function panelIsVisible(id) {
  return !!(panelLayout.panels[id] && panelLayout.panels[id].visible);
}

// True when a panel is closed.
function panelIsClosed(id) {
  const root = panelRoots[id] || document.getElementById(id);
  return !!(root && root.classList.contains("hidden"));
}

// True when nothing of the panel is on screen: it is closed, or its bottom
// dock is collapsed.
function panelNeedsOpen(id) {
  if (panelIsClosed(id)) return true;
  const state = panelLayout.panels[id];
  return !!(state && state.dock === "bottom" && panelLayout.docks.bottom.collapsed);
}

// True when the panel is not actually on screen: closed, its bottom dock is
// collapsed, or another bottom-dock tab is in front.
function panelNeedsReveal(id) {
  if (panelNeedsOpen(id)) return true;
  const state = panelLayout.panels[id];
  return !!(state && state.dock === "bottom" && panelLayout.docks.bottom.active !== id);
}

function panelCollapse(id, collapsed) {
  const root = panelRoots[id];
  if (!root) return;
  panelLayout.panels[id].collapsed = collapsed === undefined ? !root.classList.contains("panel-collapsed") : !!collapsed;
  root.classList.toggle("panel-collapsed", panelLayout.panels[id].collapsed);
  refreshStackResizers();
  scheduleWorkspaceSave();
}

function panelDock(id, dock) {
  if (!panelRoots[id] || !panelDocks[dock]) return;
  placePanel(id, dock, true);
  if (dock === "bottom") panelShow(id);
  else renderBottomTabs();
}

function panelFloat(id) {
  const root = panelRoots[id];
  if (!root) return;
  const rect = root.getBoundingClientRect();
  panelLayout.panels[id].float = {
    x: rect.left || 300,
    y: rect.top || 100,
    w: rect.width || 480,
    h: rect.height || 320,
  };
  placePanel(id, "float", true);
}

function renderBottomTabs() {
  const tabs = document.querySelector(".dock-bottom .dock-tabs");
  const content = panelDocks.bottom;
  if (!tabs || !content) return;
  tabs.innerHTML = "";
  const visible = PANEL_DEFS.filter((d) => {
    const state = panelLayout.panels[d.id];
    return state && state.dock === "bottom" && state.visible;
  });
  if (!visible.some((d) => d.id === panelLayout.docks.bottom.active) && visible.length)
    panelLayout.docks.bottom.active = visible[0].id;
  for (const def of visible) {
    const tab = document.createElement("button");
    tab.className = "dock-tab" + (def.id === panelLayout.docks.bottom.active ? " active" : "");
    tab.type = "button";
    tab.textContent = def.title;
    tab.onclick = () => {
      panelLayout.docks.bottom.active = def.id;
      setBottomCollapsed(false, false);
      renderBottomTabs();
    };
    tabs.appendChild(tab);
  }
  for (const def of PANEL_DEFS) {
    const root = panelRoots[def.id];
    if (root && panelLayout.panels[def.id].dock === "bottom")
      root.classList.toggle("bottom-inactive", panelLayout.docks.bottom.active !== def.id);
  }
}

function setBottomCollapsed(collapsed, save) {
  panelLayout.docks.bottom.collapsed = !!collapsed;
  const dock = document.querySelector(".dock-bottom");
  if (dock) dock.classList.toggle("collapsed", !!collapsed);
  const toggle = document.querySelector(".dock-bottom-toggle");
  if (toggle) {
    toggle.textContent = collapsed ? "⌃" : "⌄";
    toggle.title = collapsed ? "Expand bottom panel" : "Collapse bottom panel";
    toggle.setAttribute("aria-expanded", String(!collapsed));
  }
  if (save) scheduleWorkspaceSave();
}

function toggleBottomPanel() {
  const visible = PANEL_DEFS.filter((def) => {
    const state = panelLayout.panels[def.id];
    return state && state.dock === "bottom" && state.visible;
  });
  if (visible.length && !panelLayout.docks.bottom.collapsed) {
    setBottomCollapsed(true, true);
    return;
  }
  // Expanded with nothing visible (or collapsed): show a panel rather than
  // collapsing into an empty bar.
  const active = visible.find((def) => def.id === panelLayout.docks.bottom.active) || visible[0];
  showBottomPanel(active ? active.id : "outputpanel");
}

function bindPanelDrag(id, header) {
  let start = null;
  header.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || event.target.closest("button")) return;
    const rect = panelRoots[id].getBoundingClientRect();
    start = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
    event.preventDefault();
  });
  window.addEventListener("mousemove", (event) => {
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) < 8) return;
    const root = panelRoots[id];
    if (panelLayout.panels[id].dock !== "float") {
      panelLayout.panels[id].float = {
        x: start.left, y: start.top, w: root.offsetWidth || 420, h: root.offsetHeight || 280,
      };
      placePanel(id, "float", false);
    }
    start.moved = true;
    root.style.pointerEvents = "none";
    const state = panelLayout.panels[id];
    setFloatGeometry(root, state, {
      x: start.left + dx,
      y: start.top + dy,
      w: state.float.w,
      h: state.float.h,
    });
  });
  window.addEventListener("mouseup", (event) => {
    if (!start) return;
    if (start.moved) {
      const x = event.clientX, y = event.clientY;
      const target = document.elementFromPoint && document.elementFromPoint(x, y);
      const targetPanel = target && target.closest && target.closest(".dock-panel");
      const targetDock = target && target.closest && target.closest(".dock-side, .dock-bottom");
      const leftEdge = document.querySelector(".dock-left").getBoundingClientRect().right;
      const rightEdge = document.querySelector(".dock-right").getBoundingClientRect().left;
      const bottomEdge = document.querySelector(".dock-bottom").getBoundingClientRect().top;
      const dock = x <= leftEdge ? "left"
        : x >= rightEdge ? "right"
        : y >= bottomEdge ? "bottom"
        : targetDock && targetDock.classList.contains("dock-left") ? "left"
        : targetDock && targetDock.classList.contains("dock-right") ? "right"
        : targetDock ? "bottom" : null;
      if (targetPanel && targetPanel.id !== id && targetDock) {
        const selectedDock = dock || (targetDock.classList.contains("dock-bottom") ? "bottom"
          : targetDock.classList.contains("dock-left") ? "left" : "right");
        panelDock(id, selectedDock);
        const parent = panelDocks[selectedDock];
        const isBefore = selectedDock === "bottom"
          ? x < targetPanel.getBoundingClientRect().left + targetPanel.offsetWidth / 2
          : y < targetPanel.getBoundingClientRect().top + targetPanel.offsetHeight / 2;
        if (isBefore) parent.insertBefore(panelRoots[id], targetPanel);
        else parent.insertBefore(panelRoots[id], targetPanel.nextSibling);
      } else if (dock) {
        panelDock(id, dock);
      } else {
        const rect = panelRoots[id].getBoundingClientRect();
        panelLayout.panels[id].float = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
        scheduleWorkspaceSave();
      }
      refreshStackResizers();
      panelRoots[id].style.pointerEvents = "";
    }
    start = null;
  });
}

function refreshStackResizers() {
  for (const dock of ["left", "right"]) {
    const stack = panelDocks[dock];
    if (!stack) continue;
    for (const handle of Array.from(stack.querySelectorAll(":scope > .dock-panel-resizer")))
      handle.remove();
    const roots = Array.from(stack.children).filter((child) =>
      child.classList.contains("dock-panel") &&
      !child.classList.contains("hidden") &&
      panelLayout.panels[child.id] &&
      !panelLayout.panels[child.id].collapsed
    );
    for (let i = 0; i < roots.length - 1; i++) {
      const before = roots[i];
      const after = roots[i + 1];
      const handle = document.createElement("div");
      handle.className = "dock-panel-resizer";
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "horizontal");
      handle.addEventListener("mousedown", (event) => {
        event.preventDefault();
        const startY = event.clientY;
        const startHeight = before.getBoundingClientRect().height;
        const move = (e) => {
          const maxHeight = stack.getBoundingClientRect().height -
            (roots.length - 1) * 115;
          const height = Math.max(110, Math.min(maxHeight, startHeight + e.clientY - startY));
          before.style.flex = "0 0 " + height + "px";
          panelLayout.panels[before.id].height = height;
          scheduleWorkspaceSave();
        };
        const end = () => {
          window.removeEventListener("mousemove", move);
          window.removeEventListener("mouseup", end);
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", end);
      });
      stack.insertBefore(handle, after);
    }
  }
}

function buildPanelResizers(workbench) {
  const left = workbench.querySelector(".dock-left");
  const right = workbench.querySelector(".dock-right");
  const bottom = workbench.querySelector(".dock-bottom");
  for (const [dock, edge] of [[left, "right"], [right, "left"], [bottom, "top"]]) {
    const handle = document.createElement("div");
    handle.className = "dock-resizer " + edge;
    dock.appendChild(handle);
    handle.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const start = { x: event.clientX, y: event.clientY, size: edge === "top"
        ? dock.getBoundingClientRect().height
        : dock.getBoundingClientRect().width };
      const move = (e) => {
        const delta = edge === "left" ? start.x - e.clientX
          : edge === "right" ? e.clientX - start.x : start.y - e.clientY;
        const size = Math.max(edge === "top" ? 120 : 150, Math.min(edge === "top" ? window.innerHeight * 0.7 : 420, start.size + delta));
        if (edge === "top") dock.style.height = size + "px";
        else dock.style.width = size + "px";
        panelLayout.docks[edge === "top" ? "bottom" : edge].size = size;
        const leftSize = left.getBoundingClientRect().width;
        const rightSize = right.getBoundingClientRect().width;
        bottom.style.left = leftSize + "px";
        bottom.style.right = rightSize + "px";
      };
      const end = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", end);
        scheduleWorkspaceSave();
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", end);
    });
  }
  if (window.ResizeObserver) {
    for (const root of Object.values(panelRoots)) {
      new ResizeObserver(() => {
        const state = panelLayout.panels[root.id];
        if (!state || state.dock !== "float") return;
        const rect = root.getBoundingClientRect();
        state.float = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
        scheduleWorkspaceSave();
      }).observe(root);
    }
  }
}

function serializePanelLayout() {
  const panels = {};
  for (const [id, state] of Object.entries(panelLayout.panels))
    panels[id] = { ...state, float: state.float ? { ...state.float } : null };
  const docks = JSON.parse(JSON.stringify(panelLayout.docks));
  docks.left.order = Array.from(panelDocks.left.children).map((el) => el.id).filter(Boolean);
  docks.right.order = Array.from(panelDocks.right.children).map((el) => el.id).filter(Boolean);
  docks.bottom.order = Array.from(panelDocks.bottom.children).map((el) => el.id).filter(Boolean);
  return {
    version: 1,
    docks,
    panels,
  };
}

function applyPanelLayout(layout) {
  if (!layout || layout.version !== 1 || !layout.panels) throw new Error("Unsupported workspace layout.");
  for (const id of Object.keys(panelRoots)) {
    const incoming = layout.panels[id];
    if (!incoming) continue;
    const dock = ["left", "right", "bottom", "float"].includes(incoming.dock) ? incoming.dock : "right";
    const state = panelLayout.panels[id];
    state.visible = !!incoming.visible;
    state.collapsed = !!incoming.collapsed;
    const height = Number(incoming.height);
    state.height = Number.isFinite(height) && height >= 110
      ? Math.min(height, window.innerHeight * 0.8)
      : null;
    if (incoming.float && typeof incoming.float === "object") {
      const maxWidth = Math.max(260, window.innerWidth);
      const maxHeight = Math.max(160, window.innerHeight);
      const width = Number(incoming.float.w);
      const height = Number(incoming.float.h);
      state.float = {
        x: Math.max(0, Math.min(window.innerWidth - 80, Number(incoming.float.x) || 0)),
        y: Math.max(50, Math.min(window.innerHeight - 60, Number(incoming.float.y) || 50)),
        w: Math.max(260, Math.min(maxWidth, Number.isFinite(width) ? width : 480)),
        h: Math.max(160, Math.min(maxHeight, Number.isFinite(height) ? height : 320)),
      };
    } else state.float = null;
    placePanel(id, dock, false);
    panelRoots[id].classList.toggle("hidden", !state.visible);
    panelCollapse(id, state.collapsed);
  }
  if (layout.docks) {
    for (const dock of ["left", "right", "bottom"]) {
      const size = Number(layout.docks[dock] && layout.docks[dock].size);
      if (Number.isFinite(size) && size > 0) {
        panelLayout.docks[dock].size = Math.max(120, Math.min(600, size));
        const element = document.querySelector('.dock-' + dock);
        if (element && dock !== "bottom") element.style.width = panelLayout.docks[dock].size + "px";
        if (element && dock === "bottom") element.style.height = panelLayout.docks[dock].size + "px";
      }
    }
    if (layout.docks.bottom) {
      panelLayout.docks.bottom.active = layout.docks.bottom.active || "outputpanel";
      setBottomCollapsed(!!layout.docks.bottom.collapsed, false);
    }
    const leftSize = document.querySelector(".dock-left").getBoundingClientRect().width;
    const rightSize = document.querySelector(".dock-right").getBoundingClientRect().width;
    document.querySelector(".dock-bottom").style.left = leftSize + "px";
    document.querySelector(".dock-bottom").style.right = rightSize + "px";
    for (const dock of ["left", "right", "bottom"]) {
      const target = panelDocks[dock];
      const order = layout.docks[dock] && layout.docks[dock].order;
      if (!Array.isArray(order)) continue;
      for (const id of order) {
        if (panelRoots[id] && panelLayout.panels[id].dock === dock) target.appendChild(panelRoots[id]);
      }
    }
  }
  refreshStackResizers();
  renderBottomTabs();
  scheduleWorkspaceSave();
}

function collectWorkspace() {
  return {
    version: 1,
    app: "nodegroid",
    settings: typeof exportSettingsData === "function" ? exportSettingsData().settings : {},
    panelLayout: serializePanelLayout(),
    plotConfig: typeof graphConfig === "object" ? { ...graphConfig, view: { ...graphView } } : {},
  };
}

function applyWorkspace(data, options) {
  if (!data || data.app !== "nodegroid" || data.version !== 1) throw new Error("Unsupported workspace file.");
  if (data.settings && typeof importSettingsData === "function")
    importSettingsData({ version: 1, settings: data.settings }, { silent: !!(options && options.silent) });
  if (data.panelLayout) applyPanelLayout(data.panelLayout);
  if (data.plotConfig && typeof graphConfig === "object") {
    for (const [key, value] of Object.entries(data.plotConfig)) {
      if (key !== "view" && Object.prototype.hasOwnProperty.call(graphConfig, key) &&
          typeof value === typeof graphConfig[key] &&
          (typeof value !== "number" || Number.isFinite(value)))
        graphConfig[key] = value;
    }
    if (data.plotConfig.view && typeof data.plotConfig.view === "object") {
      for (const key of ["xMin", "xMax", "yMin", "yMax", "y2Min", "y2Max"]) {
        const value = data.plotConfig.view[key];
        graphView[key] = value === null ? null
          : Number.isFinite(Number(value)) ? Number(value) : null;
      }
    }
    if (typeof renderGraph === "function") renderGraph();
  }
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
  panelLayout = {
    version: 1,
    docks: { left: { size: 200 }, right: { size: 240 }, bottom: { size: 230, collapsed: true, active: "outputpanel" } },
    panels: {},
  };
  for (const def of PANEL_DEFS) {
    panelLayout.panels[def.id] = { dock: def.dock, visible: def.visible, collapsed: false, float: null };
    panelRoots[def.id].style.flex = "";
    placePanel(def.id, def.dock, false);
    panelRoots[def.id].classList.toggle("hidden", !def.visible);
    panelRoots[def.id].classList.remove("panel-collapsed");
  }
  document.querySelector(".dock-left").style.width = "";
  document.querySelector(".dock-right").style.width = "";
  document.querySelector(".dock-bottom").style.height = "";
  setBottomCollapsed(true, false);
  renderBottomTabs();
  scheduleWorkspaceSave();
}

function observeExternalVisibility() {
  if (!window.MutationObserver) return;
  const observer = new MutationObserver((records) => {
    let visibilityChanged = false;
    for (const record of records) {
      const root = record.target;
      const state = panelLayout.panels[root.id];
      if (!state) continue;
      const visible = !root.classList.contains("hidden");
      // Every class change fires this observer (bottom-inactive, panel-collapsed,
      // is-floating, etc.), so only real show/hide changes may drive the dock state.
      if (visible === state.visible) continue;
      state.visible = visible;
      visibilityChanged = true;
      if (visible && state.dock === "bottom") {
        panelLayout.docks.bottom.active = root.id;
        setBottomCollapsed(false, false);
      }
    }
    if (!visibilityChanged) return;
    renderBottomTabs();
    refreshStackResizers();
    scheduleWorkspaceSave();
  });
  for (const root of Object.values(panelRoots)) observer.observe(root, { attributes: true, attributeFilter: ["class"] });
}
