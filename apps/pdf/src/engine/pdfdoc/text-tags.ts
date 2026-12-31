// SPDX-License-Identifier: Apache-2.0
/**
 * The tags of text typed into a tagged PDF (docs/spec/document-accessibility.md, Part C): PDFium
 * reads the structure of a document and cannot write it.
 */
import {
  get,
  pageNumbers,
  resolveValue,
  rewriteCanonicalPdf,
  set,
  type EditablePdf,
  type Ref,
  type Value,
} from './compact';
import { at, hasRole, numberTree } from './structure';

/** Numbered marked contents (MCID) of one page that no element holds yet. */
export interface TextTags {
  /** its object number */
  page: number;
  /** Parts of an edited text, in reading order, with the content whose element they belong to. */
  joined: { id: number; to: number }[];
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

/** Bytes that cannot be rewritten come back as they are: the text is then in no element. */
export function withTextTags(bytes: Uint8Array, pages: readonly TextTags[]): Uint8Array {
  try {
    return rewriteCanonicalPdf(bytes, { mutate: (pdf) => addTags(pdf, pages) });
  } catch {
    return bytes;
  }
}

function addTags(pdf: EditablePdf, pages: readonly TextTags[]): void {
  const root = at(pdf, pdf.trailer, 'Root');
  const top = root && get(root, 'StructTreeRoot');
  const tree = resolveValue(pdf, top);
  if (!isRef(top) || !tree) return;
  const roles = at(pdf, tree, 'RoleMap');
  const valueOf = (ref: Ref) => pdf.object(ref.num).value;

  const parents = numberTree(pdf, get(tree, 'ParentTree'));
  /** The elements of a page by the number of its content; those of a page without any only to `fill`. */
  const elementsOf = (page: number, fill = false): Value[] => {
    const holder = pdf.object(page).value;
    const key = get(holder, 'StructParents');
    const known = parents.find(([k]) => key?.kind === 'atom' && Number(k) === Number(key.raw));
    const list = resolveValue(pdf, known?.[1]);
    if (list?.kind === 'array') return list.items;
    if (!fill) return [];
    const given = at(pdf, tree, 'ParentTreeNextKey');
    const next = Math.max(
      0,
      given?.kind === 'atom' ? Number(given.raw) || 0 : 0,
      ...parents.map(([k]) => Number(k) + 1),
    );
    const items: Value[] = [];
    parents.push([String(next), { kind: 'array', items }]);
    set(holder, 'StructParents', atom(next));
    set(tree, 'ParentTreeNextKey', atom(next + 1));
    // one leaf needs no /Limits
    const nums = parents.flatMap(([k, value]) => [atom(k), value]);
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

  const order = [...pageNumbers(pdf)];
  for (const { page, joined, added } of pages) {
    const ref: Ref = { kind: 'ref', num: page, gen: pdf.object(page).gen };
    const elements = elementsOf(page, true);
    const own = (id: number, element: Ref) => {
      while (elements.length < id) elements.push(atom('null'));
      elements[id] = element;
    };
    /** By the content that was divided, its last part so far. */
    const last = new Map<number, number>();
    for (const { id, to } of joined) {
      const element = elements[to];
      if (!isRef(element)) continue;
      const holder = valueOf(element);
      const kids = kidsOf(holder);
      const index = kids.findIndex(isContent(last.get(to) ?? to, page, holder));
      const part: Value = {
        kind: 'dict',
        pairs: [
          { key: '/Type', value: atom('/MCR') },
          { key: '/Pg', value: ref },
          { key: '/MCID', value: atom(id) },
        ],
      };
      kids.splice(index < 0 ? kids.length : index + 1, 0, part);
      last.set(to, id);
      own(id, element);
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
      const place = order.indexOf(page);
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
        tagged(order.slice(0, place).reverse()).some((held) =>
          putBeside(paragraph, held.at(-1), true),
        ) ||
        tagged(order.slice(place + 1)).some((held) => putBeside(paragraph, held[0], false)) ||
        putBeside(paragraph, kidsOf(tree).find(isRef), true) ||
        putBeside(paragraph, top, true);
      if (isPlaced) for (const part of ids) own(part, paragraph);
    }
  }
}
