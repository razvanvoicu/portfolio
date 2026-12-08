"use strict";

(() => {
  const STORAGE_KEY = "datamapper:last-state:v1";
  const MAX_DISPLAY_ERRORS = 120;

  const $ = (sel) => document.querySelector(sel);

  // State
  let template = DataMapperEngine.createEmptyTemplate("");
  let nextInId = 2;
  let nextOutId = 2;
  let hasExecuted = false;
  let activeView = "template";
  let currentFileLabel = "";
  let outputType = "csv";
  let outputFileName = "";

  // Map view runtime data (not persisted to localStorage)
  let loadedInputFile = null; // { name, sheetData }
  let mappedResult = null;    // executeMapping() success payload

  // Drag state for column reordering / Bin deletion
  let dragColumn = null; // { section: "input"|"output", id: string }

  // Strict inline-validation focus guard
  let refocusing = false;
  let toastTimers = [];

  // ============================================================== persistence

  function loadLastState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!raw || typeof raw !== "object") return null;
      const validated = DataMapperEngine.validateTemplateStructure(raw.template);
      if (!validated.ok) return null;
      return {
        template: validated.template,
        hasExecuted: Boolean(raw.hasExecuted),
        outputType: typeof raw.outputType === "string" ? raw.outputType : "csv",
      };
    } catch {
      return null;
    }
  }

  function saveLastState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        template,
        hasExecuted,
        outputType,
      }));
    } catch {
      // Ignore storage quota / private mode failures.
    }
  }

  function syncNextIds() {
    let maxIn = 0;
    let maxOut = 0;
    for (const c of template.input.columns) {
      const m = /^in_(\d+)$/.exec(c.id || "");
      if (m) maxIn = Math.max(maxIn, Number(m[1]));
    }
    for (const c of template.output.columns) {
      const m = /^out_(\d+)$/.exec(c.id || "");
      if (m) maxOut = Math.max(maxOut, Number(m[1]));
    }
    nextInId = Math.max(maxIn + 1, template.input.columns.length + 1);
    nextOutId = Math.max(maxOut + 1, template.output.columns.length + 1);
  }

  // ============================================================== helpers

  function showToast(text, isError = false) {
    const toast = $("#toast");
    for (const t of toastTimers) clearTimeout(t);
    toast.textContent = text;
    toast.className = isError ? "toast is-error" : "toast";
    toast.hidden = false;
    toastTimers = [
      setTimeout(() => toast.classList.add("is-fading"), 2800),
      setTimeout(() => {
        toast.hidden = true;
        toast.classList.remove("is-fading");
      }, 3300),
    ];
  }

  function showErrorModal(title, summary, errors) {
    $("#err-modal-title").textContent = title;
    $("#err-modal-summary").textContent = summary;
    const list = $("#err-modal-list");
    const shown = errors.slice(0, MAX_DISPLAY_ERRORS);
    list.replaceChildren(...shown.map((msg) => {
      const li = document.createElement("li");
      li.textContent = msg;
      return li;
    }));
    if (errors.length > MAX_DISPLAY_ERRORS) {
      const li = document.createElement("li");
      li.textContent = `… and ${errors.length - MAX_DISPLAY_ERRORS} more error(s).`;
      list.append(li);
    }
    $("#error-modal").hidden = false;
    $("#err-modal-ok").focus();
  }

  function closeErrorModal() {
    $("#error-modal").hidden = true;
  }

  // Attaches strict non-invasive inline validation to a text input:
  // - validates on every keypress (input event) and shows discreet inline error
  // - prevents leaving (blur) while non-empty and invalid
  function attachStrictValidation(inputEl, errorEl, validateFn, onValidChange) {
    function runCheck(showPulse = false) {
      const result = validateFn(inputEl.value);
      if (result.ok) {
        inputEl.classList.remove("is-invalid");
        errorEl.hidden = true;
        errorEl.textContent = "";
        return result;
      }
      inputEl.classList.add("is-invalid");
      errorEl.textContent = result.error;
      errorEl.hidden = false;
      if (showPulse) {
        errorEl.classList.remove("is-pulse");
        void errorEl.offsetWidth;
        errorEl.classList.add("is-pulse");
      }
      return result;
    }

    inputEl.addEventListener("input", () => {
      const res = runCheck(false);
      if (res.ok && onValidChange) onValidChange(res);
    });

    inputEl.addEventListener("blur", () => {
      if (refocusing || !document.hasFocus() || !inputEl.isConnected) return;
      const res = runCheck(true);
      if (!res.ok && inputEl.value !== "") {
        refocusing = true;
        requestAnimationFrame(() => {
          refocusing = false;
          if (inputEl.isConnected && document.hasFocus()) {
            inputEl.focus();
          }
        });
      }
    });

    return { runCheck };
  }

  // ============================================================== calendar popover

  let activeCalTarget = null;

  function closeCalendarPopover() {
    const pop = $("#cal-popover");
    pop.hidden = true;
    pop.replaceChildren();
    activeCalTarget = null;
  }

  function openCalendarPopover(anchorEl, currentValue, onSelect) {
    const pop = $("#cal-popover");
    if (activeCalTarget === anchorEl && !pop.hidden) {
      closeCalendarPopover();
      return;
    }
    activeCalTarget = anchorEl;
    pop.replaceChildren();
    const wrap = document.createElement("div");
    DataMapperBlocks.renderCalendarWidget(
      wrap,
      currentValue,
      (iso) => {
        closeCalendarPopover();
        onSelect(iso);
      },
      closeCalendarPopover
    );
    pop.append(wrap);
    pop.hidden = false;

    const rect = anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    let left = rect.right - popRect.width;
    if (left < 12) left = 12;
    if (left + popRect.width > window.innerWidth - 12) left = window.innerWidth - popRect.width - 12;
    let top = rect.bottom + 6;
    if (top + popRect.height > window.innerHeight - 12) top = rect.top - popRect.height - 6;
    if (top < 12) top = 12;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  // ============================================================== views / tabs

  function switchView(tab) {
    closeCalendarPopover();
    activeView = tab === "map" ? "map" : "template";
    for (const btn of document.querySelectorAll(".view-tab")) {
      const selected = btn.dataset.tab === activeView;
      btn.setAttribute("aria-selected", String(selected));
    }
    $("#panel-template").hidden = activeView !== "template";
    $("#panel-map").hidden = activeView !== "map";
    $("#tab-viewport").scrollTop = 0;

    if (activeView === "map") {
      renderMapTemplateSummary();
      rerunMappingIfLoaded();
    } else {
      refreshSampleOutputs();
    }
  }

  function updateActiveBadge() {
    const badge = $("#active-template-badge");
    const name = template.name.trim() || "(untitled template)";
    const inCount = template.input.columns.length;
    const outCount = template.output.columns.length;
    badge.replaceChildren();
    const label = document.createElement("span");
    label.textContent = "Active template:";
    const strong = document.createElement("strong");
    strong.textContent = name;
    const counts = document.createElement("span");
    counts.textContent = `(${inCount} in → ${outCount} out)`;
    badge.append(label, strong, counts);
  }

  // ============================================================== template file I/O

  async function saveTextOrBlobToDisk(filename, content, mime, acceptDesc, acceptExt) {
    if (typeof window.showSaveFilePicker === "function") {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: acceptDesc, accept: { [mime.split(";")[0]]: [acceptExt] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        return { saved: true, filename: handle.name || filename };
      } catch (err) {
        if (err && err.name === "AbortError") return { saved: false, cancelled: true };
        // Fall through to standard anchor download if picker fails
      }
    }

    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { saved: true, filename };
  }

  async function saveTemplateToDisk() {
    const nameCheck = DataMapperEngine.validateTemplateName(template.name);
    if (!nameCheck.ok || nameCheck.empty) {
      const nameInput = $("#tmpl-name");
      const errEl = $("#tmpl-name-error");
      nameInput.classList.add("is-invalid");
      errEl.textContent = nameCheck.empty
        ? "Enter a template name before saving to disk."
        : nameCheck.error;
      errEl.hidden = false;
      nameInput.focus();
      return;
    }

    const filename = `${DataMapperEngine.sanitizeFilenameBase(nameCheck.value)}.tmpl.json`;
    const payload = JSON.stringify(template, null, 2) + "\n";
    const res = await saveTextOrBlobToDisk(
      filename,
      payload,
      "application/json",
      "Data Mapper Template",
      ".json"
    );
    if (res.saved) {
      currentFileLabel = res.filename;
      $("#tmpl-status").textContent = `Saved as ${res.filename}`;
      saveLastState();
      showToast(`Saved template "${res.filename}"`);
    }
  }

  async function loadTemplateFromFile(file, sourceTab) {
    if (!file) return;
    let parsed;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch (error) {
      showErrorModal(
        "Invalid Template File",
        `Could not parse "${file.name}" as JSON.`,
        [String(error.message || error)]
      );
      return;
    }

    const validated = DataMapperEngine.validateTemplateStructure(parsed);
    if (!validated.ok) {
      showErrorModal(
        "Invalid Template File",
        `The file "${file.name}" does not match the Data Mapper template format.`,
        [validated.error]
      );
      return;
    }

    template = validated.template;
    if (!template.name && file.name) {
      template.name = file.name.replace(/\.tmpl\.json$/i, "").replace(/\.json$/i, "");
    }
    syncNextIds();
    DataMapperEngine.syncTemplateColumnRenames(template);
    currentFileLabel = file.name;
    saveLastState();

    renderTemplateEditor();
    renderMapTemplateSummary();
    if (sourceTab === "map") {
      rerunMappingIfLoaded();
    }
    showToast(`Loaded template "${template.name || file.name}"`);
  }

  // ============================================================== Template tab

  function updateInputModeHint() {
    const hasHeader = template.input.hasHeaderRow;
    const matchBox = $("#opt-match-name");
    const matchWrap = $("#opt-match-name-wrap");
    matchBox.disabled = !hasHeader;
    matchWrap.classList.toggle("is-disabled", !hasHeader);
    if (!hasHeader) {
      template.input.matchByName = false;
      matchBox.checked = false;
    }

    const hint = $("#input-mode-hint");
    if (template.input.hasHeaderRow && template.input.matchByName) {
      hint.textContent = "Header name matching is enabled: column order does not matter, and extra columns in the spreadsheet will be ignored.";
    } else {
      hint.textContent = "Positional matching is active: the input spreadsheet must have the exact same number of columns in the exact order listed below.";
    }
  }

  function renderTemplateEditor() {
    $("#tmpl-name").value = template.name;
    $("#tmpl-name").classList.remove("is-invalid");
    $("#tmpl-name-error").hidden = true;
    $("#tmpl-status").textContent = currentFileLabel
      ? `Loaded from ${currentFileLabel}`
      : (template.name.trim() ? `Active: ${template.name.trim()}.tmpl.json` : "Unsaved template");

    $("#opt-ignore-top").value = String(template.input.ignoreTopRows);
    $("#opt-ignore-top").classList.remove("is-invalid");
    $("#opt-ignore-top-error").hidden = true;

    $("#opt-ignore-bottom").value = String(template.input.ignoreBottomRows);
    $("#opt-ignore-bottom").classList.remove("is-invalid");
    $("#opt-ignore-bottom-error").hidden = true;

    $("#opt-has-header").checked = template.input.hasHeaderRow;
    $("#opt-match-name").checked = template.input.matchByName;
    $("#opt-gen-header").checked = template.output.generateHeaderRow;

    updateInputModeHint();
    renderInputColumns();
    renderOutputColumns();
    refreshSampleOutputs();
    updateActiveBadge();
  }

  function bindRowDragAndDrop(rowEl, handleEl, section, colId) {
    let handlePressed = false;
    handleEl.addEventListener("pointerdown", () => { handlePressed = true; });
    window.addEventListener("pointerup", () => { handlePressed = false; }, { passive: true });

    rowEl.draggable = true;
    rowEl.addEventListener("dragstart", (event) => {
      // Allow dragging from the drag handle or non-input row background
      const tag = event.target && event.target.tagName;
      if (!handlePressed && (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA")) {
        event.preventDefault();
        return;
      }
      dragColumn = { section, id: colId };
      rowEl.classList.add("is-dragging-row");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", `${section}:${colId}`);
      const bin = $(section === "input" ? "#input-bin" : "#output-bin");
      if (bin) bin.classList.add("is-drag-active");
    });

    rowEl.addEventListener("dragend", () => {
      rowEl.classList.remove("is-dragging-row");
      clearDropIndicators();
      dragColumn = null;
      handlePressed = false;
    });

    rowEl.addEventListener("dragover", (event) => {
      if (!dragColumn || dragColumn.section !== section || dragColumn.id === colId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const rect = rowEl.getBoundingClientRect();
      const before = event.clientY < rect.top + rect.height / 2;
      rowEl.classList.toggle("is-drop-before", before);
      rowEl.classList.toggle("is-drop-after", !before);
    });

    rowEl.addEventListener("dragleave", () => {
      rowEl.classList.remove("is-drop-before", "is-drop-after");
    });

    rowEl.addEventListener("drop", (event) => {
      if (!dragColumn || dragColumn.section !== section || dragColumn.id === colId) return;
      event.preventDefault();
      const rect = rowEl.getBoundingClientRect();
      const before = event.clientY < rect.top + rect.height / 2;
      reorderColumn(section, dragColumn.id, colId, before);
      clearDropIndicators();
    });
  }

  function clearDropIndicators() {
    for (const el of document.querySelectorAll(".is-drop-before, .is-drop-after, .is-over, .is-drag-active")) {
      el.classList.remove("is-drop-before", "is-drop-after", "is-over", "is-drag-active");
    }
  }

  function bindBinTarget(binEl, section) {
    binEl.addEventListener("dragover", (event) => {
      if (!dragColumn || dragColumn.section !== section) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      binEl.classList.add("is-over");
    });
    binEl.addEventListener("dragleave", () => {
      binEl.classList.remove("is-over");
    });
    binEl.addEventListener("drop", (event) => {
      if (!dragColumn || dragColumn.section !== section) return;
      event.preventDefault();
      const id = dragColumn.id;
      clearDropIndicators();
      deleteColumn(section, id);
    });
  }

  function reorderColumn(section, sourceId, targetId, before) {
    const list = section === "input" ? template.input.columns : template.output.columns;
    const fromIdx = list.findIndex((c) => c.id === sourceId);
    if (fromIdx === -1) return;
    const [moved] = list.splice(fromIdx, 1);
    let toIdx = list.findIndex((c) => c.id === targetId);
    if (toIdx === -1) {
      list.push(moved);
    } else {
      if (!before) toIdx += 1;
      list.splice(toIdx, 0, moved);
    }
    saveLastState();
    if (section === "input") renderInputColumns();
    else renderOutputColumns();
    refreshSampleOutputs();
  }

  function deleteColumn(section, colId) {
    const list = section === "input" ? template.input.columns : template.output.columns;
    const idx = list.findIndex((c) => c.id === colId);
    if (idx === -1) return;
    const [removed] = list.splice(idx, 1);
    saveLastState();
    if (section === "input") {
      renderInputColumns();
      renderOutputColumns();
    } else {
      renderOutputColumns();
    }
    refreshSampleOutputs();
    updateActiveBadge();
    showToast(`Deleted ${section} column "${removed.name || `#${idx + 1}`}"`);
  }

  function renderInputColumns() {
    const container = $("#input-cols-list");
    if (!template.input.columns.length) {
      const empty = document.createElement("div");
      empty.className = "spec-empty";
      empty.textContent = 'No input columns defined yet. Click "+ Add Column" above.';
      container.replaceChildren(empty);
      return;
    }

    container.replaceChildren(...template.input.columns.map((col, idx) => {
      const row = document.createElement("div");
      row.className = "spec-row spec-grid-input";
      row.dataset.colId = col.id;

      const handle = document.createElement("div");
      handle.className = "drag-handle";
      handle.textContent = "⋮⋮";
      handle.title = "Drag to reorder, or drop onto Bin to delete";

      const indexEl = document.createElement("div");
      indexEl.className = "col-index";
      indexEl.textContent = String(idx + 1).padStart(2, "0");

      // Column Name
      const nameWrap = document.createElement("div");
      nameWrap.className = "cell-control";
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "text-input text-input-compact";
      nameInput.value = col.name;
      nameInput.placeholder = "Column name";
      nameInput.autocomplete = "off";
      nameInput.spellcheck = false;
      nameInput.setAttribute("aria-label", `Input column ${idx + 1} name`);
      const nameErr = document.createElement("p");
      nameErr.className = "field-error";
      nameErr.hidden = true;
      nameWrap.append(nameInput, nameErr);

      attachStrictValidation(
        nameInput,
        nameErr,
        (val) => DataMapperEngine.validateColumnName(
          val,
          template.input.columns.map((c) => c.name),
          template.input.columns.indexOf(col),
          "input"
        ),
        (res) => {
          col.name = res.value;
          DataMapperEngine.syncTemplateColumnRenames(template);
          syncOutputExpressionDisplays();
          refreshSampleOutputs();
          saveLastState();
        }
      );

      // Column Type
      const typeWrap = document.createElement("div");
      typeWrap.className = "cell-control";
      const typeSelect = document.createElement("select");
      typeSelect.className = "select-input select-input-compact";
      typeSelect.setAttribute("aria-label", `Input column ${idx + 1} type`);
      for (const [val, label] of [["numeric", "Numeric"], ["string", "String"], ["date", "Date"]]) {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = label;
        if (col.type === val) opt.selected = true;
        typeSelect.append(opt);
      }
      typeWrap.append(typeSelect);

      // Sample Value (unquoted input, calendar for dates, + optional fx formula button)
      const sampleWrap = document.createElement("div");
      sampleWrap.className = "cell-control";
      const sampleGroup = document.createElement("div");
      sampleGroup.className = "sample-input-group";
      const sampleErr = document.createElement("p");
      sampleErr.className = "field-error";
      sampleErr.hidden = true;

      function renderSampleControl() {
        sampleGroup.replaceChildren();
        sampleErr.hidden = true;
        sampleErr.textContent = "";

        if (col.sampleExpr && col.sampleExpr.js) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "sample-expr-pill";
          pill.title = "Click to edit sample formula in the Blockly editor";
          const exprSpan = document.createElement("span");
          exprSpan.textContent = col.sampleExpr.display || "Formula";
          const evalStatus = DataMapperEngine.evaluateInputColumnSample(col);
          const valBadge = document.createElement("small");
          valBadge.textContent = evalStatus.ok ? `= ${evalStatus.formatted}` : "error";
          if (!evalStatus.ok) {
            sampleErr.textContent = evalStatus.error;
            sampleErr.hidden = false;
          }
          pill.append(exprSpan, valBadge);
          pill.addEventListener("click", () => openInputSampleFormulaEditor(col));

          const clearExprBtn = document.createElement("button");
          clearExprBtn.type = "button";
          clearExprBtn.className = "icon-btn";
          clearExprBtn.textContent = "✕";
          clearExprBtn.title = "Switch back to plain sample value";
          clearExprBtn.addEventListener("click", () => {
            col.sampleExpr = null;
            saveLastState();
            renderSampleControl();
            refreshSampleOutputs();
          });

          sampleGroup.append(pill, clearExprBtn);
          return;
        }

        const sampleInput = document.createElement("input");
        sampleInput.type = "text";
        sampleInput.className = "text-input text-input-compact";
        sampleInput.value = col.sample;
        sampleInput.autocomplete = "off";
        sampleInput.spellcheck = false;
        sampleInput.setAttribute("aria-label", `Input column ${idx + 1} sample value`);
        sampleInput.placeholder = col.type === "numeric"
          ? "e.g. 1250.50"
          : col.type === "date"
            ? "YYYY-MM-DD (or pick calendar)"
            : "Unquoted text (e.g. Alice Tan)";

        attachStrictValidation(
          sampleInput,
          sampleErr,
          (val) => DataMapperEngine.validateInputSample(val, col.type),
          () => {
            col.sample = sampleInput.value;
            saveLastState();
            refreshSampleOutputs();
          }
        );

        sampleGroup.append(sampleInput);

        if (col.type === "date") {
          const calBtn = document.createElement("button");
          calBtn.type = "button";
          calBtn.className = "icon-btn";
          calBtn.textContent = "📅";
          calBtn.title = "Pick date from calendar";
          calBtn.setAttribute("aria-label", "Pick date from calendar");
          calBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            openCalendarPopover(calBtn, sampleInput.value, (iso) => {
              sampleInput.value = iso;
              col.sample = iso;
              sampleInput.classList.remove("is-invalid");
              sampleErr.hidden = true;
              saveLastState();
              refreshSampleOutputs();
            });
          });
          sampleGroup.append(calBtn);
        }

        const fxBtn = document.createElement("button");
        fxBtn.type = "button";
        fxBtn.className = "icon-btn";
        fxBtn.textContent = "fx";
        fxBtn.title = "Build sample value with a formula";
        fxBtn.setAttribute("aria-label", "Build sample value with a formula");
        fxBtn.addEventListener("click", () => openInputSampleFormulaEditor(col));
        sampleGroup.append(fxBtn);
      }

      typeSelect.addEventListener("change", () => {
        col.type = typeSelect.value;
        // Clear sample if it no longer matches the newly selected type
        if (!col.sampleExpr && col.sample.trim() !== "") {
          const check = DataMapperEngine.validateInputSample(col.sample, col.type);
          if (!check.ok) col.sample = "";
        }
        saveLastState();
        renderSampleControl();
        refreshSampleOutputs();
      });

      renderSampleControl();
      sampleWrap.append(sampleGroup, sampleErr);

      row.append(handle, indexEl, nameWrap, typeWrap, sampleWrap);
      bindRowDragAndDrop(row, handle, "input", col.id);
      return row;
    }));
  }

  function openInputSampleFormulaEditor(col) {
    DataMapperFormulaModal.open({
      mode: "input-sample",
      title: `Sample Formula — ${col.name.trim() || "Input Column"}`,
      expectedType: col.type,
      inputColumns: [],
      sampleEnv: {},
      initialBlockly: col.sampleExpr ? col.sampleExpr.blockly : null,
      onApply: (payload) => {
        col.sampleExpr = payload;
        saveLastState();
        renderInputColumns();
        refreshSampleOutputs();
      },
    });
  }

  function renderOutputColumns() {
    const container = $("#output-cols-list");
    if (!template.output.columns.length) {
      const empty = document.createElement("div");
      empty.className = "spec-empty";
      empty.textContent = 'No output columns defined yet. Click "+ Add Column" above.';
      container.replaceChildren(empty);
      return;
    }

    container.replaceChildren(...template.output.columns.map((col, idx) => {
      const row = document.createElement("div");
      row.className = "spec-row spec-grid-output";
      row.dataset.colId = col.id;

      const handle = document.createElement("div");
      handle.className = "drag-handle";
      handle.textContent = "⋮⋮";
      handle.title = "Drag to reorder, or drop onto Bin to delete";

      const indexEl = document.createElement("div");
      indexEl.className = "col-index";
      indexEl.textContent = String(idx + 1).padStart(2, "0");

      // Column Name
      const nameWrap = document.createElement("div");
      nameWrap.className = "cell-control";
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "text-input text-input-compact";
      nameInput.value = col.name;
      nameInput.placeholder = "Output column name";
      nameInput.autocomplete = "off";
      nameInput.spellcheck = false;
      nameInput.setAttribute("aria-label", `Output column ${idx + 1} name`);
      const nameErr = document.createElement("p");
      nameErr.className = "field-error";
      nameErr.hidden = true;
      nameWrap.append(nameInput, nameErr);

      attachStrictValidation(
        nameInput,
        nameErr,
        (val) => DataMapperEngine.validateColumnName(
          val,
          template.output.columns.map((c) => c.name),
          template.output.columns.indexOf(col),
          "output"
        ),
        (res) => {
          col.name = res.value;
          saveLastState();
        }
      );

      // Column Type
      const typeWrap = document.createElement("div");
      typeWrap.className = "cell-control";
      const typeSelect = document.createElement("select");
      typeSelect.className = "select-input select-input-compact";
      typeSelect.setAttribute("aria-label", `Output column ${idx + 1} type`);
      for (const [val, label] of [["numeric", "Numeric"], ["string", "String"], ["date", "Date"]]) {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = label;
        if (col.type === val) opt.selected = true;
        typeSelect.append(opt);
      }
      typeSelect.addEventListener("change", () => {
        col.type = typeSelect.value;
        saveLastState();
        refreshSampleOutputs();
      });
      typeWrap.append(typeSelect);

      // Expression button (clicking pops up the Blockly Formula Editor)
      const exprWrap = document.createElement("div");
      exprWrap.className = "cell-control";
      const exprBtn = document.createElement("button");
      exprBtn.type = "button";
      exprBtn.className = "formula-trigger";
      exprBtn.dataset.exprFor = col.id;
      const exprText = document.createElement("span");
      exprText.className = "formula-trigger-text";
      if (col.expression && col.expression.display) {
        exprText.textContent = col.expression.display;
        exprBtn.title = col.expression.display;
      } else {
        exprText.textContent = "Click to build formula…";
        exprText.classList.add("is-placeholder");
        exprBtn.title = "Open Formula Editor";
      }
      const badge = document.createElement("span");
      badge.className = "formula-trigger-badge";
      badge.textContent = "fx";
      exprBtn.append(exprText, badge);
      exprBtn.addEventListener("click", () => openOutputFormulaEditor(col));
      exprWrap.append(exprBtn);

      // Non-editable computed sample result
      const sampleWrap = document.createElement("div");
      sampleWrap.className = "cell-control";
      const sampleOut = document.createElement("div");
      sampleOut.className = "sample-output is-empty";
      sampleOut.dataset.sampleOutFor = col.id;
      sampleOut.textContent = "—";
      sampleWrap.append(sampleOut);

      row.append(handle, indexEl, nameWrap, typeWrap, exprWrap, sampleWrap);
      bindRowDragAndDrop(row, handle, "output", col.id);
      return row;
    }));
  }

  function syncOutputExpressionDisplays() {
    for (const col of template.output.columns) {
      const btn = document.querySelector(`[data-expr-for="${col.id}"]`);
      if (!btn) continue;
      const textEl = btn.querySelector(".formula-trigger-text");
      if (col.expression && col.expression.display) {
        textEl.textContent = col.expression.display;
        textEl.classList.remove("is-placeholder");
        btn.title = col.expression.display;
      } else {
        textEl.textContent = "Click to build formula…";
        textEl.classList.add("is-placeholder");
        btn.title = "Open Formula Editor";
      }
    }
  }

  function refreshSampleOutputs() {
    const { outputResults } = DataMapperEngine.evaluateTemplateSamples(template);
    for (const col of template.output.columns) {
      const el = document.querySelector(`[data-sample-out-for="${col.id}"]`);
      if (!el) continue;
      const res = outputResults.get(col.id);
      el.className = "sample-output";
      if (!res || res.empty) {
        el.classList.add("is-empty");
        el.textContent = "—";
        el.title = "";
      } else if (res.ok) {
        el.textContent = res.text;
        el.title = res.text;
      } else {
        el.classList.add("is-error");
        el.textContent = res.error;
        el.title = res.error;
      }
    }
  }

  function openOutputFormulaEditor(outCol) {
    const { sampleEnv, inputSampleStatus } = DataMapperEngine.evaluateTemplateSamples(template);
    DataMapperFormulaModal.open({
      mode: "output",
      title: `Output Formula — ${outCol.name.trim() || "Output Column"}`,
      expectedType: outCol.type,
      inputColumns: template.input.columns,
      sampleEnv,
      inputSampleStatus,
      initialBlockly: outCol.expression ? outCol.expression.blockly : null,
      onApply: (payload) => {
        outCol.expression = payload;
        saveLastState();
        syncOutputExpressionDisplays();
        refreshSampleOutputs();
      },
    });
  }

  // ============================================================== Map tab

  function populateExportFormats() {
    const select = $("#map-output-type");
    select.replaceChildren(...DataMapperEngine.SUPPORTED_EXPORT_FORMATS.map((fmt) => {
      const opt = document.createElement("option");
      opt.value = fmt.id;
      opt.textContent = fmt.label;
      if (fmt.id === outputType) opt.selected = true;
      return opt;
    }));
  }

  function renderMapTemplateSummary() {
    const box = $("#map-template-summary");
    const ready = DataMapperEngine.validateTemplateReadyForExecution(template);
    box.replaceChildren();

    const line1 = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = template.name.trim() || "(Untitled template)";
    line1.append(strong, ` — ${template.input.columns.length} input → ${template.output.columns.length} output`);

    const line2 = document.createElement("div");
    const modeDesc = template.input.hasHeaderRow && template.input.matchByName
      ? "Header name match"
      : (template.input.hasHeaderRow ? "Positional (with header)" : "Positional (no header)");
    line2.textContent = `Mode: ${modeDesc} • Ignore top: ${template.input.ignoreTopRows}, bottom: ${template.input.ignoreBottomRows}`;

    box.append(line1, line2);

    if (!ready.ok) {
      const warn = document.createElement("div");
      warn.className = "is-warn";
      warn.textContent = `Template incomplete: ${ready.errors[0]}`;
      box.append(warn);
    }
  }

  function renderInputPreview(sheetData, filename) {
    const scroller = $("#input-preview-scroller");
    const meta = $("#input-preview-meta");

    if (!sheetData) {
      meta.textContent = "Select an input spreadsheet to inspect its contents. Drag inside the table to pan.";
      scroller.replaceChildren(makePreviewEmpty("No input spreadsheet loaded yet."));
      return;
    }

    const total = sheetData.rows.length;
    meta.textContent = `${filename} — Sheet "${sheetData.sheetName}", ${total} row(s), ${sheetData.colCount} column(s)`;

    const table = document.createElement("table");
    table.className = "data-table";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.className = "col-rownum";
    corner.textContent = "Row";
    headRow.append(corner);

    const colOffset = sheetData.colOffset || 0;
    for (let c = 0; c < sheetData.colCount; c += 1) {
      const th = document.createElement("th");
      th.textContent = DataMapperEngine.excelColumnLetter(colOffset + c);
      headRow.append(th);
    }
    thead.append(headRow);

    const tbody = document.createElement("tbody");
    const topEnd = template.input.ignoreTopRows;
    const bottomStart = total - template.input.ignoreBottomRows;
    const headerIdx = template.input.hasHeaderRow ? topEnd : -1;

    sheetData.rows.forEach((rowObj, idx) => {
      const tr = document.createElement("tr");
      if (idx < topEnd || idx >= bottomStart) tr.classList.add("is-ignored");
      else if (idx === headerIdx) tr.classList.add("is-header-row");

      const numTd = document.createElement("td");
      numTd.className = "col-rownum";
      numTd.textContent = String(rowObj.rowNumber);
      tr.append(numTd);

      for (let c = 0; c < sheetData.colCount; c += 1) {
        const td = document.createElement("td");
        const text = DataMapperEngine.formatCellForPreview(rowObj.cells[c]);
        td.textContent = text;
        td.title = text;
        tr.append(td);
      }
      tbody.append(tr);
    });

    table.append(thead, tbody);
    scroller.replaceChildren(table);
    scroller.scrollTop = 0;
    scroller.scrollLeft = 0;
  }

  function renderOutputPreview(result) {
    const scroller = $("#output-preview-scroller");
    const meta = $("#output-preview-meta");
    const saveBtn = $("#map-save-output");

    if (!result) {
      meta.textContent = "Computed output rows appear here automatically once a template and compliant input file are loaded.";
      scroller.replaceChildren(makePreviewEmpty("Load a valid template and input spreadsheet to see the mapped output."));
      saveBtn.disabled = true;
      return;
    }

    meta.textContent = `${result.rowCount} mapped data row(s) × ${result.columnSpecs.length} output column(s)${result.headers ? " (plus header row)" : " (no header row)"}`;
    saveBtn.disabled = false;

    const table = document.createElement("table");
    table.className = "data-table";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.className = "col-rownum";
    corner.textContent = "#";
    headRow.append(corner);

    result.columnSpecs.forEach((spec, idx) => {
      const th = document.createElement("th");
      const letter = DataMapperEngine.excelColumnLetter(idx);
      th.textContent = result.headers ? spec.name : `${letter} (${spec.name})`;
      const pill = document.createElement("span");
      pill.className = "col-type-pill";
      pill.textContent = spec.type;
      th.append(pill);
      headRow.append(th);
    });
    thead.append(headRow);

    const tbody = document.createElement("tbody");
    if (result.headers) {
      const tr = document.createElement("tr");
      tr.className = "is-header-row";
      const numTd = document.createElement("td");
      numTd.className = "col-rownum";
      numTd.textContent = "H";
      tr.append(numTd);
      for (const h of result.headers) {
        const td = document.createElement("td");
        td.textContent = h;
        td.title = h;
        tr.append(td);
      }
      tbody.append(tr);
    }

    result.formattedRows.forEach((rowCells, idx) => {
      const tr = document.createElement("tr");
      const numTd = document.createElement("td");
      numTd.className = "col-rownum";
      numTd.textContent = String(idx + 1);
      tr.append(numTd);
      for (const cellText of rowCells) {
        const td = document.createElement("td");
        td.textContent = cellText;
        td.title = cellText;
        tr.append(td);
      }
      tbody.append(tr);
    });

    table.append(thead, tbody);
    scroller.replaceChildren(table);
    scroller.scrollTop = 0;
    scroller.scrollLeft = 0;
  }

  function makePreviewEmpty(text) {
    const div = document.createElement("div");
    div.className = "preview-empty";
    div.textContent = text;
    return div;
  }

  function rerunMappingIfLoaded() {
    if (!loadedInputFile) {
      mappedResult = null;
      renderInputPreview(null, "");
      renderOutputPreview(null);
      return;
    }

    const res = DataMapperEngine.executeMapping(template, loadedInputFile.sheetData);
    if (!res.ok) {
      mappedResult = null;
      renderInputPreview(loadedInputFile.sheetData, loadedInputFile.name);
      renderOutputPreview(null);
      showErrorModal(
        "Spreadsheet Rejected",
        `The spreadsheet "${loadedInputFile.name}" does not comply with template "${template.name.trim() || "(untitled)"}". Found ${res.errors.length} error(s):`,
        res.errors
      );
      return;
    }

    mappedResult = res;
    hasExecuted = true;
    saveLastState();
    renderInputPreview(loadedInputFile.sheetData, loadedInputFile.name);
    renderOutputPreview(mappedResult);
  }

  async function handleInputSpreadsheetFile(file) {
    if (!file) return;
    let buf;
    try {
      buf = await file.arrayBuffer();
    } catch (error) {
      showErrorModal("File Read Error", `Could not read "${file.name}".`, [String(error.message || error)]);
      return;
    }

    const readRes = DataMapperEngine.readSpreadsheetBuffer(XLSX, buf, file.name);
    if (!readRes.ok) {
      loadedInputFile = null;
      mappedResult = null;
      $("#map-input-info").textContent = "Drop or select a single-sheet spreadsheet (.xlsx, .xls, .ods, .csv, .tsv).";
      renderInputPreview(null, "");
      renderOutputPreview(null);
      showErrorModal(
        "Spreadsheet Rejected",
        `Could not accept "${file.name}".`,
        readRes.errors
      );
      return;
    }

    const execRes = DataMapperEngine.executeMapping(template, readRes);
    if (!execRes.ok) {
      loadedInputFile = null;
      mappedResult = null;
      $("#map-input-info").textContent = "Drop or select a single-sheet spreadsheet (.xlsx, .xls, .ods, .csv, .tsv).";
      renderInputPreview(null, "");
      renderOutputPreview(null);
      showErrorModal(
        "Spreadsheet Rejected",
        `The spreadsheet "${file.name}" does not comply with the active template. Found ${execRes.errors.length} error(s):`,
        execRes.errors
      );
      return;
    }

    loadedInputFile = { name: file.name, sheetData: readRes };
    mappedResult = execRes;
    hasExecuted = true;
    saveLastState();

    const info = $("#map-input-info");
    info.replaceChildren();
    const strong = document.createElement("strong");
    strong.textContent = file.name;
    info.append(strong, ` (${readRes.rows.length} rows, ${readRes.colCount} cols)`);

    renderInputPreview(readRes, file.name);
    renderOutputPreview(mappedResult);
    showToast(`Mapped ${mappedResult.rowCount} row(s) from "${file.name}"`);
  }

  async function saveOutputSpreadsheet() {
    if (!mappedResult) return;
    const nameInput = $("#map-output-name");
    const nameErr = $("#map-output-name-error");
    const check = DataMapperEngine.validateOutputFilename(nameInput.value);
    if (!check.ok) {
      nameInput.classList.add("is-invalid");
      nameErr.textContent = check.error;
      nameErr.hidden = false;
      nameInput.focus();
      return;
    }

    const exported = DataMapperEngine.exportMappedData(XLSX, mappedResult, outputType);
    const defaultBase = loadedInputFile
      ? loadedInputFile.name.replace(/\.[^.]+$/, "") + "-mapped"
      : (template.name.trim() || "mapped-output");
    const base = DataMapperEngine.sanitizeFilenameBase(check.empty ? defaultBase : check.value) || "mapped-output";
    const ext = exported.format.ext;
    const fullName = base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;

    const res = await saveTextOrBlobToDisk(
      fullName,
      exported.data,
      exported.format.mime,
      exported.format.label,
      `.${ext}`
    );
    if (res.saved) {
      hasExecuted = true;
      saveLastState();
      showToast(`Saved "${res.filename}"`);
    }
  }

  // Mouse drag-to-pan on preview tables
  function enableMousePan(scroller) {
    let pan = null;

    scroller.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const rect = scroller.getBoundingClientRect();
      // Leave clicks on native scrollbars to the browser.
      if (event.clientX > rect.left + scroller.clientWidth || event.clientY > rect.top + scroller.clientHeight) {
        return;
      }
      pan = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        scrollLeft: scroller.scrollLeft,
        scrollTop: scroller.scrollTop,
      };
      scroller.setPointerCapture(event.pointerId);
      scroller.classList.add("is-panning");
    });

    scroller.addEventListener("pointermove", (event) => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      scroller.scrollLeft = pan.scrollLeft - (event.clientX - pan.startX);
      scroller.scrollTop = pan.scrollTop - (event.clientY - pan.startY);
    });

    function endPan(event) {
      if (!pan || event.pointerId !== pan.pointerId) return;
      if (scroller.hasPointerCapture(event.pointerId)) {
        scroller.releasePointerCapture(event.pointerId);
      }
      pan = null;
      scroller.classList.remove("is-panning");
    }

    scroller.addEventListener("pointerup", endPan);
    scroller.addEventListener("pointercancel", endPan);
  }

  // ============================================================== init

  function init() {
    // Point About to the local notes host when running under *.raz locally;
    // keep https://notes.raz.sg/#data-mapper for production.
    const aboutLink = $(".about-link");
    if (aboutLink && window.location.hostname.endsWith(".raz")) {
      const port = window.location.port ? `:${window.location.port}` : "";
      aboutLink.href = `${window.location.protocol}//notes.raz${port}/#data-mapper`;
    }

    const saved = loadLastState();
    if (saved) {
      template = saved.template;
      hasExecuted = saved.hasExecuted;
      outputType = saved.outputType || "csv";
    }
    syncNextIds();
    DataMapperEngine.syncTemplateColumnRenames(template);

    // Tab navigation
    for (const btn of document.querySelectorAll(".view-tab")) {
      btn.addEventListener("click", () => switchView(btn.dataset.tab));
    }

    // Template Band controls
    attachStrictValidation(
      $("#tmpl-name"),
      $("#tmpl-name-error"),
      (val) => DataMapperEngine.validateTemplateName(val),
      (res) => {
        template.name = res.empty ? "" : res.value;
        $("#tmpl-status").textContent = template.name ? `Active: ${template.name}.tmpl.json` : "Unsaved template";
        updateActiveBadge();
        saveLastState();
      }
    );

    $("#tmpl-new").addEventListener("click", () => {
      template = DataMapperEngine.createEmptyTemplate("");
      currentFileLabel = "";
      syncNextIds();
      saveLastState();
      renderTemplateEditor();
      renderMapTemplateSummary();
      showToast("Started a new template");
    });

    $("#tmpl-save").addEventListener("click", saveTemplateToDisk);

    $("#tmpl-load").addEventListener("click", () => {
      const inp = $("#tmpl-file-input");
      inp.value = "";
      inp.click();
    });
    $("#tmpl-file-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) loadTemplateFromFile(file, "template");
    });

    // Input options
    attachStrictValidation(
      $("#opt-ignore-top"),
      $("#opt-ignore-top-error"),
      (val) => DataMapperEngine.validateNonNegativeInt(val, "Ignore top rows"),
      (res) => {
        template.input.ignoreTopRows = res.value;
        saveLastState();
      }
    );
    attachStrictValidation(
      $("#opt-ignore-bottom"),
      $("#opt-ignore-bottom-error"),
      (val) => DataMapperEngine.validateNonNegativeInt(val, "Ignore bottom rows"),
      (res) => {
        template.input.ignoreBottomRows = res.value;
        saveLastState();
      }
    );

    $("#opt-has-header").addEventListener("change", (e) => {
      template.input.hasHeaderRow = e.target.checked;
      updateInputModeHint();
      saveLastState();
    });

    $("#opt-match-name").addEventListener("change", (e) => {
      template.input.matchByName = template.input.hasHeaderRow && e.target.checked;
      updateInputModeHint();
      saveLastState();
    });

    $("#opt-gen-header").addEventListener("change", (e) => {
      template.output.generateHeaderRow = e.target.checked;
      saveLastState();
    });

    // Add columns
    $("#add-input-col").addEventListener("click", () => {
      const id = `in_${nextInId++}`;
      const existing = new Set(template.input.columns.map((c) => c.name.trim()));
      let n = template.input.columns.length + 1;
      while (existing.has(`Column ${n}`)) n += 1;
      template.input.columns.push({ id, name: `Column ${n}`, type: "string", sample: "", sampleExpr: null });
      saveLastState();
      renderInputColumns();
      updateActiveBadge();
    });

    $("#add-output-col").addEventListener("click", () => {
      const id = `out_${nextOutId++}`;
      const existing = new Set(template.output.columns.map((c) => c.name.trim()));
      let n = template.output.columns.length + 1;
      while (existing.has(`Output ${n}`)) n += 1;
      template.output.columns.push({ id, name: `Output ${n}`, type: "string", expression: null });
      saveLastState();
      renderOutputColumns();
      refreshSampleOutputs();
      updateActiveBadge();
    });

    bindBinTarget($("#input-bin"), "input");
    bindBinTarget($("#output-bin"), "output");

    // Map tab controls
    populateExportFormats();
    $("#map-load-tmpl").addEventListener("click", () => {
      const inp = $("#map-tmpl-input");
      inp.value = "";
      inp.click();
    });
    $("#map-tmpl-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) loadTemplateFromFile(file, "map");
    });

    $("#map-pick-input").addEventListener("click", () => {
      const inp = $("#map-file-input");
      inp.value = "";
      inp.click();
    });
    $("#map-file-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleInputSpreadsheetFile(file);
    });

    const dropZone = $("#map-drop-zone");
    dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropZone.classList.add("is-file-over");
    });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("is-file-over"));
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.classList.remove("is-file-over");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleInputSpreadsheetFile(file);
    });

    attachStrictValidation(
      $("#map-output-name"),
      $("#map-output-name-error"),
      (val) => DataMapperEngine.validateOutputFilename(val),
      (res) => { outputFileName = res.value; }
    );

    $("#map-output-type").addEventListener("change", (e) => {
      outputType = e.target.value;
      saveLastState();
    });

    $("#map-save-output").addEventListener("click", saveOutputSpreadsheet);

    enableMousePan($("#input-preview-scroller"));
    enableMousePan($("#output-preview-scroller"));

    // Error modal dismissal
    $("#err-modal-close").addEventListener("click", closeErrorModal);
    $("#err-modal-ok").addEventListener("click", closeErrorModal);
    $("#error-modal").addEventListener("click", (e) => {
      if (e.target === $("#error-modal")) closeErrorModal();
    });

    // Global calendar popover dismissal
    document.addEventListener("pointerdown", (e) => {
      const pop = $("#cal-popover");
      if (!pop.hidden && !pop.contains(e.target) && e.target !== activeCalTarget) {
        closeCalendarPopover();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("#error-modal").hidden) closeErrorModal();
        else if (!$("#cal-popover").hidden) closeCalendarPopover();
      }
    });

    renderTemplateEditor();
    renderMapTemplateSummary();

    // Open on Map tab if this is a repeat user who has executed a mapping before,
    // otherwise open on the Template tab.
    switchView(saved && saved.hasExecuted ? "map" : "template");
  }

  init();

  // Best-effort visit tracking, via the shared backend proxied at /stats/.
  (function () {
    const STATS_KEY = "stats-key";
    let key = null;
    try {
      key = localStorage.getItem(STATS_KEY);
    } catch {
      // ignore
    }

    fetch("/stats/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(key ? { key } : {}),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data || !data.key) return;
        try {
          localStorage.setItem(STATS_KEY, data.key);
        } catch {
          // ignore
        }
      })
      .catch(() => {});
  })();
})();
