// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands in the file (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): named after a redaction, never removed with it.
 */
import { parseXml, type XNode } from '@gladoffice/gladformat';
import { get, readCanonicalPdf, resolveValue, set, type Value } from '../pdfdoc/compact';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import { readAnnotations } from './annots';
import { listAttachments } from './attachments';
import { readBookmarks, type Bookmark } from './bookmarks';
import type { PdfDocument } from './document';
import { readFields } from './forms';
import { readMetadata } from './metadata';
import { extractPageText } from './text';

/**
 * A number is a one-based page; `unsearched`, an attached file (its name) or the XMP metadata
 * (null) whose text is not surely read here.
 */
export type TextPlace =
  'bookmarks' | 'properties' | 'attachments' | number | { unsearched: string | null };

const MAX_NAMED = 8;

export function findTextPlaces(doc: PdfDocument, terms: Iterable<string>): TextPlace[] {
  const plain = (text: string) => text.normalize().replace(/\s+/g, ' ').trim().toLowerCase();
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
  const { xmp, files } = carriedParts(doc);
  const xmpTexts = xmp.map(xmlTexts);
  if (
    [title, author, subject, keywords, ...Object.values(custom)].some(names) ||
    xmpTexts.some((texts) => texts && (holds(texts.all) || texts.titles.some(names)))
  )
    places.push('properties');
  const unsearched: (string | null)[] = [];
  if (xmpTexts.includes(null) && !places.includes('properties')) unsearched.push(null);
  for (const { name, description, contents } of files) {
    const texts = contents.map((bytes) => fileText(name, bytes));
    const inside = texts.some((text, i) =>
      holds(text ?? new TextDecoder().decode(contents[i] ?? undefined)),
    );
    if ((inside || holds(`${name}\n${description}`)) && !places.includes('attachments'))
      places.push('attachments');
    if (!inside && texts.includes(null)) unsearched.push(withoutTerms(name, wanted));
  }
  for (let page = 0; page < doc.pageCount; page++) {
    const notes = readAnnotations(doc, page).map((note) => note.contents);
    const answers = readFields(doc, page).map((field) => field.value);
    if ([extractPageText(doc, page), ...notes, ...answers].some(holds)) places.push(page + 1);
  }
  return [...places, ...unsearched.map((name) => ({ unsearched: name }))];
}

const WORDS = /[\p{L}\p{M}\p{N}]+/gu;

/** A file's name, with `…` for what it repeats of the redacted text. */
function withoutTerms(name: string, terms: string[]): string {
  const words = terms.map((term) => term.match(WORDS) ?? []).filter((list) => list.length);
  if (!words.length) return name || '…';
  const whole = words.map((list) => list.join('[^\\p{L}\\p{M}\\p{N}]+')).join('|');
  const single = new Set(words.flat());
  return (
    name
      .normalize()
      .replace(new RegExp(whole, 'giu'), '…')
      .replace(WORDS, (word) => (single.has(word.toLowerCase()) ? '…' : word)) || '…'
  );
}

interface CarriedFile {
  name: string;
  description: string;
  contents: (Uint8Array | null)[];
}

/**
 * Every XMP stream and every file of the document, wherever they hang: each object is visited,
 * so no kind of owner can be missed. Null for contents that cannot be decoded.
 */
