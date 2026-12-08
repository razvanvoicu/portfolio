"use strict";

// Popup Blockly Formula Editor for Data Mapper.
// Shows read-only input column variables with their sample values, supports
// arbitrary column names, hides lambdas and raw JS, and outputs both exact JS
// and a sanitized Excel-like formula display string.
const DataMapperFormulaModal = (() => {
  const DRAG_THRESHOLD = 8;

  let modalEl = null;
  let titleEl = null;
  let subtitleEl = null;
  let paletteEl = null;
  let paletteTabsEl = null;
  let paletteItemsEl = null;
  let varsPanelEl = null;
  let varsListEl = null;
  let editorWrapEl = null;
  let blocklyHostEl = null;
  let stashEl = null;
  let stashChipsEl = null;
  let trashEl = null;
  let previewFormulaEl = null;
  let previewResultEl = null;
  let previewNoteEl = null;
  let doneBtn = null;
  let cancelBtn = null;
  let clearBtn = null;
  let undoBtn = null;
  let redoBtn = null;

  let workspace = null;
  let activeTab = "vars";
  let stash = [];
  let nextStashId = 1;
  let paletteDrag = null;
  let lastPointer = { x: 0, y: 0 };
  const spawnedIds = new Set();
  let noteTimer = 0;
  let updateQueued = false;

  // Current modal session context
  let session = null; // { mode, title, expectedType, inputColumns, sampleEnv, onApply, onCancel }
  let latestAnalysis = null;

  function initDom() {
    if (modalEl) return;
    modalEl = document.getElementById("formula-modal");
    titleEl = document.getElementById("fm-title");
    subtitleEl = document.getElementById("fm-subtitle");
    paletteEl = document.getElementById("fm-palette");
    paletteTabsEl = document.getElementById("fm-palette-tabs");
    paletteItemsEl = document.getElementById("fm-palette-items");
    varsPanelEl = document.getElementById("fm-vars");
    varsListEl = document.getElementById("fm-vars-list");
    editorWrapEl = document.getElementById("fm-editor");
    blocklyHostEl = document.getElementById("fm-blockly");
    stashEl = document.getElementById("fm-stash");
    stashChipsEl = document.getElementById("fm-stash-chips");
    trashEl = document.getElementById("fm-trash");
    previewFormulaEl = document.getElementById("fm-preview-formula");
    previewResultEl = document.getElementById("fm-preview-result");
    previewNoteEl = document.getElementById("fm-preview-note");
    doneBtn = document.getElementById("fm-done");
    cancelBtn = document.getElementById("fm-cancel");
    clearBtn = document.getElementById("fm-clear");
    undoBtn = document.getElementById("fm-undo");
    redoBtn = document.getElementById("fm-redo");

    createWorkspace();
    bindPaletteScroll();

    window.addEventListener("pointermove", (event) => {
      lastPointer = { x: event.clientX, y: event.clientY };
      onPaletteDragMove(event);
    }, true);
    window.addEventListener("pointerup", endPaletteDrag);
    window.addEventListener("pointercancel", endPaletteDrag);
    window.addEventListener("blur", cancelPaletteDrag);

    undoBtn.addEventListener("click", () => workspace && workspace.undo(false));
    redoBtn.addEventListener("click", () => workspace && workspace.undo(true));
    clearBtn.addEventListener("click", clearWorkspace);
    cancelBtn.addEventListener("click", closeWithoutSaving);
    doneBtn.addEventListener("click", applyAndClose);
    trashEl.addEventListener("click", () => flashNote("Drag a block onto the trash to delete it."));

    for (const btn of [undoBtn, redoBtn, clearBtn]) {
      btn.addEventListener("pointerdown", (e) => e.preventDefault());
    }

    document.addEventListener("keydown", (event) => {
      if (!session || modalEl.hidden) return;
      if (event.key === "Escape") {
        if (Blockly.DropDownDiv.isVisible()) {
          Blockly.DropDownDiv.hideWithoutAnimation();
          return;
        }
        if (Blockly.WidgetDiv.isVisible()) {
          Blockly.WidgetDiv.hide();
          return;
        }
        event.preventDefault();
        closeWithoutSaving();
      }
    });
  }

  function createWorkspace() {
    const theme = Blockly.Theme.defineTheme("datamapper", {
      name: "datamapper",
      base: Blockly.Themes.Zelos,
      fontStyle: { family: "system-ui, 'Segoe UI', sans-serif", weight: "600", size: 12 },
      componentStyles: {
        workspaceBackgroundColour: "#0e131c",
        scrollbarColour: "#4a5a73",
        scrollbarOpacity: 0.55,
        insertionMarkerColour: "#ffffff",
        insertionMarkerOpacity: 0.3,
        cursorColour: "#74e1c1",
      },
    });

    workspace = Blockly.inject(blocklyHostEl, {
      renderer: "zelos",
      theme,
      sounds: false,
      trashcan: false,
      collapse: false,
      disable: false,
      zoom: { controls: false, wheel: true, pinch: true, startScale: 1, minScale: 0.4, maxScale: 2.2, scaleSpeed: 1.1 },
      move: { scrollbars: true, drag: true, wheel: false },
    });

    ensureRoot();
    registerDropTargets();
    workspace.addChangeListener(onWorkspaceEvent);
    new ResizeObserver(() => {
      if (workspace && !modalEl.hidden) {
        Blockly.svgResize(workspace);
      }
    }).observe(blocklyHostEl);
  }

  function getRoot() {
    if (!workspace) return null;
    return workspace.getTopBlocks(false).find((b) => b.type === "f_root") || null;
  }

  function ensureRoot() {
    if (!workspace) return null;
    let root = getRoot();
    if (!root) {
      root = Blockly.serialization.blocks.append({ type: "f_root", x: 24, y: 24 }, workspace);
    }
    return root;
  }

  function clearWorkspace() {
    if (!workspace) return;
    const root = ensureRoot();
    Blockly.Events.setGroup(true);
    try {
      for (const block of workspace.getTopBlocks(false)) {
        if (block !== root) block.dispose(false);
      }
      const body = root.getInputTargetBlock("EXPR");
      if (body) body.dispose(false);
    } finally {
      Blockly.Events.setGroup(false);
    }
    scheduleUpdate();
  }

  function colNameByIdMap() {
    const map = new Map();
    if (!session || !session.inputColumns) return map;
    for (const col of session.inputColumns) {
      if (col.name && col.name.trim()) map.set(col.id, col.name.trim());
    }
    return map;
  }

  function analyzeWorkspace() {
    if (!workspace || !session) return { state: "empty" };
    const wsState = Blockly.serialization.workspaces.save(workspace);
    const { exprBlock, looseCount } = DataMapperCodegen.extractRootExpr(wsState);
    const colMap = colNameByIdMap();

    if (!exprBlock && looseCount === 0) {
      return { state: "empty", wsState, js: "", display: "" };
    }
    if (!exprBlock && looseCount === 1) {
      return { state: "loose", wsState, message: "Snap the loose block into the main formula slot." };
    }
    if (looseCount > 0) {
      return {
        state: "multiple",
        wsState,
        message: "Remove or attach extra loose blocks so only one formula remains.",
      };
    }

    const compiled = DataMapperCodegen.compileBlockState(exprBlock, colMap);
    if (compiled.missingColumns.length > 0) {
      return {
        state: "error",
        wsState,
        display: compiled.display,
        message: `Unknown input column(s): ${compiled.missingColumns.join(", ")}`,
      };
    }
    if (compiled.missingSlots > 0) {
      return {
        state: "incomplete",
        wsState,
        display: compiled.display,
        message: `Fill the ${compiled.missingSlots === 1 ? "empty slot" : `${compiled.missingSlots} empty slots`} to complete the formula.`,
      };
    }

    // Evaluate against sample values
    try {
      const value = DataMapperEngine.evaluateExpression(compiled.js, session.sampleEnv || {});
      const checked = DataMapperEngine.checkOutputType(value, session.expectedType);
      if (!checked.ok) {
        return {
          state: "type_error",
          wsState,
          js: compiled.js,
          display: compiled.display,
          message: checked.error,
        };
      }
      return {
        state: "ok",
        wsState,
        js: compiled.js,
        display: compiled.display,
        value: checked.value,
        formatted: DataMapperRuntime.formatDisplay(checked.value),
      };
    } catch (error) {
      // Allow saving if the only reason evaluation failed is a missing sample
      // value on an input column, while still showing the helpful note!
      const msg = String(error.message || error);
      const isMissingSample = msg.includes("has no value") || msg.includes("is not defined");
      return {
        state: isMissingSample ? "no_sample" : "error",
        wsState,
        js: compiled.js,
        display: compiled.display,
        message: isMissingSample
          ? `${msg} (Add a sample value in the Input section to preview.)`
          : msg,
      };
    }
  }

  function renderPreview(analysis) {
    latestAnalysis = analysis;
    previewFormulaEl.textContent = analysis.display || "—";
    previewResultEl.className = "fm-preview-result";

    if (analysis.state === "ok") {
      previewResultEl.classList.add("is-ok");
      previewResultEl.textContent = `= ${analysis.formatted}`;
      doneBtn.disabled = false;
      doneBtn.title = "Save formula";
      return;
    }
    if (analysis.state === "empty") {
      previewResultEl.classList.add("is-muted");
      previewResultEl.textContent = "Drag blocks into the formula slot (or click Apply to clear).";
      doneBtn.disabled = false;
      doneBtn.title = "Clear formula";
      return;
    }
    if (analysis.state === "no_sample") {
      previewResultEl.classList.add("is-warn");
      previewResultEl.textContent = analysis.message;
      doneBtn.disabled = false;
      doneBtn.title = "Save formula (no sample preview available)";
      return;
    }

    previewResultEl.classList.add("is-error");
    previewResultEl.textContent = analysis.message || "Formula is incomplete.";
    doneBtn.disabled = true;
    doneBtn.title = analysis.message || "Fix formula before applying";
  }

  function scheduleUpdate() {
    if (updateQueued || !session) return;
    updateQueued = true;
    setTimeout(() => {
      updateQueued = false;
      if (!session) return;
      renderPreview(analyzeWorkspace());
    }, 0);
  }

  function flashNote(text) {
    previewNoteEl.textContent = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      previewNoteEl.textContent = "";
    }, 3200);
  }

  // ------------------------------------------------ palette & variables

  function paletteCategories() {
    const categories = [];
    if (session && session.mode === "output") {
      const cols = (session.inputColumns || []).filter((c) => c.name && c.name.trim());
      categories.push({
        id: "vars",
        label: "Columns",
        items: cols.map((col) => ({
          label: col.name.trim(),
          title: `Input column "${col.name.trim()}" (${col.type})`,
          type: "f_var",
          colId: col.id,
          name: col.name.trim(),
        })),
        emptyText: "Define named columns in the Input section to use them here.",
      });
    }
    categories.push(...DataMapperBlocks.PALETTE);
    return categories;
  }

  function stateFor(item) {
    if (item.type === "f_var") {
      return { type: "f_var", data: item.colId, fields: { NAME: item.name } };
    }
    const state = { type: item.type };
    if (item.fields) state.fields = { ...item.fields };
    return state;
  }

  function renderPalette() {
    const categories = paletteCategories();
    const active = categories.find((c) => c.id === activeTab) || categories[0];
    activeTab = active.id;

    paletteTabsEl.replaceChildren(...categories.map((cat) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "fm-tab";
      tab.textContent = cat.label;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(cat === active));
      tab.addEventListener("click", () => {
        activeTab = cat.id;
        paletteItemsEl.scrollLeft = 0;
        renderPalette();
      });
      return tab;
    }));

    paletteItemsEl.style.setProperty("--c", DataMapperBlocks.COLOR[active.id] || DataMapperBlocks.COLOR.vars);
    if (!active.items.length) {
      const empty = document.createElement("p");
      empty.className = "fm-palette-empty";
      empty.textContent = active.emptyText || "";
      paletteItemsEl.replaceChildren(empty);
      return;
    }

    paletteItemsEl.replaceChildren(...active.items.map((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fm-item";
      btn.textContent = item.label;
      btn.title = item.title;
      bindDragSource(btn, () => stateFor(item), item.label);
      return btn;
    }));
  }

  function renderVariablesStrip() {
    if (!session || session.mode !== "output") {
      varsPanelEl.hidden = true;
      return;
    }
    varsPanelEl.hidden = false;
    const cols = (session.inputColumns || []).filter((c) => c.name && c.name.trim());
    if (!cols.length) {
      varsListEl.replaceChildren();
      return;
    }
    varsListEl.replaceChildren(...cols.map((col) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "fm-var-chip";
      chip.title = `Drag "${col.name.trim()}" into the formula editor`;

      const nameSpan = document.createElement("span");
      nameSpan.className = "fm-var-name";
      nameSpan.textContent = col.name.trim();

      const typeSpan = document.createElement("span");
      typeSpan.className = "fm-var-type";
      typeSpan.textContent = col.type;

      const valSpan = document.createElement("span");
      valSpan.className = "fm-var-val";
      const sampleStatus = session.inputSampleStatus && session.inputSampleStatus.get(col.id);
      if (sampleStatus && sampleStatus.ok) {
        valSpan.textContent = `= ${sampleStatus.formatted}`;
      } else {
        valSpan.textContent = "(no sample)";
        valSpan.classList.add("is-muted");
      }

      chip.append(nameSpan, typeSpan, valSpan);
      bindDragSource(
        chip,
        () => ({ type: "f_var", data: col.id, fields: { NAME: col.name.trim() } }),
        col.name.trim()
      );
      return chip;
    }));
  }

  // ------------------------------------------------ stash & trash

  function stripIds(state) {
    return JSON.parse(JSON.stringify(state, (key, value) => (key === "id" ? undefined : value)));
  }

  function stashBlock(block) {
    const state = stripIds(Blockly.serialization.blocks.save(block, { addCoordinates: false, addNextBlocks: false }));
    const text = JSON.stringify(state);
    if (stash.some((entry) => JSON.stringify(entry.state) === text)) return false;
    stash.push({ id: `s${nextStashId}`, state });
    nextStashId += 1;
    renderStash();
    return true;
  }

  function removeFromStash(id) {
    stash = stash.filter((e) => e.id !== id);
    renderStash();
  }

  function renderStash() {
    const colMap = colNameByIdMap();
    stashChipsEl.replaceChildren(...stash.map((entry) => {
      const label = DataMapperCodegen.describeBlock(entry.state, colMap);
      const chip = document.createElement("div");
      chip.className = "fm-chip";

      const body = document.createElement("span");
      body.className = "fm-chip-body";
      body.textContent = label;
      body.title = label;
      bindDragSource(body, () => structuredClone(entry.state), label, { stashId: entry.id });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "fm-chip-remove";
      remove.textContent = "✕";
      remove.setAttribute("aria-label", `Remove ${label} from stash`);
      remove.addEventListener("click", () => removeFromStash(entry.id));

      chip.append(body, remove);
      return chip;
    }));
  }

  function makeDropTarget(id, element, { deletes, onDrop }) {
    return {
      id,
      getClientRect: () => Blockly.utils.Rect.from(element.getBoundingClientRect()),
      onDragEnter: () => element.classList.add("is-over"),
      onDragOver: () => {},
      onDragExit: () => element.classList.remove("is-over"),
      onDrop: (draggable) => {
        element.classList.remove("is-over");
        if (onDrop) onDrop(draggable);
      },
      shouldPreventMove: () => false,
      wouldDelete: () => deletes,
    };
  }

  function registerDropTargets() {
    const manager = workspace.getComponentManager();
    const { DRAG_TARGET, DELETE_AREA } = Blockly.ComponentManager.Capability;
    const weight = Blockly.ComponentManager.ComponentWeight.TRASHCAN_WEIGHT;

    for (const [id, element] of [["dm-trash", trashEl], ["dm-palette", paletteEl]]) {
      manager.addComponent({
        component: makeDropTarget(id, element, { deletes: true }),
        weight,
        capabilities: [DRAG_TARGET, DELETE_AREA],
      });
    }

    manager.addComponent({
      component: makeDropTarget("dm-stash", stashEl, {
        deletes: false,
        onDrop: (draggable) => {
          if (!(draggable instanceof Blockly.BlockSvg)) return;
          stashBlock(draggable);
          setTimeout(() => {
            if (draggable.disposed) return;
            Blockly.Events.setGroup(true);
            try {
              draggable.dispose(false);
            } finally {
              Blockly.Events.setGroup(false);
            }
          }, 0);
        },
      }),
      weight,
      capabilities: [DRAG_TARGET],
    });
  }

  // ------------------------------------------------ dragging into Blockly

  function insideRect(rect, x, y) {
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function clientToWorkspace(x, y) {
    const box = workspace.getParentSvg().getBoundingClientRect();
    const origin = workspace.getOriginOffsetInPixels();
    const scale = workspace.getScale();
    return new Blockly.utils.Coordinate((x - box.left - origin.x) / scale, (y - box.top - origin.y) / scale);
  }

  function bindDragSource(element, getState, label, source = {}) {
    element.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      cancelPaletteDrag();
      paletteDrag = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        state: getState(),
        label,
        source,
        moved: false,
        spawned: false,
        ghost: null,
      };
    });
    element.addEventListener("click", (event) => {
      if (source.stashId) {
        addLooseBlock(getState());
      } else if (event.detail === 0) {
        addLooseBlock(getState());
      } else {
        flashNote("Drag blocks into the editor workspace below.");
      }
    });
  }

  function onPaletteDragMove(event) {
    const drag = paletteDrag;
    if (!drag || drag.spawned || event.pointerId !== drag.pointerId) return;

    if (!drag.moved) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) <= DRAG_THRESHOLD) return;
      drag.moved = true;
      drag.ghost = document.createElement("div");
      drag.ghost.className = "fm-ghost";
      drag.ghost.textContent = drag.label;
      document.body.append(drag.ghost);
    }

    drag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -140%)`;
    if (insideRect(editorWrapEl.getBoundingClientRect(), event.clientX, event.clientY)) {
      spawnUnderPointer(drag, event);
    }
  }

  function cancelPaletteDrag() {
    if (paletteDrag && paletteDrag.ghost) paletteDrag.ghost.remove();
    paletteDrag = null;
    document.body.classList.remove("is-dragging");
  }

  function endPaletteDrag(event) {
    const drag = paletteDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    cancelPaletteDrag();
    if (!drag.spawned && drag.moved && drag.source.stashId) {
      if (insideRect(trashEl.getBoundingClientRect(), event.clientX, event.clientY)) {
        removeFromStash(drag.source.stashId);
      }
    }
  }

  function createBlockAt(state, x, y) {
    Blockly.Events.setGroup(true);
    try {
      const block = Blockly.serialization.blocks.append({ ...state, x, y }, workspace, { recordUndo: true });
      Blockly.renderManagement.triggerQueuedRenders(workspace);
      return block;
    } finally {
      Blockly.Events.setGroup(false);
    }
  }

  function spawnUnderPointer(drag, event) {
    drag.spawned = true;
    drag.ghost.remove();
    document.body.classList.add("is-dragging");
    const at = clientToWorkspace(event.clientX, event.clientY);
    const block = createBlockAt(drag.state, at.x, at.y);
    const size = block.getHeightWidth();
    const grip = Math.min(size.width / 2, 14 / workspace.getScale());
    block.moveTo(new Blockly.utils.Coordinate(at.x - grip, at.y - size.height / 2));
    spawnedIds.add(block.id);
    Blockly.common.setSelected(block);

    block.getSvgRoot().dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX: event.clientX,
      clientY: event.clientY,
    }));
  }

  function addLooseBlock(state) {
    const box = workspace.getBlocksBoundingBox();
    const x = Number.isFinite(box.left) ? box.left : 24;
    const y = Number.isFinite(box.bottom) ? box.bottom + 24 : 80;
    const block = createBlockAt(state, x, y);
    Blockly.common.setSelected(block);
    scheduleUpdate();
  }

  function afterDrop(blockId) {
    const block = workspace.getBlockById(blockId);
    if (!block || block.getParent()) return;
    const rect = editorWrapEl.getBoundingClientRect();
    if (insideRect(rect, lastPointer.x, lastPointer.y)) return;
    if (spawnedIds.has(blockId)) {
      block.dispose(false);
    } else {
      block.moveTo(clientToWorkspace(rect.left + 24, rect.top + 24));
    }
  }

  function onWorkspaceEvent(event) {
    if (!session || modalEl.hidden) return;
    if (event.type === Blockly.Events.BLOCK_DRAG) {
      if (!event.isStart) {
        setTimeout(() => afterDrop(event.blockId), 0);
      }
      return;
    }
    if (event.isUiEvent || event.type === Blockly.Events.BLOCK_FIELD_INTERMEDIATE_CHANGE) return;
    scheduleUpdate();
  }

  function bindPaletteScroll() {
    let scrollDrag = null;

    const endScrollDrag = (event) => {
      if (!scrollDrag || event.pointerId !== scrollDrag.pointerId) return;
      if (paletteItemsEl.hasPointerCapture(event.pointerId)) {
        paletteItemsEl.releasePointerCapture(event.pointerId);
      }
      scrollDrag = null;
      paletteItemsEl.classList.remove("is-scrolling");
    };

    paletteItemsEl.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest(".fm-item")) return;
      const rect = paletteItemsEl.getBoundingClientRect();
      // Leave clicks on the native horizontal scrollbar to the browser.
      if (event.clientY > rect.top + paletteItemsEl.clientHeight) return;
      scrollDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startScrollLeft: paletteItemsEl.scrollLeft,
      };
      paletteItemsEl.setPointerCapture(event.pointerId);
      paletteItemsEl.classList.add("is-scrolling");
      event.preventDefault();
    });

    paletteItemsEl.addEventListener("pointermove", (event) => {
      if (!scrollDrag || event.pointerId !== scrollDrag.pointerId) return;
      paletteItemsEl.scrollLeft = scrollDrag.startScrollLeft - (event.clientX - scrollDrag.startX);
    });

    paletteItemsEl.addEventListener("pointerup", endScrollDrag);
    paletteItemsEl.addEventListener("pointercancel", endScrollDrag);

    paletteItemsEl.addEventListener("wheel", (event) => {
      if (paletteItemsEl.scrollWidth <= paletteItemsEl.clientWidth) return;
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        paletteItemsEl.scrollLeft += event.deltaY;
        event.preventDefault();
      }
    }, { passive: false });
  }

  // ------------------------------------------------ open / close

  function fitWorkspaceView() {
    if (!workspace) return;
    Blockly.svgResize(workspace);
    const box = workspace.getBlocksBoundingBox();
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    if (width <= 0 || height <= 0) {
      workspace.setScale(1);
      workspace.scroll(24, 24);
      return;
    }
    const metrics = workspace.getMetrics();
    const pad = 28;
    const scale = Math.max(0.6, Math.min(1.05, (metrics.viewWidth - 2 * pad) / width));
    workspace.setScale(scale);
    const top = Math.max(24, (metrics.viewHeight - height * scale) / 2);
    workspace.scroll(pad - box.left * scale, top - box.top * scale);
  }

  function open(options) {
    initDom();
    session = {
      mode: options.mode || "output",
      title: options.title || "Edit Formula",
      expectedType: options.expectedType || "string",
      inputColumns: options.inputColumns || [],
      sampleEnv: options.sampleEnv || {},
      inputSampleStatus: options.inputSampleStatus || new Map(),
      onApply: options.onApply,
      onCancel: options.onCancel,
    };

    titleEl.textContent = session.title;
    subtitleEl.textContent = `Expected type: ${session.expectedType}`;
    activeTab = session.mode === "output" ? "vars" : (session.expectedType === "date" ? "dates" : session.expectedType === "string" ? "str" : "num");

    modalEl.hidden = false;
    renderPalette();
    renderVariablesStrip();
    renderStash();

    Blockly.Events.disable();
    try {
      workspace.clear();
      const colMap = colNameByIdMap();
      if (options.initialBlockly) {
        const synced = DataMapperCodegen.syncColumnNamesInState(options.initialBlockly, colMap);
        Blockly.serialization.workspaces.load(synced, workspace);
      }
      ensureRoot();
      workspace.clearUndo();
    } catch {
      workspace.clear();
      ensureRoot();
    } finally {
      Blockly.Events.enable();
    }

    requestAnimationFrame(() => {
      fitWorkspaceView();
      renderPreview(analyzeWorkspace());
    });
  }

  function hideModal() {
    cancelPaletteDrag();
    Blockly.DropDownDiv.hideWithoutAnimation();
    Blockly.WidgetDiv.hide();
    modalEl.hidden = true;
    session = null;
  }

  function closeWithoutSaving() {
    const onCancel = session && session.onCancel;
    hideModal();
    if (onCancel) onCancel();
  }

  function applyAndClose() {
    if (!session) return;
    const analysis = analyzeWorkspace();
    if (analysis.state !== "ok" && analysis.state !== "empty" && analysis.state !== "no_sample") {
      renderPreview(analysis);
      return;
    }
    const onApply = session.onApply;
    const payload = analysis.state === "empty"
      ? null
      : {
        js: analysis.js,
        display: analysis.display,
        blockly: analysis.wsState,
      };
    hideModal();
    if (onApply) onApply(payload);
  }

  return { open };
})();
