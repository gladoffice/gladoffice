// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands outside the pages (docs/spec/editors/pdf.md, What redaction
 * and Remove metadata take out): named after a redaction, never removed with it.
 */
import { listAttachments, readAttachment } from './attachments';
import { readBookmarks, type Bookmark } from './bookmarks';
import type { PdfDocument } from './document';
import { readMetadata } from './metadata';

export interface TextPlace {
  place: 'bookmarks' | 'properties' | 'attachments';
  /** The property or the attached file. */
  name?: string;
}

/** An attached file past this size is searched by its name only. */
const MAX_ATTACHMENT = 32 * 1024 * 1024;

export function findTextPlaces(doc: PdfDocument, terms: Iterable<string>): TextPlace[] {
  // a single letter or digit would be found everywhere
  const wanted = [...terms].filter((term) => term.length > 1);
  if (!wanted.length) return [];
  const holds = (text: string) => wanted.some((term) => text.includes(term));
  const inTitles = (list: Bookmark[]): boolean =>
    list.some((bookmark) => holds(bookmark.title) || inTitles(bookmark.children));
  const places: TextPlace[] = inTitles(readBookmarks(doc)) ? [{ place: 'bookmarks' }] : [];
  const { title, author, subject, keywords, custom } = readMetadata(doc);
  for (const [name, text] of Object.entries({ title, author, subject, keywords, ...custom }))
    if (holds(text)) places.push({ place: 'properties', name });
  for (const { index, name, description, size } of listAttachments(doc)) {
    const text = () =>
      size <= MAX_ATTACHMENT ? new TextDecoder().decode(readAttachment(doc, index)) : '';
    if (holds(`${name}\n${description}`) || holds(text()))
      places.push({ place: 'attachments', name });
  }
  return places;
}

/** "bookmarks; attachments (a.txt, b.txt)", each place once. */
export function placesText(
  places: readonly TextPlace[],
  label: (place: TextPlace['place']) => string = (place) => place,
): string {
  const names = new Map<TextPlace['place'], Set<string>>();
  for (const { place, name } of places) {
    if (!names.has(place)) names.set(place, new Set());
    if (name) names.get(place)!.add(name);
  }
  return [...names]
    .map(([place, set]) => label(place) + (set.size ? ` (${[...set].join(', ')})` : ''))
    .join('; ');
}

/** What an agent is told, in the app and on the command line; '' when nothing is left. */
export const placesNote = (places: readonly TextPlace[]): string =>
  places.length
    ? `the redacted text is still in: ${placesText(places)} (pdf_bookmarks_set, pdf_metadata_set and pdf_attachment_remove change them)`
    : '';

/** `done`, and where the redacted text still stands. */
export const withPlaces = (done: string, places: readonly TextPlace[]): string =>
  places.length ? `${done} Note: ${placesNote(places)}.` : done;
