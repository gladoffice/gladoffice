// SPDX-License-Identifier: Apache-2.0
/** AcroForm fields: read, create, edit, fill, reset, flatten. */
import { PdfError } from '../errors';
import { PdfDocument } from './document';
import {
  get,
  readCanonicalPdf,
  resolveValue,
  type CanonicalPdf,
  type Value,
} from '../pdfdoc/compact';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { flattenPageWidgets } from '../pdfdoc/page-tools-widgets';
import { free, readF32, readI32, readUtf16, withAlloc, withUtf16 } from './memory';
import { readAnnotRect, writeAnnotRect, type Rect } from './links';
import { ANNOT, newAnnotName } from './annots';
import { defaultAppearance } from './annot-fields';
import type { Base14 } from './objects';
import { appearanceOf, drawnFully, drawUndrawnText, noteUndrawnText } from './undrawn-text';
import { formattedValue, typedNumber } from '../forms/number-format';

export const FIELD = {
  UNKNOWN: 0,
  PUSHBUTTON: 1,
  CHECKBOX: 2,
  RADIOBUTTON: 3,
  COMBOBOX: 4,
  LISTBOX: 5,
  TEXTFIELD: 6,
  SIGNATURE: 7,
} as const;
export type FieldType = (typeof FIELD)[keyof typeof FIELD];

export const FIELD_FLAG = {
  READONLY: 1,
  REQUIRED: 2,
  NOEXPORT: 4,
  MULTILINE: 1 << 12,
  PASSWORD: 1 << 13,
  NOTOGGLETOOFF: 1 << 14,
  RADIO: 1 << 15,
  PUSHBUTTON: 1 << 16,
  COMBO: 1 << 17,
  EDIT: 1 << 18,
  MULTISELECT: 1 << 21,
  COMB: 1 << 24,
} as const;

const DA_FONT: Record<Base14, number> = {
  Courier: 0,
  'Courier-Bold': 1,
  Helvetica: 4,
  'Helvetica-Bold': 5,
  'Helvetica-Oblique': 7,
  'Times-Roman': 8,
  'Times-Bold': 9,
  'Times-Italic': 11,
};
/** PDFium's FPDF_ANNOT_AACTION_* event codes. */
export const AACTION = { KEYSTROKE: 12, FORMAT: 13, VALIDATE: 14, CALCULATE: 15 } as const;
const MK_BORDER = 0;
const MK_BACKGROUND = 1;

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface FieldOption {
  label: string;
  selected: boolean;
}

export interface FormField {
  /** Annotation index on the page. */
  index: number;
  name: string;
  type: FieldType;
  rect: Rect;
  /** Tooltip (/TU). */
  alternateName: string;
  value: string;
  flags: number;
  readOnly: boolean;
  required: boolean;
  /** Check boxes / radio buttons. */
  checked?: boolean;
  exportValue?: string;
  options?: FieldOption[];
  fontSize?: number;
  textColor?: RGB;
  borderColor: RGB | null;
  backgroundColor: RGB | null;
  maxLen?: number;
}

export interface FieldSpec {
  type: FieldType;
  rect: Rect;
  name?: string;
  alternateName?: string;
  value?: string;
  options?: string[];
  flags?: number;
  fontSize?: number;
  font?: Base14;
  textColor?: RGB;
  borderColor?: RGB | null;
  backgroundColor?: RGB | null;
  borderWidth?: number;
  maxLen?: number;
  /** Export value of a check box / radio button (default "Yes"). */
  exportValue?: string;
}

export interface FieldPatch {
  name?: string;
  alternateName?: string;
  options?: string[];
  flags?: number;
  fontSize?: number;
  textColor?: RGB;
  borderColor?: RGB | null;
  backgroundColor?: RGB | null;
  rect?: Rect;
  maxLen?: number;
}

function str(doc: PdfDocument, annot: number, key: string): string {
  return readUtf16(doc.m, (buf, len) => doc.m.FPDFAnnot_GetStringValue(annot, key, buf, len));
}

export function fieldScript(doc: PdfDocument, annot: number, event: number): string {
  const m = doc.m;
  return readUtf16(m, (buf, len) =>
    m.FPDFAnnot_GetFormAdditionalActionJavaScript(doc.form, annot, event, buf, len),
  ).trim();
}

/** Keep a font resource in /DA when zero asks PDFium to size the text automatically. */
function setDefaultAppearance(
  doc: PdfDocument,
  annot: number,
  font: number,
  size: number,
  color: RGB,
): void {
  const m = doc.m;
  // The extension omits Tf for size zero. Seed the resource with a positive
  // size, then retain that resource in the valid auto-size declaration.
  m.EPDFAnnot_SetDefaultAppearance(annot, font, size === 0 ? 1 : size, color.r, color.g, color.b);
  if (size === 0) {
    const appearance = str(doc, annot, 'DA').replace(/(\/\S+)\s+1\s+Tf\b/, '$1 0 Tf');
    withUtf16(m, appearance, (ptr) => m.FPDFAnnot_SetStringValue(annot, 'DA', ptr));
  }
}

