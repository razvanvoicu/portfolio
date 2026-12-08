"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const XLSX = require("../../sites/datamapper/static/vendor/xlsx.full.min.js");
const Runtime = require("../../sites/datamapper/static/runtime.js");
const Codegen = require("../../sites/datamapper/static/formula-codegen.js");
const Engine = require("../../sites/datamapper/static/mapper.js");

function makeWorkspace(exprBlock) {
  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "f_root",
          x: 0,
          y: 0,
          inputs: exprBlock ? { EXPR: { block: exprBlock } } : {},
        },
      ],
    },
  };
}

function makeWorkbookBuffer(sheets, bookType = "xlsx") {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(aoa, { UTC: true });
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: "array", bookType, UTC: true });
}

test("codegen supports arbitrary column names and produces sanitized Excel-like display", () => {
  const colMap = new Map([
    ["in_1", "Gross Pay ($)"],
    ["in_2", "1st Bonus"],
    ["in_3", "Employee Name"],
    ["in_4", "class"],
  ]);

  // IF([Gross Pay ($)] > 1000, [Gross Pay ($)] + [1st Bonus], [Gross Pay ($)] * 0.9)
  const block = {
    type: "f_if",
    inputs: {
      C: {
        block: {
          type: "f_gt",
          inputs: {
            A: { block: { type: "f_var", data: "in_1", fields: { NAME: "Gross Pay ($)" } } },
            B: { block: { type: "f_num", fields: { NUM: 1000 } } },
          },
        },
      },
      T: {
        block: {
          type: "f_add",
          inputs: {
            A: { block: { type: "f_var", data: "in_1", fields: { NAME: "Gross Pay ($)" } } },
            B: { block: { type: "f_var", data: "in_2", fields: { NAME: "1st Bonus" } } },
          },
        },
      },
      F: {
        block: {
          type: "f_mul",
          inputs: {
            A: { block: { type: "f_var", data: "in_1", fields: { NAME: "Gross Pay ($)" } } },
            B: { block: { type: "f_num", fields: { NUM: 0.9 } } },
          },
        },
      },
    },
  };

  const compiled = Codegen.compileBlockState(block, colMap);
  assert.equal(compiled.missingSlots, 0);
  assert.deepEqual(compiled.missingColumns, []);
  assert.equal(
    compiled.display,
    "IF([Gross Pay ($)] > 1000, [Gross Pay ($)] + [1st Bonus], [Gross Pay ($)] * 0.9)"
  );
  // Display must not leak JS tokens
  assert.doesNotMatch(compiled.display, /__get|__cmp|__eq|===|!==|\?|&&|\|\||\*\*/);

  // Evaluates accurately with arbitrary column names
  const resultHigh = Engine.evaluateExpression(compiled.js, { "Gross Pay ($)": 1500, "1st Bonus": 250 });
  assert.equal(resultHigh, 1750);
  const resultLow = Engine.evaluateExpression(compiled.js, { "Gross Pay ($)": 800, "1st Bonus": 250 });
  assert.equal(resultLow, 720);

  // Calendar date block compiles to dateOf() and Excel DATE()
  const dateBlock = { type: "f_date", fields: { DATE: "2026-12-02" } };
  const dateCompiled = Codegen.compileBlockState(dateBlock, colMap);
  assert.equal(dateCompiled.js, "dateOf(2026, 12, 2)");
  assert.equal(dateCompiled.display, "DATE(2026, 12, 2)");
  const dt = Engine.evaluateExpression(dateCompiled.js, {});
  assert.equal(Runtime.formatDateCell(dt), "2026-12-02");
});

test("renaming an input column syncs output blockly state, JS, and Excel display", () => {
  const exprBlock = {
    type: "f_str_upper",
    inputs: {
      S: {
        block: {
          type: "f_str_trim",
          inputs: {
            S: { block: { type: "f_var", data: "in_1", fields: { NAME: "Old Name" } } },
          },
        },
      },
    },
  };
  const tmpl = {
    schemaVersion: 1,
    name: "Payroll",
    input: {
      ignoreTopRows: 0,
      ignoreBottomRows: 0,
      hasHeaderRow: true,
      matchByName: true,
      columns: [{ id: "in_1", name: "Full Legal Name", type: "string", sample: "  alice tan  ", sampleExpr: null }],
    },
    output: {
      generateHeaderRow: true,
      columns: [
        {
          id: "out_1",
          name: "BENEFICIARY",
          type: "string",
          expression: { js: "", display: "", blockly: makeWorkspace(exprBlock) },
        },
      ],
    },
  };

  Engine.syncTemplateColumnRenames(tmpl);
  assert.equal(tmpl.output.columns[0].expression.display, "UPPER(TRIM([Full Legal Name]))");
  assert.equal(tmpl.output.columns[0].expression.js, 'toUpper(trim(__get("Full Legal Name")))');

  const sampleEval = Engine.evaluateTemplateSamples(tmpl);
  const outRes = sampleEval.outputResults.get("out_1");
  assert.equal(outRes.ok, true);
  assert.equal(outRes.text, "ALICE TAN");
});

