// SPDX-License-Identifier: Apache-2.0
/**
 * The form fields of a PDF file for `pdf read` (docs/spec/pdf-agent.md, Command line and
 * MCP): every widget of the listed pages, as `pdf_fields_set` names it.
 */
import { PdfDocument } from '../engine/pdfium/document';
import { FIELD, FIELD_FLAG, readFields, type FormField } from '../engine/pdfium/forms';
import { FIELD_TYPES } from '../app/ai/form-fill';
import { readPdfInfo, type PdfInfo } from '../engine/pdfium/info';

export interface PdfFieldEntry {
  page: number;
  fieldIndex: number;
  name: string;
  type: string;
  value?: string;
  checked?: boolean;
  exportValue?: string;
  options?: { label: string; selected: boolean }[];
  /** Points, origin bottom-left. */
  rect: { left: number; bottom: number; right: number; top: number };
  readOnly: boolean;
  required: boolean;
  maxLength?: number;
  tooltip?: string;
}

const TYPE_NAMES = new Map<number, string>([
  ...Object.entries(FIELD_TYPES).map(([name, type]) => [type, name] as [number, string]),
  [FIELD.PUSHBUTTON, 'button'],
]);

const round = (n: number) => Math.round(n * 100) / 100;

function entry(page: number, field: FormField): PdfFieldEntry {
  const { left, bottom, right, top } = field.rect;
  return {
    page,
    fieldIndex: field.index,
    name: field.name,
    type: TYPE_NAMES.get(field.type) ?? 'unknown',
    // a password field's value is never given out
    ...(field.flags & FIELD_FLAG.PASSWORD ? {} : { value: field.value }),
    ...(field.checked !== undefined ? { checked: field.checked } : {}),
    ...(field.exportValue ? { exportValue: field.exportValue } : {}),
    ...(field.options ? { options: field.options.map((o) => ({ ...o })) } : {}),
    rect: { left: round(left), bottom: round(bottom), right: round(right), top: round(top) },
    readOnly: field.readOnly,
    required: field.required,
    ...(field.maxLen ? { maxLength: field.maxLen } : {}),
    ...(field.alternateName ? { tooltip: field.alternateName } : {}),
  };
}

/**
 * The texts of a PDF for `pdf_texts_write` (docs/spec/translate-document.md, Outside agents), of
 * all pages or of `pages`, the paragraphs that cannot be translated and the pages whose text
 * cannot be read; pages from 1.
 */
export async function readPdfFileTexts(bytes: Uint8Array, pages?: number[], password?: string) {
  const { readPdfTexts } = await import('../engine/translate');
  const doc = await PdfDocument.open(bytes, password);
  try {
    const { texts, kept, notRead } = readPdfTexts(
      doc,
      pages?.map((page) => page - 1),
    );
    return {
      texts: texts.map(({ id, page, text }) => ({ id, page: page!, text })),
      ...(kept.length ? { kept: kept.map(({ page, text }) => ({ page, text })) } : {}),
      notRead: notRead.map((index) => index + 1),
    };
  } finally {
    doc.dispose();
  }
}

/** The Info of a PDF file (docs/spec/pdf-agent.md, Info), its empty fields left out. */
export async function readPdfFileInfo(bytes: Uint8Array, password?: string): Promise<PdfInfo> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return readPdfInfo(doc);
  } finally {
    doc.dispose();
  }
}

/** The form fields on one-based `pages`, in page and widget order. */
export async function readPdfFields(
  bytes: Uint8Array,
  pages: number[],
  password?: string,
): Promise<PdfFieldEntry[]> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return pages.flatMap((page) => readFields(doc, page - 1).map((field) => entry(page, field)));
  } finally {
    doc.dispose();
  }
}