function readMk(doc: PdfDocument, annot: number, slot: number): RGB | null {
  const m = doc.m;
  return withAlloc(m, 12, (p) =>
    m.EPDFAnnot_GetMKColor(annot, slot, p, p + 4, p + 8)
      ? { r: readI32(m, p), g: readI32(m, p + 4), b: readI32(m, p + 8) }
      : null,
  );
}

function setMk(doc: PdfDocument, annot: number, slot: number, c: RGB | null | undefined): void {
  if (c === undefined) return;
  if (c === null) doc.m.EPDFAnnot_ClearMKColor(annot, slot);
  else doc.m.EPDFAnnot_SetMKColor(annot, slot, c.r & 255, c.g & 255, c.b & 255);
}

function readField(doc: PdfDocument, annot: number, index: number): FormField {
  const m = doc.m;
  const form = doc.form;
  const type = m.FPDFAnnot_GetFormFieldType(form, annot) as FieldType;
  const flags = m.FPDFAnnot_GetFormFieldFlags(form, annot);
  const field: FormField = {
    index,
    name: readUtf16(m, (b, l) => m.FPDFAnnot_GetFormFieldName(form, annot, b, l)),
    type,
    rect: readAnnotRect(doc, annot),
    alternateName:
      doc.fieldTooltip(m.EPDFAnnot_GetFormFieldObjectNumber(form, annot)) ??
      (readUtf16(m, (b, l) => m.FPDFAnnot_GetFormFieldAlternateName(form, annot, b, l)) ||
        str(doc, annot, 'TU')),
    value: readUtf16(m, (b, l) => m.EPDFAnnot_GetFormFieldRawValue(form, annot, b, l)),
    flags,
    readOnly: (flags & FIELD_FLAG.READONLY) !== 0,
    required: (flags & FIELD_FLAG.REQUIRED) !== 0,
    borderColor: readMk(doc, annot, MK_BORDER),
    backgroundColor: readMk(doc, annot, MK_BACKGROUND),
  };
  if (type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON) {
    field.checked = m.FPDFAnnot_IsChecked(form, annot);
    field.exportValue = buttonState(doc, annot) || buttonValue(doc, annot);
  }
  if (type === FIELD.COMBOBOX || type === FIELD.LISTBOX) {
    const n = m.FPDFAnnot_GetOptionCount(form, annot);
    const options: FieldOption[] = [];
    for (let i = 0; i < n; i++) {
      options.push({
        label: readUtf16(m, (b, l) => m.FPDFAnnot_GetOptionLabel(form, annot, i, b, l)),
        selected: m.FPDFAnnot_IsOptionSelected(form, annot, i),
      });
    }
    field.options = options;
    const shown = options.find((option) => option.selected)?.label;
    if (type === FIELD.COMBOBOX && shown !== undefined && shown !== field.value) {
      field.exportValue = field.value;
      field.value = shown;
    }
  }
  if (type === FIELD.TEXTFIELD || type === FIELD.COMBOBOX || type === FIELD.LISTBOX) {
    withAlloc(m, 4, (p) => {
      if (m.FPDFAnnot_GetFontSize(form, annot, p)) field.fontSize = readF32(m, p);
    });
    withAlloc(m, 12, (p) => {
      if (m.FPDFAnnot_GetFontColor(form, annot, p, p + 4, p + 8))
        field.textColor = { r: readI32(m, p), g: readI32(m, p + 4), b: readI32(m, p + 8) };
    });
  }
  if (type === FIELD.TEXTFIELD) {
    withAlloc(m, 4, (p) => {
      if (m.FPDFAnnot_GetNumberValue(annot, 'MaxLen', p)) field.maxLen = readF32(m, p);
    });
  }
  return field;
}

