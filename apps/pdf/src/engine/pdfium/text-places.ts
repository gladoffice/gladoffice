// SPDX-License-Identifier: Apache-2.0
/**
 * Where redacted text still stands in the file (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out): named after a redaction, never removed with it. One walk visits
 * every object; what it meets is searched for certain, or its place is named as not searched.
 */
import { parseXml, textOf, walk } from '@gladoffice/gladformat';
import { get, name, pageNumbers, parseValue, readCanonicalPdf } from '../pdfdoc/compact';
import { resolveValue, rewriteCanonicalPdf, set } from '../pdfdoc/compact';
import type { CanonicalPdf, Value } from '../pdfdoc/compact';
import { xmpStreams } from '../pdfdoc/scrub';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { parseOps } from '../text/pdfdoc/contentOps';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import { PdfDocument } from './document';
import { readMetadata } from './metadata';
import { extractPageText } from './text';

const PARTS = ['bookmarks', 'properties', 'attachments'] as const;
/** A number is a one-based page. */
type Place = (typeof PARTS)[number] | number;
/** Where the text still stands, or what was not surely read (of an attached file, its name). */
type TextPlace = Place | { unsearched: Place; file?: string };
/** What a person is told about a redaction. */
export interface Redacted {
  places: readonly TextPlace[];
  /** one-based numbers of the pages that became pictures */
  pictures: readonly number[];
  /** the form fields that went, by name, and the one-based numbers of the pages of notes */
  removed: readonly (string | number)[];
}
/** A title, the text of a page, or that of a form its resources name, which another may draw. */
type Kind = 'title' | 'page' | 'form';
type Look = (text: string, place: Place, kind?: Kind) => void;
type Say<T> = (place: Place, file?: string) => T;
/** A value in the entry `key`, perhaps of an attached `file`. */
type Item = { value: Value; key: string; place: Place; file?: string; kind?: Kind };

/** What one search decodes in all; a stream past it is not searched. */
const MAX_DECODED = 16 * 1024 * 1024;
const MAX_NAMED = 8;
/** Entries without words: how things are drawn, dates, ids, ways to other parts of the file. */
const WORDLESS =
  /^(Font|ColorSpace|CS|DecodeParms|OutputIntents|DA|DS|M|CreationDate|ModDate|LastModified|NM|ID|Lang|S[ED])$/;
/** Streams that draw without words. */
const DRAWS = ['FunctionType', 'ShadingType', 'HalftoneType'];
/** What a picture's own Exif, XMP, IPTC or comment starts with. */
const PICTURE_DATA = /Exif\0|http:\/\/ns\.adobe|Photoshop 3|uuid|xml |\xff[\xfe\x64]/;

/** Bytes of a number, by its type in Exif; the other types may hold text. */
const NUMBERS: Record<number, number> = { 1: 1, 3: 2, 4: 4, 5: 8, 9: 4, 10: 8 };

/** Whether `exif` (from its byte order on) is all numbers, as Word writes it into its pictures:
 * what is read as one is blanked, and nothing else may be left. */
function onlyNumbers(exif: string): boolean {
  const left = fromLatin1(exif);
  const blank = (at: number, size: number) => left.fill(0, at, at + size);
  const byte = (at: number) => exif.charCodeAt(at) || 0;
  const [high, low] = exif[0] === 'I' ? [1, 0] : [0, 1];
  const u16 = (at: number) => byte(at + high) * 256 + byte(at + low);
  const u32 = (at: number) => u16(at + high * 2) * 65536 + u16(at + low * 2);
  const directories = [u32(4)];
  blank(0, 8);
  for (const at of directories) {
    const end = at + 2 + u16(at) * 12;
    // a second directory describes a thumbnail
    if (end + 4 > exif.length || directories.length > 4 || u32(end)) return false;
    blank(at, 2);
    for (let entry = at + 2; entry < end; entry += 12) {
      const [tag, type, count] = [u16(entry), u16(entry + 2), u32(entry + 4)];
      const size = NUMBERS[type];
      if (!size || count > (size > 1 ? 6 : 1)) return false;
      if (/^(8769|8825|a005)$/.test(tag.toString(16))) directories.push(u32(entry + 8));
      const apart = size * count > 4;
      blank(entry, apart ? 12 : 8);
      blank(apart ? u32(entry + 8) : entry + 8, size * count);
    }
  }
  return left.every((rest) => rest === 0);
}

/** Whether a JPEG's or JPEG 2000's own bytes may hold words. */
function hasOwnText(picture: string): boolean {
  const at = picture.indexOf('\xff\xe1');
  const size = picture.charCodeAt(at + 2) * 256 + picture.charCodeAt(at + 3);
  const block = at < 0 ? '' : picture.slice(at + 4, at + 2 + size);
  const numbers = block.startsWith('Exif\0\0') && onlyNumbers(block.slice(6));
  return PICTURE_DATA.test(numbers ? picture.replace(block, '') : picture);
}

