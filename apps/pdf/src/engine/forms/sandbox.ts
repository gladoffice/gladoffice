// SPDX-License-Identifier: Apache-2.0
/**
 * Runs one AcroForm field script (calculate / validate) inside QuickJS.
 *
 * Isolation: the script gets a fresh QuickJS runtime with a memory cap, a
 * stack cap and a wall-clock interrupt. Nothing from the host is exposed; the
 * Acrobat-style objects (`event`, `this.getField`, `app.alert`, `util.printf`
 * and the common `AF*` helpers) are plain JavaScript defined inside the
 * sandbox, and data crosses the boundary only as JSON strings. Callers run
 * this in a dedicated worker (see scriptWorker.ts) so a runaway engine can
 * also be terminated from outside.
 */
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';

export type FormScriptEvent = 'Calculate' | 'Validate';

export interface ScriptFieldValue {
  /** Field value as stored (check boxes: export value or "Off"). */
  value: string;
  type: 'text' | 'button' | 'checkbox' | 'radiobutton' | 'combobox' | 'listbox' | 'signature';
  /** The field's number format has a decimal comma. */
  decimalComma?: true;
}

export interface FormScriptRequest {
  event: FormScriptEvent;
  script: string;
  /** Fully qualified name of the field the script belongs to. */
  target: string;
  /** Validate: the proposed value; Calculate: the current value. */
  value: string;
  fields: Record<string, ScriptFieldValue>;
}

export interface FormScriptResult {
  /** False when a validation script rejected the value. */
  rc: boolean;
  /** `event.value` after the script, as a string. */
  value: string;
  /** Values assigned to other fields through `getField(name).value = …`. */
  writes: Record<string, string>;
  /** Messages passed to `app.alert`. */
  alerts: string[];
  /** Set when the script threw, ran out of time or memory. */
  error?: string;
  /**
   * The engine ran out of memory or stack: its runtime was abandoned rather
   * than freed, and the caller should load a fresh QuickJS module.
   */
  fatal?: boolean;
}

/** The bounds of an `AFRange_Validate` rejection, or null for an ordinary alert text. */
export function rangeAlert(text: string): { min: number | null; max: number | null } | null {
  if (!text.startsWith('\u0001AFRange:')) return null;
  try {
    const v = JSON.parse(text.slice('\u0001AFRange:'.length)) as { min: unknown; max: unknown };
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    return { min: num(v.min), max: num(v.max) };
  } catch {
    return null;
  }
}

export const SCRIPT_LIMITS = {
  memoryBytes: 16 * 1024 * 1024,
  stackBytes: 512 * 1024,
  timeMs: 1000,
  maxScriptLength: 64 * 1024,
};

