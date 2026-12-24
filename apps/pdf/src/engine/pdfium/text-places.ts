// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands in the file (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): named after a redaction, never removed with it.
 */
import { readAnnotations } from './annots';
import { listAttachments, readAttachment } from './attachments';
import { readBookmarks, type Bookmark } from './bookmarks';
import type { PdfDocument } from './document';
import { readFields } from './forms';
import { readMetadata } from './metadata';
import { extractPageText } from './text';

/** A number is a one-based page. */
export type TextPlace = 'bookmarks' | 'properties' | 'attachments' | number;

/** An attached file past this size is searched by its name only. */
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
  if ([title, author, subject, keywords, ...Object.values(custom)].some(names))
    places.push('properties');
  const attached = listAttachments(doc).some(
    ({ index, name, description, size }) =>
      holds(`${name}\n${description}`) ||
      // an attachment without a file has size 0 and cannot be read
      (size > 0 &&
        size <= MAX_ATTACHMENT &&
        holds(new TextDecoder().decode(readAttachment(doc, index)))),
  );
  if (attached) places.push('attachments');
  for (let page = 0; page < doc.pageCount; page++) {
    const notes = readAnnotations(doc, page).map((note) => note.contents);
    const answers = readFields(doc, page).map((field) => field.value);
    if ([extractPageText(doc, page), ...notes, ...answers].some(holds)) places.push(page + 1);
  }
  return places;
}

export const placesText = (
  places: readonly TextPlace[],
  label = (place: TextPlace) => (typeof place === 'number' ? `page ${place}` : place),
): string =>
  places.slice(0, MAX_NAMED).map(label).join(', ') + (places.length > MAX_NAMED ? ', …' : '');

/** What an agent is told, in the app and on the command line. */
export const placesNote = (places: readonly TextPlace[]): string =>
  `the redacted text is still in: ${placesText(places)} (pdf_bookmarks_set, pdf_metadata_set and pdf_attachment_remove change what is not on a page)`;

export const withPlaces = (done: string, places: readonly TextPlace[] | null): string =>
  places?.length ? `${done} Note: ${placesNote(places)}.` : done;
