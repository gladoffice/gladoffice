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
const NAME = /\/[^\s/<>()[\]{}%]+/g;

const atom = (raw: string): Value => ({ kind: 'atom', raw });
const dict = (pairs: [string, Value][]): Value => ({
  kind: 'dict',
  pairs: pairs.map(([key, value]) => ({ key, value })),
});
type Pair = { key: string; value: Value };
const pairsOf = (value: Value | undefined): Pair[] => (value?.kind === 'dict' ? value.pairs : []);

function addStream(pdf: EditablePdf, content: string): Ref {
  const data = zlibSync(fromLatin1(content));
  const length = atom(String(data.length));
  return pdf.add(
    dict([
      ['/Filter', atom('/FlateDecode')],
      ['/Length', length],
    ]),
    data,
  );
}

/** The streams of a page's content. */
function contentsOf(pdf: CanonicalPdf, page: Value): Value[] {
  const held = get(page, 'Contents');
  const list = resolveValue(pdf, held);
  if (list?.kind === 'array') return list.items;
  return held && list?.kind === 'dict' ? [held] : [];
}

/** What a stream draws, or null when it cannot be read. */
function textOf(pdf: CanonicalPdf, stream: Value): string | null {
  try {
    return stream.kind === 'ref' ? decodeFormContent(pdf, pdf.object(stream.num)) : null;
  } catch {
    return null;
  }
}

/** How many `q` a content needs before it and `Q` after it, so that what follows starts afresh. */
function brackets(content: string): [number, number] {
  const count = (op: RegExp) => content.match(op)?.length ?? 0;
  if (count(/\bq\b/g) === count(/\bQ\b/g)) return [1, 1];
  let [depth, lowest] = [0, 0];
  for (const { op } of parseOps(content)) {
    if (op === 'q') depth++;
    if (op === 'Q') lowest = Math.min(lowest, --depth);
  }
  return [1 - lowest, 1 - lowest + depth];
}

/** The page's own resources, with each table as `change` makes it; shared ones stay as they are. */
function changeResources(
  pdf: CanonicalPdf,
  page: Value,
  tables: Iterable<string>,
  change: (table: string, pairs: Pair[]) => Pair[],
): void {
  const resources: Value = {
    kind: 'dict',
    pairs: [...pairsOf(resolveValue(pdf, resourcesOf(pdf, page)))],
  };
  for (const table of tables) {
    const pairs = change(table, pairsOf(resolveValue(pdf, get(resources, table))));
    set(resources, table, pairs.length ? { kind: 'dict', pairs } : undefined);
  }
  set(page, 'Resources', resources);
}

/**
 * `pages` are the object numbers of the document's pages; `marked` has the index of each page that
 * gets marks, with that of the page whose marks it gets.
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
    if (value.kind === 'dict') return dict(value.pairs.map((pair) => [pair.key, copy(pair.value)]));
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
      pairsOf(resolveValue(sheet, table.value)).map((pair) => [table.key.slice(1), pair] as const),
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
      const named = marks.replace(SHEET_NAME, (name) => ours + name.slice(1));
      drawn.set(index, { content: content + named, used });
    }
  }

  const streams = new Map<string, Ref>();
  /** A content that many pages have is in the file once. */
  const stream = (content: string): Ref => {
    const ref = streams.get(content) ?? addStream(pdf, content);
    streams.set(content, ref);
    return ref;
  };
  for (const [index, from] of marked) {
    const marks = drawn.get(from);
    if (!marks) continue;
    const { content, used } = marks;
    const page = pdf.object(pages[index]!).value;
    changeResources(pdf, page, new Set(used.map(([table]) => table)), (table, pairs) => [
      ...pairs,
      ...used.flatMap(([at, pair]) => (at === table ? [pair] : [])),
    ]);
    const own = contentsOf(pdf, page);
    let items: Value[] = [stream(content), ...own];
    if (own.length && !atBack) {
      const [before, after] = brackets(own.map((item) => textOf(pdf, item) ?? '').join('\n'));
      items = [stream('q\n'.repeat(before)), ...own, stream('Q\n'.repeat(after) + content)];
    }
    set(page, 'Contents', { kind: 'array', items });
  }
}

/** `content` without the marked contents of group `id`, and these; null if one has no end in it. */
function cut(content: string, id: string): { rest: string; gone: string } | null {
  const isGroup = (name = '') => name.startsWith(`/${DECORATION_MARK}`) && name.endsWith(`-${id}`);
  let [rest, gone, from, depth, start] = ['', '', 0, 0, 0];
  for (const { op, operands, start: at, end } of parseOps(content)) {
    if (op === 'BMC' || op === 'BDC') {
      if (!depth && !isGroup(operands[0])) continue;
      if (!depth++) start = at;
    } else if (op === 'EMC' && depth && !--depth) {
      rest += content.slice(from, start);
      gone += content.slice(start, end);
      from = end;
    }
  }
  return depth ? null : { rest: rest + content.slice(from), gone };
}

/**
 * Takes the group `id` out of `pages`, with what only it drew with. False when it is not there, or
 * a page's content does not tell: then `pdf` is for nothing.
 */
export function cutMarks(pdf: EditablePdf, pages: Iterable<number>, id: string): boolean {
  let found = false;
  for (const num of pages) {
    const page = pdf.object(num).value;
    const items = contentsOf(pdf, page);
    const parts = items.map((item) => {
      const text = textOf(pdf, item);
      if (text === null) return null;
      return text.includes(id) ? cut(text, id) : { rest: text, gone: '' };
    });
    if (parts.includes(null)) return false;
    const gone = parts.map((part) => part!.gone).join('\n');
    if (!gone.trim()) continue;
    found = true;
    set(page, 'Contents', {
      kind: 'array',
      items: items.map((item, k) => (parts[k]!.gone ? addStream(pdf, parts[k]!.rest) : item)),
    });
    const used = new Set(parts.flatMap((part) => part!.rest.match(NAME) ?? []));
    changeResources(pdf, page, ['Font', 'ExtGState', 'XObject'], (_, pairs) => {
      const unused = new Set(gone.match(NAME)?.filter((name) => !used.has(name)));
      return pairs.filter(({ key }) => !unused.has(key));
    });
  }
  return found;
}
