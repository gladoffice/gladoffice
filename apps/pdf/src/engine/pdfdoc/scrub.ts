// SPDX-License-Identifier: Apache-2.0
/**
 * Copies of removed content that live outside the page content, dropped in the full
 * rewrite of a redaction or Remove metadata (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out).
 */
import { decodeFormContent } from '../text/pdfdoc/formContent';
import {
  get,
  name,
  resolveValue,
  resourcesOf,
  set,
  type CanonicalPdf,
  type Value,
} from './compact';

export interface Scrub {
  /** object numbers of the pages a redaction touched */
  pages: Set<number>;
  /** the form's XFA data (a second copy of field values and page text) */
  xfa: boolean;
  /** the XMP metadata streams of every object */
  xmp: boolean;
}

const ALTERNATES = ['Alt', 'ActualText', 'E'];

/** The streams any object names as its /Metadata; a page can also call a picture that. */
export function xmpStreams(pdf: CanonicalPdf): Set<number> {
  const found = new Set<number>();
  const visit = (value: Value): void => {
    const held = get(value, 'Metadata');
    const target = held?.kind === 'ref' && pdf.object(held.num);
    if (target && target.stream && !get(target.value, 'BBox') && !get(target.value, 'Width'))
      found.add(held.num);
    if (value.kind === 'array') value.items.forEach(visit);
    if (value.kind === 'dict') for (const pair of value.pairs) visit(pair.value);
  };
  for (const num of pdf.numbers) visit(pdf.object(num).value);
  return found;
}

/** The tables of resources that hold what a drawing names. */
const TABLES = /^(XObject|Font|Pattern|ExtGState|Shading|Properties)$/;

type Dict = Extract<Value, { kind: 'dict' }>;
type Pair = Dict['pairs'][number];

/** What a value holds, but for the keys of `not`: a structure tree's refer to what was drawn. */
function heldBy(value: Value, not = /^(Stm|Obj)$/): Value[] {
  if (value.kind === 'array') return value.items;
  if (value.kind !== 'dict') return value.kind === 'ref' ? [value] : [];
  return value.pairs.filter((pair) => !not.test(name(pair.key))).map((pair) => pair.value);
}

/**
 * Takes out of every table of resources what nothing draws, and adds the objects that only it
 * held to `removed`: what a redaction took off one page stays named in a table that other pages
 * share. `readable` is `pdf` unprotected.
 */
function dropUndrawn(pdf: CanonicalPdf, readable: CanonicalPdf, removed: Set<number>): void {
  /** The names in a drawing; null for one that cannot be read, which may draw anything. */
  const names = (num: number): Set<string> | null => {
    const { value, stream } = pdf.object(num);
    if (!stream || get(value, 'Width')) return new Set();
    try {
      const drawing = decodeFormContent(readable, readable.object(num));
      return new Set(drawing.match(/\/[^\s()<>[\]{}/%]+/g)?.map(name));
    } catch {
      return null;
    }
  };
  /** The drawings of a page, or of what is itself one or a font of them. */
  const drawingsOf = (value: Value): Value[] => {
    const object = resolveValue(pdf, value)!;
    const contents = get(object, 'Contents') ?? get(object, 'CharProcs') ?? value;
    const parts = resolveValue(pdf, contents);
    return parts?.kind === 'array' || get(object, 'CharProcs') ? heldBy(parts!) : [contents];
  };
  const drawn = new Map<Dict, Set<Pair>>();
  const reached = new Set<number>();
  const todo: Value[] = [pdf.trailer];
  for (let value = todo.pop(); value; value = todo.pop()) {
    if (value.kind !== 'ref') {
      for (const held of heldBy(value)) todo.push(held);
      continue;
    }
    if (reached.has(value.num)) continue;
    reached.add(value.num);
    const object = pdf.object(value.num).value;
    for (const held of heldBy(object, /^(Stm|Obj|Resources)$/)) todo.push(held);
    const resources = resolveValue(pdf, resourcesOf(pdf, object));
    const entries = new Map<Pair, Set<Pair>>();
    for (const pair of resources?.kind === 'dict' ? resources.pairs : []) {
      const table = resolveValue(pdf, pair.value);
      if (!TABLES.test(name(pair.key)) || table?.kind !== 'dict') {
        todo.push(pair.value);
        continue;
      }
      const used = drawn.get(table) ?? new Set();
      drawn.set(table, used);
      for (const entry of table.pairs) entries.set(entry, used);
    }
    const drawings = [...drawingsOf(value)];
    for (const drawing of drawings) {
      const said = drawing.kind === 'ref' ? names(drawing.num) : null;
      for (const [entry, used] of entries) {
        if (said && !said.has(name(entry.key))) continue;
        entries.delete(entry);
        used.add(entry);
        todo.push(entry.value);
        // a form, pattern or font without resources of its own draws from these
        if (entry.value.kind === 'ref' && !get(pdf.object(entry.value.num).value, 'Resources'))
          drawings.push(...drawingsOf(entry.value));
      }
    }
  }
  for (const [table, used] of drawn) {
    for (const { value } of table.pairs)
      if (value.kind === 'ref' && !reached.has(value.num)) removed.add(value.num);
    table.pairs = table.pairs.filter((pair) => used.has(pair));
  }
}

/** `removed` takes the objects the rewrite is to leave out, `readable` is `pdf` unprotected. */
export function scrubCopies(
  pdf: CanonicalPdf,
  scrub: Scrub,
  removed: Set<number>,
  readable: () => CanonicalPdf,
): void {
  if (scrub.xmp) for (const num of xmpStreams(pdf)) removed.add(num);
  const root = resolveValue(pdf, get(pdf.trailer, 'Root'));
  if (root?.kind !== 'dict') return;
  // a small picture of the page, and a program's private copy of it
  for (const key of ['Thumb', 'PieceInfo'])
    for (const num of scrub.pages)
      if (pdf.numbers.includes(num)) set(pdf.object(num).value, key, undefined);
  if (scrub.xfa) {
    const form = resolveValue(pdf, get(root, 'AcroForm'));
    if (form?.kind === 'dict') set(form, 'XFA', undefined);
    set(root, 'NeedsRendering', undefined);
  }
  if (!scrub.pages.size) return;
  dropUndrawn(pdf, get(pdf.trailer, 'Encrypt') ? readable() : pdf, removed);
  const onPage = (value: Value | undefined) => value?.kind === 'ref' && scrub.pages.has(value.num);
  const seen = new Set<Value>();
  // an element touches a page through its own or an inherited /Pg, or any kid's
  const visit = (value: Value | undefined, inherited: boolean): boolean => {
    const node = resolveValue(pdf, value);
    if (!node || seen.has(node)) return false;
    seen.add(node);
    if (node.kind === 'array') return node.items.map((k) => visit(k, inherited)).some(Boolean);
    if (node.kind !== 'dict') return inherited;
    const page = get(node, 'Pg');
    const here = page ? onPage(page) : inherited;
    const kids = visit(get(node, 'K'), here) || (here && !get(node, 'K'));
    const obj = onPage(get(node, 'Pg')) || kids;
    if (obj) for (const key of ALTERNATES) set(node, key, undefined);
    return obj;
  };
  visit(get(root, 'StructTreeRoot'), false);
}
