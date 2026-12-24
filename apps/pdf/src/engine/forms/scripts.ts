// SPDX-License-Identifier: Apache-2.0
/**
 * AcroForm calculation and validation scripts (field /AA /C and /AA /V).
 *
 * Scripts are read through PDFium (which also decrypts them), evaluated by a
 * sandboxed runner (see sandbox.ts), and their results written back with the
 * ordinary field setters, so saving, encryption and undo work as for manual
 * filling. Calculations follow the document's /AcroForm /CO order; fields with
 * a calculation script that /CO does not list run afterwards in page order.
 */
import type { PdfDocument } from '../pdfium/document';
import { ANNOT } from '../pdfium/annots';
import { readUtf16 } from '../pdfium/memory';
import { get, readCanonicalPdf, type CanonicalPdf, type Value } from '../pdfdoc/compact';
import {
  FIELD,
  readFields,
  refreshFieldAppearance,
  setFieldValue,
  type FieldType,
  type FormField,
} from '../pdfium/forms';
import type { FormScriptResult, ScriptFieldValue } from './sandbox';
import type { FormScriptRunner } from './scriptRunner';

/** PDFium's FPDF_ANNOT_AACTION_* event codes. */
const AACTION = { KEYSTROKE: 12, FORMAT: 13, VALIDATE: 14, CALCULATE: 15 } as const;

interface ScriptedField {
  /** Object number of the field dictionary. */
  object: number;
  name: string;
  type: FieldType;
  value: string;
  widgets: { pageIndex: number; index: number }[];
  calculate?: string;
  validate?: string;
  decimalComma?: true;
}

interface FormScripts {
  fields: Map<number, ScriptedField>;
  byName: Map<string, ScriptedField>;
  widget(pageIndex: number, index: number): ScriptedField | undefined;
  readonly hasScripts: boolean;
}

export interface ScriptProblem {
  field: string;
  message: string;
}

export interface ScriptOutcome {
  /** False when a validation script rejected the new value (nothing was changed). */
  accepted: boolean;
  /** `app.alert` text of the rejecting script. */
  rejection?: string[];
  alerts: string[];
  errors: ScriptProblem[];
  /** Names of fields whose value a calculation changed. */
  changed: string[];
}

const TYPE_NAME: Record<number, ScriptFieldValue['type']> = {
  [FIELD.PUSHBUTTON]: 'button',
  [FIELD.CHECKBOX]: 'checkbox',
  [FIELD.RADIOBUTTON]: 'radiobutton',
  [FIELD.COMBOBOX]: 'combobox',
  [FIELD.LISTBOX]: 'listbox',
  [FIELD.TEXTFIELD]: 'text',
  [FIELD.SIGNATURE]: 'signature',
};

/** AFNumber_Format(decimals, style, …): styles 2 and 3 write 1.234,56 and 1234,56. */
const DECIMAL_COMMA = /AF(?:Number|Percent)_Format\s*\(\s*\d+\s*,\s*[23]\b/;

/** Calculations may only write fields that hold free text. */
const WRITABLE = new Set<number>([FIELD.TEXTFIELD, FIELD.COMBOBOX]);

function fieldScript(doc: PdfDocument, annot: number, event: number): string {
  const m = doc.m;
  return readUtf16(m, (buf, len) =>
    m.FPDFAnnot_GetFormAdditionalActionJavaScript(doc.form, annot, event, buf, len),
  ).trim();
}

function toggleValue(field: FormField): string {
  return field.checked ? field.exportValue || 'Yes' : 'Off';
}

/** Every field with its widgets and its calculation / validation scripts. */
export function readFormScripts(doc: PdfDocument): FormScripts {
  const m = doc.m;
  const fields = new Map<number, ScriptedField>();
  const widgets = new Map<string, ScriptedField>();
  for (let pageIndex = 0; pageIndex < doc.pageCount; pageIndex++) {
    const list = readFields(doc, pageIndex);
    const page = doc.page(pageIndex);
    for (const field of list) {
      const annot = m.FPDFPage_GetAnnot(page, field.index);
      if (!annot) continue;
      try {
        if (m.FPDFAnnot_GetSubtype(annot) !== ANNOT.WIDGET) continue;
        const object = m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, annot);
        if (object <= 0) continue;
        let entry = fields.get(object);
        if (!entry) {
          entry = { object, name: field.name, type: field.type, value: field.value, widgets: [] };
          const calculate = fieldScript(doc, annot, AACTION.CALCULATE);
          const validate = fieldScript(doc, annot, AACTION.VALIDATE);
          if (calculate) entry.calculate = calculate;
          if (validate) entry.validate = validate;
          if (DECIMAL_COMMA.test(fieldScript(doc, annot, AACTION.FORMAT)))
            entry.decimalComma = true;
          fields.set(object, entry);
        }
        if (field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON) {
          // The field is on when any of its widgets is on.
          if (entry.widgets.length === 0 || field.checked) entry.value = toggleValue(field);
        }
        entry.widgets.push({ pageIndex, index: field.index });
        widgets.set(`${pageIndex}:${field.index}`, entry);
      } finally {
        m.FPDFPage_CloseAnnot(annot);
      }
    }
  }
  const byName = new Map([...fields.values()].map((f) => [f.name, f]));
  const hasScripts = [...fields.values()].some((f) => f.calculate || f.validate);
  return { fields, byName, widget: (p, i) => widgets.get(`${p}:${i}`), hasScripts };
}

