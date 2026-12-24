// SPDX-License-Identifier: Apache-2.0
/**
 * PDFium redacts a page partly in objects that other pages use too: out of a numbered table of
 * resources (/XObject, /Font, /Pattern, /ExtGState, /Shading, /ColorSpace) it takes what the
 * redacted form does not draw, and it blanks a picture in the picture's only object. So each
 * page to be redacted first gets the tables, and the pictures under its marks, for itself.
 */
import {
  get,
  name,
  pageNumbers,
  resolveValue,
  set,
  type CanonicalPdf,
  type EditablePdf,
  type Value,
} from './compact';
import type { Mover } from './stringSecurity';

/**
 * `plain` is `pdf` unprotected, `move` gives a part of it to another object, and `pages` has
 * for each page the sizes ("width height") of the pictures under its marks.
 */
export function ownResources(
  pdf: EditablePdf,
  plain: CanonicalPdf,
  pages: ReadonlyMap<number, ReadonlySet<string>>,
  move: Mover,
): void {
  const tree = pageNumbers(plain);
  const resourcesOf = (page: number): Value | undefined => {
    let holder: Value | undefined = plain.object(page).value;
    while (holder && !get(holder, 'Resources')) holder = resolveValue(plain, get(holder, 'Parent'));
    return holder && get(holder, 'Resources');
  };
  /** The pictures a page (its notes too) or a form has in its resources, at any depth. */
  const pictures = (num: number): Set<number> => {
    const found = new Set<number>();
    const seen = new Set<number>();
    const todo = [plain.object(num).value];
    const inherited = tree.has(num) && resourcesOf(num);
    if (inherited) todo.push(inherited);
    for (let value = todo.pop(); value; value = todo.pop()) {
      if (value.kind === 'array') for (const item of value.items) todo.push(item);
      if (value.kind === 'dict')
        for (const pair of value.pairs)
          if (!/^(Parent|Font)$/.test(name(pair.key))) todo.push(pair.value);
      if (value.kind !== 'ref' || seen.has(value.num) || tree.has(value.num)) continue;
      seen.add(value.num);
      const object = plain.object(value.num).value;
      if (get(object, 'Width')) found.add(value.num);
      else todo.push(object);
    }
    return found;
  };
  const users = new Map<number, Set<number>>();
  if ([...pages.values()].some((sizes) => sizes.size))
    for (const page of tree)
      for (const num of pictures(page)) users.set(num, (users.get(num) ?? new Set()).add(page));
  const size = (num: number) =>
    ['Width', 'Height']
      .map((key) => resolveValue(plain, get(plain.object(num).value, key)))
      .map((value) => value?.kind === 'atom' && value.raw)
      .join(' ');

  for (const [page, sizes] of pages) {
    // the last page to use a picture keeps the original, so that no unredacted one stays behind
    const copied = new Set(
      [...(sizes.size ? pictures(page) : [])].filter(
        (num) => sizes.has(size(num)) && users.get(num)!.size > 1 && users.get(num)!.delete(page),
      ),
    );
    const done = new Map<number, Value>();
    const own = (num: number, resources: Value | undefined): void => {
      const all = resolveValue(plain, resources);
      if (all?.kind !== 'dict') return;
      const pairs = all.pairs.map(({ key, value }) => {
        const table = resolveValue(plain, value);
        if (table?.kind !== 'dict') return { key, value };
        if (key !== '/XObject') return { key, value: table };
        const entries = table.pairs.map((pair) => ({ key: pair.key, value: drawn(pair.value) }));
        return { key, value: { kind: 'dict' as const, pairs: entries } };
      });
      set(pdf.object(num).value, 'Resources', move.value({ kind: 'dict', pairs }, num));
    };
    /** What this page draws for `value`: a copy when it is or holds a copied picture. */
    const drawn = (value: Value): Value => {
      if (value.kind !== 'ref') return value;
      const known = done.get(value.num);
      if (known) return known;
      const source = plain.object(value.num);
      const resources = get(source.value, 'Resources');
      const again =
        copied.has(value.num) ||
        (copied.size && resources && [...pictures(value.num)].some((num) => copied.has(num)));
      const ref = again ? pdf.add({ kind: 'dict', pairs: [] }) : value;
      done.set(value.num, ref);
      if (again) {
        const copy = pdf.object(ref.num);
        copy.value = move.value(structuredClone(source.value), ref.num);
        copy.stream = source.stream && move.stream(source.stream, ref.num);
        set(copy.value, 'Length', { kind: 'atom', raw: String(copy.stream?.length ?? 0) });
      }
      own(ref.num, resources);
      return ref;
    };
    own(page, resourcesOf(page));
  }
}
