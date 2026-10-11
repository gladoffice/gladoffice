// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from './document';
import { FIELD, readFields } from './forms';
import { ANNOT, createAnnotation, deleteAnnotation } from './annots';
import type { Rect } from './links';
import type { ImageSource } from './objects';
import { readPermissions, isOwnerUnlocked } from './security';
import { readUtf16, withUtf16 } from './memory';
import { get, readCanonicalPdf, type CanonicalPdf, type Value } from '../pdfdoc/compact';

const ASSOCIATION = 'GladOfficeVisualSignature';
export interface SignatureFieldTarget {
  pageIndex: number;
  index: number;
  objectNumber: number;
  name: string;
  rect: Rect;
}

function stringValue(doc: PdfDocument, annot: number): string {
  return readUtf16(doc.m, (buffer, length) =>
    doc.m.FPDFAnnot_GetStringValue(annot, ASSOCIATION, buffer, length),
  );
}

export type SignatureFieldValueStatus = 'empty' | 'present' | 'unreadable';

const snapshots = new WeakMap<PdfDocument, CanonicalPdf>();

/**
 * PDFium exposes linked annotations only; plain field parents need structural
 * reading. The canonical copy is read once per document: field values change only
 * through an operation that installs a new PdfDocument. Never adopt it into the editor.
 */
export function fieldSnapshot(doc: PdfDocument): CanonicalPdf {
  let pdf = snapshots.get(doc);
  if (!pdf) {
    pdf = readCanonicalPdf(doc.save());
    snapshots.set(doc, pdf);
  }
  return pdf;
}

const isNull = (value: Value) => value.kind === 'atom' && value.raw === 'null';

export function resolveValue(pdf: CanonicalPdf, value: Value | undefined): Value | undefined {
  const seen = new Set<number>();
  while (value?.kind === 'ref') {
    if (seen.has(value.num)) return undefined;
    seen.add(value.num);
    const object = pdf.object(value.num);
    if (object.gen !== value.gen) return undefined;
    value = object.value;
  }
  return value;
}

/**
 * The /V a field object has or inherits from its nearest ancestor: null when there
 * is none, undefined when the field chain cannot be read.
 */
export function inheritedFieldValue(
  pdf: CanonicalPdf,
  objectNumber: number,
): Value | null | undefined {
  let dictionary: Value | undefined = pdf.object(objectNumber).value;
  const seen = new Set<Value>();
  for (let depth = 0; depth < 32; depth++) {
    dictionary = resolveValue(pdf, dictionary);
    if (dictionary?.kind !== 'dict' || seen.has(dictionary)) return undefined;
    seen.add(dictionary);
    const value = get(dictionary, 'V');
    if (value && !isNull(value)) return resolveValue(pdf, value);
    dictionary = get(dictionary, 'Parent');
    if (!dictionary || isNull(dictionary)) return null;
  }
  return undefined;
}

function parentValueStatus(doc: PdfDocument, objectNumber: number): SignatureFieldValueStatus {
  try {
    const value = inheritedFieldValue(fieldSnapshot(doc), objectNumber);
    return value === undefined ? 'unreadable' : value === null ? 'empty' : 'present';
  } catch {
    /* Unreadable field ancestry cannot safely accept a visual mark. */
    return 'unreadable';
  }
}

/** Inspect /V without treating a visual stamp as a cryptographic signature. */
function valueStatus(doc: PdfDocument, widget: number): SignatureFieldValueStatus {
  const m = doc.m;
  const type = m.FPDFAnnot_GetValueType(widget, 'V');
  if (type !== 0 && type !== 8) return 'present';
  const parentType = m.FPDFAnnot_GetValueType(widget, 'Parent');
  if (parentType === 0 || parentType === 8) return 'empty';
  // GetLinkedAnnot rejects ordinary field dictionaries. Read the canonical
  // snapshot from this widget instead; never adopt that snapshot into the editor.
  return parentValueStatus(doc, m.EPDFAnnot_GetObjectNumber(widget));
}

/** Value presence only, not certificate validity or digital-signature completion. */
export function signatureFieldValueStatus(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
): SignatureFieldValueStatus {
  if (
    doc.isDisposed ||
    !Number.isInteger(pageIndex) ||
    pageIndex < 0 ||
    pageIndex >= doc.pageCount ||
    !Number.isInteger(index) ||
    index < 0
  )
    return 'unreadable';
  const annot = doc.m.FPDFPage_GetAnnot(doc.page(pageIndex), index);
  if (!annot) return 'unreadable';
  try {
    if (doc.m.FPDFAnnot_GetFormFieldType(doc.form, annot) !== FIELD.SIGNATURE) return 'unreadable';
    return valueStatus(doc, annot);
  } finally {
    doc.m.FPDFPage_CloseAnnot(annot);
  }
}