/** Whether a picture written into the drawing `num` (BI … EI) may hold words of its own; null when
 * that cannot be read. */
function inlineOwnText(pdf: CanonicalPdf, num: number): boolean | null {
  try {
    const drawing = decodeFormContent(pdf, pdf.object(num));
    if (!drawing.includes('/DCT')) return false;
    let start = 0;
    return parseOps(drawing, true).some(({ op, start: at, end }) => {
      if (op === 'BI') start = at;
      if (op !== 'EI') return false;
      const picture = drawing.slice(start, end);
      const head = picture.slice(0, picture.search(/\sID\s/));
      // under another filter its bytes are not read, as with a picture object
      const packed = /\/F(?:ilter)?\s*\[\s*\/\w+\s*\//.test(head);
      return head.includes('/DCT') && (packed || hasOwnText(picture));
    });
  } catch {
    return null;
  }
}

/** One form for every way to write the same words; PDFium's hyphen at a line's end is U+0002. */
const plain = (text: string) =>
  text
    .replaceAll('\x02', '-')
    .replace(/[‘’‚‛ʼ′´]/g, "'")
    .replace(/[“”„‟«»″]/g, '"')
    .normalize('NFKC')
    // both, as ß is SS and ς is Σ
    .toLowerCase()
    .toUpperCase()
    .replace(/[\p{Pd}\u2212\ufffe](?:[\r\n]\s*)?|[\p{Cf}\u0307]/gu, '')
    .replace(/\s\s+|[^\S ]/g, ' ')
    .trim();

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** Any of `terms`, but not inside a longer word; a script without spaces does not tell that. */
export function wholeWords(terms: Iterable<string>): RegExp {
  const letter = String.raw`(?![\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}])[\p{L}\p{M}\p{N}]`;
  const edge = `(?<!${letter}(?=${letter}))`;
  return new RegExp(`${edge}(?:${[...terms].map(escaped).join('|') || '(?!)'})${edge}`, 'u');
}

export async function findTextPlaces(
  doc: PdfDocument,
  terms: Iterable<string>,
): Promise<TextPlace[]> {
  // a single letter or digit would be found everywhere
  const wanted = [...new Set([...terms].map(plain))].filter((term) => term.length > 1);
  if (!wanted.length) return [];
  const lines = wanted.join('\n');
  const any = new RegExp(wanted.map(escaped).join('|'), 'g');
  const words = /[\p{L}\p{M}\p{N}]+/gu;
  const redacted = new Set([...terms].join('\n').match(words)?.map(plain));
  const found = new Set<Place>();
  const missed = new Map<string, Exclude<TextPlace, Place>>();
  const onPages = new Set<string>();
  const look: Look = (text, place, kind) => {
    const said = plain(text);
    const hits = said.match(any) ?? [];
    if (kind === 'page') for (const hit of hits) onPages.add(hit);
    // a title can also stand whole inside a longer redacted line
    const inside = kind === 'title' && said.length > 3 && lines.includes(said);
    if (inside || hits.some((hit) => kind !== 'form' || !onPages.has(hit))) found.add(place);
  };
  const miss: Say<void> = (unsearched, named) => {
    const file = named?.replace(words, (word) => (redacted.has(plain(word)) ? '…' : word));
    missed.set(`${file} ${unsearched}`, { unsearched, file });
  };
  const pages = Array.from({ length: doc.pageCount }, (_, index) => index + 1);
  for (const page of pages) look(extractPageText(doc, page - 1), page, 'page');
  const { title, author, subject, keywords, custom } = readMetadata(doc);
  for (const text of [title, author, subject, keywords, ...Object.values(custom)])
    look(text, 'properties', 'title');
  try {
    const bytes = doc.save({ withoutSecurity: true, open: true });
    await lookInForms(bytes, searchObjects(readCanonicalPdf(bytes), look, miss), look);
  } catch {
    for (const place of [...PARTS, ...pages]) miss(place);
  }
  return [
    ...[...PARTS, ...pages].filter((place) => found.has(place)),
    ...[...missed]
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .flatMap(([, part]) => (part.file || !found.has(part.unsearched) ? [part] : [])),
  ];
}

/** Returns the forms, which only PDFium can read, and the pictures. */
function searchObjects(pdf: CanonicalPdf, look: Look, miss: Say<void>) {
  let left = MAX_DECODED;
  const forms = new Map<number, Item>();
  const pictures = new Set<number>();
  const streamText = (num: number) => {
    try {
      const bytes = fromLatin1(decodeFormContent(pdf, pdf.object(num), left));
      left -= bytes.length;
      return strictText(bytes);
    } catch {
      return null;
    }
  };
  const lookInStream = (num: number, item: Item) => {
    const { key, place, file } = item;
    const { value, stream } = pdf.object(num);
    if (file !== undefined) {
      const text = /\.(txt|csv|tsv)$/i.test(file) ? streamText(num) : null;
      // a spreadsheet's export doubles the quotes of a cell
      if (text !== null) look(text.replaceAll('""', '"'), place);
      else miss(place, file);
    } else if (key === 'Contents' || get(value, 'BBox')) {
      if (get(value, 'BBox')) forms.set(num, item);
      const says = inlineOwnText(pdf, num);
      if (says !== false) miss(says ? 'properties' : place);
    } else if (get(value, 'Width')) {
      pictures.add(num);
      const filters = JSON.stringify(resolveValue(pdf, get(value, 'Filter')) ?? '');
      const says = () => filters.includes(',{') || hasOwnText(toLatin1(stream!));
      if (/DCT|JPX/.test(filters) && says()) miss('properties');
    } else if (!DRAWS.some((entry) => get(value, entry))) miss(place);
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
      look(text, item.place, key === 'Title' ? 'title' : undefined);
      if (/[%#+]/.test(text)) look(unescaped(text), item.place);
      if (/^R[CV]$/.test(key) && !lookInXml(`<x>${text}</x>`, item.place, look)) miss(item.place);
    } else {
      const page = get(value, 'Pg');
      const named = resolveValue(pdf, get(value, 'UF') ?? get(value, 'F'));
      const fileName = named && isText(named) ? readText(named) : '';
      const attached = get(value, 'EF') || key === 'EmbeddedFiles';
      const own = attached ? 'attachments' : page?.kind === 'ref' && pages.get(page.num);
      for (const pair of value.pairs) {
        const entry = name(pair.key);
        const place = /^(Outlines|Dests)$/.test(entry) ? 'bookmarks' : own || item.place;
        // the states of a button and the older kind of named destinations
        if (/^(N|Dests)$/.test(key) && !/^(Names|Kids|Limits)$/.test(entry))
          look(unescaped(entry), place);
        if (WORDLESS.test(entry)) continue;
        const file = entry === 'EF' ? fileName : item.file;
        // a field's other kids belong to their own pages, those on none to the document
        if (entry === 'Kids' && typeof place === 'number')
          todo.unshift({ value: pair.value, key: entry, place: 'properties' });
        else
          todo.push({
            value: pair.value,
            key: entry,
            place,
            file,
            kind: key === 'XObject' ? 'form' : undefined,
          });
      }
    }
  }
  return { forms, pictures };
}

/** Has PDFium read each form and pattern, drawn or not, as a page of its own. */
async function lookInForms(
  bytes: Uint8Array,
  { forms, pictures }: ReturnType<typeof searchObjects>,
  look: Look,
): Promise<void> {
  const pages = rewriteCanonicalPdf(bytes, {
    removed: pictures,
    mutate({ trailer, object, add }) {
      const draw = add(parseValue('<</Length 5>>'), fromLatin1('/X Do')).num;
      const kids = [...forms.keys()].map((num) => {
        set(object(num).value, 'Subtype', parseValue('/Form'));
        const resources = `<</XObject<</X ${num} ${object(num).gen} R>>>>`;
        const page = `<</Type/Page/Contents ${draw} 0 R/Resources${resources}>>`;
        return `${add(parseValue(page)).num} 0 R`;
      });
      const tree = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`;
      const root = `<</Type/Catalog/Pages ${add(parseValue(tree)).num} 0 R>>`;
      set(trailer, 'Root', add(parseValue(root)));
    },
  });
  const doc = await PdfDocument.open(pages);
  try {
    for (const [index, { place, kind }] of [...forms.values()].entries()) {
      look(extractPageText(doc, index), place, kind);
      doc.releasePage(index);
    }
  } finally {
    doc.dispose();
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
      for (const [key, value] of el.attrs)
        look(value, place, key.startsWith('dc:') ? 'title' : undefined);
      if (el.name.startsWith('dc:')) walk(el, (part) => look(textOf(part), place, 'title'));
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

/** Which pages a redaction turned into pictures, and why; '' for none. */
export const picturesNote = (pages: readonly number[]): string =>
  pages.length
    ? `${pages.length > 1 ? 'pages' : 'page'} ${pages.join(', ')} became a picture without any text, because a mark there touches more than plain text and lines (a picture, a form, a pattern or the like) or the page is a scan with hidden text, which cannot surely be removed in place; recognizing the text (pdf_ocr) makes it searchable again`
    : '';

/** Which form fields and notes went with the text; '' for none. */
export const removedNote = (removed: Redacted['removed']): string =>
  removed.length
    ? `also removed, as they lay under a mark or held the marked words: ${removed.map((what) => (typeof what === 'number' ? `notes on page ${what}` : `the form field "${what}"`)).join(', ')}`
    : '';

export const withNotes = (done: string, redacted: Redacted | null): string => {
  const { pictures = [], removed = [], places = [] } = redacted ?? {};
  const notes = [picturesNote(pictures), removedNote(removed), placesNote(places)].filter(Boolean);
  return notes.length ? `${done} Note: ${notes.join('; ')}.` : done;
};
