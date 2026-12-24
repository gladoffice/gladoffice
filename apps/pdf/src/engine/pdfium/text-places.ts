// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands in the file (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): named after a redaction, never removed with it.
 */
import { unzlibSync } from 'fflate';
import { parseXml, type XNode } from '@gladoffice/gladformat';
import { get, readCanonicalPdf, resolveValue, type CanonicalPdf } from '../pdfdoc/compact';
import { ANNOT, readAnnotations, withAnnot } from './annots';
import { listAttachments, readAttachment } from './attachments';
import { readBookmarks, type Bookmark } from './bookmarks';
import type { PdfDocument } from './document';
import { readFields } from './forms';
import { readUtf16 } from './memory';
import { readMetadata } from './metadata';
import { extractPageText } from './text';

/**
 * A number is a one-based page; `unsearched`, an attached file (its name) or the XMP metadata
 * (null) whose text is not surely read here.
 */
export type TextPlace =
  'bookmarks' | 'properties' | 'attachments' | number | { unsearched: string | null };

/** An attached file past this size is not searched. */
const MAX_ATTACHMENT = 32 * 1024 * 1024;
const MAX_NAMED = 8;

export function findTextPlaces(doc: PdfDocument, terms: Iterable<string>): TextPlace[] {
  const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();
  // a single letter or digit would be found everywhere
  const wanted = [...terms].map(plain).filter((term) => term.length > 1);
  if (!wanted.length) return [];
  const holds = (text: string) => wanted.some((term) => plain(text).includes(term));
  // a title can also stand whole inside a longer redacted line
  const names = (text: string) =>
    holds(text) || (plain(text).length > 3 && wanted.some((term) => term.includes(plain(text))));
  const titles = (list: Bookmark[]): string[] =>
    list.flatMap((bookmark) => [bookmark.title, ...titles(bookmark.children)]);
  const places: TextPlace[] = [];
  if (titles(readBookmarks(doc)).some(names)) places.push('bookmarks');
  const { title, author, subject, keywords, custom } = readMetadata(doc);
  const xmpOf = xmpReader(doc);
  const xmp = xmpOf();
  let xmpRead = xmp !== null;
  if ([title, author, subject, keywords, ...Object.values(custom)].some(names) || holds(xmp ?? ''))
    places.push('properties');
  const unsearched: (string | null)[] = [];
  let attached = false;
  for (const { index, name, description, size } of listAttachments(doc)) {
    // an attachment without a file has size 0 and cannot be read
    const bytes = size > 0 && size <= MAX_ATTACHMENT ? readAttachment(doc, index) : null;
    const text = bytes ? fileText(name, bytes) : size > 0 ? null : '';
    const inside = holds(text ?? new TextDecoder().decode(bytes ?? undefined));
    if (inside || holds(`${name}\n${description}`)) attached = true;
    if (!inside && text === null) unsearched.push(name);
  }
  if (attached) places.push('attachments');
  for (let page = 0; page < doc.pageCount; page++) {
    const annotations = readAnnotations(doc, page);
    for (const { subtype, index } of annotations)
      if (subtype === ANNOT.FILEATTACHMENT) unsearched.push(noteFile(doc, page, index));
    const notes = annotations.map((note) => note.contents);
    const pageXmp = xmpOf(doc.m.EPDFDoc_GetPageObjectNumberByIndex(doc.handle, page));
    xmpRead &&= pageXmp !== null;
    const answers = readFields(doc, page).map((field) => field.value);
    if ([extractPageText(doc, page), pageXmp ?? '', ...notes, ...answers].some(holds))
      places.push(page + 1);
  }
  if (!xmpRead) unsearched.unshift(null);
  return [...places, ...unsearched.map((name) => ({ unsearched: name }))];
}

/** The name of the file a file attachment annotation holds. */
const noteFile = (doc: PdfDocument, page: number, index: number): string =>
  withAnnot(doc, page, index, (annot) => {
    const file = doc.m.FPDFAnnot_GetFileAttachment(annot);
    return file ? readUtf16(doc.m, (buf, len) => doc.m.FPDFAttachment_GetName(file, buf, len)) : '';
  });

/**
 * Reads the XMP metadata of the document or, by its object number, of a page: its text, '' for
 * none, null when it is not surely read (still encrypted, in another filter, damaged).
 */
function xmpReader(doc: PdfDocument): (page?: number) => string | null {
  let pdf: CanonicalPdf;
  try {
    pdf = readCanonicalPdf(doc.saveWithoutSecurity());
  } catch {
    return () => null;
  }
  return (page) => {
    try {
      const owner = page ? pdf.object(page).value : resolveValue(pdf, get(pdf.trailer, 'Root'))!;
      const ref = get(owner, 'Metadata');
      if (ref?.kind !== 'ref') return '';
      const { stream } = pdf.object(ref.num);
      if (!stream) return '';
      // PDFium saves compressed XMP as it is, but without its /Filter
      return xmlText(stream[0] === 0x78 ? unzlibSync(stream) : stream);
    } catch {
      return null;
    }
  };
}

/** `bytes` as UTF-8, or as UTF-16 with its mark; throws for anything else. */
function strictText(bytes: Uint8Array): string {
  const mark = (bytes[0]! << 8) | bytes[1]!;
  const encoding = mark === 0xfffe ? 'utf-16le' : mark === 0xfeff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (/[^\P{Cc}\t\n\f\r]/u.test(text)) throw new Error('not text');
  return text;
}

/** An XML file as written, and what its text and attributes say; throws for damaged XML. */
function xmlText(bytes: Uint8Array): string {
  const source = strictText(bytes);
  const values = (node: XNode): string[] =>
    node.t === 'tx'
      ? [node.s]
      : [...node.attrs.map(([, value]) => value), ...node.kids.flatMap(values)];
  return [source, ...values(parseXml(source))].join('\n');
}

/** What a file says, or null for a kind that may write its text in another way than as it reads. */
function fileText(name: string, bytes: Uint8Array): string | null {
  try {
    if (/\.xml$/i.test(name)) return xmlText(bytes);
    if (/\.csv$/i.test(name)) return strictText(bytes).replaceAll('""', '"');
    return /\.(txt|tsv|log)$/i.test(name) ? strictText(bytes) : null;
  } catch {
    return null;
  }
}

export const splitPlaces = (places: readonly TextPlace[]) => ({
  found: places.filter((place) => typeof place !== 'object'),
  unsearched: places.flatMap((place) => (typeof place === 'object' ? [place.unsearched] : [])),
});

export const placesText = <T extends string | number | null>(
  places: readonly T[],
  label = (place: T) => (typeof place === 'number' ? `page ${place}` : `${place}`),
): string =>
  places.slice(0, MAX_NAMED).map(label).join(', ') + (places.length > MAX_NAMED ? ', …' : '');

/** What an agent is told, in the app and on the command line. */
export const placesNote = (places: readonly TextPlace[]): string => {
  const { found, unsearched } = splitPlaces(places);
  return [
    ...(found.length
      ? [
          `the redacted text is still in: ${placesText(found)} (pdf_bookmarks_set, pdf_metadata_set, pdf_metadata_remove and pdf_attachment_remove change what is not on a page)`,
        ]
      : []),
    ...(unsearched.length
      ? [
          `these were not searched for the redacted text: ${placesText(unsearched, (name) => (name === null ? 'the XMP metadata' : JSON.stringify(name)))}`,
        ]
      : []),
  ].join('; ');
};

export const withPlaces = (done: string, places: readonly TextPlace[] | null): string =>
  places?.length ? `${done} Note: ${placesNote(places)}.` : done;
