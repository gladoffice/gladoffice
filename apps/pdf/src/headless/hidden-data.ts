// SPDX-License-Identifier: Apache-2.0
/**
 * Hidden data in a PDF for `inspect` and `clean` (docs/spec/pdf-agent.md, Command line and
 * MCP: Hidden data). The editor's engine reads the Info, the comment threads of its margin
 * and the attachments; the file's structure (`engine/pdfdoc/compact.ts`) gives the XMP
 * streams, the embedded files and the AcroForm field tree. Clean removes only at those
 * places: whole objects (annotations, popups, file specifications, embedded files, XMP
 * streams) are left out by object number when the file is written, as redaction leaves out
 * its objects, so no other reference keeps them; and the catalog's /AF, the name tree's
 * /EmbeddedFiles and each field's /V, /DV and /RV are dropped. The file is always rewritten
 * whole: only what the trailer reaches is written, so no earlier revision stays.
 */
import { PdfError } from '../engine/errors';
import { PdfDocument } from '../engine/pdfium/document';
import { ANNOT, readAnnotations, withAnnot } from '../engine/pdfium/annots';
import { deleteAttachment, listAttachments } from '../engine/pdfium/attachments';
import { resetFields } from '../engine/pdfium/forms';
import { clearMetadata, readMetadata } from '../engine/pdfium/metadata';
import { isEncrypted, userPermissions } from '../engine/pdfium/security';
import { closeXrefGaps } from '../engine/pdfium/xref';
import {
  get,
  readCanonicalPdf,
  rewriteCanonicalPdf,
  set,
  type CanonicalPdf,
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

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);
const pages = (doc: PdfDocument) => Array.from({ length: doc.pageCount }, (_, index) => index);

/** The object number of each annotation of a page that `pick` takes. */
function annotationObjects(
  doc: PdfDocument,
  index: number,
  pick: (annotations: ReturnType<typeof readAnnotations>) => number[],
): number[] {
  return pick(readAnnotations(doc, index)).map((annotation) =>
    withAnnot(doc, index, annotation, (a) => doc.m.EPDFAnnot_GetObjectNumber(a)),
  );
}

/**
 * A page's comment threads, as the editor's margin shows them: Redact marks are the
 * redaction's, and attached files are attachments.
 */
const pageComments = (annotations: ReturnType<typeof readAnnotations>, index: number) =>
  buildCommentThreads(
    index,
    annotations.filter((a) => a.subtype !== ANNOT.REDACT && a.subtype !== ANNOT.FILEATTACHMENT),
  );
const threadIndexes = (annotations: ReturnType<typeof readAnnotations>, index: number) =>
  pageComments(annotations, index).flatMap(({ root, replies }) =>
    [root, ...replies].map((a) => a.index),
  );
const fileIndexes = (annotations: ReturnType<typeof readAnnotations>) =>
  annotations.filter((a) => a.subtype === ANNOT.FILEATTACHMENT).map((a) => a.index);

