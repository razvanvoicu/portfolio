"use strict";

// Blockly block definitions, calendar date-picker field, and palette layout
// for Data Mapper's Formula Editor popup (no Lambda/mu blocks).
const DataMapperBlocks = (() => {
  const {
    NUM, BOOL, STR, DATE, COLOR, SPECS, CONSTANTS,
  } = DataMapperCodegen;

  const ROUND_SHAPE = 2; // zelos SHAPES.ROUND
  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const DAY_HEADERS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function todayIso() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function isValidIsoDate(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || "").trim());
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  // Interactive dark-themed calendar widget rendered inside a container.
  // Reusable for both Blockly's DropDownDiv and Input Spec date popovers.
  function renderCalendarWidget(container, selectedIso, onSelect, onClose) {
    const initial = isValidIsoDate(selectedIso) ? selectedIso : todayIso();
    let [viewYear, viewMonth] = initial.split("-").map(Number); // month 1..12
    const today = todayIso();

    container.className = "dm-cal";

    function draw() {
      container.replaceChildren();

      const header = document.createElement("div");
      header.className = "dm-cal-header";

      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "dm-cal-nav";
      prevBtn.textContent = "‹";
      prevBtn.setAttribute("aria-label", "Previous month");
      prevBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        viewMonth -= 1;
        if (viewMonth < 1) { viewMonth = 12; viewYear -= 1; }
        draw();
      });

      const monthSelect = document.createElement("select");
      monthSelect.className = "dm-cal-select";
      monthSelect.setAttribute("aria-label", "Month");
      MONTH_NAMES.forEach((name, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx + 1);
        opt.textContent = name;
        if (idx + 1 === viewMonth) opt.selected = true;
        monthSelect.append(opt);
      });
      monthSelect.addEventListener("change", (e) => {
        e.stopPropagation();
        viewMonth = Number(monthSelect.value);
        draw();
      });

      const yearInput = document.createElement("input");
      yearInput.type = "number";
      yearInput.className = "dm-cal-year";
      yearInput.value = String(viewYear);
      yearInput.min = "1900";
      yearInput.max = "2999";
      yearInput.setAttribute("aria-label", "Year");
      yearInput.addEventListener("change", (e) => {
        e.stopPropagation();
        const nextY = Number(yearInput.value);
        if (Number.isInteger(nextY) && nextY >= 1900 && nextY <= 2999) {
          viewYear = nextY;
          draw();
        } else {
          yearInput.value = String(viewYear);
        }
      });

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "dm-cal-nav";
      nextBtn.textContent = "›";
      nextBtn.setAttribute("aria-label", "Next month");
      nextBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        viewMonth += 1;
        if (viewMonth > 12) { viewMonth = 1; viewYear += 1; }
        draw();
      });

      header.append(prevBtn, monthSelect, yearInput, nextBtn);

      const grid = document.createElement("div");
      grid.className = "dm-cal-grid";

      for (const dh of DAY_HEADERS) {
        const cell = document.createElement("div");
        cell.className = "dm-cal-dow";
        cell.textContent = dh;
        grid.append(cell);
      }

      const firstDow = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
      const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();

      for (let i = 0; i < firstDow; i += 1) {
        const spacer = document.createElement("div");
        spacer.className = "dm-cal-empty";
        grid.append(spacer);
      }

      for (let day = 1; day <= daysInMonth; day += 1) {
        const iso = `${viewYear}-${pad2(viewMonth)}-${pad2(day)}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dm-cal-day";
        if (iso === selectedIso) btn.classList.add("is-selected");
        if (iso === today) btn.classList.add("is-today");
        btn.textContent = String(day);
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          onSelect(iso);
        });
        grid.append(btn);
      }

      const footer = document.createElement("div");
      footer.className = "dm-cal-footer";

      const todayBtn = document.createElement("button");
      todayBtn.type = "button";
      todayBtn.className = "dm-cal-action";
      todayBtn.textContent = "Today";
      todayBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelect(today);
      });

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "dm-cal-action dm-cal-action-muted";
      closeBtn.textContent = "Close";
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (onClose) onClose();
      });

      footer.append(todayBtn, closeBtn);
      container.append(header, grid, footer);
    }

    draw();
  }

  class FieldDatePicker extends Blockly.Field {
    constructor(value = todayIso(), validator = undefined, config = undefined) {
      super(isValidIsoDate(value) ? value : todayIso(), validator, config);
      this.SERIALIZABLE = true;
      this.CURSOR = "pointer";
    }

    static fromJson(options) {
      const value = options && options.value ? options.value : todayIso();
      return new FieldDatePicker(value, undefined, options);
    }

    doClassValidation_(newValue) {
      if (typeof newValue !== "string") return null;
      const trimmed = newValue.trim();
      return isValidIsoDate(trimmed) ? trimmed : null;
    }

    getText_() {
      return String(this.getValue() || todayIso());
    }

    showEditor_() {
      Blockly.DropDownDiv.hideWithoutAnimation();
      const contentDiv = Blockly.DropDownDiv.getContentDiv();
      contentDiv.replaceChildren();
      const calWrap = document.createElement("div");
      renderCalendarWidget(
        calWrap,
        this.getValue(),
        (iso) => {
          this.setValue(iso);
          Blockly.DropDownDiv.hideIfOwner(this);
        },
        () => {
          Blockly.DropDownDiv.hideIfOwner(this);
        }
      );
      contentDiv.append(calWrap);
      Blockly.DropDownDiv.setColour("#141b27", "#3b4960");
      Blockly.DropDownDiv.showPositionedByField(this, () => {});
    }
  }

  let defined = false;

  function defineBlocks() {
    if (defined) return;
    defined = true;

    Blockly.fieldRegistry.register("field_date_picker", FieldDatePicker);

    Blockly.Extensions.register("dm_round", function () {
      this.setOutputShape(ROUND_SHAPE);
    });

    const json = SPECS.map((s) => ({
      type: `f_${s.id}`,
      message0: s.msg,
      args0: s.args.map((a) => {
        const input = { type: "input_value", name: a.name };
        if (a.check) input.check = a.check;
        return input;
      }),
      inputsInline: true,
      output: s.out,
      colour: COLOR[s.group],
      tooltip: s.title,
    }));

    json.push(
      {
        type: "f_num",
        message0: "%1",
        inputsInline: true,
        output: NUM,
        colour: COLOR.num,
        args0: [{ type: "field_number", name: "NUM", value: 0 }],
        tooltip: "Number",
      },
      {
        type: "f_const",
        message0: "%1",
        inputsInline: true,
        output: NUM,
        colour: COLOR.num,
        args0: [{
          type: "field_dropdown",
          name: "C",
          options: Object.entries(CONSTANTS).map(([key, c]) => [c.label, key]),
        }],
        tooltip: "Mathematical constant",
      },
      {
        type: "f_bool",
        message0: "%1",
        inputsInline: true,
        output: BOOL,
        colour: COLOR.logic,
        args0: [{
          type: "field_dropdown",
          name: "V",
          options: [["TRUE", "true"], ["FALSE", "false"]],
        }],
        tooltip: "Truth value",
      },
      {
        type: "f_str",
        message0: '"%1"',
        inputsInline: true,
        output: STR,
        colour: COLOR.str,
        args0: [{ type: "field_input", name: "TEXT", text: "" }],
        tooltip: "Text value",
      },
      {
        type: "f_date",
        message0: "📅 %1",
        inputsInline: true,
        output: DATE,
        colour: COLOR.dates,
        args0: [{ type: "field_date_picker", name: "DATE", value: todayIso() }],
        tooltip: "Calendar date",
      }
    );

    for (const def of json) def.extensions = ["dm_round"];
    Blockly.defineBlocksWithJsonArray(json);

    Blockly.Blocks.f_var = {
      init() {
        this.appendDummyInput().appendField(new Blockly.FieldLabelSerializable("Column"), "NAME");
        this.setOutput(true);
        this.setOutputShape(ROUND_SHAPE);
        this.setInputsInline(true);
        this.setColour(COLOR.vars);
        this.setTooltip("Input column value");
      },
    };

    Blockly.Blocks.f_root = {
      init() {
        this.appendValueInput("EXPR");
        this.setInputsInline(true);
        this.setColour(COLOR.root);
        this.setDeletable(false);
        this.setMovable(false);
        this.setTooltip("Output formula");
      },
    };
  }

  function paletteFor(group) {
    return SPECS.filter((s) => s.group === group).map((s) => ({
      label: s.label,
      title: s.title,
      type: `f_${s.id}`,
    }));
  }

  const PALETTE = [
    {
      id: "num",
      label: "Numbers",
      items: [
        { label: "123", title: "Number", type: "f_num" },
        ...Object.keys(CONSTANTS).map((key) => ({
          label: CONSTANTS[key].label,
          title: `Constant ${CONSTANTS[key].label}`,
          type: "f_const",
          fields: { C: key },
        })),
      ],
    },
    { id: "ops", label: "Math", items: paletteFor("ops") },
    { id: "funcs", label: "Functions", items: paletteFor("funcs") },
    { id: "trig", label: "Trig", items: paletteFor("trig") },
    {
      id: "logic",
      label: "Logic",
      items: [
        ...paletteFor("logic"),
        { label: "TRUE", title: "True", type: "f_bool", fields: { V: "true" } },
        { label: "FALSE", title: "False", type: "f_bool", fields: { V: "false" } },
      ],
    },
    {
      id: "str",
      label: "Text",
      items: [
        { label: '""', title: "Text value", type: "f_str", fields: { TEXT: "" } },
        ...paletteFor("str"),
      ],
    },
    {
      id: "dates",
      label: "Dates",
      items: [
        { label: "📅 Date", title: "Pick a date from a calendar", type: "f_date" },
        ...paletteFor("dates"),
      ],
    },
  ];

  defineBlocks();

  return {
    PALETTE,
    COLOR,
    todayIso,
    isValidIsoDate,
    renderCalendarWidget,
  };
})();
