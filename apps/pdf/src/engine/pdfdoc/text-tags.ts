// SPDX-License-Identifier: Apache-2.0
/**
 * The tags of text typed into a tagged PDF (docs/spec/document-accessibility.md, Part C): PDFium
 * reads the structure of a document and cannot write it.
 */
import { zlibSync } from 'fflate';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import {
  get,
  pageNumbers,
  resolveValue,
  rewriteCanonicalPdf,
  set,
  type EditablePdf,
  type Ref,
  type Value,
  valueText,
} from './compact';
import { at, hasRole, itemsOf, markedContents, numberTree } from './structure';

/** Numbered marked contents (MCID) of one page that no element holds yet. */
export interface TextTags {
  /** its object number */
  page: number;
  /** the first number that is free on it */
  next: number;
  /**
   * The parts of the text whose element holds the content `to`, in reading order. `to` itself
   * is named once for each part of it that new text divides.
   */
  joined: { to: number; ids: number[] }[];
  /** New texts, each one paragraph, with the content that is read before or after it. */
  added: { ids: number[]; after?: number; before?: number }[];
}

/** What can hold a paragraph between its other parts. A list or a table cannot. */
const HOLDS_PARAGRAPHS = new Set([
  'Document',
  'DocumentFragment',
  'Part',
  'Art',
  'Sect',
  'Div',
  'Aside',
  'BlockQuote',
]);

const atom = (raw: string | number): Value => ({ kind: 'atom', raw: String(raw) });
const isRef = (value: Value | undefined): value is Ref => value?.kind === 'ref';

/**
 * Bytes that cannot be rewritten come back as they are: the text is then in no element. The numbers
 * given here are added to `drawn`, what each page draws.
 */
export function withTextTags(
  bytes: Uint8Array,
  pages: readonly TextTags[],
  drawn?: ReadonlyMap<number, Set<number>>,
): Uint8Array {
  try {
    return rewriteCanonicalPdf(bytes, { mutate: (pdf) => addTags(pdf, pages, drawn) });
  } catch {
    return bytes;
  }
}

/**
 * Gives each part of a divided content but the first a number of its own: PDFium keeps one mark
 * for all objects of a marked content, so they cannot be numbered apart before it writes them.
 * Returns the numbers of the parts, by content.
 */
function numberParts(pdf: EditablePdf, { page, next, joined }: TextTags): Map<number, number[][]> {
  const parts = new Map<number, number[][]>();
  // a stream of a protected file cannot be read here
  if (get(pdf.trailer, 'Encrypt')) return parts;
  const holder = pdf.object(page).value;
  const origin = new Map(joined.flatMap(({ to, ids }) => ids.map((id) => [id, to] as const)));
  const contents = at(pdf, holder, 'Contents');
  const held = contents?.kind === 'array' ? contents.items : [get(holder, 'Contents')];
  const streams = held.filter(isRef).flatMap(({ num }) => {
    try {
      const object = pdf.object(num);
      const source = decodeFormContent(pdf, object);
      return [{ object, source, marks: markedContents(pdf, holder, source) }];
    } catch {
      return [];
    }
  });
  const times = new Map<number, number>();
  for (const { id } of streams.flatMap(({ marks }) => marks))
    times.set(id, (times.get(id) ?? 0) + 1);
  /** The contents whose last part is still going on. */
  const open = new Set<number>();
  for (const { object, source, marks } of streams) {
    let out = '';
    let from = 0;
    for (const { id, role, properties, start, end } of marks) {
      const to = origin.get(id) ?? id;
      if (id !== to) {
        open.delete(to);
        continue;
      }
      const own = parts.get(to) ?? [];
      parts.set(to, own);
      const number = own.length ? next++ : id;
      if (open.has(to)) own.at(-1)!.push(number);
      else own.push([number]);
      open.add(to);
      if (times.get(id) === 1) continue;
      const renumbered = structuredClone(properties);
      set(renumbered, 'MCID', atom(number));
      // these stand for the whole text, not for a part of it
      for (const key of ['ActualText', 'E']) set(renumbered, key, undefined);
      out += `${source.slice(from, start)}${role} ${valueText(renumbered)} BDC`;
      from = end;
    }
    if (!from) continue;
    object.stream = zlibSync(fromLatin1(out + source.slice(from)));
    set(object.value, 'Filter', atom('/FlateDecode'));
    set(object.value, 'DecodeParms', undefined);
    set(object.value, 'Length', atom(object.stream.length));
  }
  return parts;
}

