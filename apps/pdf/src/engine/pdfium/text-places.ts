// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands in the file (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): named after a redaction, never removed with it. One walk visits
 * every object; what it meets is searched for certain, or its place is named as not searched.
 */
import { parseXml, textOf, walk } from '@gladoffice/gladformat';
import { get, name, pageNumbers, readCanonicalPdf, resolveValue, set } from '../pdfdoc/compact';
import type { CanonicalPdf, Value } from '../pdfdoc/compact';
import { xmpStreams } from '../pdfdoc/scrub';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import type { PdfDocument } from './document';
import { readMetadata } from './metadata';
import { extractPageText } from './text';

const PARTS = ['bookmarks', 'properties', 'attachments'] as const;
/** A number is a one-based page. */
export type Place = (typeof PARTS)[number] | number;
/** Where the text still stands, or what was not surely read (of an attached file, its name). */
export type TextPlace = Place | { unsearched: Place; file?: string };
type Look = (text: string, place: Place, title?: boolean) => void;
type Say<T> = (place: Place, file?: string) => T;
/** A value in the entry `key`, of an attached `file` or a `stamp`: an annotation drawn with words. */
type Item = { value: Value; key: string; place: Place; file?: string; stamp?: boolean };

/** What one search decodes in all; a stream past it is not searched. */
const MAX_DECODED = 16 * 1024 * 1024;
const MAX_NAMED = 8;
/** Entries without words: how things are drawn, dates, ids, ways to other parts of the file. */
const WORDLESS =
  /^(Font|ColorSpace|CS|DecodeParms|OutputIntents|DA|DS|M|CreationDate|ModDate|LastModified|NM|ID|Lang|S[ED])$/;
/** Streams that only draw: the page's text has what they show. */
const DRAWS = ['BBox', 'FunctionType', 'ShadingType', 'HalftoneType'];
/** What a picture's own Exif, XMP, IPTC or comment starts with. */
const PICTURE_DATA = /Exif\0|http:\/\/ns\.adobe|Photoshop 3|uuid|xml |\xff[\xfe\x64]/;

const INVISIBLE = /\p{Cf}/gu;
const GAPS = /\s\s+|[^\S ]/g;
const plain = (text: string) =>
  text.normalize('NFKC').replace(INVISIBLE, '').replace(GAPS, ' ').trim().toLowerCase();

export function findTextPlaces(doc: PdfDocument, terms: Iterable<string>): TextPlace[] {
  // a single letter or digit would be found everywhere
  const wanted = [...new Set([...terms].map(plain))].filter((term) => term.length > 1);
  if (!wanted.length) return [];
  const lines = wanted.join('\n');
  const any = new RegExp(lines.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replaceAll('\n', '|'));
  const words = /[\p{L}\p{M}\p{N}]+/gu;
  const redacted = new Set(lines.match(words));
  const found = new Set<Place>();
  const missed = new Map<string, Exclude<TextPlace, Place>>();
  const look: Look = (text, place, title) => {
    const said = plain(text);
    // a title can also stand whole inside a longer redacted line
    if (any.test(said) || (title && said.length > 3 && lines.includes(said))) found.add(place);
  };
  const miss: Say<void> = (unsearched, named) => {
    const file = named?.replace(words, (word) => (redacted.has(plain(word)) ? '…' : word));
    missed.set(`${file} ${unsearched}`, { unsearched, file });
  };
  const pages = Array.from({ length: doc.pageCount }, (_, index) => index + 1);
  const { title, author, subject, keywords, custom } = readMetadata(doc);
  for (const text of [title, author, subject, keywords, ...Object.values(custom)])
    look(text, 'properties', true);
  try {
    searchObjects(readCanonicalPdf(doc.saveWithoutSecurity()), look, miss);
  } catch {
    for (const place of [...PARTS, ...pages]) miss(place);
  }
  for (const page of pages) if (!found.has(page)) look(extractPageText(doc, page - 1), page);
  return [
    ...[...PARTS, ...pages].filter((place) => found.has(place)),
    ...[...missed]
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .flatMap(([, part]) => (part.file || !found.has(part.unsearched) ? [part] : [])),
  ];
}