/** Acrobat-compatible subset, evaluated inside the sandbox before the field script. */
const PRELUDE = String.raw`
"use strict";
var __in = JSON.parse(__input);
var __writes = {};
var __alerts = [];
function __num(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined) return v;
  var s = String(v).trim();
  if (s === '' || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return v;
  return Number(s);
}
function __value(v, decimalComma) {
  var n = decimalComma ? __number(v, true) : null;
  return n === null || isNaN(n) ? __num(v) : n;
}
function __field(name) {
  var f = __in.fields[name];
  if (!f) return null;
  return {
    name: name,
    type: f.type,
    get value() {
      return __value(Object.prototype.hasOwnProperty.call(__writes, name) ? __writes[name] : f.value, f.decimalComma);
    },
    set value(v) { __writes[name] = v === null || v === undefined ? '' : String(v); },
    get valueAsString() { return String(Object.prototype.hasOwnProperty.call(__writes, name) ? __writes[name] : f.value); },
    readonly: false, required: false, hidden: false, display: 0, textColor: null, fillColor: null, strokeColor: null,
    setFocus: function () {}, setAction: function () {}, getArray: function () { return [this]; },
  };
}
function getField(name) { return __field(String(name)); }
var __comma = (__in.fields[__in.target] || {}).decimalComma;
var __start = __in.event === 'Validate' && !__comma ? __in.value : __value(__in.value, __comma);
var event = {
  name: __in.event, type: 'Field', rc: true, value: __start, changeEx: '', change: '', willCommit: true,
  target: __field(__in.target), targetName: __in.target, source: null,
};
var app = {
  alert: function (m) { __alerts.push(String(m && typeof m === 'object' && 'cMsg' in m ? m.cMsg : m)); return 1; },
  beep: function () {}, viewerType: 'Reader', viewerVersion: 11, platform: 'UNIX', language: 'ENU',
};
var console = { println: function () {}, show: function () {}, clear: function () {} };
var display = { visible: 0, hidden: 1, noPrint: 2, noView: 3 };
var color = { black: ['G', 0], white: ['G', 1], red: ['RGB', 1, 0, 0], green: ['RGB', 0, 1, 0], blue: ['RGB', 0, 0, 1], transparent: ['T'] };
var util = {
  // Acrobat: %[,nDecSep][flags][width][.precision]conv; nDecSep 0 = 1,234.56 (default),
  // 1 = 1234.56, 2 = 1.234,56, 3 = 1234,56.
  printf: function (fmt) {
    var args = Array.prototype.slice.call(arguments, 1), i = 0;
    return String(fmt).replace(/%(?:,([0-3]))?([+ 0#]*)(\d*)(?:\.(\d+))?([dfsx%])/g, function (all, style, flags, width, prec, conv) {
      if (conv === '%') return '%';
      var v = args[i++];
      var out;
      if (conv === 's') out = String(v);
      else if (conv === 'x') out = Math.trunc(Number(v) || 0).toString(16);
      else {
        var n = Number(v) || 0;
        var body = conv === 'd' ? String(Math.abs(Math.trunc(n))) : Math.abs(n).toFixed(prec === undefined ? 6 : Number(prec));
        var st = style === undefined ? 0 : Number(style);
        var parts = body.split('.');
        var sep = st === 0 ? ',' : st === 2 ? '.' : '';
        parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, sep);
        out = parts.join(st >= 2 ? ',' : '.');
        var sign = n < 0 ? '-' : flags.indexOf('+') >= 0 ? '+' : flags.indexOf(' ') >= 0 ? ' ' : '';
        if (flags.indexOf('0') >= 0) while (width && sign.length + out.length < Number(width)) out = '0' + out;
        out = sign + out;
      }
      while (width && out.length < Number(width)) out = ' ' + out;
      return out;
    });
  },
};
// The amount in a typed text without its currency or percent sign: null when there is no digit, NaN
// when the digits are no one amount, as in a date. The last mark is the decimal one and a mark that
// repeats groups thousands. A lone comma before three digits does too, unless the field's format has
// a decimal comma.
function __number(v, decimalComma) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined) return null;
  v = String(v).trim();
  if (/^[+-]?[\d.]+e[+-]?\d+$/i.test(v)) return Number(v);
  // the mark of an abbreviation, as in Rs.500, is not the amount's
  var m = /(?:(?<!\p{L})[.,])?\d(?:[\d.,\s'\u2019]*\d)?/u.exec(v);
  if (!m) return null;
  var before = v.slice(0, m.index), after = v.slice(m.index + m[0].length);
  if (/[\d()]/.test(before + after)) return NaN;
  var s = m[0].replace(/[\s'\u2019](?=\d{3}(?!\d))/g, '');
  var comma = s.lastIndexOf(',');
  var thousands = s.indexOf(',') < comma || (!decimalComma && /^[1-9]\d{0,2},\d{3}$/.test(s));
  if (/^\d{1,3}(\.\d{3}){2,}$/.test(s) || (comma < 0 && /^,[-\u2212\u2013]/.test(after))) s = s.replace(/\./g, '');
  else if (comma < s.lastIndexOf('.') || thousands) s = s.replace(/,/g, '');
  else if (comma >= 0) s = s.replace(/\./g, '').replace(',', '.');
  // hyphen, minus sign or en dash; the one of 50,- stands for no cents
  return /[-\u2212\u2013]/.test(before) || /^\s*[-\u2212\u2013]/.test(after) ? -Number(s) : Number(s);
}
function AFMakeNumber(v) {
  var n = __number(v, false);
  return isNaN(n) ? null : n;
}
function __names(fields) {
  var list = typeof fields === 'string' ? fields.split(',') : Array.prototype.slice.call(fields);
  var out = [];
  list.forEach(function (n) {
    n = String(n).trim();
    if (__in.fields[n]) { out.push(n); return; }
    Object.keys(__in.fields).forEach(function (k) { if (k.indexOf(n + '.') === 0) out.push(k); });
  });
  return out;
}
function AFSimple_Calculate(op, fields) {
  var values = __names(fields).map(function (n) {
    var f = __field(n);
    var toggle = f.type === 'checkbox' || f.type === 'radiobutton';
    // a ticked box counts by its export value, which may be a name such as Choice1
    var v = toggle && /\p{L}/u.test(f.valueAsString) ? 0 : __number(f.valueAsString, __in.fields[n].decimalComma);
    return v === null ? 0 : v;
  });
  var r;
  switch (String(op).toUpperCase()) {
    case 'SUM': r = values.reduce(function (a, b) { return a + b; }, 0); break;
    case 'PRD': r = values.reduce(function (a, b) { return a * b; }, 1); break;
    case 'AVG': r = values.length ? values.reduce(function (a, b) { return a + b; }, 0) / values.length : 0; break;
    case 'MIN': r = values.length ? Math.min.apply(null, values) : 0; break;
    case 'MAX': r = values.length ? Math.max.apply(null, values) : 0; break;
    default: r = 0;
  }
  event.value = r;
}
function AFRange_Validate(bGreater, nGreater, bLess, nLess) {
  if (event.value === '' || event.value === null) return;
  var v = __number(event.value, __comma);
  if (v === null) return;
  var bad = (bGreater && v < nGreater) || (bLess && v > nLess);
  if (!bad) return;
  // Structured so the host can word it in the user's language (see rangeAlert).
  app.alert('\u0001AFRange:' + JSON.stringify({ min: bGreater ? nGreater : null, max: bLess ? nLess : null }));
  event.rc = false;
}
function __noop() {}
var AFNumber_Keystroke = __noop, AFNumber_Format = __noop, AFPercent_Keystroke = __noop, AFPercent_Format = __noop,
  AFDate_KeystrokeEx = __noop, AFDate_FormatEx = __noop, AFDate_Keystroke = __noop, AFDate_Format = __noop,
  AFTime_Keystroke = __noop, AFTime_Format = __noop, AFTime_KeystrokeEx = __noop, AFTime_FormatEx = __noop,
  AFSpecial_Keystroke = __noop, AFSpecial_Format = __noop, AFSpecial_KeystrokeEx = __noop;
var __doc = { getField: getField, calculateNow: function () {}, resetForm: function () {}, numFields: Object.keys(__in.fields).length };
`;

