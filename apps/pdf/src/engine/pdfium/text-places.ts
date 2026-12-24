// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands in the file (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): named after a redaction, never removed with it.
 */
import { unzlibSync } from 'fflate';
import { get, readCanonicalPdf, resolveValue } from '../pdfdoc/compact';
import { readAnnotations } from './annots';
import { listAttachments, readAttachment } from './attachments';
import { readBookmarks, type Bookmark } from './bookmarks';
import type { PdfDocument } from './document';
import { readFields } from './forms';
import { readMetadata } from './metadata';
import { extractPageText } from './text';

/** A number is a one-based page; `unsearched`, an attached file whose text cannot be read here. */
export type TextPlace =
  'bookmarks' | 'properties' | 'attachments' | number | { unsearched: string };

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
  if (
    [title, author, subject, keywords, ...Object.values(custom)].some(names) ||
    holds(readXmp(doc))
  )
    places.push('properties');
  const unsearched: TextPlace[] = [];
  let attached = false;
  for (const { index, name, description, size } of listAttachments(doc)) {
    // an attachment without a file has size 0 and cannot be read
    const text = size > 0 && size <= MAX_ATTACHMENT ? plainText(readAttachment(doc, index)) : '';
    if (holds(`${name}\n${description}\n${text ?? ''}`)) attached = true;
    else if (text === null || size > MAX_ATTACHMENT) unsearched.push({ unsearched: name });
  }
  if (attached) places.push('attachments');
  for (let page = 0; page < doc.pageCount; page++) {
    const notes = readAnnotations(doc, page).map((note) => note.contents);
    const answers = readFields(doc, page).map((field) => field.value);
    if ([extractPageText(doc, page), ...notes, ...answers].some(holds)) places.push(page + 1);
  }
  return [...places, ...unsearched];
}

/** The catalog's XMP metadata; '' without any, or when it cannot be read. */
function readXmp(doc: PdfDocument): string {
  try {
    const pdf = readCanonicalPdf(doc.saveWithoutSecurity());
    const ref = get(resolveValue(pdf, get(pdf.trailer, 'Root'))!, 'Metadata');
    const stream = ref?.kind === 'ref' && pdf.object(ref.num).stream;
    if (!stream) return '';
    // PDFium saves compressed XMP as it is, but without its /Filter
    const bytes = stream[0] === 0x78 ? unzlibSync(stream) : stream;
    return new TextDecoder().decode(bytes).replaceAll('&amp;', '&');
  } catch {
    return '';
  }
}

/** The text of a file, or null for a PDF or a binary file (Office, ZIP, picture). */
function plainText(bytes: Uint8Array): string | null {
  const text = new TextDecoder().decode(bytes);
  return text.startsWith('%PDF') || text.includes('\0') ? null : text;
}

export const splitPlaces = (places: readonly TextPlace[]) => ({
  found: places.filter((place) => typeof place !== 'object'),
  unsearched: places.flatMap((place) => (typeof place === 'object' ? [place.unsearched] : [])),
});

export const placesText = <T extends string | number>(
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
          `these attached files were not searched for the redacted text: ${placesText(unsearched, (name) => JSON.stringify(name))}`,
        ]
      : []),
  ].join('; ');
};

export const withPlaces = (done: string, places: readonly TextPlace[] | null): string =>
  places?.length ? `${done} Note: ${placesNote(places)}.` : done;