function searchObjects(pdf: CanonicalPdf, look: Look, miss: Say<void>): void {
  let left = MAX_DECODED;
  const streamText = (num: number) => {
    try {
      const bytes = fromLatin1(decodeFormContent(pdf, pdf.object(num), left));
      left -= bytes.length;
      return strictText(bytes);
    } catch {
      return null;
    }
  };
  const lookInStream = (num: number, { key, place, file }: Item) => {
    const { value, stream } = pdf.object(num);
    if (file !== undefined) {
      const text = /\.(txt|csv|tsv)$/i.test(file) ? streamText(num) : null;
      // a spreadsheet's export doubles the quotes of a cell
      if (text !== null) look(text.replaceAll('""', '"'), place);
      else miss(place, file);
    } else if (get(value, 'Width')) {
      const filters = JSON.stringify(resolveValue(pdf, get(value, 'Filter')) ?? '');
      const says = () => PICTURE_DATA.test(new TextDecoder('latin1').decode(stream));
      if (/DCT|JPX/.test(filters) && (filters.includes(',{') || says())) miss('properties');
    } else if (key !== 'Contents' && !DRAWS.some((entry) => get(value, entry))) miss(place);
  };

  const pages = new Map([...pageNumbers(pdf)].map((num, index) => [num, index + 1]));
  const xmp = xmpStreams(pdf);
  for (const num of xmp) {
    const { value, stream } = pdf.object(num);
    // PDFium saves compressed XMP as it is, but without its /Filter
    if (stream![0] === 0x78) set(value, 'Filter', { kind: 'atom', raw: '/FlateDecode' });
    if (!lookInXml(streamText(num), 'properties', look)) miss('properties');
  }
  const seen = new Set([...pages.keys(), ...xmp]);
  const todo: Item[] = [{ value: pdf.trailer, key: '', place: 'properties' }];
  // the last is taken first, and an object belongs to the first place that reaches it
  for (const [num, place] of [...pages].reverse())
    todo.push({ value: pdf.object(num).value, key: '', place });
  for (let item = todo.pop(); item; item = todo.pop()) {
    const { value, key } = item;
    if (value.kind === 'ref') {
      if (seen.has(value.num)) continue;
      seen.add(value.num);
      const object = pdf.object(value.num);
      if (object.stream) lookInStream(value.num, item);
      todo.push({ ...item, value: object.value, key: object.stream ? '' : key });
    } else if (value.kind === 'array') {
      // how a destination shows its page is no name
      for (const entry of value.items)
        todo.push({ ...item, value: entry, key: /^D(est)?$/.test(key) ? '' : key });
    } else if (value.kind === 'atom') {
      const text = isText(value) ? readText(value) : /^(D|D?V|Dest)$/.test(key) ? value.raw : '';
      look(text, item.place, key === 'Title');
      if (/[%#+]/.test(text)) look(unescaped(text), item.place);
      if (/^R[CV]$/.test(key) && !lookInXml(`<x>${text}</x>`, item.place, look)) miss(item.place);
    } else {
      const page = get(value, 'Pg');
      const named = resolveValue(pdf, get(value, 'UF') ?? get(value, 'F'));
      const fileName = named && isText(named) ? readText(named) : '';
      const attached = get(value, 'EF') || key === 'EmbeddedFiles';
      const own = attached ? 'attachments' : page?.kind === 'ref' && pages.get(page.num);
      const says = /\/(Widget|FreeText)"/.test(JSON.stringify(get(value, 'Subtype') ?? ''));
      for (const pair of value.pairs) {
        const entry = name(pair.key);
        const place = /^(Outlines|Dests)$/.test(entry) ? 'bookmarks' : own || item.place;
        // the states of a button and the older kind of named destinations
        if (/^(N|Dests)$/.test(key) && !/^(Names|Kids|Limits)$/.test(entry))
          look(unescaped(entry), place);
        if (entry === 'Font' && item.stamp) miss(place);
        // a field's other kids may be on other pages
        if (WORDLESS.test(entry) || (entry === 'Kids' && typeof place === 'number')) continue;
        const file = entry === 'EF' ? fileName : item.file;
        const stamp = item.stamp || (entry === 'AP' && !says);
        todo.push({ value: pair.value, key: entry, place, file, stamp });
      }
    }
  }
}

/** Looks in XML as written, in its values, and in its text without tags; false when not surely read. */
function lookInXml(source: string | null, place: Place, look: Look): boolean {
  // a reference that is not read here may stand for anything
  if (source === null || /&(?!(amp|lt|gt|quot|apos|#\w+);)/.test(source)) return false;
  try {
    const root = parseXml(source);
    look(`${source}\n${source.replace(/<[^>]*>/g, '')}\n${textOf(root)}`, place);
    walk(root, (el) => {
      for (const [key, value] of el.attrs) look(value, place, key.startsWith('dc:'));
      if (el.name.startsWith('dc:')) walk(el, (part) => look(textOf(part), place, true));
    });
    return true;
  } catch {
    return false;
  }
}

/** The escapes of an address or a PDF name decoded. */
const unescaped = (text: string) => {
  const bytes = text
    .replaceAll('+', ' ')
    .replace(/[%#]([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return strictText(fromLatin1(bytes)) ?? bytes;
};

/** `bytes` as UTF-8, or as UTF-16 with its mark; null for anything else. */
function strictText(bytes: Uint8Array): string | null {
  const encoding = bytes[0] === 0xff ? 'utf-16le' : bytes[0] === 0xfe ? 'utf-16be' : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    return /[^\P{Cc}\t\n\f\r]/u.test(text) ? null : text;
  } catch {
    return null;
  }
}

/** The places that hold the text, then those not searched, as two lines; '' for none. */
export function placesText(places: readonly TextPlace[], label: Say<string>) {
  const line = (list: string[]) =>
    list.slice(0, MAX_NAMED).join(', ') + (list.length > MAX_NAMED ? ', …' : '');
  const found = places.filter((place) => typeof place !== 'object').map((place) => label(place));
  const missed = places.filter((place) => typeof place === 'object');
  return { found: line(found), unsearched: line(missed.map((p) => label(p.unsearched, p.file))) };
}

/** What an agent is told, in the app and on the command line. */
export function placesNote(places: readonly TextPlace[]): string {
  const label: Say<string> = (place, file) =>
    file ? JSON.stringify(file) : typeof place === 'number' ? `page ${place}` : place;
  const { found, unsearched } = placesText(places, label);
  const left = `the redacted text is still in: ${found} (pdf_bookmarks_set, pdf_metadata_set, pdf_metadata_remove and pdf_attachment_remove change what is not on a page)`;
  const missed = `these were not searched for the redacted text: ${unsearched}`;
  return [found && left, unsearched && missed].filter(Boolean).join('; ');
}

export const withPlaces = (done: string, places: readonly TextPlace[] | null): string =>
  places?.length ? `${done} Note: ${placesNote(places)}.` : done;
