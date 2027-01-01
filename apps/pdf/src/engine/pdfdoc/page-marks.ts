// SPDX-License-Identifier: Apache-2.0
/**
 * Puts marks drawn on a sheet into the contents of pages, and takes a group of marks out again
 * (docs/spec/editors/pdf.md, Marks on many pages). What a page has stays as it is, byte for byte.
 */
import { zlibSync } from 'fflate';
import { DECORATION_MARK, PAGE_MARK } from '../pdfium/decoration-groups';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { parseOps } from '../text/pdfdoc/contentOps';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import {
  get,
  name,
  pageNumbers,
  resolveValue,
  resourcesOf,
  set,
  type CanonicalPdf,
  type EditablePdf,
  type Ref,
  type Value,
} from './compact';

/** A name PDFium gives a resource it writes; the texts of what it writes are in hexadecimal. */
const SHEET_NAME = /\/FX[A-Z]\d+/g;

const atom = (raw: string): Value => ({ kind: 'atom', raw });
type Pair = { key: string; value: Value };
const pairsOf = (value: Value | undefined): Pair[] => (value?.kind === 'dict' ? value.pairs : []);

/** Adds contents to the file, one that many pages have once. */
function contentStreams(pdf: EditablePdf): (content: string) => Ref {
  const streams = new Map<string, Ref>();
  return (content) => {
    let ref = streams.get(content);
    if (!ref) {
      const data = zlibSync(fromLatin1(content));
      const dict: Value = { kind: 'dict', pairs: [] };
      set(dict, 'Filter', atom('/FlateDecode'));
      set(dict, 'Length', atom(String(data.length)));
      streams.set(content, (ref = pdf.add(dict, data)));
    }
    return ref;
  };
}

/** The streams of a page's content. */
function contentsOf(pdf: CanonicalPdf, page: Value): Value[] {
  const held = get(page, 'Contents');
  const list = resolveValue(pdf, held);
  if (list?.kind === 'array') return list.items;
  return held && list?.kind === 'dict' ? [held] : [];
}

/** What a stream draws; throws when it cannot be read. */
function textOf(pdf: CanonicalPdf, stream: Value): string {
  if (stream.kind !== 'ref') throw new Error('A content is no stream');
  return decodeFormContent(pdf, pdf.object(stream.num));
}

/** Whether a page's content, put between `q` and `Q`, leaves nothing to what is drawn after it. */
export function isClosed(pdf: CanonicalPdf, page: Value): boolean {
  let depth = 0;
  try {
    const content = contentsOf(pdf, page).map((stream) => textOf(pdf, stream));
    for (const { op } of parseOps(content.join('\n'), true)) {
      if (op === 'q') depth++;
      if (op === 'Q' && --depth < 0) return false;
    }
  } catch {
    return false;
  }
  return !depth;
}

/**
 * `pages` are the object numbers of the document's pages; `marked` has the index of each page that
 * gets marks, with that of the page whose marks it gets. Marks that are not `atBack` need a page
 * that `isClosed`.
 */
