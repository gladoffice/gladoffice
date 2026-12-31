// SPDX-License-Identifier: Apache-2.0
/** The figures of a tagged PDF and the Tab order of its fields (docs/spec/document-accessibility.md, Part C). */
import { get, name, resolveValue, type CanonicalPdf, type Value } from './compact';
import { isText, readText } from './stringSecurity';

export const at = (pdf: CanonicalPdf, holder: Value | undefined, key: string) =>
  holder && resolveValue(pdf, get(holder, key));

export const nameOf = (value: Value | undefined) =>
  value?.kind === 'atom' && value.raw.startsWith('/') ? name(value.raw) : '';

export const itemsOf = (value: Value | undefined): Value[] =>
  value?.kind === 'array' ? value.items : value ? [value] : [];

/** A number a page's marked content carries, with the object number of the page. */
export interface Mark {
  page: number;
  id: number;
}

export interface Figure {
  /** its structure element's object number */
  num: number;
  /** the object number of the page it begins on */
  page: number;
  marks: Mark[];
  /** what it shows is said in words */
  described: boolean;
  /** nothing but marked contents of pages: they alone can become artifacts */
  plain: boolean;
}

/** Visits the elements and contents under `start` in reading order; `visit` says whether to go into one. */
function walk(
  pdf: CanonicalPdf,
  start: { value: Value; page: number },
  visit: (node: Value, page: number, num: number | undefined) => boolean,
): void {
  const seen = new Set<number>();
  const stack = [start];
  while (stack.length) {
    const next = stack.pop()!;
    const num = next.value.kind === 'ref' ? next.value.num : undefined;
    if (num !== undefined) {
      if (seen.has(num)) continue;
      seen.add(num);
    }
    const node = resolveValue(pdf, next.value);
    if (!node) continue;
    const own = get(node, 'Pg');
    const page = own?.kind === 'ref' ? own.num : next.page;
    if (!visit(node, page, num)) continue;
    const held = get(node, 'K');
    const kids = resolveValue(pdf, held);
    // an only kid stands there itself: its reference is what tells which element it is
    const items = kids?.kind === 'array' ? kids.items : itemsOf(held);
    for (const value of [...items].reverse()) stack.push({ value, page });
  }
}

/** The figures in reading order. One around other figures only groups them. */
export function readFigures(pdf: CanonicalPdf): Figure[] {
  const tree = at(pdf, at(pdf, pdf.trailer, 'Root'), 'StructTreeRoot');
  if (!tree) return [];
  const roles = at(pdf, tree, 'RoleMap');
  const isFigure = (node: Value) => {
    let role = nameOf(at(pdf, node, 'S'));
    // a role may stand for another one, and a damaged map for itself
    for (let i = 0; i < 8 && role && role !== 'Figure'; i++) role = nameOf(at(pdf, roles, role));
    return role === 'Figure';
  };
  const says = (node: Value) =>
    ['Alt', 'ActualText'].some((key) => {
      const text = at(pdf, node, key);
      return !!text && isText(text) && !!readText(text).trim();
    });
  const figures: Figure[] = [];
  walk(pdf, { value: tree, page: 0 }, (node, page, num) => {
    // contents name their element by reference, so one that is no object of its own has none
    if (num === undefined || !isFigure(node)) return true;
    const figure: Figure = { num, page, marks: [], described: says(node), plain: true };
    let groups = false;
    walk(pdf, { value: { kind: 'ref', num, gen: pdf.object(num).gen }, page }, (part, on, own) => {
      if (own === num) return true;
      const id = part.kind === 'atom' ? part : at(pdf, part, 'MCID');
      if (id?.kind === 'atom' && /^\d+$/.test(id.raw) && !get(part, 'Stm')) {
        figure.marks.push({ page: on, id: Number(id.raw) });
        return false;
      }
      figure.plain = false;
      groups ||= isFigure(part);
      return true;
    });
    if (groups && !figure.described) return true;
    figure.page = figure.marks[0]?.page ?? page;
    // without contents there is nothing to describe
    if (figure.marks.length || !figure.plain) figures.push(figure);
    return false;
  });
  return figures;
}

export const widgetsOf = (pdf: CanonicalPdf, page: Value): Value[] =>
  itemsOf(at(pdf, page, 'Annots'))
    .map((item) => resolveValue(pdf, item)!)
    .filter((item) => item && nameOf(at(pdf, item, 'Subtype')) === 'Widget');

/** Whether a page has fields, and names no order for the Tab key to follow. */
export const lacksTabOrder = (pdf: CanonicalPdf, page: Value): boolean =>
  !nameOf(at(pdf, page, 'Tabs')) && widgetsOf(pdf, page).length > 0;