test("strict inline validators catch invalid inputs and allow empty values", () => {
  assert.equal(Engine.validateTemplateName("").ok, true);
  assert.equal(Engine.validateTemplateName("payroll-2026").ok, true);
  assert.equal(Engine.validateTemplateName("bad/name").ok, false);
  assert.equal(Engine.validateTemplateName("   ").ok, false);

  assert.equal(Engine.validateNonNegativeInt("").value, 0);
  assert.equal(Engine.validateNonNegativeInt("3").value, 3);
  assert.equal(Engine.validateNonNegativeInt("-1").ok, false);
  assert.equal(Engine.validateNonNegativeInt("2.5").ok, false);

  assert.equal(Engine.validateColumnName("Amount", ["Amount", "Date"], 1, "input").ok, false);
  assert.equal(Engine.validateColumnName("Amount", ["Amount", "Date"], 0, "input").ok, true);

  assert.equal(Engine.validateInputSample("1,250.50", "numeric").value, 1250.5);
  assert.equal(Engine.validateInputSample("abc", "numeric").ok, false);
  assert.equal(Engine.validateInputSample("unquoted text", "string").value, "unquoted text");
  assert.equal(Engine.validateInputSample("2026-12-02", "date").ok, true);
  assert.equal(Engine.validateInputSample("not-a-date", "date").ok, false);
});

test("multi-sheet workbooks are rejected with sheet names", () => {
  const buf = makeWorkbookBuffer({
    Summary: [["A"], [1]],
    Details: [["A"], [2]],
  });
  const res = Engine.readSpreadsheetBuffer(XLSX, buf, "multi.xlsx");
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /Multi-sheet workbooks are not supported/);
  assert.match(res.errors[0], /Summary, Details/);
});

test("header-name matching ignores column order and extra columns, and preserves UTC dates", () => {
  const buf = makeWorkbookBuffer({
    Sheet1: [
      ["Payroll Report — Ignored Top Row", "", "", ""],
      ["Department", "Pay Date", "Employee Name", "Gross Pay ($)"],
      ["Engineering", new Date(Date.UTC(2026, 11, 2)), "  Alice Tan ", 4500.5],
      ["Finance", new Date(Date.UTC(2026, 11, 15)), "Bob Lim", 3200],
      ["Total Footer Row — Ignored Bottom Row", "", "", 7700.5],
    ],
  });

  const sheetData = Engine.readSpreadsheetBuffer(XLSX, buf, "payroll.xlsx");
  assert.equal(sheetData.ok, true);

  const tmpl = {
    schemaVersion: 1,
    name: "Payroll STP",
    input: {
      ignoreTopRows: 1,
      ignoreBottomRows: 1,
      hasHeaderRow: true,
      matchByName: true,
      columns: [
        // Deliberately reversed order & omits "Department"
        { id: "in_1", name: "Employee Name", type: "string", sample: "Alice", sampleExpr: null },
        { id: "in_2", name: "Gross Pay ($)", type: "numeric", sample: "1000", sampleExpr: null },
        { id: "in_3", name: "Pay Date", type: "date", sample: "2026-12-02", sampleExpr: null },
      ],
    },
    output: {
      generateHeaderRow: true,
      columns: [
        {
          id: "out_1",
          name: "BENEFICIARY",
          type: "string",
          expression: { js: 'toUpper(trim(__get("Employee Name")))', display: "UPPER(TRIM([Employee Name]))", blockly: null },
        },
        {
          id: "out_2",
          name: "NET_AMOUNT",
          type: "numeric",
          expression: { js: 'round(__get("Gross Pay ($)") * 80) / 100', display: "ROUND([Gross Pay ($)] * 80) / 100", blockly: null },
        },
        {
          id: "out_3",
          name: "VALUE_DATE",
          type: "date",
          expression: { js: 'dateAdd(__get("Pay Date"), days(2))', display: "DATEADD([Pay Date], DAYS(2))", blockly: null },
        },
        {
          id: "out_4",
          name: "FORMATTED_DATE",
          type: "string",
          expression: { js: 'formatDate(__get("Pay Date"), "dd/MM/yyyy")', display: 'FORMATDATE([Pay Date], "dd/MM/yyyy")', blockly: null },
        },
      ],
    },
  };

  const mapped = Engine.executeMapping(tmpl, sheetData);
  assert.equal(mapped.ok, true);
  assert.deepEqual(mapped.headers, ["BENEFICIARY", "NET_AMOUNT", "VALUE_DATE", "FORMATTED_DATE"]);
  assert.equal(mapped.rowCount, 2);
  assert.deepEqual(mapped.formattedRows[0], ["ALICE TAN", "3600.4", "2026-12-04", "02/12/2026"]);
  assert.deepEqual(mapped.formattedRows[1], ["BOB LIM", "2560", "2026-12-17", "15/12/2026"]);

  // Export CSV
  const csv = Engine.exportMappedData(XLSX, mapped, "csv");
  assert.equal(csv.isBinary, false);
  assert.match(csv.data, /^BENEFICIARY,NET_AMOUNT,VALUE_DATE,FORMATTED_DATE\r\nALICE TAN,3600\.4,2026-12-04,02\/12\/2026\r\n/);

  // Export XLSX and verify round-trip of native dates & numbers
  const xlsxOut = Engine.exportMappedData(XLSX, mapped, "xlsx");
  assert.equal(xlsxOut.isBinary, true);
  const reRead = Engine.readSpreadsheetBuffer(XLSX, xlsxOut.data, "out.xlsx");
  assert.equal(reRead.ok, true);
  assert.equal(reRead.rows.length, 3);
  assert.equal(reRead.rows[1].cells[0], "ALICE TAN");
  assert.equal(reRead.rows[1].cells[1], 3600.4);
  assert.equal(Engine.formatCellForPreview(reRead.rows[1].cells[2]), "2026-12-04");
});