export function hasFormScripts(doc: PdfDocument): boolean {
  return readFormScripts(doc).hasScripts;
}

function deref(pdf: CanonicalPdf, value: Value | undefined): Value | undefined {
  return value?.kind === 'ref' ? pdf.object(value.num).value : value;
}

/** Field object numbers in /AcroForm /CO order (empty when absent or unreadable). */
export function calculationOrder(doc: PdfDocument): number[] {
  try {
    const pdf = readCanonicalPdf(doc.save());
    const root = deref(pdf, get(pdf.trailer, 'Root'));
    const acroForm = root && deref(pdf, get(root, 'AcroForm'));
    const co = acroForm && deref(pdf, get(acroForm, 'CO'));
    if (co?.kind !== 'array') return [];
    return co.items.flatMap((item) => (item.kind === 'ref' ? [item.num] : []));
  } catch {
    return [];
  }
}

function snapshot(form: FormScripts): Record<string, ScriptFieldValue> {
  return Object.fromEntries(
    [...form.fields.values()].map((f) => [
      f.name,
      { value: f.value, type: TYPE_NAME[f.type] ?? 'text', decimalComma: f.decimalComma },
    ]),
  );
}

function proposedValue(
  field: ScriptedField | undefined,
  value: string | boolean | string[],
): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'Off';
  if (Array.isArray(value)) return value.join('\n');
  return field?.type === FIELD.CHECKBOX || field?.type === FIELD.RADIOBUTTON
    ? value
    : String(value);
}

/** Set a field's value on its first widget and refresh the appearance of all its widgets. */
function writeField(doc: PdfDocument, field: ScriptedField, value: string): void {
  const [first, ...rest] = field.widgets;
  if (!first) return;
  setFieldValue(doc, first.pageIndex, first.index, value);
  for (const w of rest) refreshFieldAppearance(doc, w.pageIndex, w.index);
  field.value = value;
}

function noteResult(out: ScriptOutcome, field: ScriptedField, res: FormScriptResult): boolean {
  out.alerts.push(...res.alerts);
  if (res.error) {
    out.errors.push({ field: field.name, message: res.error });
    return false;
  }
  return true;
}

/** Run every calculation script once, in /CO order, writing changed results. */
export async function runCalculations(
  doc: PdfDocument,
  run: FormScriptRunner,
  out: ScriptOutcome = { accepted: true, alerts: [], errors: [], changed: [] },
): Promise<ScriptOutcome> {
  const form = readFormScripts(doc);
  const calculated = [...form.fields.values()].filter((f) => f.calculate);
  if (!calculated.length) return out;
  const listed = calculationOrder(doc)
    .map((n) => form.fields.get(n))
    .filter((f): f is ScriptedField => !!f?.calculate);
  const order = [...new Set([...listed, ...calculated])];
  const values = snapshot(form);
  for (const field of order) {
    const res = await run({
      event: 'Calculate',
      script: field.calculate!,
      target: field.name,
      value: values[field.name]!.value,
      fields: values,
    });
    if (!noteResult(out, field, res)) continue;
    const updates: [ScriptedField, string][] = [];
    if (res.rc && res.value !== values[field.name]!.value) updates.push([field, res.value]);
    for (const [name, value] of Object.entries(res.writes)) {
      const other = form.byName.get(name);
      if (other && value !== values[name]!.value) updates.push([other, value]);
    }
    for (const [target, value] of updates) {
      if (!WRITABLE.has(target.type)) continue;
      writeField(doc, target, value);
      values[target.name] = { ...values[target.name]!, value };
      if (!out.changed.includes(target.name)) out.changed.push(target.name);
    }
  }
  return out;
}

/**
 * Commit a user's value: validate it (a rejection leaves the document
 * untouched), store it, then recalculate.
 */
export async function commitFieldValue(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  value: string | boolean | string[],
  run: FormScriptRunner,
): Promise<ScriptOutcome> {
  const out: ScriptOutcome = { accepted: true, alerts: [], errors: [], changed: [] };
  const form = readFormScripts(doc);
  const target = form.widget(pageIndex, index);
  if (target?.validate) {
    const res = await run({
      event: 'Validate',
      script: target.validate,
      target: target.name,
      value: proposedValue(target, value),
      fields: snapshot(form),
    });
    if (res.error) out.errors.push({ field: target.name, message: res.error });
    else if (!res.rc) return { ...out, accepted: false, rejection: res.alerts };
    else out.alerts.push(...res.alerts);
  }
  setFieldValue(doc, pageIndex, index, value);
  return runCalculations(doc, run, out);
}
