// SPDX-License-Identifier: Apache-2.0
/**
 * What PDFium cannot write of the bookmarks (docs/spec/pdf-agent.md, Whole file): the exact
 * target, colour, style and open state of one that moved, and the `/Count` of every parent.
 */
import { get, resolveValue, rewriteCanonicalPdf, set } from './compact';
import type { CanonicalPdf, Value } from './compact';

/** All a bookmark holds besides its title and its place; a target is one of two. */
const ENTRIES = [['A', 'Dest'], ['C'], ['F'], ['SE'], ['Count']];

const outlineRoot = (pdf: CanonicalPdf) =>
  resolveValue(pdf, get(resolveValue(pdf, get(pdf.trailer, 'Root'))!, 'Outlines'));

function kidsOf(pdf: CanonicalPdf, parent: Value, seen: Set<number>): Value[] {
  const kids: Value[] = [];
  let at = get(parent, 'First');
  while (at?.kind === 'ref' && !seen.has(at.num)) {
    seen.add(at.num);
    kids.push(pdf.object(at.num).value);
    at = get(kids.at(-1)!, 'Next');
  }
  return kids;
}

/** The bookmarks' dictionaries, depth first. */
export function outlineItems(pdf: CanonicalPdf): Value[] {
  const seen = new Set<number>();
  const under = (parent: Value): Value[] =>
    kidsOf(pdf, parent, seen).flatMap((kid) => [kid, ...under(kid)]);
  const root = outlineRoot(pdf);
  return root ? under(root) : [];
}

/** Counts anew, and gives each bookmark (by its place, depth first) the entries of `from`. */
export function finishOutline(bytes: Uint8Array, from: readonly (Value | undefined)[]): Uint8Array {
  return rewriteCanonicalPdf(bytes, {
    mutate: (pdf) => {
      const numbers = new Set(pdf.numbers);
      const locked = !!get(pdf.trailer, 'Encrypt');
      // a protected file encrypts a string for its own object: then PDFium's target stays
      const fits = (value: Value | undefined): boolean => {
        if (value?.kind === 'atom') return !locked || !/^[(<]/.test(value.raw);
        if (value?.kind === 'ref') return numbers.has(value.num);
        if (value?.kind === 'array') return value.items.every(fits);
        return !value || value.pairs.every((pair) => fits(pair.value));
      };
      outlineItems(pdf).forEach((item, i) => {
        const old = from[i];
        for (const keys of old ? ENTRIES : [])
          if (keys.every((key) => fits(get(old!, key))))
            for (const key of keys) set(item, key, get(old!, key));
      });
      const seen = new Set<number>();
      // how many bookmarks `parent` shows once it is open
      const recount = (parent: Value): number => {
        const kids = kidsOf(pdf, parent, seen);
        const shown = kids.reduce((sum, kid) => sum + 1 + Math.max(0, recount(kid)), 0);
        const count = get(parent, 'Count');
        const signed = count?.kind === 'atom' && Number(count.raw) < 0 ? -shown : shown;
        set(parent, 'Count', shown ? { kind: 'atom', raw: `${signed}` } : undefined);
        return signed;
      };
      const root = outlineRoot(pdf);
      if (root) recount(root);
    },
  });
}
