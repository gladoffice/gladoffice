// SPDX-License-Identifier: Apache-2.0
/**
 * Hidden data in a PDF for `inspect` (docs/spec/pdf-agent.md, Command line and MCP: Hidden
 * data), read-only: the Info and XMP, the comment threads of the editor's margin, the
 * attachments and the filled form fields. Without the copy permission only the counts are
 * given. `clean` does not take a PDF yet (Beta: complete removal is not yet proven).
 */
import { PdfDocument } from '../engine/pdfium/document';
import { ANNOT, readAnnotations } from '../engine/pdfium/annots';
import { listAttachments } from '../engine/pdfium/attachments';
import { readMetadata } from '../engine/pdfium/metadata';
import { isEncrypted, userPermissions } from '../engine/pdfium/security';
import { get, readCanonicalPdf, type CanonicalPdf, type Value } from '../engine/pdfdoc/compact';
import { stringBytes } from '../engine/pdfdoc/stringSecurity';
import { buildCommentThreads } from '../app/annotations/comment-thread-groups';

const PDF_HIDDEN_CATEGORIES = ['properties', 'comments', 'attachments', 'form-data'] as const;
type PdfHiddenCategory = (typeof PDF_HIDDEN_CATEGORIES)[number];

interface PdfHiddenFinding {
  category: PdfHiddenCategory;
  count: number;
  /** At most 20, each at most 60 characters; none without the copy permission. */
  items: string[];
}

const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

/** A value through its references (a chain of at most 32). */
function resolve(pdf: CanonicalPdf, value: Value | undefined): Value | undefined {
  for (let hops = 0; value?.kind === 'ref' && hops < 32; hops++)
    value = pdf.object(value.num).value;
  return value?.kind === 'ref' ? undefined : value;
}

/** The stream objects whose /Type, direct or through references, is /`type`. */
const streamsOfType = (pdf: CanonicalPdf, type: string) =>
  pdf.numbers.filter((num) => {
    const object = pdf.object(num);
    const kind = resolve(pdf, get(object.value, 'Type'));
    return !!object.stream && kind?.kind === 'atom' && kind.raw === `/${type}`;
  });

/** The XMP streams: the catalog's /Metadata, and every stream of /Type /Metadata. */
function xmpStreams(pdf: CanonicalPdf): number {
  const numbers = new Set(streamsOfType(pdf, 'Metadata'));
  const root = resolve(pdf, get(pdf.trailer, 'Root'));
  const catalogXmp = root && get(root, 'Metadata');
  if (catalogXmp?.kind === 'ref') numbers.add(catalogXmp.num);
  return numbers.size;
}

/** A field name as text: an ASCII or UTF-16 string, else undefined. */
function nameText(value: Value | undefined): string | undefined {
  let bytes: string;
  try {
    bytes = stringBytes(value);
  } catch {
    return undefined;
  }
  if (bytes.startsWith('\xfe\xff'))
    return new TextDecoder('utf-16be').decode(
      Uint8Array.from(bytes.slice(2), (c) => c.charCodeAt(0)),
    );
  return /^[\x20-\x7e]*$/.test(bytes) ? bytes : undefined;
}

/** A value a field holds itself, direct or through a reference: not empty, not a button's /Off. */
function holds(pdf: CanonicalPdf, field: Value): boolean {
  return ['V', 'DV', 'RV'].some((key) => {
    const value = resolve(pdf, get(field, key));
    if (!value) return false;
    if (value.kind === 'array') return value.items.length > 0;
    return !['()', '<>', '<FEFF>', '<feff>', '/Off', 'null'].includes(
      value.kind === 'atom' ? value.raw : '',
    );
  });
}

/**
 * The fields of the AcroForm tree (widgetless ones too) that hold a value, one per field
 * however many widgets show it, by full name (`a field` when it cannot be read as text).
 */