/** The Info entries Remove metadata clears: all but Producer. */
function infoEntries(doc: PdfDocument): string[] {
  const { custom, producer: _producer, ...standard } = readMetadata(doc);
  return [...Object.entries(standard), ...Object.entries(custom)]
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`);
}

const isName = (value: Value | undefined, name: string) =>
  value?.kind === 'atom' && value.raw === `/${name}`;

/** A value, through its reference. */
const resolve = (pdf: CanonicalPdf, value: Value | undefined): Value | undefined =>
  value?.kind === 'ref' ? pdf.object(value.num).value : value;

/** The object numbers whose dictionary has /Type /`type`. */
const objectsOfType = (pdf: CanonicalPdf, type: string) =>
  pdf.numbers.filter((num) => isName(get(pdf.object(num).value, 'Type'), type));

const catalog = (pdf: CanonicalPdf) => resolve(pdf, get(pdf.trailer, 'Root'))!;

/** Every field dictionary of the AcroForm tree, widgetless fields too. */
function fieldTree(pdf: CanonicalPdf): Value[] {
  const out: Value[] = [];
  const seen = new Set<number>();
  const visit = (value: Value | undefined, depth: number) => {
    if (value?.kind === 'ref') {
      if (seen.has(value.num) || depth > 64) return;
      seen.add(value.num);
    }
    const field = resolve(pdf, value);
    if (field?.kind !== 'dict') return;
    out.push(field);
    const kids = resolve(pdf, get(field, 'Kids'));
    if (kids?.kind === 'array') for (const kid of kids.items) visit(kid, depth + 1);
  };
  const form = resolve(pdf, get(catalog(pdf), 'AcroForm'));
  const fields = form && resolve(pdf, get(form, 'Fields'));
  if (fields?.kind === 'array') for (const field of fields.items) visit(field, 0);
  return out;
}

const VALUE_KEYS = ['V', 'DV', 'RV'];

/** A value a field holds: not empty, and not a button's /Off. */
function holds(field: Value): boolean {
  return VALUE_KEYS.some((key) => {
    const value = get(field, key);
    if (!value) return false;
    if (value.kind !== 'atom') return true;
    return !['()', '<>', '<FEFF>', '<feff>', '/Off', 'null'].includes(value.raw);
  });
}

/** The text of an unencrypted PDF string atom; undefined for anything else. */
function stringText(value: Value | undefined): string | undefined {
  if (value?.kind !== 'atom') return undefined;
  const { raw } = value;
  let bytes: number[];
  if (raw.startsWith('<')) {
    const hex = raw.slice(1, -1).replace(/\s/g, '');
    bytes = Array.from({ length: Math.ceil(hex.length / 2) }, (_, i) =>
      parseInt(hex.slice(i * 2, i * 2 + 2).padEnd(2, '0'), 16),
    );
  } else if (raw.startsWith('(')) {
    const body = raw
      .slice(1, -1)
      .replace(/\\([0-7]{1,3}|.)/gs, (_, c: string) =>
        /^[0-7]/.test(c)
          ? String.fromCharCode(parseInt(c, 8))
          : (({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' } as Record<string, string>)[c] ?? c),
      );
    bytes = [...body].map((c) => c.charCodeAt(0) & 255);
  } else return undefined;
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder('utf-16be').decode(new Uint8Array(bytes.slice(2)));
  return String.fromCharCode(...bytes);
}

function find(doc: PdfDocument): PdfHiddenFinding[] {
  const pdf = readCanonicalPdf(doc.save());
  const encrypted = isEncrypted(doc);
  const annotations = pages(doc).map((index) => readAnnotations(doc, index));
  const named = listAttachments(doc);
  const fileAnnotations = annotations.flatMap((list, index) =>
    fileIndexes(list).map(() => `page ${index + 1}: attached file`),
  );
  const embedded = objectsOfType(pdf, 'EmbeddedFile').length;
  const unlisted = embedded - named.length - fileAnnotations.length;
  const lists: Record<PdfHiddenCategory, string[]> = {
    properties: [...infoEntries(doc), ...objectsOfType(pdf, 'Metadata').map(() => 'XMP metadata')],
    comments: annotations.flatMap((list, index) =>
      pageComments(list, index).flatMap(({ root, replies }) =>
        [root, ...replies].map(
          (note) => `page ${index + 1}: ${[note.author, note.contents].filter(Boolean).join(': ')}`,
        ),
      ),
    ),
    attachments: [
      ...named.map((file) => `${file.name} (${file.size} bytes)`),
      ...fileAnnotations,
      ...(unlisted > 0 ? [`${unlisted} more embedded file${unlisted === 1 ? '' : 's'}`] : []),
    ],
    'form-data': fieldTree(pdf)
      .filter(holds)
      .map((field) => (!encrypted && stringText(get(field, 'T'))) || 'a field'),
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
 * The PDF without the `categories` (whatever inspect found), always rewritten whole; a
 * signed PDF is refused, as redaction refuses it.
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
    const wants = (category: PdfHiddenCategory) => categories.includes(category);
    // the objects left out when the file is written
    const removed = new Set<number>();
    for (const index of pages(doc)) {
      const pick = (list: ReturnType<typeof readAnnotations>) => [
        ...(wants('comments') ? threadIndexes(list, index) : []),
        ...(wants('attachments') ? fileIndexes(list) : []),
      ];
      for (const num of annotationObjects(doc, index, pick)) removed.add(num);
    }
    if (wants('properties')) clearMetadata(doc);
    if (wants('attachments'))
      for (let i = listAttachments(doc).length - 1; i >= 0; i--) deleteAttachment(doc, i);
    // new appearances for the widgets; the values themselves go below
    if (wants('form-data')) resetFields(doc);
    const written = rewriteCanonicalPdf(doc.save(), {
      removed,
      mutate: (pdf) => {
        const root = catalog(pdf);
        if (wants('properties')) for (const num of objectsOfType(pdf, 'Metadata')) removed.add(num);
        if (wants('attachments')) {
          for (const num of objectsOfType(pdf, 'EmbeddedFile')) removed.add(num);
          for (const num of objectsOfType(pdf, 'Filespec'))
            if (get(pdf.object(num).value, 'EF')) removed.add(num);
          set(root, 'AF', undefined);
          const names = resolve(pdf, get(root, 'Names'));
          if (names?.kind === 'dict') set(names, 'EmbeddedFiles', undefined);
        }
        if (wants('form-data'))
          for (const field of fieldTree(pdf))
            for (const key of VALUE_KEYS) set(field, key, undefined);
        // a popup of a removed annotation goes with it, however the two refer to each other
        for (const num of pdf.numbers) {
          const value = pdf.object(num).value;
          const parent = get(value, 'Parent');
          if (
            isName(get(value, 'Subtype'), 'Popup') &&
            parent?.kind === 'ref' &&
            removed.has(parent.num)
          )
            removed.add(num);
        }
      },
    });
    return closeXrefGaps(written);
  } finally {
    doc.dispose();
  }
}