function addTags(
  pdf: EditablePdf,
  pages: readonly TextTags[],
  drawn?: ReadonlyMap<number, Set<number>>,
): void {
  const root = at(pdf, pdf.trailer, 'Root');
  const top = root && get(root, 'StructTreeRoot');
  const tree = resolveValue(pdf, top);
  if (!isRef(top) || !tree) return;
  const roles = at(pdf, tree, 'RoleMap');
  const valueOf = (ref: Ref) => pdf.object(ref.num).value;

  const parents = new Map<number, Value>();
  for (const [key, value] of numberTree(pdf, get(tree, 'ParentTree')))
    if (!parents.has(Number(key))) parents.set(Number(key), value);
  /** PDFium copies a page with its key, which then names the list of another page. */
  const isListOf = (page: number, elements: Value[]) =>
    elements.some((item) => {
      const element = resolveValue(pdf, item);
      const kids = itemsOf(at(pdf, element, 'K')).map((kid) => resolveValue(pdf, kid));
      return [element, ...kids].some((node) => {
        const on = node && get(node, 'Pg');
        return isRef(on) && on.num === page;
      });
    });
  const lists = new Map<number, Value[]>();
  /** The elements of a page by the number of its content; those of a page without any only to `fill`. */
  const elementsOf = (page: number, fill = false): Value[] => {
    const read = lists.get(page);
    if (read) return read;
    const holder = pdf.object(page).value;
    const key = get(holder, 'StructParents');
    const list = key?.kind === 'atom' && resolveValue(pdf, parents.get(Number(key.raw)));
    if (list && list.kind === 'array' && isListOf(page, list.items)) {
      lists.set(page, list.items);
      return list.items;
    }
    if (!fill) return [];
    const given = at(pdf, tree, 'ParentTreeNextKey');
    let next = given?.kind === 'atom' ? Number(given.raw) || 0 : 0;
    for (const known of parents.keys()) next = Math.max(next, known + 1);
    const items: Value[] = [];
    lists.set(page, items);
    parents.set(next, { kind: 'array', items });
    set(holder, 'StructParents', atom(next));
    set(tree, 'ParentTreeNextKey', atom(next + 1));
    // one leaf needs no /Limits
    const nums = [...parents].flatMap(([k, value]) => [atom(k), value]);
    set(tree, 'ParentTree', {
      kind: 'dict',
      pairs: [{ key: '/Nums', value: { kind: 'array', items: nums } }],
    });
    return items;
  };

  /** What an element holds, as a list that can be added to. */
  const kidsOf = (element: Value): Value[] => {
    const held = get(element, 'K');
    const kids = resolveValue(pdf, held);
    if (kids?.kind === 'array') return kids.items;
    const items = held ? [held] : [];
    set(element, 'K', { kind: 'array', items });
    return items;
  };
  const isContent = (id: number, page: number, element: Value) => (kid: Value) => {
    const node = resolveValue(pdf, kid);
    const number = node?.kind === 'dict' ? at(pdf, node, 'MCID') : node;
    const on = (node && get(node, 'Pg')) ?? get(element, 'Pg');
    return number?.kind === 'atom' && number.raw === String(id) && (!isRef(on) || on.num === page);
  };
  const isElement = (num: number) => (kid: Value) => isRef(kid) && kid.num === num;

  /** Puts `paragraph` beside `element`, or beside the part of it that `isKid` finds. */
  const putBeside = (
    paragraph: Ref,
    element: Value | undefined,
    isAfter: boolean,
    isKid: (kid: Value) => boolean = () => false,
  ): boolean => {
    const seen = new Set<number>();
    while (isRef(element) && !seen.has(element.num)) {
      seen.add(element.num);
      const holder = valueOf(element);
      if (element.num === top.num || hasRole(pdf, roles, holder, HOLDS_PARAGRAPHS)) {
        const kids = kidsOf(holder);
        const index = kids.findIndex(isKid);
        kids.splice(index < 0 ? (isAfter ? kids.length : 0) : index + +isAfter, 0, paragraph);
        set(valueOf(paragraph), 'P', element);
        return true;
      }
      isKid = isElement(element.num);
      element = get(holder, 'P');
    }
    return false;
  };

  const pageOrder = [...pageNumbers(pdf)];
  for (const tags of pages) {
    const { page, joined, added } = tags;
    const ref: Ref = { kind: 'ref', num: page, gen: pdf.object(page).gen };
    const elements = elementsOf(page, true);
    const own = (id: number, element: Ref) => {
      while (elements.length < id) elements.push(atom('null'));
      elements[id] = element;
    };
    const parts = numberParts(pdf, tags);
    for (const id of [...parts.values()].flat(2)) drawn?.get(page)?.add(id);
    const edited = new Set(joined.map(({ to }) => to));
    // a new text among the lines of a content that no edit touched
    const divided = [...parts]
      .filter(([to, own]) => own.flat().length > 1 && !edited.has(to))
      .map(([to]) => ({ to, ids: [to] }));
    for (const { to, ids } of [...joined, ...divided]) {
      const element = elements[to];
      if (!isRef(element)) continue;
      const holder = valueOf(element);
      const kids = kidsOf(holder);
      const found = kids.findIndex(isContent(to, page, holder));
      const index = found < 0 ? kids.length : found;
      const written = parts.get(to) ?? [];
      const last = ids.lastIndexOf(to);
      const order = ids.flatMap((id, i) => {
        if (id !== to) return [id];
        return (i === last ? written.splice(0).flat() : written.shift()) ?? [];
      });
      // drawn by no text of the editor
      if (last < 0) order.unshift(...written.flat());
      // drawn no more, or not to be read here
      if (!order.includes(to)) order.splice(Math.max(0, ids.indexOf(to)), 0, to);
      const marks = order.map((id): Value => {
        if (id === to && found >= 0) return kids[found]!;
        if (id !== to) own(id, element);
        return {
          kind: 'dict',
          pairs: [
            { key: '/Type', value: atom('/MCR') },
            { key: '/Pg', value: ref },
            { key: '/MCID', value: atom(id) },
          ],
        };
      });
      kids.splice(index, found < 0 ? 0 : 1, ...marks);
    }
    for (const { ids, after, before } of added) {
      const paragraph = pdf.add({
        kind: 'dict',
        pairs: [
          { key: '/Type', value: atom('/StructElem') },
          { key: '/S', value: atom('/P') },
          { key: '/Pg', value: ref },
          { key: '/K', value: { kind: 'array', items: ids.map(atom) } },
        ],
      });
      const id = after ?? before;
      const beside = id === undefined ? undefined : elements[id];
      const place = pageOrder.indexOf(page);
      const tagged = (nums: number[]) => nums.map((num) => elementsOf(num).filter(isRef));
      const isPlaced =
        (isRef(beside) &&
          putBeside(
            paragraph,
            beside,
            after !== undefined,
            isContent(id!, page, valueOf(beside)),
          )) ||
        // a page without tagged content is read between those around it
        tagged(pageOrder.slice(0, place).reverse()).some((held) =>
          putBeside(paragraph, held.at(-1), true),
        ) ||
        tagged(pageOrder.slice(place + 1)).some((held) => putBeside(paragraph, held[0], false)) ||
        putBeside(paragraph, kidsOf(tree).find(isRef), true) ||
        putBeside(paragraph, top, true);
      if (isPlaced) for (const part of ids) own(part, paragraph);
    }
  }
}
