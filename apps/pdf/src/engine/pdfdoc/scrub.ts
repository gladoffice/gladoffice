// SPDX-License-Identifier: Apache-2.0
/**
 * Copies of removed content that live outside the page content, dropped in the full
 * rewrite of a redaction or Remove metadata (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out).
 */
import { decodeFormContent } from '../text/pdfdoc/formContent';
import { get, name, resolveValue, set, type CanonicalPdf, type Value } from './compact';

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

/**
 * The forms and pictures that resources name and nothing draws: PDFium redacts a new copy of
 * one, and the original stays in the resources that other pages share.
 */
function undrawn(pdf: CanonicalPdf): number[] {
  /** The names in a drawing; null for what may draw anything, a font or what cannot be read. */
  const names = (num: number): string[] | null => {
    const { value, stream } = pdf.object(num);
    if (get(value, 'CharProcs')) return null;
    if (!stream || get(value, 'Width')) return [];
    try {
      return (
        decodeFormContent(pdf, pdf.object(num))
          .match(/\/[^\s()<>[\]{}/%]+/g)
          ?.map(name) ?? []
      );
    } catch {
      return null;
    }
  };
  const left = new Set<number>();
  const reached = new Set<number>();
  const todo: Value[] = [pdf.trailer];
  for (let value = todo.pop(); value; value = todo.pop()) {
    if (value.kind === 'array') for (const item of value.items) todo.push(item);
    // the structure tree refers to what an element was drawn as
    if (value.kind === 'dict')
      for (const pair of value.pairs)
        if (!/^(XObject|Stm|Obj)$/.test(name(pair.key))) todo.push(pair.value);
    if (value.kind !== 'ref' || reached.has(value.num)) continue;
    reached.add(value.num);
    const object = pdf.object(value.num).value;
    todo.push(object);
    let holder: Value | undefined = object;
    while (holder && !get(holder, 'Resources')) holder = resolveValue(pdf, get(holder, 'Parent'));
    const resources = holder && resolveValue(pdf, get(holder, 'Resources'));
    const table = resources && resolveValue(pdf, get(resources, 'XObject'));
    if (table?.kind !== 'dict') continue;
    const entries = new Map(table.pairs.map((pair) => [name(pair.key), pair.value]));
    const contents = get(object, 'Contents') ?? value;
    const parts = resolveValue(pdf, contents);
    const drawings = parts?.kind === 'array' ? [...parts.items] : [contents];
    for (const drawing of drawings)
      for (const each of (drawing.kind === 'ref' && names(drawing.num)) || entries.keys()) {
        const entry = entries.get(each);
        if (entry?.kind !== 'ref') continue;
        entries.delete(each);
        todo.push(entry);
        // a form without resources of its own draws from these
        if (!get(pdf.object(entry.num).value, 'Resources')) drawings.push(entry);
      }
    for (const entry of entries.values()) if (entry.kind === 'ref') left.add(entry.num);
  }
  return [...left].filter((num) => !reached.has(num));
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
  for (const num of scrub.pages)
    if (pdf.numbers.includes(num)) set(pdf.object(num).value, 'Thumb', undefined);
  if (scrub.xfa) {
    const form = resolveValue(pdf, get(root, 'AcroForm'));
    if (form?.kind === 'dict') set(form, 'XFA', undefined);
    set(root, 'NeedsRendering', undefined);
  }
  if (!scrub.pages.size) return;
  for (const num of undrawn(get(pdf.trailer, 'Encrypt') ? readable() : pdf)) removed.add(num);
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
