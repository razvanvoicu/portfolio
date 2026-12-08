"use strict";

// Pure-JS formula block metadata, JS compiler, and sanitized Excel-like display
// formatter for Data Mapper. Has zero DOM or Blockly dependencies so it can be
// used both in the browser and in Node unit tests.
const DataMapperCodegen = (() => {
  const NUM = "Number";
  const BOOL = "Boolean";
  const STR = "String";
  const DATE = "Date";
  const DUR = "Duration";

  // Precedence levels (higher binds tighter).
  const P = {
    NONE: 0,
    COND: 1,
    OR: 2,
    AND: 3,
    EQ: 4,
    REL: 5,
    ADD: 6,
    MUL: 7,
    POW: 8,
    UNARY: 9,
    CALL: 10,
    ATOMIC: 11,
  };

  const COLOR = {
    num: "#3a78c2",
    ops: "#2b9a88",
    funcs: "#7b5bd0",
    trig: "#bf5479",
    logic: "#c98a2b",
    str: "#c4623b",
    dates: "#3b9a6e",
    vars: "#4f8fd9",
    root: "#4a5568",
  };

  const arg = (name, check) => ({ name, check });
  const numArg = (name) => arg(name, NUM);
  const strArg = (name) => arg(name, STR);
  const dateArg = (name) => arg(name, DATE);
  const durArg = (name) => arg(name, DUR);

  function wrap(item, minPrec) {
    if (item.prec < minPrec) return `(${item.text})`;
    return item.text;
  }

  function binary(id, sym, jsOp, excelOp, prec, rightPrec, label, title) {
    return {
      id,
      group: "ops",
      label,
      title,
      msg: `%1 ${sym} %2`,
      out: NUM,
      args: [numArg("A"), numArg("B")],
      toJs: ([a, b]) => ({
        text: `${wrap(a, prec)} ${jsOp} ${wrap(b, rightPrec)}`,
        prec,
      }),
      toExcel: ([a, b]) => ({
        text: `${wrap(a, prec)} ${excelOp} ${wrap(b, rightPrec)}`,
        prec,
      }),
    };
  }

  function mathCall(id, group, label, title, msg, jsFn, excelFn, argCount = 1) {
    const names = ["X", "Y"].slice(0, argCount);
    return {
      id,
      group,
      label,
      title,
      msg,
      out: NUM,
      args: names.map((n) => numArg(n)),
      toJs: (a) => ({ text: `${jsFn}(${a.map((x) => x.text).join(", ")})`, prec: P.CALL }),
      toExcel: (a) => ({ text: `${excelFn}(${a.map((x) => x.text).join(", ")})`, prec: P.CALL }),
    };
  }

  function fnSpec(id, group, label, title, msg, jsFn, excelFn, out, args) {
    return {
      id,
      group,
      label,
      title,
      msg,
      out,
      args,
      toJs: (a) => ({ text: `${jsFn}(${a.map((x) => x.text).join(", ")})`, prec: P.CALL }),
      toExcel: (a) => ({ text: `${excelFn}(${a.map((x) => x.text).join(", ")})`, prec: P.CALL }),
    };
  }

  function compareSpec(id, sym, jsCodeFn, excelSym, prec, label, title) {
    return {
      id,
      group: "logic",
      label,
      title,
      msg: `%1 ${sym} %2`,
      out: BOOL,
      args: [arg("A", null), arg("B", null)],
      toJs: ([a, b]) => ({ text: jsCodeFn(a.text, b.text), prec: P.CALL }),
      toExcel: ([a, b]) => ({
        text: `${wrap(a, prec)} ${excelSym} ${wrap(b, prec + 1)}`,
        prec,
      }),
    };
  }

  const SPECS = [
    // --- operators ---------------------------------------------------------
    binary("add", "+", "+", "+", P.ADD, P.ADD, "+", "Add"),
    binary("sub", "−", "-", "-", P.ADD, P.ADD + 1, "−", "Subtract"),
    binary("mul", "×", "*", "*", P.MUL, P.MUL, "×", "Multiply"),
    binary("div", "÷", "/", "/", P.MUL, P.MUL + 1, "÷", "Divide"),
    binary("pow", "^", "**", "^", P.POW, P.POW, "xʸ", "Power"),
    {
      id: "sq",
      group: "ops",
      label: "x²",
      title: "Square",
      msg: "( %1 )²",
      out: NUM,
      args: [numArg("X")],
      toJs: ([x]) => ({ text: `(${wrap(x, P.UNARY)} ** 2)`, prec: P.POW }),
      toExcel: ([x]) => ({ text: `${wrap(x, P.UNARY)} ^ 2`, prec: P.POW }),
    },
    {
      id: "neg",
      group: "ops",
      label: "−x",
      title: "Negate",
      msg: "−( %1 )",
      out: NUM,
      args: [numArg("X")],
      toJs: ([x]) => ({ text: x.text.startsWith("-") ? `-(${x.text})` : `-${wrap(x, P.UNARY)}`, prec: P.UNARY }),
      toExcel: ([x]) => ({ text: x.text.startsWith("-") ? `-(${x.text})` : `-${wrap(x, P.UNARY)}`, prec: P.UNARY }),
    },
    {
      id: "rem",
      group: "ops",
      label: "MOD",
      title: "Remainder after division",
      msg: "MOD( %1 , %2 )",
      out: NUM,
      args: [numArg("A"), numArg("B")],
      toJs: ([a, b]) => ({ text: `${wrap(a, P.MUL)} % ${wrap(b, P.MUL + 1)}`, prec: P.MUL }),
      toExcel: ([a, b]) => ({ text: `MOD(${a.text}, ${b.text})`, prec: P.CALL }),
    },

    // --- math functions ----------------------------------------------------
    mathCall("sqrt", "funcs", "√", "Square root", "√( %1 )", "sqrt", "SQRT"),
    mathCall("cbrt", "funcs", "∛", "Cube root", "∛( %1 )", "cbrt", "CBRT"),
    {
      id: "nroot",
      group: "funcs",
      label: "ⁿ√",
      title: "n-th root",
      msg: "( %1 ) ^ (1 / %2)",
      out: NUM,
      args: [numArg("X"), numArg("N")],
      toJs: ([x, n]) => ({ text: `${wrap(x, P.UNARY)} ** (1 / ${wrap(n, P.MUL + 1)})`, prec: P.POW }),
      toExcel: ([x, n]) => ({ text: `${wrap(x, P.UNARY)} ^ (1 / ${wrap(n, P.MUL + 1)})`, prec: P.POW }),
    },
    mathCall("abs", "funcs", "|x|", "Absolute value", "| %1 |", "abs", "ABS"),
    mathCall("floor", "funcs", "FLOOR", "Round down", "FLOOR( %1 )", "floor", "FLOOR"),
    mathCall("ceil", "funcs", "CEILING", "Round up", "CEILING( %1 )", "ceil", "CEILING"),
    mathCall("round", "funcs", "ROUND", "Round to nearest integer", "ROUND( %1 )", "round", "ROUND"),
    mathCall("trunc", "funcs", "TRUNC", "Drop fractional part", "TRUNC( %1 )", "trunc", "TRUNC"),
    mathCall("sign", "funcs", "SIGN", "Sign: −1, 0 or 1", "SIGN( %1 )", "sign", "SIGN"),
    mathCall("exp", "funcs", "EXP", "e to the power x", "EXP( %1 )", "exp", "EXP"),
    mathCall("ln", "funcs", "LN", "Natural logarithm", "LN( %1 )", "log", "LN"),
    mathCall("log10", "funcs", "LOG10", "Base-10 logarithm", "LOG10( %1 )", "log10", "LOG10"),
    mathCall("log2", "funcs", "LOG2", "Base-2 logarithm", "LOG2( %1 )", "log2", "LOG2"),
    {
      id: "logb",
      group: "funcs",
      label: "LOG",
      title: "Logarithm to any base",
      msg: "LOG( %1 , base %2 )",
      out: NUM,
      args: [numArg("X"), numArg("B")],
      toJs: ([x, b]) => ({ text: `log(${x.text}) / log(${b.text})`, prec: P.MUL }),
      toExcel: ([x, b]) => ({ text: `LOG(${x.text}, ${b.text})`, prec: P.CALL }),
    },
    mathCall("min", "funcs", "MIN", "Smaller of two values", "MIN( %1 , %2 )", "min", "MIN", 2),
    mathCall("max", "funcs", "MAX", "Larger of two values", "MAX( %1 , %2 )", "max", "MAX", 2),
    mathCall("hypot", "funcs", "HYPOT", "√(x² + y²)", "HYPOT( %1 , %2 )", "hypot", "HYPOT", 2),

    // --- trigonometry ------------------------------------------------------
    mathCall("sin", "trig", "SIN", "Sine (radians)", "SIN( %1 )", "sin", "SIN"),
    mathCall("cos", "trig", "COS", "Cosine (radians)", "COS( %1 )", "cos", "COS"),
    mathCall("tan", "trig", "TAN", "Tangent (radians)", "TAN( %1 )", "tan", "TAN"),
    ...[["sec", "cos", "SEC", "Secant"], ["csc", "sin", "CSC", "Cosecant"], ["cot", "tan", "COT", "Cotangent"]].map(
      ([id, base, excelFn, title]) => ({
        id,
        group: "trig",
        label: excelFn,
        title: `${title} (radians)`,
        msg: `${excelFn}( %1 )`,
        out: NUM,
        args: [numArg("X")],
        toJs: ([x]) => ({ text: `1 / ${base}(${x.text})`, prec: P.MUL }),
        toExcel: ([x]) => ({ text: `${excelFn}(${x.text})`, prec: P.CALL }),
      })
    ),
    mathCall("asin", "trig", "ASIN", "Inverse sine", "ASIN( %1 )", "asin", "ASIN"),
    mathCall("acos", "trig", "ACOS", "Inverse cosine", "ACOS( %1 )", "acos", "ACOS"),
    mathCall("atan", "trig", "ATAN", "Inverse tangent", "ATAN( %1 )", "atan", "ATAN"),
    mathCall("atan2", "trig", "ATAN2", "Angle of (x, y)", "ATAN2( y %1 , x %2 )", "atan2", "ATAN2", 2),
    mathCall("sinh", "trig", "SINH", "Hyperbolic sine", "SINH( %1 )", "sinh", "SINH"),
    mathCall("cosh", "trig", "COSH", "Hyperbolic cosine", "COSH( %1 )", "cosh", "COSH"),
    mathCall("tanh", "trig", "TANH", "Hyperbolic tangent", "TANH( %1 )", "tanh", "TANH"),
    mathCall("asinh", "trig", "ASINH", "Inverse hyperbolic sine", "ASINH( %1 )", "asinh", "ASINH"),
    mathCall("acosh", "trig", "ACOSH", "Inverse hyperbolic cosine", "ACOSH( %1 )", "acosh", "ACOSH"),
    mathCall("atanh", "trig", "ATANH", "Inverse hyperbolic tangent", "ATANH( %1 )", "atanh", "ATANH"),
    {
      id: "torad",
      group: "trig",
      label: "RADIANS",
      title: "Degrees to radians",
      msg: "RADIANS( %1 )",
      out: NUM,
      args: [numArg("X")],
      toJs: ([x]) => ({ text: `${wrap(x, P.MUL)} * PI / 180`, prec: P.MUL }),
      toExcel: ([x]) => ({ text: `RADIANS(${x.text})`, prec: P.CALL }),
    },
    {
      id: "todeg",
      group: "trig",
      label: "DEGREES",
      title: "Radians to degrees",
      msg: "DEGREES( %1 )",
      out: NUM,
      args: [numArg("X")],
      toJs: ([x]) => ({ text: `${wrap(x, P.MUL)} * 180 / PI`, prec: P.MUL }),
      toExcel: ([x]) => ({ text: `DEGREES(${x.text})`, prec: P.CALL }),
    },

    // --- logic -------------------------------------------------------------
    {
      id: "if",
      group: "logic",
      label: "IF",
      title: "If condition then value else fallback",
      out: null,
      msg: "IF %1 THEN %2 ELSE %3",
      args: [arg("C", BOOL), arg("T", null), arg("F", null)],
      toJs: ([c, t, f]) => ({
        text: `(${wrap(c, P.OR)} ? ${wrap(t, P.COND)} : ${wrap(f, P.COND)})`,
        prec: P.COND,
      }),
      toExcel: ([c, t, f]) => ({
        text: `IF(${c.text}, ${t.text}, ${f.text})`,
        prec: P.CALL,
      }),
    },
    compareSpec("eq", "=", (a, b) => `__eq(${a}, ${b})`, "=", P.EQ, "=", "Equal to"),
    compareSpec("ne", "≠", (a, b) => `!__eq(${a}, ${b})`, "<>", P.EQ, "≠", "Not equal to"),
    compareSpec("lt", "<", (a, b) => `__cmp(${a}, ${b}, "<")`, "<", P.REL, "<", "Less than"),
    compareSpec("le", "≤", (a, b) => `__cmp(${a}, ${b}, "<=")`, "<=", P.REL, "≤", "Less than or equal to"),
    compareSpec("gt", ">", (a, b) => `__cmp(${a}, ${b}, ">")`, ">", P.REL, ">", "Greater than"),
    compareSpec("ge", "≥", (a, b) => `__cmp(${a}, ${b}, ">=")`, ">=", P.REL, "≥", "Greater than or equal to"),
    {
      id: "and",
      group: "logic",
      label: "AND",
      title: "Both are true",
      msg: "%1 AND %2",
      out: BOOL,
      args: [arg("A", BOOL), arg("B", BOOL)],
      toJs: ([a, b]) => ({ text: `${wrap(a, P.AND)} && ${wrap(b, P.AND)}`, prec: P.AND }),
      toExcel: ([a, b]) => ({ text: `AND(${a.text}, ${b.text})`, prec: P.CALL }),
    },
    {
      id: "or",
      group: "logic",
      label: "OR",
      title: "At least one is true",
      msg: "%1 OR %2",
      out: BOOL,
      args: [arg("A", BOOL), arg("B", BOOL)],
      toJs: ([a, b]) => ({ text: `${wrap(a, P.OR)} || ${wrap(b, P.OR)}`, prec: P.OR }),
      toExcel: ([a, b]) => ({ text: `OR(${a.text}, ${b.text})`, prec: P.CALL }),
    },
    {
      id: "not",
      group: "logic",
      label: "NOT",
      title: "Opposite truth value",
      msg: "NOT %1",
      out: BOOL,
      args: [arg("A", BOOL)],
      toJs: ([a]) => ({ text: `!${wrap(a, P.UNARY)}`, prec: P.UNARY }),
      toExcel: ([a]) => ({ text: `NOT(${a.text})`, prec: P.CALL }),
    },

    // --- strings -----------------------------------------------------------
    fnSpec("str_length", "str", "LEN", "Text length", "LEN( %1 )", "length", "LEN", NUM, [strArg("S")]),
    fnSpec("str_trim", "str", "TRIM", "Remove leading/trailing whitespace", "TRIM( %1 )", "trim", "TRIM", STR, [strArg("S")]),
    fnSpec("str_sub", "str", "MID", "Substring by 0-based offset and length", "MID( %1 , offset %2 , len %3 )", "substring", "MID", STR, [strArg("S"), numArg("OFF"), numArg("LEN")]),
    fnSpec("str_cap", "str", "CAPITALIZE", "Capitalize first character", "CAPITALIZE( %1 )", "capitalize", "CAPITALIZE", STR, [strArg("S")]),
    fnSpec("str_upper", "str", "UPPER", "Convert to uppercase", "UPPER( %1 )", "toUpper", "UPPER", STR, [strArg("S")]),
    fnSpec("str_lower", "str", "LOWER", "Convert to lowercase", "LOWER( %1 )", "toLower", "LOWER", STR, [strArg("S")]),
    fnSpec("str_append", "str", "CONCAT", "Concatenate two text values", "CONCAT( %1 , %2 )", "append", "CONCAT", STR, [strArg("A"), strArg("B")]),
    fnSpec("str_times", "str", "REPT", "Repeat text N times", "REPT( %1 , %2 )", "times", "REPT", STR, [strArg("S"), numArg("N")]),
    fnSpec("str_find", "str", "FIND", "First index matching pattern, or -1", "FIND( %1 , pattern %2 )", "find", "FIND", NUM, [strArg("S"), strArg("RE")]),
    fnSpec("str_replace", "str", "REPLACE", "Replace pattern match", "REPLACE( %1 , pattern %2 , with %3 )", "replace", "REPLACE", STR, [strArg("S"), strArg("RE"), strArg("REP")]),
    fnSpec("str_replace_flags", "str", "REPLACE/flags", "Replace pattern match with flags (e.g. g, i)", "REPLACE( %1 , pattern %2 , with %3 , flags %4 )", "replace", "REPLACE", STR, [strArg("S"), strArg("RE"), strArg("REP"), strArg("FLAGS")]),
    fnSpec("to_string", "str", "TEXT", "Convert value to text", "TEXT( %1 )", "toString", "TEXT", STR, [arg("X", null)]),
    fnSpec("to_number", "str", "VALUE", "Parse text as a number", "VALUE( %1 )", "toNumber", "VALUE", NUM, [strArg("S")]),

    // --- dates & durations -------------------------------------------------
    fnSpec("date_from", "dates", "DATEVALUE", "Parse date text or epoch (ms)", "DATEVALUE( %1 )", "from", "DATEVALUE", DATE, [arg("X", [STR, NUM])]),
    fnSpec("date_now", "dates", "NOW", "Current UTC date/time", "NOW()", "now", "NOW", DATE, []),
    fnSpec("date_of", "dates", "DATE", "Create UTC date (y, m, d)", "DATE( y %1 , m %2 , d %3 )", "dateOf", "DATE", DATE, [numArg("Y"), numArg("M"), numArg("D")]),
    fnSpec("datetime_of", "dates", "DATETIME", "Create UTC date/time", "DATETIME( y %1 , m %2 , d %3 , h %4 , min %5 , s %6 )", "dateTimeOf", "DATETIME", DATE, [numArg("Y"), numArg("M"), numArg("D"), numArg("H"), numArg("MIN"), numArg("S")]),
    fnSpec("date_diff", "dates", "DATEDIFF", "Difference between two dates (duration)", "DATEDIFF( %1 , %2 )", "dateDiff", "DATEDIFF", DUR, [dateArg("A"), dateArg("B")]),
    fnSpec("date_add", "dates", "DATEADD", "Add a duration to a date", "DATEADD( %1 , %2 )", "dateAdd", "DATEADD", DATE, [dateArg("D"), durArg("DUR")]),
    fnSpec("date_sub", "dates", "DATESUB", "Subtract a duration from a date", "DATESUB( %1 , %2 )", "dateSub", "DATESUB", DATE, [dateArg("D"), durArg("DUR")]),
    fnSpec("format_date", "dates", "FORMATDATE", "Format date as ISO string", "FORMATDATE( %1 )", "formatDate", "FORMATDATE", STR, [dateArg("D")]),
    fnSpec("format_date_fmt", "dates", "FORMATDATE/fmt", "Format date with pattern (e.g. yyyy-MM-dd)", "FORMATDATE( %1 , fmt %2 )", "formatDate", "FORMATDATE", STR, [dateArg("D"), strArg("FMT")]),
    fnSpec("dur_days", "dates", "DAYS", "Duration in days", "DAYS( %1 )", "days", "DAYS", DUR, [numArg("N")]),
    fnSpec("dur_hours", "dates", "HOURS", "Duration in hours", "HOURS( %1 )", "hours", "HOURS", DUR, [numArg("N")]),
    fnSpec("dur_minutes", "dates", "MINUTES", "Duration in minutes", "MINUTES( %1 )", "minutes", "MINUTES", DUR, [numArg("N")]),
    fnSpec("dur_seconds", "dates", "SECONDS", "Duration in seconds", "SECONDS( %1 )", "seconds", "SECONDS", DUR, [numArg("N")]),
    fnSpec("dur_millis", "dates", "MILLIS", "Duration in milliseconds", "MILLIS( %1 )", "millis", "MILLIS", DUR, [numArg("N")]),
    fnSpec("dur_make", "dates", "DURATION", "Build duration (d, h, m, s, ms)", "DURATION( d %1 , h %2 , m %3 , s %4 , ms %5 )", "duration", "DURATION", DUR, [numArg("D"), numArg("H"), numArg("MIN"), numArg("S"), numArg("MS")]),
    fnSpec("dur_parse", "dates", "PARSEDURATION", "Parse duration string (D:HH:mm:ss:SSS)", "PARSEDURATION( %1 )", "parseDuration", "PARSEDURATION", DUR, [strArg("S")]),
    fnSpec("dur_add", "dates", "DURADD", "Add two durations", "DURADD( %1 , %2 )", "durAdd", "DURADD", DUR, [durArg("A"), durArg("B")]),
    fnSpec("dur_sub", "dates", "DURSUB", "Subtract two durations", "DURSUB( %1 , %2 )", "durSub", "DURSUB", DUR, [durArg("A"), durArg("B")]),
    fnSpec("dur_scale", "dates", "DURSCALE", "Scale duration by a number", "DURSCALE( %1 , %2 )", "durScale", "DURSCALE", DUR, [durArg("DUR"), numArg("K")]),
    fnSpec("dur_div", "dates", "DURDIV", "Ratio of two durations", "DURDIV( %1 , %2 )", "durDiv", "DURDIV", NUM, [durArg("A"), durArg("B")]),
    fnSpec("dur_neg", "dates", "DURNEG", "Negate a duration", "DURNEG( %1 )", "durNeg", "DURNEG", DUR, [durArg("DUR")]),
    fnSpec("dur_abs", "dates", "DURABS", "Absolute value of a duration", "DURABS( %1 )", "durAbs", "DURABS", DUR, [durArg("DUR")]),
    fnSpec("format_dur", "dates", "FORMATDUR", "Format duration (D:HH:mm:ss:SSS)", "FORMATDUR( %1 )", "formatDuration", "FORMATDUR", STR, [durArg("DUR")]),
    fnSpec("format_dur_fmt", "dates", "FORMATDUR/fmt", "Format duration with pattern", "FORMATDUR( %1 , fmt %2 )", "formatDuration", "FORMATDUR", STR, [durArg("DUR"), strArg("FMT")]),
    fnSpec("date_year", "dates", "YEAR", "UTC year", "YEAR( %1 )", "year", "YEAR", NUM, [dateArg("D")]),
    fnSpec("date_month", "dates", "MONTH", "UTC month (1–12)", "MONTH( %1 )", "month", "MONTH", NUM, [dateArg("D")]),
    fnSpec("date_day", "dates", "DAY", "UTC day of month (1–31)", "DAY( %1 )", "day", "DAY", NUM, [dateArg("D")]),
    fnSpec("date_weekday", "dates", "WEEKDAY", "UTC weekday (0=Sun..6=Sat)", "WEEKDAY( %1 )", "weekday", "WEEKDAY", NUM, [dateArg("D")]),
    fnSpec("date_hour", "dates", "HOUR", "UTC hour (0–23)", "HOUR( %1 )", "hour", "HOUR", NUM, [dateArg("D")]),
    fnSpec("date_minute", "dates", "MINUTE", "UTC minute (0–59)", "MINUTE( %1 )", "minute", "MINUTE", NUM, [dateArg("D")]),
    fnSpec("date_second", "dates", "SECOND", "UTC second (0–59)", "SECOND( %1 )", "second", "SECOND", NUM, [dateArg("D")]),
    fnSpec("date_ms", "dates", "MILLISOF", "UTC millisecond (0–999)", "MILLISOF( %1 )", "millisecond", "MILLISOF", NUM, [dateArg("D")]),
    fnSpec("date_epoch", "dates", "TOEPOCH", "Milliseconds since Unix epoch", "TOEPOCH( %1 )", "toEpoch", "TOEPOCH", NUM, [dateArg("D")]),
    fnSpec("dur_to_days", "dates", "TODAYS", "Duration in days", "TODAYS( %1 )", "toDays", "TODAYS", NUM, [durArg("DUR")]),
    fnSpec("dur_to_hours", "dates", "TOHOURS", "Duration in hours", "TOHOURS( %1 )", "toHours", "TOHOURS", NUM, [durArg("DUR")]),
    fnSpec("dur_to_minutes", "dates", "TOMINUTES", "Duration in minutes", "TOMINUTES( %1 )", "toMinutes", "TOMINUTES", NUM, [durArg("DUR")]),
    fnSpec("dur_to_seconds", "dates", "TOSECONDS", "Duration in seconds", "TOSECONDS( %1 )", "toSeconds", "TOSECONDS", NUM, [durArg("DUR")]),
    fnSpec("dur_to_millis", "dates", "TOMILLIS", "Duration in milliseconds", "TOMILLIS( %1 )", "toMillis", "TOMILLIS", NUM, [durArg("DUR")]),
  ];

  const CONSTANTS = {
    PI: { label: "π", js: "PI", excel: "PI()", prec: P.ATOMIC },
    PI2: { label: "π/2", js: "PI / 2", excel: "PI() / 2", prec: P.MUL },
    PI3: { label: "π/3", js: "PI / 3", excel: "PI() / 3", prec: P.MUL },
    TWO_PI3: { label: "2π/3", js: "2 * PI / 3", excel: "2 * PI() / 3", prec: P.MUL },
    PI4: { label: "π/4", js: "PI / 4", excel: "PI() / 4", prec: P.MUL },
    PI6: { label: "π/6", js: "PI / 6", excel: "PI() / 6", prec: P.MUL },
    E: { label: "e", js: "E", excel: "EXP(1)", prec: P.CALL },
    TAU: { label: "τ", js: "2 * PI", excel: "2 * PI()", prec: P.MUL },
    SQRT2: { label: "√2", js: "SQRT2", excel: "SQRT(2)", prec: P.CALL },
    SQRT3: { label: "√3", js: "sqrt(3)", excel: "SQRT(3)", prec: P.CALL },
    SQRT5: { label: "√5", js: "sqrt(5)", excel: "SQRT(5)", prec: P.CALL },
  };

  const SPEC_BY_TYPE = Object.fromEntries(SPECS.map((s) => [`f_${s.id}`, s]));

  function formatColumnRef(name) {
    return `[${name}]`;
  }

  function formatExcelString(text) {
    return `"${String(text).replace(/"/g, '""')}"`;
  }

  function parseIsoDateParts(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  }

  function compileBlockState(blockState, colNameById = new Map()) {
    let missingSlots = 0;
    const missingColumns = [];
    const usedColumnIds = new Set();

    function resolveColumnName(state) {
      const id = state.data;
      if (id && colNameById instanceof Map) {
        if (colNameById.has(id)) {
          usedColumnIds.add(id);
          return colNameById.get(id);
        }
        const fallback = (state.fields && state.fields.NAME) || id;
        missingColumns.push(fallback);
        return fallback;
      }
      return (state.fields && state.fields.NAME) || "";
    }

    function walk(state) {
      if (!state) {
        missingSlots += 1;
        return {
          js: { text: "undefined", prec: P.ATOMIC },
          excel: { text: "□", prec: P.ATOMIC },
        };
      }
      const fields = state.fields || {};
      const inputs = state.inputs || {};
      switch (state.type) {
        case "f_num": {
          const n = Number(fields.NUM ?? 0);
          const s = String(Number.isFinite(n) ? n : 0);
          return {
            js: { text: s, prec: n < 0 ? P.UNARY : P.ATOMIC },
            excel: { text: s, prec: n < 0 ? P.UNARY : P.ATOMIC },
          };
        }
        case "f_const": {
          const c = CONSTANTS[fields.C] || CONSTANTS.PI;
          return {
            js: { text: c.js, prec: c.prec },
            excel: { text: c.excel, prec: c.prec },
          };
        }
        case "f_bool": {
          const v = String(fields.V) === "false" ? "false" : "true";
          return {
            js: { text: v, prec: P.ATOMIC },
            excel: { text: v === "true" ? "TRUE" : "FALSE", prec: P.ATOMIC },
          };
        }
        case "f_str": {
          const text = String(fields.TEXT ?? "");
          return {
            js: { text: JSON.stringify(text), prec: P.ATOMIC },
            excel: { text: formatExcelString(text), prec: P.ATOMIC },
          };
        }
        case "f_date": {
          const iso = String(fields.DATE || "2026-01-01");
          const parts = parseIsoDateParts(iso);
          if (!parts) {
            return {
              js: { text: `from(${JSON.stringify(iso)})`, prec: P.CALL },
              excel: { text: `DATEVALUE(${formatExcelString(iso)})`, prec: P.CALL },
            };
          }
          return {
            js: { text: `dateOf(${parts.y}, ${parts.m}, ${parts.d})`, prec: P.CALL },
            excel: { text: `DATE(${parts.y}, ${parts.m}, ${parts.d})`, prec: P.CALL },
          };
        }
        case "f_var": {
          const colName = resolveColumnName(state);
          return {
            js: { text: `__get(${JSON.stringify(colName)})`, prec: P.CALL },
            excel: { text: formatColumnRef(colName), prec: P.ATOMIC },
          };
        }
        default: break;
      }

      const spec = SPEC_BY_TYPE[state.type];
      if (!spec) {
        missingSlots += 1;
        return {
          js: { text: "undefined", prec: P.ATOMIC },
          excel: { text: "?", prec: P.ATOMIC },
        };
      }
      const children = spec.args.map((a) => walk(inputs[a.name] && inputs[a.name].block));
      return {
        js: spec.toJs(children.map((c) => c.js)),
        excel: spec.toExcel(children.map((c) => c.excel)),
      };
    }

    if (!blockState) {
      return {
        empty: true,
        js: "",
        display: "",
        missingSlots: 0,
        missingColumns: [],
        usedColumnIds: [],
      };
    }

    const compiled = walk(blockState);
    return {
      empty: false,
      js: compiled.js.text,
      display: compiled.excel.text,
      missingSlots,
      missingColumns,
      usedColumnIds: [...usedColumnIds],
    };
  }

  function extractRootExpr(workspaceState) {
    const blocks = workspaceState && workspaceState.blocks && Array.isArray(workspaceState.blocks.blocks)
      ? workspaceState.blocks.blocks
      : [];
    const root = blocks.find((b) => b && b.type === "f_root");
    const looseCount = blocks.filter((b) => b && b.type !== "f_root").length;
    const exprBlock = root && root.inputs && root.inputs.EXPR ? root.inputs.EXPR.block : null;
    return { exprBlock: exprBlock || null, looseCount };
  }

  function syncColumnNamesInState(node, colNameById) {
    if (!node || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map((item) => syncColumnNamesInState(item, colNameById));
    const copy = { ...node };
    if (copy.type === "f_var" && copy.data && colNameById.has(copy.data)) {
      copy.fields = { ...(copy.fields || {}), NAME: colNameById.get(copy.data) };
    }
    if (copy.inputs && typeof copy.inputs === "object") {
      const nextInputs = {};
      for (const [k, v] of Object.entries(copy.inputs)) {
        nextInputs[k] = v && typeof v === "object"
          ? { ...v, block: syncColumnNamesInState(v.block, colNameById) }
          : v;
      }
      copy.inputs = nextInputs;
    }
    if (copy.blocks && typeof copy.blocks === "object") {
      copy.blocks = { ...copy.blocks, blocks: syncColumnNamesInState(copy.blocks.blocks, colNameById) };
    }
    return copy;
  }

  function describeBlock(state, colNameById = new Map()) {
    const res = compileBlockState(state, colNameById);
    return res.display || "□";
  }

  return {
    NUM,
    BOOL,
    STR,
    DATE,
    DUR,
    COLOR,
    SPECS,
    SPEC_BY_TYPE,
    CONSTANTS,
    compileBlockState,
    extractRootExpr,
    syncColumnNamesInState,
    describeBlock,
    formatColumnRef,
    parseIsoDateParts,
  };
})();

if (typeof module !== "undefined") module.exports = DataMapperCodegen;