export function addMarks(
  pdf: EditablePdf,
  sheet: CanonicalPdf,
  pages: readonly number[],
  marked: ReadonlyMap<number, number>,
  atBack: boolean,
): void {
  /** The highest number in the names that earlier marks gave. */
  let round = 0;
  for (const num of pages)
    for (const { value } of pairsOf(resolveValue(pdf, resourcesOf(pdf, pdf.object(num).value))))
      for (const { key } of pairsOf(resolveValue(pdf, value)))
        round = Math.max(round, Number(/^\/GladM(\d+)FX/.exec(key)?.[1] ?? 0));

  const copies = new Map<number, Ref>();
  const copy = (value: Value): Value => {
    if (value.kind === 'array') return { kind: 'array', items: value.items.map(copy) };
    if (value.kind === 'dict')
      return { kind: 'dict', pairs: value.pairs.map((p) => ({ ...p, value: copy(p.value) })) };
    if (value.kind !== 'ref') return value;
    const known = copies.get(value.num);
    if (known) return known;
    const object = sheet.object(value.num);
    const ref = pdf.add(atom('null'), object.stream);
    copies.set(value.num, ref);
    pdf.object(ref.num).value = copy(object.value);
    return ref;
  };

  /** The marks of each page, and the entries of its tables of resources that they name. */
  const drawn = new Map<number, { content: string; used: [table: string, Pair][] }>();
  for (const num of pageNumbers(sheet)) {
    const drawing = sheet.object(num).value;
    const ours = `/GladM${++round}`;
    const entries = pairsOf(resolveValue(sheet, resourcesOf(sheet, drawing))).flatMap((table) =>
      pairsOf(resolveValue(sheet, table.value)).map((pair) => [name(table.key), pair] as const),
    );
    const text = contentsOf(sheet, drawing).map((stream) => textOf(sheet, stream));
    // what PDFium writes before the first object holds for every one
    const [head, ...parts] = text.join('\n').split(new RegExp(`/${PAGE_MARK}(\\d+) BMC\\s`));
    const here = new Map<number, string>();
    for (let at = 0; at < parts.length; at += 2) {
      const [index, part] = [Number(parts[at]), parts[at + 1]!];
      here.set(index, (here.get(index) ?? '') + part.slice(0, part.lastIndexOf('EMC')));
    }
    for (const [index, part] of here) {
      const marks = `${head}${part}Q\n`;
      const names = new Set(marks.match(SHEET_NAME));
      const { content, used } = drawn.get(index) ?? { content: '', used: [] };
      for (const [table, { key, value }] of entries)
        if (names.has(key)) used.push([table, { key: ours + key.slice(1), value: copy(value) }]);
      const named = marks.replace(SHEET_NAME, (key) => ours + key.slice(1));
      drawn.set(index, { content: content + named, used });
    }
  }

  const stream = contentStreams(pdf);
  for (const [index, from] of marked) {
    const marks = drawn.get(from);
    if (!marks) continue;
    const page = pdf.object(pages[index]!).value;
    // tables of its own: other pages can share the ones it has
    const held = pairsOf(resolveValue(pdf, resourcesOf(pdf, page)));
    const resources: Value = { kind: 'dict', pairs: [...held] };
    for (const [table, pair] of marks.used) {
      const pairs = [...pairsOf(resolveValue(pdf, get(resources, table))), pair];
      set(resources, table, { kind: 'dict', pairs });
    }
    set(page, 'Resources', resources);
    const own = contentsOf(pdf, page);
    const items = atBack
      ? [stream(marks.content), ...own]
      : // the line end also ends a comment, which a content can stop in
        [stream('q\n'), ...own, stream(`\nQ\n${marks.content}`)];
    set(page, 'Contents', { kind: 'array', items });
  }
}

/** `content` without the marked contents of group `id`; throws when they cannot be told from it. */
function cut(content: string, id: string): string {
  const isGroup = (tag = '') => tag.startsWith(`/${DECORATION_MARK}`) && tag.endsWith(`-${id}`);
  let [rest, from, depth] = ['', 0, 0];
  for (const { op, operands, start, end } of parseOps(content, true)) {
    if (op === 'BMC' || op === 'BDC') {
      if (!depth && !isGroup(operands[0])) continue;
      if (!depth++) rest += content.slice(from, start);
    } else if (op === 'EMC' && depth && !--depth) from = end;
  }
  rest += content.slice(from);
  if (depth || rest.includes(id)) throw new Error('A mark does not end in its content');
  return rest;
}

/**
 * Takes the group `id` out of what `pages` draw; `Scrub.undrawn` takes what only it drew with.
 * False when it is not there, or a page's content does not tell: then `pdf` is for nothing.
 */
export function cutMarks(pdf: EditablePdf, pages: Iterable<number>, id: string): boolean {
  const stream = contentStreams(pdf);
  let found = false;
  try {
    for (const num of pages) {
      const page = pdf.object(num).value;
      const items = contentsOf(pdf, page).map((item) => {
        const text = textOf(pdf, item);
        if (!text.includes(id)) return item;
        found = true;
        return stream(cut(text, id));
      });
      if (items.length) set(page, 'Contents', { kind: 'array', items });
    }
  } catch {
    return false;
  }
  return found;
}
