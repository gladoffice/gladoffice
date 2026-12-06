// SPDX-License-Identifier: Apache-2.0
/**
 * Hidden data in a PDF for `inspect` and `clean` (docs/spec/pdf-agent.md, Command line and
 * MCP): the Info (Remove metadata's clearMetadata), review comments, embedded files and
 * form field values, found and removed with the editor's engine functions.
 */
import { PdfError } from '../engine/errors';
import { PdfDocument } from '../engine/pdfium/document';
import { deleteAnnotation, readAnnotations } from '../engine/pdfium/annots';
import { deleteAttachment, listAttachments } from '../engine/pdfium/attachments';
import { FIELD, allFields, resetFields } from '../engine/pdfium/forms';
import { clearMetadata, readMetadata } from '../engine/pdfium/metadata';
import { canModifyDocument } from '../engine/pdfium/security';
import { isSigned, saveDocument } from '../app/document/saveDocument';

export const PDF_HIDDEN_CATEGORIES = [
  'properties',
  'comments',
  'attachments',
  'form-data',
] as const;
export type PdfHiddenCategory = (typeof PDF_HIDDEN_CATEGORIES)[number];
/** What `clean --remove defaults` takes from a PDF. */
export const PDF_HIDDEN_DEFAULTS: readonly PdfHiddenCategory[] = ['properties'];

interface PdfHiddenFinding {
  category: PdfHiddenCategory;
  count: number;
  /** At most 20, each at most 60 characters. */
  items: string[];
}

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

function comments(doc: PdfDocument) {
  return Array.from({ length: doc.pageCount }, (_, index) =>
    readAnnotations(doc, index).map((note) => ({ index, note })),
  ).flat();
}

/** The Info entries Remove metadata clears: all but Producer. */
function infoEntries(doc: PdfDocument): string[] {
  const { custom, producer: _producer, ...standard } = readMetadata(doc);
  return [...Object.entries(standard), ...Object.entries(custom)]
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`);
}

const filledFields = (doc: PdfDocument) =>
  allFields(doc).filter(
    ({ field }) =>
      field.type !== FIELD.PUSHBUTTON &&
      field.type !== FIELD.SIGNATURE &&
      (field.checked || (field.value !== '' && field.value !== 'Off')),
  );

function find(doc: PdfDocument): PdfHiddenFinding[] {
  const lists: Record<PdfHiddenCategory, string[]> = {
    properties: infoEntries(doc),
    comments: comments(doc).map(
      ({ index, note }) =>
        `page ${index + 1}: ${[note.author, note.contents].filter(Boolean).join(': ')}`,
    ),
    attachments: listAttachments(doc).map((file) => `${file.name} (${file.size} bytes)`),
    'form-data': filledFields(doc).map(({ field }) => field.name),
  };
  return PDF_HIDDEN_CATEGORIES.filter((category) => lists[category].length).map((category) => ({
    category,
    count: lists[category].length,
    items: lists[category].slice(0, 20).map(clip),
  }));
}

export async function inspectPdfHiddenData(
  bytes: Uint8Array,
  password?: string,
): Promise<PdfHiddenFinding[]> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return find(doc);
  } finally {
    doc.dispose();
  }
}

/**
 * The PDF without the `categories` it has, rewritten whole so nothing removed stays in an
 * earlier revision: a signed PDF is refused, as redaction refuses it.
 */
export async function cleanPdfHiddenData(
  bytes: Uint8Array,
  categories: readonly PdfHiddenCategory[],
  password?: string,
): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    if (isSigned(doc))
      throw new PdfError(
        'UNSUPPORTED',
        'A signed PDF cannot be cleaned: a rewrite breaks its signatures, and an incremental save keeps the removed data in the file',
      );
    if (!canModifyDocument(doc))
      throw new PdfError('UNSUPPORTED', 'The owner password is required to modify this PDF');
    if (categories.includes('properties')) clearMetadata(doc);
    if (categories.includes('comments'))
      for (let index = 0; index < doc.pageCount; index++)
        // a note goes with its replies, so read the page again after each
        for (let notes = readAnnotations(doc, index); notes.length;) {
          deleteAnnotation(doc, index, notes.at(-1)!.index);
          notes = readAnnotations(doc, index);
        }
    if (categories.includes('attachments'))
      for (let i = listAttachments(doc).length - 1; i >= 0; i--) deleteAttachment(doc, i);
    if (categories.includes('form-data')) resetFields(doc);
    return saveDocument(doc);
  } finally {
    doc.dispose();
  }
}