/** Match the private association, never proximity: moving a stamp keeps it filled. */
export function findVisualSignature(
  doc: PdfDocument,
  target: Pick<SignatureFieldTarget, 'pageIndex' | 'index'>,
): number | null {
  if (doc.isDisposed || target.pageIndex < 0 || target.pageIndex >= doc.pageCount) return null;
  const m = doc.m,
    page = doc.page(target.pageIndex);
  const widget = m.FPDFPage_GetAnnot(page, target.index);
  if (!widget) return null;
  let id: string;
  try {
    id = stringValue(doc, widget);
  } finally {
    m.FPDFPage_CloseAnnot(widget);
  }
  if (!id) return null;
  for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
    const annot = m.FPDFPage_GetAnnot(page, i);
    if (!annot) continue;
    try {
      if (m.FPDFAnnot_GetSubtype(annot) === ANNOT.STAMP && stringValue(doc, annot) === id) return i;
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
  }
  return null;
}

/** Capture only an empty writable widget. No PDF objects or field values change. */
export function captureSignatureField(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
): SignatureFieldTarget | null {
  if (doc.isDisposed || pageIndex < 0 || pageIndex >= doc.pageCount) return null;
  const permissions = readPermissions(doc);
  if (!isOwnerUnlocked(doc) && (!permissions.fillForms || !permissions.annotate)) return null;
  const field = readFields(doc, pageIndex).find((item) => item.index === index);
  if (!field || field.type !== FIELD.SIGNATURE || field.readOnly || field.value) return null;
  if (field.rect.right <= field.rect.left || field.rect.top <= field.rect.bottom) return null;
  const annot = doc.m.FPDFPage_GetAnnot(doc.page(pageIndex), index);
  if (!annot) return null;
  try {
    if (
      valueStatus(doc, annot) !== 'empty' ||
      findVisualSignature(doc, { pageIndex, index }) !== null
    )
      return null;
    return {
      pageIndex,
      index,
      objectNumber: doc.m.EPDFAnnot_GetObjectNumber(annot),
      name: field.name,
      rect: { ...field.rect },
    };
  } finally {
    doc.m.FPDFPage_CloseAnnot(annot);
  }
}

export function signatureFieldMatches(doc: PdfDocument, target: SignatureFieldTarget): boolean {
  const current = captureSignatureField(doc, target.pageIndex, target.index);
  return (
    !!current &&
    current.objectNumber === target.objectNumber &&
    current.name === target.name &&
    (Object.keys(target.rect) as (keyof Rect)[]).every(
      (key) => current.rect[key] === target.rect[key],
    )
  );
}

/** One visual stamp; it deliberately does not set /V or satisfy digital signing. */
export function placeVisualSignature(
  doc: PdfDocument,
  target: SignatureFieldTarget,
  image: ImageSource,
  association: string,
): number | null {
  if (
    !association ||
    !Number.isInteger(image.width) ||
    !Number.isInteger(image.height) ||
    image.width < 1 ||
    image.height < 1 ||
    !image.rgba ||
    image.rgba.length !== image.width * image.height * 4 ||
    !signatureFieldMatches(doc, target)
  )
    return null;
  const width = target.rect.right - target.rect.left,
    height = target.rect.top - target.rect.bottom;
  const inset = Math.min(width, height) * 0.08;
  const scale = Math.min((width - inset * 2) / image.width, (height - inset * 2) / image.height);
  const left = target.rect.left + (width - image.width * scale) / 2;
  const bottom = target.rect.bottom + (height - image.height * scale) / 2;
  const index = createAnnotation(doc, target.pageIndex, {
    subtype: ANNOT.STAMP,
    rect: { left, bottom, right: left + image.width * scale, top: bottom + image.height * scale },
    image,
  });
  const m = doc.m,
    page = doc.page(target.pageIndex);
  const stamp = m.FPDFPage_GetAnnot(page, index),
    widget = m.FPDFPage_GetAnnot(page, target.index);
  let stored = false;
  try {
    stored =
      !!stamp &&
      !!widget &&
      withUtf16(
        m,
        association,
        (pointer) =>
          m.FPDFAnnot_SetStringValue(stamp, ASSOCIATION, pointer) &&
          m.FPDFAnnot_SetStringValue(widget, ASSOCIATION, pointer),
      );
  } finally {
    if (stamp) m.FPDFPage_CloseAnnot(stamp);
    if (widget) m.FPDFPage_CloseAnnot(widget);
  }
  if (!stored) {
    deleteAnnotation(doc, target.pageIndex, index);
    return null;
  }
  return index;
}