/** An operator that paints a path, a text, a picture or a form. */
const PAINTS = /(?<![\w/])(?:[fFsS]|[fbB]\*?|T[jJ]|['"]|Do|sh|EI)(?!\S)/;

/** The state a button stores when it is on. */
const buttonState = (doc: PdfDocument, annot: number): string =>
  readUtf16(doc.m, (b, l) => doc.m.EPDFAnnot_GetButtonExportValue(annot, b, l));

/** The value a button is ticked by: from `/Opt`, where Acrobat keeps it with 0, 1, 2 as states. */
const buttonValue = ({ m, form }: PdfDocument, annot: number): string =>
  readUtf16(m, (b, l) => m.FPDFAnnot_GetFormFieldExportValue(form, annot, b, l));

/** What form data says for a button that is on. */
export const buttonExport = (doc: PdfDocument, pageIndex: number, index: number): string =>
  withWidget(
    doc,
    pageIndex,
    index,
    (annot) => buttonValue(doc, annot) || buttonState(doc, annot) || 'Yes',
  );

/** What the file holds for a field that is no button: a drop-down shows a label for it. */
export const storedValue = (field: FormField): string =>
  field.type === FIELD.COMBOBOX ? (field.exportValue ?? field.value) : field.value;

/** Widgets on a page as form fields. */
export function readFields(doc: PdfDocument, pageIndex: number): FormField[] {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const out: FormField[] = [];
  const n = m.FPDFPage_GetAnnotCount(page);
  for (let i = 0; i < n; i++) {
    const annot = m.FPDFPage_GetAnnot(page, i);
    if (!annot) continue;
    try {
      if (m.FPDFAnnot_GetSubtype(annot) === ANNOT.WIDGET) out.push(readField(doc, annot, i));
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
  }
  return out;
}

export function allFields(doc: PdfDocument): { pageIndex: number; field: FormField }[] {
  const out: { pageIndex: number; field: FormField }[] = [];
  for (let p = 0; p < doc.pageCount; p++)
    for (const field of readFields(doc, p)) out.push({ pageIndex: p, field });
  return out;
}

function withWidget<T>(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  fn: (annot: number) => T,
): T {
  const page = doc.page(pageIndex);
  const annot = doc.m.FPDFPage_GetAnnot(page, index);
  if (!annot) throw new PdfError('NOT_FOUND', `No annotation ${index}`);
  try {
    if (doc.m.FPDFAnnot_GetSubtype(annot) !== ANNOT.WIDGET)
      throw new PdfError('INVALID_ARGUMENT', `Annotation ${index} is not a form field`);
    return fn(annot);
  } finally {
    doc.m.FPDFPage_CloseAnnot(annot);
  }
}

/** What a field shows on its page, as text; '' for a hidden one, a password or a button. */
export function shownText(doc: PdfDocument, pageIndex: number, field: FormField): string {
  const { index, type, flags, checked, options = [], value } = field;
  return withWidget(doc, pageIndex, index, (annot) => {
    // Invisible, Hidden and NoView
    if (doc.m.FPDFAnnot_GetFlags(annot) & (1 | 2 | 32)) return '';
    // the Office converter's marks
    if (type === FIELD.CHECKBOX) return checked ? '☒' : '☐';
    if (type === FIELD.RADIOBUTTON) return checked ? '◉' : '○';
    if (type === FIELD.LISTBOX)
      return options.flatMap((option) => (option.selected ? option.label : [])).join('\n');
    if (type === FIELD.COMBOBOX) return value;
    if (type !== FIELD.TEXTFIELD || flags & FIELD_FLAG.PASSWORD) return '';
    return formattedValue(value, fieldScript(doc, annot, AACTION.FORMAT));
  });
}

function setOptions(doc: PdfDocument, annot: number, options: string[]): void {
  const m = doc.m;
  if (options.length === 0) return;
  const ptrs = options.map((label) => {
    const buf = new Uint8Array((label.length + 1) * 2);
    const view = new DataView(buf.buffer);
    for (let i = 0; i < label.length; i++) view.setUint16(i * 2, label.charCodeAt(i), true);
    const ptr = (m.pdfium.wasmExports as unknown as { malloc: (n: number) => number }).malloc(
      buf.length,
    );
    new Uint8Array(
      (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
    ).set(buf, ptr);
    return ptr;
  });
  const arr = (m.pdfium.wasmExports as unknown as { malloc: (n: number) => number }).malloc(
    ptrs.length * 4,
  );
  const view = new DataView(
    (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
  );
  ptrs.forEach((p, i) => view.setUint32(arr + i * 4, p, true));
  try {
    if (!m.EPDFAnnot_SetFormFieldOptions(doc.form, annot, arr, ptrs.length))
      throw new PdfError('INTERNAL', 'EPDFAnnot_SetFormFieldOptions failed');
  } finally {
    free(m, arr);
    for (const p of ptrs) free(m, p);
  }
}

let fieldCounter = 0;

/** A unique default field name ("Text1", "Check2" …) not used in the document. */
function suggestFieldName(doc: PdfDocument, type: FieldType): string {
  const prefix = {
    1: 'Button',
    2: 'Check',
    3: 'Radio',
    4: 'Combo',
    5: 'List',
    6: 'Text',
    7: 'Signature',
    0: 'Field',
  }[type];
  const taken = new Set(allFields(doc).map((f) => f.field.name));
  let n = ++fieldCounter;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/**
 * The full name a field of `type` gets when `typed` is asked for it in `group` (`addr.`), or a
 * refusal: readers show one value in two fields of one name, and take a field named as a group for
 * the group. The buttons of a radio group share their name. A dot parts a group from its field, and
 * PDFium cannot make groups.
 */
export function freeName(
  doc: PdfDocument,
  typed: string,
  type: FieldType,
  group = '',
  own = '',
): string {
  const part = typed.startsWith(group) ? typed.slice(group.length) : typed;
  const name = group + part;
  if (typed === own || name === own) return own;
  if (!part || part.includes('.'))
    throw new PdfError('NAME_DOT', 'A field name cannot hold a dot: groups cannot be made here');
  const taken = ({ field }: { field: FormField }) =>
    (field.name === name && !(type === FIELD.RADIOBUTTON && field.type === type)) ||
    (field.name !== own && field.name.startsWith(`${name}.`));
  if (allFields(doc).some(taken))
    throw new PdfError(
      'NAME_TAKEN',
      `Another field or group is already named "${name}"; only radio buttons share a name`,
      name,
    );
  return name;
}

/** The full name a field gets when it is renamed to `typed`, and the group it stays in. */
export function renamedTo(doc: PdfDocument, pageIndex: number, index: number, typed: string) {
  const [{ name, type }, num] = withWidget(doc, pageIndex, index, (annot) => [
    readField(doc, annot, index),
    fieldOf(doc, annot),
  ]);
  // a name can hold a dot without a group, as other programs and earlier versions wrote it
  const field =
    name.includes('.') && num
      ? readCanonicalPdf(doc.saveWithoutSecurity()).object(num).value
      : undefined;
  const group = field && get(field, 'Parent') ? name.slice(0, name.lastIndexOf('.') + 1) : '';
  return { name: freeName(doc, typed.trim(), type, group, name), group };
}

/**
 * The form environment lists a page's widgets once, when the page loads: until this is done a
 * list created since then cannot take focus, nor a button be seen as on.
 */
function rebuildPageView({ m, form }: PdfDocument, page: number): void {
  m.FORM_OnBeforeClosePage(page, form);
  m.FORM_OnAfterLoadPage(page, form);
}

/** Create a widget + field on a page. Returns the annotation index. */
export function createField(doc: PdfDocument, pageIndex: number, spec: FieldSpec): number {
  const m = doc.m;
  const page = doc.page(pageIndex);
  if (!doc.form) throw new PdfError('INTERNAL', 'No form environment');
  if (spec.type === FIELD.SIGNATURE) {
    // PDFium cannot author signature fields; `engine/sign` writes them as a raw revision.
    throw new PdfError('UNSUPPORTED', 'Signature fields are created through the signing module');
  }
  const given = spec.name?.trim();
  const name = given ? freeName(doc, given, spec.type) : suggestFieldName(doc, spec.type);
  const annot = withUtf16(m, name, (ptr) =>
    m.EPDFPage_CreateFormField(page, doc.form, spec.type, ptr),
  );
  if (!annot) throw new PdfError('INTERNAL', `Cannot create field of type ${spec.type}`);
  try {
    writeAnnotRect(doc, annot, spec.rect);
    // EmbedPDF names a toggle's "on" appearance state after /NM, which makes
    // the annotation name double as the export value.
    const isToggle = spec.type === FIELD.CHECKBOX || spec.type === FIELD.RADIOBUTTON;
    withUtf16(m, isToggle ? spec.exportValue?.trim() || 'Yes' : newAnnotName(), (p) =>
      m.FPDFAnnot_SetStringValue(annot, 'NM', p),
    );
    m.FPDFAnnot_SetFlags(annot, 4);
    let flags = spec.flags ?? 0;
    if (spec.type === FIELD.RADIOBUTTON) flags |= FIELD_FLAG.RADIO | FIELD_FLAG.NOTOGGLETOOFF;
    if (spec.type === FIELD.COMBOBOX) flags |= FIELD_FLAG.COMBO;
    if (spec.type === FIELD.PUSHBUTTON) flags |= FIELD_FLAG.PUSHBUTTON;
    m.FPDFAnnot_SetFormFieldFlags(doc.form, annot, flags);
    if (spec.alternateName)
      doc.setFieldTooltip(
        m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, annot),
        spec.alternateName,
      );
    m.EPDFAnnot_SetBorderStyle(annot, 1, spec.borderWidth ?? 1);
    setMk(
      doc,
      annot,
      MK_BORDER,
      spec.borderColor === undefined ? { r: 0, g: 0, b: 0 } : spec.borderColor,
    );
    setMk(
      doc,
      annot,
      MK_BACKGROUND,
      spec.backgroundColor === undefined ? null : spec.backgroundColor,
    );
    if (
      spec.type === FIELD.TEXTFIELD ||
      spec.type === FIELD.COMBOBOX ||
      spec.type === FIELD.LISTBOX ||
      spec.type === FIELD.PUSHBUTTON
    ) {
      const tc = spec.textColor ?? { r: 0, g: 0, b: 0 };
      setDefaultAppearance(doc, annot, DA_FONT[spec.font ?? 'Helvetica'], spec.fontSize ?? 0, tc);
    }
    if (spec.type === FIELD.TEXTFIELD && spec.maxLen)
      m.EPDFAnnot_SetNumberValue(annot, 'MaxLen', spec.maxLen);
    if (spec.options?.length && (spec.type === FIELD.COMBOBOX || spec.type === FIELD.LISTBOX))
      setOptions(doc, annot, spec.options);
    if (spec.type === FIELD.PUSHBUTTON)
      withUtf16(m, spec.value ?? name, (p) => m.FPDFAnnot_SetStringValue(annot, 'CA', p));
    if (isToggle) {
      const on = spec.exportValue?.trim() || 'Yes';
      m.EPDFAnnot_GenerateFormFieldAP(annot);
      if (spec.value === on) setValue(doc, annot, on);
    } else if (spec.value !== undefined && spec.type !== FIELD.PUSHBUTTON)
      setValue(doc, annot, spec.value);
    drawField(doc, pageIndex, annot, true);
    rebuildPageView(doc, page);
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

export function updateField(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  patch: FieldPatch,
): void {
  const m = doc.m;
  const renamed = patch.name?.trim() ? renamedTo(doc, pageIndex, index, patch.name) : null;
  withWidget(doc, pageIndex, index, (annot) => {
    const { name } = readField(doc, annot, index);
    if (patch.alternateName !== undefined)
      doc.setFieldTooltip(
        m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, annot),
        patch.alternateName,
      );
    if (patch.flags !== undefined) m.FPDFAnnot_SetFormFieldFlags(doc.form, annot, patch.flags);
    if (patch.options) setOptions(doc, annot, patch.options);
    if (patch.fontSize !== undefined || patch.textColor !== undefined) {
      const cur = defaultAppearance(doc, annot);
      const c = patch.textColor ?? cur?.color ?? { r: 0, g: 0, b: 0 };
      setDefaultAppearance(
        doc,
        annot,
        cur && cur.font >= 0 ? cur.font : DA_FONT.Helvetica,
        patch.fontSize ?? cur?.size ?? 0,
        c,
      );
    }
    setMk(doc, annot, MK_BORDER, patch.borderColor);
    setMk(doc, annot, MK_BACKGROUND, patch.backgroundColor);
    if (patch.maxLen !== undefined) m.EPDFAnnot_SetNumberValue(annot, 'MaxLen', patch.maxLen);
    if (patch.rect) writeAnnotRect(doc, annot, patch.rect);
    drawField(doc, pageIndex, annot, !!patch.options);
    // Renaming invalidates the form environment's field lookup until the
    // document is reloaded, so it must come last.
    if (renamed && renamed.name !== name)
      withUtf16(m, renamed.name.slice(renamed.group.length), (p) =>
        m.EPDFAnnot_SetFormFieldName(doc.form, annot, p),
      );
  });
}

/** The object number of the field `annot` is a widget of, or 0. */
const fieldOf = (doc: PdfDocument, annot: number): number =>
  doc.m.FPDFAnnot_GetSubtype(annot) === ANNOT.WIDGET
    ? doc.m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, annot)
    : 0;

/** Reads the export values of a list's options (`/Opt`), in order: PDFium gives the labels only. */
export function optionReader(doc: PdfDocument) {
  let pdf: CanonicalPdf | undefined;
  return (pageIndex: number, index: number): string[] => {
    const num = withWidget(doc, pageIndex, index, (annot) => fieldOf(doc, annot));
    if (!num) return [];
    const of = (pdf ??= readCanonicalPdf(doc.saveWithoutSecurity()));
    let holder: Value | undefined = of.object(num).value;
    for (let depth = 0; depth < 32 && holder && !get(holder, 'Opt'); depth++)
      holder = resolveValue(of, get(holder, 'Parent'));
    const list = resolveValue(of, holder && get(holder, 'Opt'));
    if (list?.kind !== 'array') return [];
    return list.items.map((item) => {
      const option = resolveValue(of, item);
      const value = option?.kind === 'array' ? resolveValue(of, option.items[0]) : option;
      return value && isText(value) ? readText(value) : '';
    });
  };
}

/** Every widget of a field, which a form may repeat on several pages; each is open for its turn. */
function* widgetsOf(doc: PdfDocument, field: number) {
  const m = doc.m;
  for (let pageIndex = 0; pageIndex < doc.pageCount; pageIndex++) {
    const page = doc.page(pageIndex);
    for (let i = m.FPDFPage_GetAnnotCount(page) - 1; i >= 0; i--) {
      const annot = m.FPDFPage_GetAnnot(page, i);
      try {
        if (fieldOf(doc, annot) === field) yield { annot, pageIndex };
      } finally {
        m.FPDFPage_CloseAnnot(annot);
      }
    }
  }
}

const setValue = (doc: PdfDocument, annot: number, value: string): boolean =>
  withUtf16(doc.m, value, (p) => doc.m.EPDFAnnot_SetFormFieldValue(doc.form, annot, p));

/** Draw one widget as its format shows it; `typed`: what it shows is new, not from the file. */
function drawField(doc: PdfDocument, pageIndex: number, annot: number, typed: boolean): void {
  const m = doc.m;
  const field = readField(doc, annot, 0);
  const { type, flags, options = [], fontSize } = field;
  // Without font resources PDFium reports success but leaves the old drawing in place.
  if (type === FIELD.TEXTFIELD) withUtf16(m, '', (p) => m.FPDFAnnot_SetAP(annot, 0, p));
  m.EPDFAnnot_GenerateFormFieldAP(annot);
  if (field.value && type === FIELD.TEXTFIELD && !/^BT$/m.test(appearanceOf(doc, annot))) {
    const color = field.textColor ?? { r: 0, g: 0, b: 0 };
    setDefaultAppearance(doc, annot, DA_FONT.Helvetica, fontSize ?? 0, color);
    m.EPDFAnnot_GenerateFormFieldAP(annot);
  }
  let value =
    type === FIELD.TEXTFIELD && !(flags & FIELD_FLAG.PASSWORD)
      ? formattedValue(field.value, fieldScript(doc, annot, AACTION.FORMAT))
      : field.value;
  const comb = !!(flags & FIELD_FLAG.COMB);
  // the limit counts what is typed, not what the format draws
  const limit = value !== field.value && !comb ? field.maxLen : undefined;
  const note = { pageIndex, size: fontSize ?? 0, typed };
  const render = (target: number, text: string) => {
    if (limit) m.EPDFAnnot_SetNumberValue(target, 'MaxLen', Math.max(limit, text.length));
    setValue(doc, target, text);
    m.EPDFAnnot_GenerateFormFieldAP(target);
    setValue(doc, target, storedValue(field));
    if (limit) m.EPDFAnnot_SetNumberValue(target, 'MaxLen', limit);
  };
  if (value !== storedValue(field)) render(annot, value);
  // cut all the same: a comb has no more cells, or the limit is one the field inherits
  if (
    value !== field.value &&
    (comb || !/\P{ASCII}/u.test(value)) &&
    !drawnFully(appearanceOf(doc, annot), value)
  ) {
    value = field.value;
    render(annot, value);
  }
  if (type === FIELD.LISTBOX) {
    const rows = appearanceOf(doc, annot).match(/^BT$/gm)?.length ?? 0;
    const top = withAlloc(m, 4, (p) =>
      m.FPDFAnnot_GetNumberValue(annot, 'TI', p) ? readF32(m, p) : 0,
    );
    const text = options.slice(top, top + rows).map((option) => option.label);
    noteUndrawnText(doc, annot, { ...note, text, layout: 'rows', render });
  } else if (
    type === FIELD.COMBOBOX ||
    (type === FIELD.TEXTFIELD && !(flags & FIELD_FLAG.PASSWORD))
  ) {
    const layout =
      type === FIELD.COMBOBOX
        ? 'line'
        : flags & FIELD_FLAG.MULTILINE
          ? 'lines'
          : comb
            ? 'comb'
            : 'line';
    noteUndrawnText(doc, annot, { ...note, text: value, layout, render });
  }
}

function needsTick(doc: PdfDocument, field: FormField, annot: number) {
  // A single normal stream has no on-state name. PDFium can report a stream key
  // such as BBox instead, so recover a lone button from its stored value.
  const selected =
    field.checked ||
    (field.value &&
      field.value !== 'Off' &&
      str(doc, annot, 'AS') !== 'Off' &&
      (field.value === field.exportValue ||
        doc.m.FPDFAnnot_GetFormControlCount(doc.form, annot) === 1));
  return selected && !PAINTS.test(appearanceOf(doc, annot));
}

/** Draw what every field shows, except in those with text still to be drawn. */
export function redrawFields(doc: PdfDocument): void {
  const drawn = new Set<number>([FIELD.TEXTFIELD, FIELD.COMBOBOX, FIELD.LISTBOX]);
  for (const { pageIndex, field } of allFields(doc))
    withWidget(doc, pageIndex, field.index, (annot) => {
      if (drawn.has(field.type) && !doc.undrawnText.has(doc.m.EPDFAnnot_GetObjectNumber(annot)))
        drawField(doc, pageIndex, annot, false);
      // without its empty drawing a reader still draws the tick; PDFium's own would rename the value
      if (field.type === FIELD.CHECKBOX && needsTick(doc, field, annot))
        doc.m.FPDFAnnot_SetAP(annot, 0, 0);
    });
}

/** Draw a field's value in every widget that shows it. */
function redrawField(doc: PdfDocument, pageIndex: number, annot: number, typed: boolean): void {
  const m = doc.m;
  const field = fieldOf(doc, annot);
  const shared = field && m.FPDFAnnot_GetFormControlCount(doc.form, annot) > 1;
  for (const widget of shared ? widgetsOf(doc, field) : [{ annot, pageIndex }])
    drawField(doc, widget.pageIndex, widget.annot, typed);
}

/** What a fill may give: a number is stored as it is, a text as a person types it. */
export type FieldInput = string | number | boolean | string[];

/** `value` as typed into a text field: see `typedNumber`. One that is not changed stays. */
export function typedValue(doc: PdfDocument, pageIndex: number, index: number, value: FieldInput) {
  if (typeof value === 'number') return String(value);
  return withWidget(doc, pageIndex, index, (annot) => {
    const field = readField(doc, annot, index);
    if (typeof value !== 'string' || field.type !== FIELD.TEXTFIELD || value === field.value)
      return value;
    return typedNumber(value, fieldScript(doc, annot, AACTION.FORMAT));
  });
}

/**
 * Fill a field, in every widget that shows it. Text/combo: the string; check box/radio:
 * `true`/`false` (or the export value); list box: the selected labels. A drop-down takes the
 * label or the export value; `stored` says that the export value goes first, as in a file.
 */
export function setFieldValue(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  value: string | boolean | string[],
  stored = false,
): void {
  const m = doc.m;
  withWidget(doc, pageIndex, index, (annot) => {
    const type = m.FPDFAnnot_GetFormFieldType(doc.form, annot);
    let text: string;
    const has = (is: (option: FieldOption) => boolean) =>
      type === FIELD.COMBOBOX && !!readField(doc, annot, index).options?.some(is);
    // an option is selected when the value set is its export value
    const exported =
      stored && setValue(doc, annot, String(value)) && has((option) => option.selected);
    const chosen = !exported && has((option) => option.label === value);
    if (type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON) {
      const on = buttonValue(doc, annot) || buttonState(doc, annot) || 'Yes';
      text = value === true ? on : value === false ? 'Off' : String(value);
    } else if (chosen || (Array.isArray(value) && type === FIELD.LISTBOX)) {
      // The value setter takes one string, which a multi-select list refuses; the form
      // environment writes /V as an array with matching /I, as a click in Acrobat does. For a
      // drop-down it stores the export value of the label.
      const page = doc.page(pageIndex);
      if (!m.FORM_SetFocusedAnnot(doc.form, annot))
        throw new PdfError('INTERNAL', 'FORM_SetFocusedAnnot failed');
      try {
        for (let i = 0; i < m.FPDFAnnot_GetOptionCount(doc.form, annot); i++) {
          const label = readUtf16(m, (b, l) =>
            m.FPDFAnnot_GetOptionLabel(doc.form, annot, i, b, l),
          );
          const on = Array.isArray(value) ? value.includes(label) : value === label;
          if (on || !chosen) m.FORM_SetIndexSelected(doc.form, page, i, on);
        }
      } finally {
        m.FORM_ForceToKillFocus(doc.form);
      }
      redrawField(doc, pageIndex, annot, false);
      return;
    } else if (Array.isArray(value)) {
      text = value.join('\n');
    } else {
      text = String(value);
    }
    if (!setValue(doc, annot, text))
      throw new PdfError('INTERNAL', 'EPDFAnnot_SetFormFieldValue failed');
    // the setter ticks the first button that has the value; a press of Space ticks this one
    if (value === true && !m.FPDFAnnot_IsChecked(doc.form, annot)) {
      // which a read-only field does not take
      const flags = m.FPDFAnnot_GetFormFieldFlags(doc.form, annot);
      const locked = (flags & 1) !== 0;
      if (locked) m.FPDFAnnot_SetFormFieldFlags(doc.form, annot, flags & ~1);
      if (m.FORM_SetFocusedAnnot(doc.form, annot))
        m.FORM_OnChar(doc.form, doc.page(pageIndex), 32, 0);
      m.FORM_ForceToKillFocus(doc.form);
      if (locked) m.FPDFAnnot_SetFormFieldFlags(doc.form, annot, flags);
    }
    // a lone drawing has no state to switch to, and only a button that is on is switched off
    if (
      text === 'Off' &&
      type === FIELD.CHECKBOX &&
      m.FPDFAnnot_GetFormControlCount(doc.form, annot) === 1 &&
      !['', 'Off'].includes(readField(doc, annot, index).value)
    ) {
      m.FPDFAnnot_SetAP(annot, 0, 0);
      m.EPDFAnnot_GenerateFormFieldAP(annot);
      setValue(doc, annot, buttonState(doc, annot));
      setValue(doc, annot, text);
    }
    if (type !== FIELD.CHECKBOX && type !== FIELD.RADIOBUTTON)
      return redrawField(doc, pageIndex, annot, true);
    // PDFium has switched the state of the group's buttons: each shows the file's own drawing for
    // it, unless a ticked one's paints nothing
    const on = m.FPDFAnnot_IsChecked(doc.form, annot);
    if (!buttonState(doc, annot) || (on && !PAINTS.test(appearanceOf(doc, annot))))
      m.EPDFAnnot_GenerateFormFieldAP(annot);
  });
}

/**
 * `purge` drops the widget and, when no other widget shares it, its field from the saved
 * file: PDFium only takes the widget off the page, leaving the value in /AcroForm/Fields.
 * It forces a full rewrite, so a signed document passes false.
 */
export function deleteField(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  purge = true,
): void {
  const m = doc.m;
  const [widget, field] = withWidget(
    doc,
    pageIndex,
    index,
    (annot) => [m.EPDFAnnot_GetObjectNumber(annot), fieldOf(doc, annot)] as const,
  );
  if (!m.FPDFPage_RemoveAnnot(doc.page(pageIndex), index))
    throw new PdfError('NOT_FOUND', `No annotation ${index}`);
  if (!purge) return;
  const [other] = field ? widgetsOf(doc, field) : [];
  doc.excludeRedactedObjects(field && !other ? [widget, field] : [widget]);
}

/** `Signature<n>`, free in the document: two fields of one name are one logical field. */
export function freeSignatureName(doc: PdfDocument): string {
  const taken = new Set(allFields(doc).map(({ field }) => field.name));
  let n = 1;
  while (taken.has(`Signature${n}`)) n++;
  return `Signature${n}`;
}

/** Clear every field's value. */
export function resetFields(doc: PdfDocument): void {
  for (const { pageIndex, field } of allFields(doc)) {
    if (field.type === FIELD.PUSHBUTTON || field.type === FIELD.SIGNATURE) continue;
    const toggle = field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON;
    const list = field.type === FIELD.LISTBOX;
    setFieldValue(doc, pageIndex, field.index, toggle ? false : list ? [] : '');
  }
}

/**
 * Bake the form fields into the page content; comments stay (pdf-form-filling.md, Flatten). With
 * `copies`, only those of these pages, whose boxes are copies of fields that stay.
 */
export async function flattenForms(doc: PdfDocument, copies?: readonly number[]): Promise<void> {
  const m = doc.m;
  const flattened = (copies ? [] : allFields(doc)).flatMap(({ pageIndex, field }) =>
    withWidget(doc, pageIndex, field.index, (annot) => [
      m.EPDFAnnot_GetObjectNumber(annot),
      m.EPDFAnnot_GetFormFieldObjectNumber(doc.form, annot),
    ]),
  );
  // the bare values that PDFium draws on opening a form with /NeedAppearances get their formats
  if (!copies && doc.keepAppearances()) redrawFields(doc);
  await drawUndrawnText(doc);
  const appearances = await PdfDocument.open(doc.saveWithoutSecurity());
  try {
    // the open document's own fields stay as they are, so only what the copies show gets its formats
    if (copies && appearances.keepAppearances()) redrawFields(appearances);
    for (const { pageIndex, field } of allFields(appearances)) {
      if (field.type !== FIELD.CHECKBOX && field.type !== FIELD.RADIOBUTTON) continue;
      withWidget(appearances, pageIndex, field.index, (annot) => {
        if (needsTick(appearances, field, annot))
          setFieldValue(appearances, pageIndex, field.index, true);
      });
    }
    for (const p of copies ?? Array(doc.pageCount).keys()) flattenPageWidgets(doc, appearances, p);
  } finally {
    appearances.dispose();
  }
  // PDFium leaves the fields and their values in /AcroForm; dropping them needs a full
  // rewrite, which would break a signed file's signatures
  if (!copies && !m.FPDF_GetSignatureCount(doc.handle)) doc.excludeRedactedObjects(flattened);
}

/** Build a rectangle placement helper used by the UI when placing new fields. */
export function defaultFieldRect(type: FieldType, x: number, y: number, pageWidth: number): Rect {
  const w =
    type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON ? 14 : Math.min(160, pageWidth * 0.3);
  const h =
    type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON
      ? 14
      : type === FIELD.LISTBOX
        ? 60
        : type === FIELD.SIGNATURE
          ? 40
          : 22;
  return { left: x, bottom: y - h, right: x + w, top: y };
}
