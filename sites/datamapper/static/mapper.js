"use strict";

// Pure-JS template validation, cell parsing, expression execution, and
// spreadsheet mapping/export for Data Mapper. Works in both browser and Node.
const DataMapperEngine = (() => {
  const Runtime = typeof DataMapperRuntime !== "undefined"
    ? DataMapperRuntime
    : (typeof require === "function" ? require("./runtime.js") : null);

  const Codegen = typeof DataMapperCodegen !== "undefined"
    ? DataMapperCodegen
    : (typeof require === "function" ? require("./formula-codegen.js") : null);

  const VALID_TYPES = new Set(["numeric", "string", "date"]);
  const SUPPORTED_EXPORT_FORMATS = [
    { id: "csv", label: "CSV (.csv)", ext: "csv", mime: "text/csv;charset=utf-8", bookType: "csv" },
    { id: "xlsx", label: "Excel Workbook (.xlsx)", ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bookType: "xlsx" },
    { id: "tsv", label: "TSV (.tsv)", ext: "tsv", mime: "text/tab-separated-values;charset=utf-8", bookType: "txt" },
    { id: "ods", label: "OpenDocument Spreadsheet (.ods)", ext: "ods", mime: "application/vnd.oasis.opendocument.spreadsheet", bookType: "ods" },
    { id: "xls", label: "Excel 97-2003 (.xls)", ext: "xls", mime: "application/vnd.ms-excel", bookType: "biff8" },
  ];

  // ------------------------------------------------------- helper utilities

  function excelColumnLetter(zeroBasedIndex) {
    let n = zeroBasedIndex + 1;
    let out = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function sanitizeFilenameBase(name) {
    return String(name || "")
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/\.+$/, "");
  }

  function validateTemplateName(raw) {
    const text = String(raw ?? "");
    if (!text) return { ok: true, empty: true, error: "" };
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: false, empty: false, error: "Template name cannot be only whitespace. Enter a name or clear the field." };
    }
    if (/[<>:"/\\|?*\x00-\x1f]/.test(trimmed)) {
      return { ok: false, empty: false, error: 'Template name cannot contain filename characters: < > : " / \\ | ? *' };
    }
    if (/^\.+$/.test(trimmed) || trimmed.endsWith(".")) {
      return { ok: false, empty: false, error: "Template name cannot end with a period." };
    }
    return { ok: true, empty: false, value: trimmed, error: "" };
  }

  function validateNonNegativeInt(raw, label = "Value") {
    const text = String(raw ?? "").trim();
    if (text === "") return { ok: true, empty: true, value: 0, error: "" };
    if (!/^\d+$/.test(text)) {
      return { ok: false, empty: false, error: `${label} must be a whole number (0, 1, 2, ...). Remove signs, decimals, or letters.` };
    }
    const n = Number(text);
    if (!Number.isSafeInteger(n) || n > 1000000) {
      return { ok: false, empty: false, error: `${label} is too large. Enter a whole number up to 1,000,000.` };
    }
    return { ok: true, empty: false, value: n, error: "" };
  }

  function validateColumnName(raw, existingNames, currentIndex, sectionLabel = "input") {
    const text = String(raw ?? "");
    if (!text) return { ok: true, empty: true, value: "", error: "" };
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: false, empty: false, error: "Column name cannot be only spaces. Enter a name or clear the field." };
    }
    const dupIndex = existingNames.findIndex((other, idx) => idx !== currentIndex && other.trim() === trimmed);
    if (dupIndex !== -1) {
      return {
        ok: false,
        empty: false,
        error: `Column name "${trimmed}" is already used by ${sectionLabel} column #${dupIndex + 1}. Choose a unique name or clear the field.`,
      };
    }
    return { ok: true, empty: false, value: trimmed, error: "" };
  }

  function validateOutputFilename(raw) {
    const text = String(raw ?? "");
    if (!text) return { ok: true, empty: true, value: "", error: "" };
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: false, empty: false, error: "File name cannot be only spaces. Enter a name or clear the field." };
    }
    if (/[<>:"/\\|?*\x00-\x1f]/.test(trimmed)) {
      return { ok: false, empty: false, error: 'File name cannot contain: < > : " / \\ | ? *' };
    }
    return { ok: true, empty: false, value: trimmed, error: "" };
  }

  // ------------------------------------------------ input value parsing

  const PLAIN_NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const GROUPED_NUM_RE = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

  function parseNumericValue(raw) {
    if (typeof raw === "number") {
      if (!Number.isFinite(raw)) return { ok: false, error: "Number is not finite (NaN or Infinity)." };
      return { ok: true, value: raw };
    }
    if (raw === null || raw === undefined) {
      return { ok: false, error: "Empty value; expected a numeric value (e.g. 1250 or -42.50)." };
    }
    const text = String(raw).trim();
    if (text === "") {
      return { ok: false, error: "Empty value; expected a numeric value (e.g. 1250 or -42.50)." };
    }
    let normalized = text;
    if (GROUPED_NUM_RE.test(text)) {
      normalized = text.replace(/,/g, "");
    } else if (!PLAIN_NUM_RE.test(text)) {
      return { ok: false, error: `"${text}" is not a valid number. Enter digits with an optional sign or decimal point (e.g. 1250.50).` };
    }
    const n = Number(normalized);
    if (!Number.isFinite(n)) {
      return { ok: false, error: `"${text}" is out of numeric range.` };
    }
    return { ok: true, value: n };
  }

  function parseStringValue(raw) {
    if (raw === null || raw === undefined) return { ok: true, value: "" };
    if (Runtime.isDate(raw)) return { ok: true, value: Runtime.formatDateCell(raw) };
    if (raw instanceof Date) {
      const dt = Runtime.DateTime.fromJSDate(raw, { zone: "utc" });
      return { ok: true, value: dt.isValid ? Runtime.formatDateCell(dt) : String(raw) };
    }
    return { ok: true, value: String(raw) };
  }

  function parseDateValue(raw) {
    if (Runtime.isDate(raw)) {
      if (!raw.isValid) return { ok: false, error: "Invalid date value." };
      return { ok: true, value: raw.toUTC() };
    }
    if (raw instanceof Date) {
      if (Number.isNaN(raw.getTime())) return { ok: false, error: "Invalid date value." };
      const dt = Runtime.DateTime.fromJSDate(raw, { zone: "utc" });
      if (!dt.isValid) return { ok: false, error: "Invalid date value." };
      return { ok: true, value: dt };
    }
    if (raw === null || raw === undefined) {
      return { ok: false, error: "Empty value; expected a date (e.g. 2026-12-02 or 02/12/2026)." };
    }
    if (typeof raw === "number") {
      return { ok: false, error: `Numeric cell ${raw} is not formatted as a date. Format the cell as a date or provide a date string (e.g. 2026-12-02).` };
    }
    const text = String(raw).trim();
    if (!text) {
      return { ok: false, error: "Empty value; expected a date (e.g. 2026-12-02 or 02/12/2026)." };
    }
    try {
      const dt = Runtime.ENV.from(text);
      return { ok: true, value: dt };
    } catch {
      return { ok: false, error: `"${text}" is not a recognized date. Use YYYY-MM-DD (e.g. 2026-12-02), DD/MM/YYYY, or "2 Dec 2026".` };
    }
  }

  function parseTypedValue(raw, colType) {
    if (colType === "numeric") return parseNumericValue(raw);
    if (colType === "date") return parseDateValue(raw);
    if (colType === "string") return parseStringValue(raw);
    return { ok: false, error: `Unknown column type "${colType}".` };
  }

  function validateInputSample(raw, colType) {
    const text = String(raw ?? "");
    if (colType === "string") {
      return { ok: true, empty: text === "", value: text, error: "" };
    }
    if (text.trim() === "") {
      return { ok: true, empty: true, value: null, error: "" };
    }
    const parsed = parseTypedValue(text, colType);
    if (!parsed.ok) return { ok: false, empty: false, error: parsed.error };
    return { ok: true, empty: false, value: parsed.value, error: "" };
  }

  // ------------------------------------------------ expression evaluation

  const ENV_NAMES = Object.keys(Runtime.ENV);
  const ENV_VALUES = ENV_NAMES.map((k) => Runtime.ENV[k]);
  const compiledCache = new Map();

  function compileJsExpression(jsCode) {
    const source = String(jsCode || "").trim();
    if (!source) throw new Error("Expression is empty.");
    if (compiledCache.has(source)) return compiledCache.get(source);
    let fn;
    try {
      fn = new Function("__get", "__eq", "__cmp", ...ENV_NAMES, `"use strict"; return (${source});`);
    } catch (error) {
      throw new Error(`Invalid formula: ${error.message}`);
    }
    if (compiledCache.size > 400) compiledCache.clear();
    compiledCache.set(source, fn);
    return fn;
  }

  function evaluateExpression(jsCode, rowByColName) {
    const fn = compileJsExpression(jsCode);
    const getter = (name) => {
      if (!Object.prototype.hasOwnProperty.call(rowByColName, name)) {
        throw new Error(`Input column "${name}" is not defined.`);
      }
      const val = rowByColName[name];
      if (val === undefined || val === null) {
        throw new Error(`Input column "${name}" has no value.`);
      }
      return val;
    };
    return fn(getter, Runtime.eq, Runtime.cmp, ...ENV_VALUES);
  }

  function checkOutputType(value, expectedType) {
    if (expectedType === "numeric") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return { ok: false, error: `Expected a numeric result, but formula produced ${Runtime.valueTypeName(value)} (${Runtime.formatDisplay(value)}).` };
      }
      return { ok: true, value };
    }
    if (expectedType === "string") {
      if (typeof value !== "string") {
        return { ok: false, error: `Expected a string result, but formula produced ${Runtime.valueTypeName(value)} (${Runtime.formatDisplay(value)}). Use TEXT(...) to convert.` };
      }
      return { ok: true, value };
    }
    if (expectedType === "date") {
      if (!Runtime.isDate(value) || !value.isValid) {
        return { ok: false, error: `Expected a date result, but formula produced ${Runtime.valueTypeName(value)} (${Runtime.formatDisplay(value)}).` };
      }
      return { ok: true, value: value.toUTC() };
    }
    return { ok: false, error: `Unknown output column type "${expectedType}".` };
  }

  // ------------------------------------------------ sample evaluation

  function evaluateInputColumnSample(col) {
    if (col.sampleExpr && col.sampleExpr.js) {
      try {
        const val = evaluateExpression(col.sampleExpr.js, {});
        const checked = checkOutputType(val, col.type);
        if (!checked.ok) return { ok: false, error: checked.error };
        return { ok: true, value: checked.value, formatted: Runtime.formatDisplay(checked.value) };
      } catch (error) {
        return { ok: false, error: String(error.message || error) };
      }
    }
    if (col.type === "string") {
      const val = String(col.sample ?? "");
      return { ok: true, value: val, formatted: val };
    }
    const text = String(col.sample ?? "").trim();
    if (!text) return { ok: false, empty: true, error: `No sample value for "${col.name || "(unnamed)"}"` };
    const parsed = parseTypedValue(text, col.type);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, value: parsed.value, formatted: Runtime.formatDisplay(parsed.value) };
  }

  function evaluateTemplateSamples(template) {
    const sampleEnv = {};
    const inputSampleStatus = new Map();
    for (const col of template.input.columns) {
      const res = evaluateInputColumnSample(col);
      inputSampleStatus.set(col.id, res);
      if (col.name && col.name.trim() && res.ok) {
        sampleEnv[col.name.trim()] = res.value;
      }
    }

    const colNameById = new Map(
      template.input.columns
        .filter((c) => c.name && c.name.trim())
        .map((c) => [c.id, c.name.trim()])
    );

    const outputResults = new Map();
    for (const outCol of template.output.columns) {
      const expr = outCol.expression;
      if (!expr || !expr.js) {
        outputResults.set(outCol.id, { ok: false, empty: true, text: "", error: "" });
        continue;
      }
      // Check if blockly state references deleted columns or missing slots
      if (expr.blockly && Codegen) {
        const { exprBlock, looseCount } = Codegen.extractRootExpr(expr.blockly);
        if (looseCount > 0) {
          outputResults.set(outCol.id, { ok: false, error: "Formula has detached blocks." });
          continue;
        }
        if (exprBlock) {
          const compiled = Codegen.compileBlockState(exprBlock, colNameById);
          if (compiled.missingColumns.length) {
            outputResults.set(outCol.id, { ok: false, error: `Missing input column: ${compiled.missingColumns.join(", ")}` });
            continue;
          }
          if (compiled.missingSlots > 0) {
            outputResults.set(outCol.id, { ok: false, error: `Formula has ${compiled.missingSlots} empty slot(s).` });
            continue;
          }
        }
      }
      try {
        const value = evaluateExpression(expr.js, sampleEnv);
        const checked = checkOutputType(value, outCol.type);
        if (!checked.ok) {
          outputResults.set(outCol.id, { ok: false, error: checked.error });
        } else {
          outputResults.set(outCol.id, { ok: true, value: checked.value, text: Runtime.formatDisplay(checked.value), error: "" });
        }
      } catch (error) {
        outputResults.set(outCol.id, { ok: false, error: String(error.message || error) });
      }
    }

    return { sampleEnv, inputSampleStatus, outputResults };
  }

  // ------------------------------------------------ template normalization

  function createEmptyTemplate(name = "") {
    return {
      schemaVersion: 1,
      name,
      input: {
        ignoreTopRows: 0,
        ignoreBottomRows: 0,
        hasHeaderRow: true,
        matchByName: false,
        columns: [
          { id: "in_1", name: "Column 1", type: "string", sample: "", sampleExpr: null },
        ],
      },
      output: {
        generateHeaderRow: true,
        columns: [
          { id: "out_1", name: "Output 1", type: "string", expression: null },
        ],
      },
    };
  }

  function validateTemplateStructure(raw) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "Template file must contain a JSON object." };
    if (!raw.input || typeof raw.input !== "object" || !Array.isArray(raw.input.columns)) {
      return { ok: false, error: 'Template JSON is missing "input.columns".' };
    }
    if (!raw.output || typeof raw.output !== "object" || !Array.isArray(raw.output.columns)) {
      return { ok: false, error: 'Template JSON is missing "output.columns".' };
    }
    const name = typeof raw.name === "string" ? raw.name : "";
    const ignoreTopRows = Number.isInteger(raw.input.ignoreTopRows) && raw.input.ignoreTopRows >= 0 ? raw.input.ignoreTopRows : 0;
    const ignoreBottomRows = Number.isInteger(raw.input.ignoreBottomRows) && raw.input.ignoreBottomRows >= 0 ? raw.input.ignoreBottomRows : 0;
    const hasHeaderRow = Boolean(raw.input.hasHeaderRow);
    const matchByName = hasHeaderRow && Boolean(raw.input.matchByName);

    const inputColumns = [];
    for (let i = 0; i < raw.input.columns.length; i += 1) {
      const c = raw.input.columns[i];
      if (!c || typeof c !== "object") return { ok: false, error: `Input column #${i + 1} is invalid.` };
      const type = VALID_TYPES.has(c.type) ? c.type : null;
      if (!type) return { ok: false, error: `Input column #${i + 1} has unsupported type "${c.type}".` };
      inputColumns.push({
        id: typeof c.id === "string" && c.id ? c.id : `in_${i + 1}`,
        name: typeof c.name === "string" ? c.name : "",
        type,
        sample: typeof c.sample === "string" ? c.sample : (c.sample == null ? "" : String(c.sample)),
        sampleExpr: c.sampleExpr && typeof c.sampleExpr === "object" && typeof c.sampleExpr.js === "string"
          ? {
            js: c.sampleExpr.js,
            display: typeof c.sampleExpr.display === "string" ? c.sampleExpr.display : "",
            blockly: c.sampleExpr.blockly || null,
          }
          : null,
      });
    }

    const outputColumns = [];
    for (let i = 0; i < raw.output.columns.length; i += 1) {
      const c = raw.output.columns[i];
      if (!c || typeof c !== "object") return { ok: false, error: `Output column #${i + 1} is invalid.` };
      const type = VALID_TYPES.has(c.type) ? c.type : null;
      if (!type) return { ok: false, error: `Output column #${i + 1} has unsupported type "${c.type}".` };
      const expr = c.expression && typeof c.expression === "object" && typeof c.expression.js === "string"
        ? {
          js: c.expression.js,
          display: typeof c.expression.display === "string" ? c.expression.display : "",
          blockly: c.expression.blockly || null,
        }
        : null;
      outputColumns.push({
        id: typeof c.id === "string" && c.id ? c.id : `out_${i + 1}`,
        name: typeof c.name === "string" ? c.name : "",
        type,
        expression: expr,
      });
    }

    return {
      ok: true,
      template: {
        schemaVersion: 1,
        name,
        input: { ignoreTopRows, ignoreBottomRows, hasHeaderRow, matchByName, columns: inputColumns },
        output: { generateHeaderRow: Boolean(raw.output.generateHeaderRow), columns: outputColumns },
      },
    };
  }

  function validateTemplateReadyForExecution(template) {
    const errors = [];
    if (!template || !template.input || !template.output) {
      return { ok: false, errors: ["No template is loaded."] };
    }
    if (!template.input.columns.length) {
      errors.push("Template must define at least one input column.");
    }
    if (!template.output.columns.length) {
      errors.push("Template must define at least one output column.");
    }

    const inNames = new Set();
    template.input.columns.forEach((col, i) => {
      const n = (col.name || "").trim();
      if (!n) errors.push(`Input column #${i + 1} is missing a name.`);
      else if (inNames.has(n)) errors.push(`Duplicate input column name "${n}".`);
      else inNames.add(n);
    });

    const outNames = new Set();
    template.output.columns.forEach((col, i) => {
      const n = (col.name || "").trim();
      if (!n) errors.push(`Output column #${i + 1} is missing a name.`);
      else if (outNames.has(n)) errors.push(`Duplicate output column name "${n}".`);
      else outNames.add(n);
      if (!col.expression || !col.expression.js) {
        errors.push(`Output column "${n || `#${i + 1}`}" has no formula defined.`);
      }
    });

    return { ok: errors.length === 0, errors };
  }

  function syncTemplateColumnRenames(template) {
    if (!Codegen) return template;
    const colNameById = new Map(
      template.input.columns
        .filter((c) => c.name && c.name.trim())
        .map((c) => [c.id, c.name.trim()])
    );
    for (const outCol of template.output.columns) {
      if (!outCol.expression || !outCol.expression.blockly) continue;
      const synced = Codegen.syncColumnNamesInState(outCol.expression.blockly, colNameById);
      const { exprBlock } = Codegen.extractRootExpr(synced);
      const compiled = Codegen.compileBlockState(exprBlock, colNameById);
      outCol.expression = {
        js: compiled.empty ? "" : compiled.js,
        display: compiled.empty ? "" : compiled.display,
        blockly: synced,
      };
    }
    return template;
  }

  // ------------------------------------------------ spreadsheet reading

  function isBlankRow(row) {
    if (!Array.isArray(row) || row.length === 0) return true;
    return row.every((cell) => cell === null || cell === undefined || cell === "");
  }

  function readSpreadsheetBuffer(XLSX, arrayBuffer, filename = "") {
    let workbook;
    try {
      workbook = XLSX.read(arrayBuffer, {
        type: "array",
        cellDates: true,
        UTC: true,
        raw: true,
      });
    } catch (error) {
      return {
        ok: false,
        errors: [`Could not read spreadsheet${filename ? ` "${filename}"` : ""}: ${error.message || error}`],
      };
    }

    if (!workbook || !Array.isArray(workbook.SheetNames) || workbook.SheetNames.length === 0) {
      return {
        ok: false,
        errors: [`Spreadsheet${filename ? ` "${filename}"` : ""} contains no worksheets.`],
      };
    }

    if (workbook.SheetNames.length > 1) {
      return {
        ok: false,
        errors: [
          `Multi-sheet workbooks are not supported. Found ${workbook.SheetNames.length} sheets (${workbook.SheetNames.join(", ")}). Provide a workbook with a single sheet.`,
        ],
      };
    }

    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet["!ref"]) {
      return {
        ok: false,
        errors: [`Worksheet "${sheetName}" is empty.`],
      };
    }

    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const colCount = range.e.c - range.s.c + 1;
    const rawRows = [];
    for (let r = range.s.r; r <= range.e.r; r += 1) {
      const row = [];
      for (let c = range.s.c; c <= range.e.c; c += 1) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr];
        if (!cell) {
          row.push(null);
        } else if (cell.t === "e") {
          row.push({ __cellError: cell.w || String(cell.v || "#ERROR") });
        } else if (cell.t === "d") {
          row.push(cell.v instanceof Date ? cell.v : cell.w);
        } else {
          row.push(cell.v);
        }
      }
      rawRows.push({ rowNumber: r + 1, cells: row });
    }

    // Drop trailing completely empty rows that Excel/CSV parsers sometimes add
    // at EOF when a file ends with a trailing newline or formatted empty cells.
    while (rawRows.length > 0 && isBlankRow(rawRows[rawRows.length - 1].cells)) {
      rawRows.pop();
    }

    if (rawRows.length === 0) {
      return {
        ok: false,
        errors: [`Worksheet "${sheetName}" contains no data rows.`],
      };
    }

    return {
      ok: true,
      sheetName,
      colOffset: range.s.c,
      colCount,
      rows: rawRows,
    };
  }

  // ------------------------------------------------ mapping execution

  function executeMapping(template, sheetData) {
    const ready = validateTemplateReadyForExecution(template);
    if (!ready.ok) {
      return { ok: false, errors: ready.errors };
    }

    const { ignoreTopRows, ignoreBottomRows, hasHeaderRow, matchByName, columns: inputCols } = template.input;
    const outputCols = template.output.columns;
    const allRows = sheetData.rows;
    const totalRows = allRows.length;
    const colOffset = sheetData.colOffset || 0;

    if (ignoreTopRows + ignoreBottomRows >= totalRows) {
      return {
        ok: false,
        errors: [
          `Spreadsheet has ${totalRows} row(s), which is not enough after ignoring ${ignoreTopRows} top row(s) and ${ignoreBottomRows} bottom row(s).`,
        ],
      };
    }

    const activeRows = allRows.slice(ignoreTopRows, totalRows - ignoreBottomRows);
    let headerRow = null;
    let dataRows = activeRows;

    if (hasHeaderRow) {
      if (activeRows.length === 0) {
        return { ok: false, errors: ["No header row remains after ignoring top/bottom rows."] };
      }
      headerRow = activeRows[0];
      dataRows = activeRows.slice(1);
    }

    // Build mapping from each spec input column -> spreadsheet column index
    const colBinding = []; // { specCol, sheetColIndex, excelCol }
    const structuralErrors = [];

    if (hasHeaderRow && matchByName) {
      const headerMap = new Map();
      const duplicateHeaders = new Set();
      headerRow.cells.forEach((cellVal, idx) => {
        const text = cellVal == null ? "" : String(cellVal).trim();
        if (!text) return;
        if (headerMap.has(text)) {
          duplicateHeaders.add(text);
        } else {
          headerMap.set(text, idx);
        }
      });

      const availableHeaders = headerRow.cells
        .map((v, idx) => `${excelColumnLetter(colOffset + idx)}="${v == null ? "" : String(v).trim()}"`)
        .join(", ");

      for (const specCol of inputCols) {
        const targetName = specCol.name.trim();
        if (duplicateHeaders.has(targetName)) {
          structuralErrors.push(
            `Row ${headerRow.rowNumber}: Duplicate header column "${targetName}" found in spreadsheet. Header names matched by the template must be unique.`
          );
          continue;
        }
        if (!headerMap.has(targetName)) {
          structuralErrors.push(
            `Row ${headerRow.rowNumber}: Required input column "${targetName}" was not found in the header row. Available headers: ${availableHeaders || "(none)"}.`
          );
          continue;
        }
        const idx = headerMap.get(targetName);
        colBinding.push({
          specCol,
          sheetColIndex: idx,
          excelCol: excelColumnLetter(colOffset + idx),
        });
      }
    } else {
      // Positional mode: column count must match exactly.
      const checkRow = headerRow || dataRows[0];
      const expectedCount = inputCols.length;
      const sheetColCount = sheetData.colCount;
      if (sheetColCount !== expectedCount) {
        structuralErrors.push(
          `Row ${checkRow ? checkRow.rowNumber : ignoreTopRows + 1}: Column count mismatch — template expects ${expectedCount} column(s), but spreadsheet has ${sheetColCount} column(s).`
        );
      } else {
        for (let i = 0; i < inputCols.length; i += 1) {
          colBinding.push({
            specCol: inputCols[i],
            sheetColIndex: i,
            excelCol: excelColumnLetter(colOffset + i),
          });
        }
      }
    }

    if (structuralErrors.length > 0) {
      return { ok: false, errors: structuralErrors };
    }

    // Pre-compile all output expressions
    const compiledOutputs = [];
    for (const outCol of outputCols) {
      try {
        compiledOutputs.push({
          col: outCol,
          fn: compileJsExpression(outCol.expression.js),
        });
      } catch (error) {
        return {
          ok: false,
          errors: [`Output column "${outCol.name}": ${error.message}`],
        };
      }
    }

    const rowErrors = [];
    const outputRows = [];
    const formattedOutputRows = [];

    for (let rIdx = 0; rIdx < dataRows.length; rIdx += 1) {
      const entry = dataRows[rIdx];
      const rowNum = entry.rowNumber;

      // In positional mode, also verify that this row does not have extra populated columns
      if (!(hasHeaderRow && matchByName) && entry.cells.length !== inputCols.length) {
        rowErrors.push(
          `Row ${rowNum}: Expected ${inputCols.length} column(s), found ${entry.cells.length}.`
        );
        continue;
      }

      const envRow = {};
      let rowHadInputError = false;

      for (const binding of colBinding) {
        const rawCell = entry.cells[binding.sheetColIndex];
        const colLabel = `Row ${rowNum}, Column ${binding.excelCol} ("${binding.specCol.name.trim()}")`;
        if (rawCell && typeof rawCell === "object" && rawCell.__cellError) {
          rowErrors.push(`${colLabel}: Spreadsheet contains a formula error (${rawCell.__cellError}).`);
          rowHadInputError = true;
          continue;
        }
        const parsed = parseTypedValue(rawCell, binding.specCol.type);
        if (!parsed.ok) {
          rowErrors.push(`${colLabel}: ${parsed.error}`);
          rowHadInputError = true;
        } else {
          envRow[binding.specCol.name.trim()] = parsed.value;
        }
      }

      if (rowHadInputError) continue;

      const outRowValues = [];
      const outRowFormatted = [];
      let rowHadOutputError = false;

      for (let oIdx = 0; oIdx < compiledOutputs.length; oIdx += 1) {
        const { col: outCol } = compiledOutputs[oIdx];
        const outColLetter = excelColumnLetter(oIdx);
        try {
          const val = evaluateExpression(outCol.expression.js, envRow);
          const checked = checkOutputType(val, outCol.type);
          if (!checked.ok) {
            rowErrors.push(
              `Row ${rowNum}, Output Column ${outColLetter} ("${outCol.name.trim()}"): ${checked.error}`
            );
            rowHadOutputError = true;
          } else {
            outRowValues.push(checked.value);
            outRowFormatted.push(Runtime.formatDisplay(checked.value));
          }
        } catch (error) {
          rowErrors.push(
            `Row ${rowNum}, Output Column ${outColLetter} ("${outCol.name.trim()}"): ${error.message || error}`
          );
          rowHadOutputError = true;
        }
      }

      if (!rowHadOutputError) {
        outputRows.push(outRowValues);
        formattedOutputRows.push(outRowFormatted);
      }
    }

    if (rowErrors.length > 0) {
      return { ok: false, errors: rowErrors };
    }

    const outputHeaders = template.output.generateHeaderRow
      ? outputCols.map((c) => c.name.trim())
      : null;

    return {
      ok: true,
      headers: outputHeaders,
      columnSpecs: outputCols.map((c) => ({ name: c.name.trim(), type: c.type })),
      rows: outputRows,
      formattedRows: formattedOutputRows,
      rowCount: outputRows.length,
      ignoredTopCount: ignoreTopRows,
      ignoredBottomCount: ignoreBottomRows,
      headerRowNumber: headerRow ? headerRow.rowNumber : null,
    };
  }

  // ------------------------------------------------ spreadsheet export

  function escapeDelimitedCell(text, delimiter) {
    const str = String(text ?? "");
    const mustQuote = str.includes(delimiter) || str.includes('"') || str.includes("\n") || str.includes("\r");
    if (!mustQuote) return str;
    return `"${str.replace(/"/g, '""')}"`;
  }

  function buildDelimitedText(result, delimiter) {
    const lines = [];
    if (result.headers) {
      lines.push(result.headers.map((h) => escapeDelimitedCell(h, delimiter)).join(delimiter));
    }
    for (const row of result.formattedRows) {
      lines.push(row.map((cell) => escapeDelimitedCell(cell, delimiter)).join(delimiter));
    }
    return lines.join("\r\n") + (lines.length ? "\r\n" : "");
  }

  function exportMappedData(XLSX, result, formatId = "csv") {
    const fmt = SUPPORTED_EXPORT_FORMATS.find((f) => f.id === formatId) || SUPPORTED_EXPORT_FORMATS[0];

    if (fmt.id === "csv") {
      return {
        format: fmt,
        data: buildDelimitedText(result, ","),
        isBinary: false,
      };
    }
    if (fmt.id === "tsv") {
      return {
        format: fmt,
        data: buildDelimitedText(result, "\t"),
        isBinary: false,
      };
    }

    const aoa = [];
    if (result.headers) aoa.push([...result.headers]);
    for (const row of result.rows) {
      aoa.push(row.map((val) => {
        if (Runtime.isDate(val)) {
          return new Date(val.toMillis());
        }
        return val;
      }));
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa, { UTC: true });

    // Format date cells cleanly in spreadsheet exports
    const startRow = result.headers ? 1 : 0;
    for (let r = 0; r < result.rows.length; r += 1) {
      for (let c = 0; c < result.rows[r].length; c += 1) {
        const val = result.rows[r][c];
        if (Runtime.isDate(val)) {
          const addr = XLSX.utils.encode_cell({ r: r + startRow, c });
          const cell = ws[addr];
          if (cell) {
            const u = val.toUTC();
            cell.z = (u.hour === 0 && u.minute === 0 && u.second === 0)
              ? "yyyy-mm-dd"
              : "yyyy-mm-dd hh:mm:ss";
          }
        }
      }
    }

    XLSX.utils.book_append_sheet(wb, ws, "Mapped");
    const out = XLSX.write(wb, { type: "array", bookType: fmt.bookType, UTC: true });
    return {
      format: fmt,
      data: out,
      isBinary: true,
    };
  }

  function formatCellForPreview(val) {
    if (val === null || val === undefined) return "";
    if (typeof val === "object" && val.__cellError) return val.__cellError;
    if (val instanceof Date) {
      const dt = Runtime.DateTime.fromJSDate(val, { zone: "utc" });
      return dt.isValid ? Runtime.formatDateCell(dt) : String(val);
    }
    if (Runtime.isDate(val)) return Runtime.formatDateCell(val);
    return String(val);
  }

  return {
    SUPPORTED_EXPORT_FORMATS,
    excelColumnLetter,
    sanitizeFilenameBase,
    validateTemplateName,
    validateNonNegativeInt,
    validateColumnName,
    validateOutputFilename,
    validateInputSample,
    parseTypedValue,
    compileJsExpression,
    evaluateExpression,
    checkOutputType,
    evaluateInputColumnSample,
    evaluateTemplateSamples,
    createEmptyTemplate,
    validateTemplateStructure,
    validateTemplateReadyForExecution,
    syncTemplateColumnRenames,
    readSpreadsheetBuffer,
    executeMapping,
    exportMappedData,
    formatCellForPreview,
  };
})();

if (typeof module !== "undefined") module.exports = DataMapperEngine;