const RUN = String.raw`
(function () {
  var error = null;
  try {
    new Function(__in.script).call(__doc);
  } catch (e) {
    error = e && e.message ? String(e.name ? e.name + ': ' + e.message : e.message) : String(e);
  }
  // the text of a field the script left alone stays as typed
  var v = event.value === __start ? __in.value : event.value;
  if (typeof v === 'number') v = isFinite(v) ? String(Number(v.toPrecision(15))) : '';
  else if (v === null || v === undefined) v = '';
  else v = String(v);
  return JSON.stringify({ rc: event.rc !== false, value: v, writes: __writes, alerts: __alerts, error: error });
})()
`;

function failed(req: FormScriptRequest, error: string): FormScriptResult {
  return { rc: true, value: req.value, writes: {}, alerts: [], error };
}

const FATAL = /out of memory|stack overflow|Maximum call stack/i;

function evaluate(
  module: QuickJSWASMModule,
  req: FormScriptRequest,
  limits = SCRIPT_LIMITS,
): FormScriptResult {
  if (req.script.length > limits.maxScriptLength) return failed(req, 'Script too long');
  let fatal = false;
  const runtime = module.newRuntime();
  const vm = runtime.newContext();
  try {
    runtime.setMemoryLimit(limits.memoryBytes);
    runtime.setMaxStackSize(limits.stackBytes);
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + limits.timeMs));
    const input = vm.newString(JSON.stringify(req));
    vm.setProp(vm.global, '__input', input);
    input.dispose();
    const prelude = vm.evalCode(PRELUDE, 'prelude.js');
    if (prelude.error) {
      const message = String(
        (vm.dump(prelude.error) as { message?: string })?.message ?? 'prelude failed',
      );
      prelude.error.dispose();
      fatal = FATAL.test(message);
      return failed(req, message);
    }
    prelude.value.dispose();
    const run = vm.evalCode(RUN, 'field-script.js');
    if (run.error) {
      const dumped = vm.dump(run.error) as { message?: string } | string;
      run.error.dispose();
      const message = typeof dumped === 'string' ? dumped : (dumped?.message ?? 'Script failed');
      fatal = FATAL.test(message);
      return failed(req, message);
    }
    const text = vm.getString(run.value);
    run.value.dispose();
    const out = JSON.parse(text) as FormScriptResult & { error: string | null };
    const result: FormScriptResult = {
      rc: out.rc,
      value: out.value,
      writes: Object.fromEntries(
        Object.entries(out.writes ?? {})
          .filter(([k]) => k in req.fields)
          .map(([k, v]) => [k, String(v)]),
      ),
      alerts: (out.alerts ?? []).map(String).slice(0, 20),
    };
    if (out.error) {
      result.error = out.error;
      fatal = FATAL.test(out.error);
    }
    return result;
  } catch (e) {
    fatal = true;
    return failed(req, e instanceof Error ? e.message : String(e));
  } finally {
    // QuickJS cannot always free a runtime that hit its memory limit (it
    // asserts on leaked objects); such a runtime is abandoned with its module.
    if (!fatal) {
      vm.dispose();
      runtime.dispose();
    }
  }
}

/** Evaluate one script. Never throws: engine failures come back as `error` (and `fatal`). */
export function evaluateFormScript(
  module: QuickJSWASMModule,
  req: FormScriptRequest,
  limits = SCRIPT_LIMITS,
): FormScriptResult {
  const result = evaluate(module, req, limits);
  if (result.error && FATAL.test(result.error)) result.fatal = true;
  return result;
}