test("positional mode rejects wrong column count and cell type errors report exact row & column", () => {
  const tmpl = {
    schemaVersion: 1,
    name: "Positional",
    input: {
      ignoreTopRows: 0,
      ignoreBottomRows: 0,
      hasHeaderRow: false,
      matchByName: false,
      columns: [
        { id: "in_1", name: "Account", type: "string", sample: "123", sampleExpr: null },
        { id: "in_2", name: "Amount", type: "numeric", sample: "100", sampleExpr: null },
      ],
    },
    output: {
      generateHeaderRow: false,
      columns: [
        {
          id: "out_1",
          name: "OutAmt",
          type: "numeric",
          expression: { js: '__get("Amount") * 2', display: "[Amount] * 2", blockly: null },
        },
      ],
    },
  };

  // Wrong column count (3 instead of 2)
  const wrongColsBuf = makeWorkbookBuffer({ S1: [["A1", 100, "extra"]] });
  const wrongColsSheet = Engine.readSpreadsheetBuffer(XLSX, wrongColsBuf, "badcols.xlsx");
  const wrongColsRes = Engine.executeMapping(tmpl, wrongColsSheet);
  assert.equal(wrongColsRes.ok, false);
  assert.match(wrongColsRes.errors[0], /Column count mismatch.*expects 2.*has 3/);

  // Invalid numeric value in row 2, column B
  const badCellBuf = makeWorkbookBuffer({
    S1: [
      ["ACC-001", 250],
      ["ACC-002", "not-a-number"],
    ],
  });
  const badCellSheet = Engine.readSpreadsheetBuffer(XLSX, badCellBuf, "badcell.xlsx");
  const badCellRes = Engine.executeMapping(tmpl, badCellSheet);
  assert.equal(badCellRes.ok, false);
  assert.match(badCellRes.errors[0], /Row 2, Column B \("Amount"\)/);
});

test("template structure validation round-trips saved .tmpl.json and rejects malformed input", () => {
  const empty = Engine.createEmptyTemplate("Demo");
  const roundTripped = Engine.validateTemplateStructure(JSON.parse(JSON.stringify(empty)));
  assert.equal(roundTripped.ok, true);
  assert.equal(roundTripped.template.name, "Demo");

  assert.equal(Engine.validateTemplateStructure(null).ok, false);
  assert.equal(Engine.validateTemplateStructure({ input: {} }).ok, false);
  assert.equal(
    Engine.validateTemplateStructure({
      input: { columns: [{ name: "X", type: "bogus" }] },
      output: { columns: [] },
    }).ok,
    false
  );
});
