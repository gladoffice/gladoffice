// SPDX-License-Identifier: Apache-2.0
/**
 * Hidden data in a PDF for `inspect` and `clean` (docs/spec/pdf-agent.md, Command line and
 * MCP: Hidden data): the Info and XMP (Remove metadata's clearMetadata), the comment threads
 * of the editor's margin, embedded files and form field values, found and removed with the
 * editor's engine functions. A cleaned file is rewritten whole and keeps only the objects it
 * still reaches, so nothing removed stays in an earlier revision or an orphaned object.
 */
import { PdfError } from '../engine/errors';
import { PdfDocument } from '../engine/pdfium/document';
import { ANNOT, readAnnotations, removeAnnotations } from '../engine/pdfium/annots';
import { deleteAttachment, listAttachments } from '../engine/pdfium/attachments';
import { FIELD, allFields, resetFields } from '../engine/pdfium/forms';
import { clearMetadata, readMetadata } from '../engine/pdfium/metadata';
import { userPermissions } from '../engine/pdfium/security';
import {
  get,
  readCanonicalPdf,
  rewriteCanonicalPdf,
  set,
  type Value,
} from '../engine/pdfdoc/compact';
import { isSigned } from '../app/document/saveDocument';
import { buildCommentThreads } from '../app/annotations/comment-thread-groups';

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

/** The dictionary key each category removes wherever it is (rewriteCanonicalPdf). */
const KEYS: Partial<Record<PdfHiddenCategory, string>> = {
  // the XMP stream, the catalog's or an object's own
  properties: 'Metadata',
  // associated files: an embedded file reached outside the EmbeddedFiles name tree
  attachments: 'AF',
  // a field's default value, which Reset form would put back
  'form-data': 'DV',
};

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

const pages = (doc: PdfDocument) => Array.from({ length: doc.pageCount }, (_, index) => index);

/**
 * A page's comment threads, as the editor's margin shows them: Redact marks are the
 * redaction's, and attached files are attachments.
 */
const pageComments = (doc: PdfDocument, index: number) =>
  buildCommentThreads(
    index,
    readAnnotations(doc, index).filter(
      (a) => a.subtype !== ANNOT.REDACT && a.subtype !== ANNOT.FILEATTACHMENT,
    ),
  );

/** The annotation indexes of a page's attached files. */
const pageFiles = (doc: PdfDocument, index: number) =>
  readAnnotations(doc, index)
    .filter((a) => a.subtype === ANNOT.FILEATTACHMENT)
    .map((a) => a.index);

/** The Info entries Remove metadata clears: all but Producer. */
function infoEntries(doc: PdfDocument): string[] {
  const { custom, producer: _producer, ...standard } = readMetadata(doc);
  return [...Object.entries(standard), ...Object.entries(custom)]
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`);
}

const filledFields = (doc: PdfDocument) =>
  allFields(doc).filter(({ field }) =>
    field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON
      ? field.checked
      : field.type !== FIELD.PUSHBUTTON && field.type !== FIELD.SIGNATURE && field.value !== '',
  );

/** The categories whose key some object of the saved file holds. */
function keysHeld(bytes: Uint8Array): Set<PdfHiddenCategory> {
  const pdf = readCanonicalPdf(bytes);
  const held = new Set<PdfHiddenCategory>();
  for (const num of pdf.numbers) {
    const { value } = pdf.object(num);
    for (const [category, key] of Object.entries(KEYS))
      if (get(value, key!)) held.add(category as PdfHiddenCategory);
  }
  return held;
}

function find(doc: PdfDocument): PdfHiddenFinding[] {
  const held = keysHeld(doc.save());
  const lists: Record<PdfHiddenCategory, string[]> = {
    properties: [...infoEntries(doc), ...(held.has('properties') ? ['XMP metadata'] : [])],
    comments: pages(doc).flatMap((index) =>
      pageComments(doc, index).flatMap(({ root, replies }) =>
        [root, ...replies].map(
          (note) => `page ${index + 1}: ${[note.author, note.contents].filter(Boolean).join(': ')}`,
        ),
      ),
    ),
    attachments: [
      ...listAttachments(doc).map((file) => `${file.name} (${file.size} bytes)`),
      ...pages(doc).flatMap((index) =>
        pageFiles(doc, index).map(() => `page ${index + 1}: attached file`),
      ),
      ...(held.has('attachments') ? ['associated files (/AF)'] : []),
    ],
    'form-data': [
      ...filledFields(doc).map(({ field }) => field.name),
      ...(held.has('form-data') ? ['default values (/DV)'] : []),
    ],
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

/** Drop `keys` from every dictionary of the canonical file, at any depth. */
function dropKeys(value: Value, keys: string[]): void {
  if (value.kind === 'dict') {
    for (const key of keys) set(value, key, undefined);
    for (const pair of value.pairs) dropKeys(pair.value, keys);
  } else if (value.kind === 'array') for (const item of value.items) dropKeys(item, keys);
}

/**
 * The PDF without the `categories`, always rewritten whole (even with none) so that nothing
 * removed or replaced stays in an earlier revision; a signed PDF is refused, as redaction
 * refuses it.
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
    if (!userPermissions(doc).modify)
      throw new PdfError('UNSUPPORTED', 'The owner password is required to modify this PDF');
    if (categories.includes('properties')) clearMetadata(doc);
    // one read and one removal pass per page, the notes' popups with them
    if (categories.includes('comments'))
      for (const index of pages(doc))
        removeAnnotations(
          doc,
          index,
          pageComments(doc, index).flatMap(({ root, replies }) =>
            [root, ...replies].map((a) => a.index),
          ),
        );
    if (categories.includes('attachments')) {
      for (let i = listAttachments(doc).length - 1; i >= 0; i--) deleteAttachment(doc, i);
      for (const index of pages(doc)) removeAnnotations(doc, index, pageFiles(doc, index));
    }
    if (categories.includes('form-data')) resetFields(doc);
    const keys = categories.flatMap((category) => KEYS[category] ?? []);
    // only what the trailer still reaches is written: removed objects go with their revision
    return rewriteCanonicalPdf(doc.save(), {
      mutate: (pdf) => {
        for (const num of pdf.numbers) dropKeys(pdf.object(num).value, keys);
      },
    });
  } finally {
    doc.dispose();
  }
}