function carriedParts(doc: PdfDocument): { xmp: (Uint8Array | null)[]; files: CarriedFile[] } {
  try {
    const pdf = readCanonicalPdf(doc.saveWithoutSecurity());
    const xmp = new Set<number>();
    const files: CarriedFile[] = [];
    const isType = (value: Value, type: string) => {
      const named = get(value, 'Type');
      return named?.kind === 'atom' && named.raw === type;
    };
    const textOf = (value: Value | undefined) => {
      const text = resolveValue(pdf, value);
      return text && isText(text) ? readText(text) : '';
    };
    const contentsOf = (nums: Iterable<number>) =>
      [...nums].flatMap((num) => {
        const object = pdf.object(num);
        if (!object.stream) return [];
        // PDFium saves compressed XMP as it is, but without its /Filter
        if (isType(object.value, '/Metadata') && object.stream[0] === 0x78)
          set(object.value, 'Filter', { kind: 'atom', raw: '/FlateDecode' });
        try {
          return [fromLatin1(decodeFormContent(pdf, object))];
        } catch {
          return [null];
        }
      });
    const streams = (value: Value | undefined): number[] => {
      if (value?.kind === 'ref' && pdf.object(value.num).stream) return [value.num];
      const held = resolveValue(pdf, value);
      if (held?.kind === 'array') return held.items.flatMap(streams);
      return held?.kind === 'dict' ? held.pairs.flatMap((pair) => streams(pair.value)) : [];
    };
    const visit = (value: Value): void => {
      if (value.kind === 'array') value.items.forEach(visit);
      if (value.kind !== 'dict') return;
      const metadata = get(value, 'Metadata');
      if (metadata?.kind === 'ref') xmp.add(metadata.num);
      if (get(value, 'EF') || isType(value, '/Filespec'))
        files.push({
          name: textOf(get(value, 'UF')) || textOf(get(value, 'F')),
          description: textOf(get(value, 'Desc')),
          contents: contentsOf(
            new Set([...streams(get(value, 'EF')), ...streams(get(value, 'RF'))]),
          ),
        });
      value.pairs.forEach((pair) => visit(pair.value));
    };
    for (const num of pdf.numbers) {
      const { value } = pdf.object(num);
      if (isType(value, '/Metadata')) xmp.add(num);
      visit(value);
    }
    files.sort((a, b) => (a.name < b.name ? -1 : 1));
    return { xmp: contentsOf(xmp), files };
  } catch {
    const files = listAttachments(doc).map((file) => ({ ...file, contents: [null] }));
    return { xmp: [null], files };
  }
}

/** `bytes` as UTF-8, or as UTF-16 with its mark; throws for anything else. */
function strictText(bytes: Uint8Array): string {
  const mark = (bytes[0]! << 8) | bytes[1]!;
  const encoding = mark === 0xfffe ? 'utf-16le' : mark === 0xfeff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (/[^\P{Cc}\t\n\f\r]/u.test(text)) throw new Error('not text');
  return text;
}

/** An XML file as written with what its text and attributes say, and its Dublin Core values. */
function xmlTexts(bytes: Uint8Array | null): { all: string; titles: string[] } | null {
  if (!bytes) return null;
  try {
    const source = strictText(bytes);
    const all = [source];
    const titles: string[] = [];
    const visit = (node: XNode, inTitle: boolean): void => {
      const add = (text: string, title: boolean) => (title ? titles : all).push(text);
      if (node.t === 'tx') return void add(node.s, inTitle);
      for (const [name, value] of node.attrs) add(value, name.startsWith('dc:'));
      for (const kid of node.kids) visit(kid, inTitle || node.name.startsWith('dc:'));
    };
    visit(parseXml(source), false);
    return { all: all.join('\n'), titles };
  } catch {
    return null;
  }
}

/** What a file says, or null for a kind that may write its text in another way than as it reads. */
function fileText(name: string, bytes: Uint8Array | null): string | null {
  if (/\.xml$/i.test(name)) {
    const texts = xmlTexts(bytes);
    return texts && [texts.all, ...texts.titles].join('\n');
  }
  if (!bytes || !/\.(txt|csv|tsv)$/i.test(name)) return null;
  try {
    const text = strictText(bytes);
    // a spreadsheet's export doubles the quotes of a cell
    return `${text}\n${text.replaceAll('""', '"')}`;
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
          `the redacted text is still in: ${placesText(found)} (pdf_bookmarks_set, pdf_metadata_set, pdf_metadata_remove and pdf_attachment_remove change what is not on a page, but not the XMP metadata of a page or a picture)`,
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
