// SPDX-License-Identifier: Apache-2.0
/**
 * PDFium redacts a page partly in objects that other pages use too. Out of a numbered table of
 * resources (/XObject, /Font, /Pattern, /ExtGState, /Shading, /ColorSpace) it takes what the
 * redacted form does not draw. So each of those `pages` first gets its resources, and those
 * of the forms it draws, for itself.
 */
import { get, resolveValue, set, type CanonicalPdf, type EditablePdf, type Value } from './compact';

/** `plain` is `pdf` unprotected; `move` gives a value of it for another object to hold. */
export function ownResources(
  pdf: EditablePdf,
  plain: CanonicalPdf,
  pages: Iterable<number>,
  move: (value: Value, num: number) => Value,
): void {
  const seen = new Set<number>();
  const own = (num: number, resources: Value | undefined): void => {
    const all = resolveValue(plain, resources);
    if (all?.kind !== 'dict') return;
    const tables = all.pairs.map(({ key, value }) => {
      const table = resolveValue(plain, value);
      if (key === '/XObject' && table?.kind === 'dict')
        for (const { value: drawn } of table.pairs)
          if (drawn.kind === 'ref' && !seen.has(drawn.num)) {
            seen.add(drawn.num);
            own(drawn.num, get(plain.object(drawn.num).value, 'Resources'));
          }
      return { key, value: table?.kind === 'dict' ? table : value };
    });
    set(pdf.object(num).value, 'Resources', move({ kind: 'dict', pairs: tables }, num));
  };
  for (const page of pages) {
    let holder: Value | undefined = plain.object(page).value;
    while (holder && !get(holder, 'Resources')) holder = resolveValue(plain, get(holder, 'Parent'));
    own(page, holder && get(holder, 'Resources'));
  }
}
