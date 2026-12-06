// SPDX-License-Identifier: Apache-2.0
/**
 * Hidden data in a PDF for `inspect` and `clean` (docs/spec/pdf-agent.md, Command line and
 * MCP: Hidden data). Inspect lists the Info and XMP, the comment threads of the editor's
 * margin, the attachments and the filled form fields; without the copy permission it gives
 * counts only. Clean removes `properties` only in this release (owner decision, 2026-12-06:
 * complete removal of the other categories is not yet proven): the Info but Producer, as
 * Remove metadata does, and every XMP stream, left out by object number when the file is
 * written whole with the serializer redaction uses, so no earlier revision and no other
 * reference keeps it.
 */
import { PdfError } from '../engine/errors';
import { PdfDocument } from '../engine/pdfium/document';
import { ANNOT, readAnnotations } from '../engine/pdfium/annots';
import { listAttachments } from '../engine/pdfium/attachments';
import { allFields, FIELD } from '../engine/pdfium/forms';
import { clearMetadata, readMetadata } from '../engine/pdfium/metadata';
import { userPermissions } from '../engine/pdfium/security';
import { closeXrefGaps } from '../engine/pdfium/xref';
import {
  get,
  readCanonicalPdf,
  rewriteCanonicalPdf,
  type CanonicalPdf,
} from '../engine/pdfdoc/compact';
import { isSigned } from '../app/document/saveDocument';
import { buildCommentThreads } from '../app/annotations/comment-thread-groups';

export const PDF_HIDDEN_CATEGORIES = [
  'properties',
  'comments',
  'attachments',
  'form-data',
] as const;
type PdfHiddenCategory = (typeof PDF_HIDDEN_CATEGORIES)[number];
/** What `clean` removes from a PDF; the others are inspected only. */
export const PDF_CLEANABLE: readonly PdfHiddenCategory[] = ['properties'];
/** What `clean --remove defaults` takes from a PDF. */
export const PDF_HIDDEN_DEFAULTS: readonly PdfHiddenCategory[] = ['properties'];

interface PdfHiddenFinding {
  category: PdfHiddenCategory;
  count: number;
  /** At most 20, each at most 60 characters; none without the copy permission. */
  items: string[];
}

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

/** The XMP streams: objects whose /Type, direct or through a reference, is /Metadata. */
function xmpObjects(pdf: CanonicalPdf): number[] {
  return pdf.numbers.filter((num) => {
    let type = get(pdf.object(num).value, 'Type');
    if (type?.kind === 'ref') type = pdf.object(type.num).value;
    return type?.kind === 'atom' && type.raw === '/Metadata';
  });
}

/** The Info entries Remove metadata clears: all but Producer. */
function infoEntries(doc: PdfDocument): string[] {
  const { custom, producer: _producer, ...standard } = readMetadata(doc);
  return [...Object.entries(standard), ...Object.entries(custom)]
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`);
}

function find(doc: PdfDocument): PdfHiddenFinding[] {
  const annotations = Array.from({ length: doc.pageCount }, (_, index) =>
    readAnnotations(doc, index),
  );
  const lists: Record<PdfHiddenCategory, string[]> = {
    properties: [
      ...infoEntries(doc),
      ...xmpObjects(readCanonicalPdf(doc.save())).map(() => 'XMP metadata'),
    ],
    // the comment threads of the editor's margin; Redact marks and attached files are none
    comments: annotations.flatMap((list, index) =>
      buildCommentThreads(
        index,
        list.filter((a) => a.subtype !== ANNOT.REDACT && a.subtype !== ANNOT.FILEATTACHMENT),
      ).flatMap(({ root, replies }) =>
        [root, ...replies].map(
          (note) => `page ${index + 1}: ${[note.author, note.contents].filter(Boolean).join(': ')}`,
        ),
      ),
    ),
    attachments: [
      ...listAttachments(doc).map((file) => `${file.name} (${file.size} bytes)`),
      ...annotations.flatMap((list, index) =>
        list
          .filter((a) => a.subtype === ANNOT.FILEATTACHMENT)
          .map(() => `page ${index + 1}: attached file`),
      ),
    ],
    'form-data': allFields(doc)
      .filter(({ field }) =>
        field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON
          ? field.checked
          : field.type !== FIELD.PUSHBUTTON && field.type !== FIELD.SIGNATURE && field.value !== '',
      )
      .map(({ field }) => field.name),
  };
  // the items are the document's content: none without the copy permission
  const copy = userPermissions(doc).copy;
  return PDF_HIDDEN_CATEGORIES.filter((category) => lists[category].length).map((category) => ({
    category,
    count: lists[category].length,
    items: copy ? lists[category].slice(0, 20).map(clip) : [],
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
 * The PDF without its properties: the Info but Producer and every XMP stream, whatever
 * inspect found, always rewritten whole; a signed PDF is refused, as redaction refuses it.
 */
export async function cleanPdfProperties(
  bytes: Uint8Array,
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
    clearMetadata(doc);
    const removed = new Set<number>();
    // left out by object number, so no reference (catalog, page, picture) keeps an XMP stream
    const written = rewriteCanonicalPdf(doc.save(), {
      removed,
      mutate: (pdf) => {
        for (const num of xmpObjects(pdf)) removed.add(num);
      },
    });
    return closeXrefGaps(written);
  } finally {
    doc.dispose();
  }
}