function filledFields(pdf: CanonicalPdf, encrypted: boolean): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  const visit = (ref: Value, parent: string | undefined, depth: number) => {
    if (ref.kind === 'ref') {
      if (seen.has(ref.num)) return;
      seen.add(ref.num);
    }
    const field = resolve(pdf, ref);
    if (field?.kind !== 'dict' || depth > 64) return;
    const partial = get(field, 'T');
    // a widget (no /T) takes its field's name; an unreadable part makes the name unknown
    const own = partial && !encrypted ? nameText(partial) : undefined;
    let name = parent;
    if (partial)
      name =
        own === undefined || parent === undefined ? undefined : parent ? `${parent}.${own}` : own;
    // a field names itself (/T), or is a top-level one without a name; widgets hold no value
    if ((partial || parent === '') && holds(pdf, field)) out.push(name || 'a field');
    const kids = resolve(pdf, get(field, 'Kids'));
    if (kids?.kind === 'array') for (const kid of kids.items) visit(kid, name, depth + 1);
  };
  const root = resolve(pdf, get(pdf.trailer, 'Root'));
  const form = root && resolve(pdf, get(root, 'AcroForm'));
  const fields = form && resolve(pdf, get(form, 'Fields'));
  if (fields?.kind === 'array') for (const field of fields.items) visit(field, '', 0);
  return out;
}

/** The file streams of a file specification (/EF). */
function fileStreams(pdf: CanonicalPdf, spec: Value | undefined): number[] {
  const dict = resolve(pdf, spec);
  const files = dict && resolve(pdf, get(dict, 'EF'));
  return files?.kind === 'dict'
    ? files.pairs.flatMap(({ value }) => (value.kind === 'ref' ? [value.num] : []))
    : [];
}

/** The embedded file streams the named attachments and the page attachments show. */
function shownFiles(pdf: CanonicalPdf): Set<number> {
  const shown = new Set<number>();
  const tree = (node: Value | undefined, depth: number): void => {
    const dict = resolve(pdf, node);
    if (dict?.kind !== 'dict' || depth > 32) return;
    const names = resolve(pdf, get(dict, 'Names'));
    if (names?.kind === 'array')
      names.items.forEach((item, i) => {
        if (i % 2) for (const num of fileStreams(pdf, item)) shown.add(num);
      });
    const kids = resolve(pdf, get(dict, 'Kids'));
    if (kids?.kind === 'array') for (const kid of kids.items) tree(kid, depth + 1);
  };
  const root = resolve(pdf, get(pdf.trailer, 'Root'));
  const names = root && resolve(pdf, get(root, 'Names'));
  tree(names && get(names, 'EmbeddedFiles'), 0);
  for (const num of pdf.numbers) {
    const value = pdf.object(num).value;
    const subtype = get(value, 'Subtype');
    if (subtype?.kind === 'atom' && subtype.raw === '/FileAttachment')
      for (const file of fileStreams(pdf, get(value, 'FS'))) shown.add(file);
  }
  return shown;
}

/** The Info entries Remove metadata clears: all but Producer. */
function infoEntries(doc: PdfDocument): string[] {
  const { custom, producer: _producer, ...standard } = readMetadata(doc);
  return [...Object.entries(standard), ...Object.entries(custom)]
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}: ${value}`);
}

function find(doc: PdfDocument): PdfHiddenFinding[] {
  const pdf = readCanonicalPdf(doc.save());
  const annotations = Array.from({ length: doc.pageCount }, (_, index) =>
    readAnnotations(doc, index),
  );
  const named = listAttachments(doc).map((file) => `${file.name} (${file.size} bytes)`);
  const attached = annotations.flatMap((list, index) =>
    list
      .filter((a) => a.subtype === ANNOT.FILEATTACHMENT)
      .map(() => `page ${index + 1}: attached file`),
  );
  // embedded files no named or page attachment shows (the catalog's /AF): one row each
  const shown = shownFiles(pdf);
  const others = streamsOfType(pdf, 'EmbeddedFile').filter((num) => !shown.has(num)).length;
  const lists: Record<PdfHiddenCategory, string[]> = {
    properties: [
      ...infoEntries(doc),
      ...Array.from({ length: xmpStreams(pdf) }, () => 'XMP metadata'),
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
    attachments: [...named, ...attached, ...Array.from({ length: others }, () => 'embedded file')],
    'form-data': filledFields(pdf, isEncrypted(doc)),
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
