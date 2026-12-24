// SPDX-License-Identifier: Apache-2.0
/**
 * The form fields of deleted pages (docs/spec/editors/pdf.md, Page work keeps the page and
 * its form right): PDFium deletes the page and leaves its fields, with what was typed in them.
 */
import { get, pageNumbers, resolveValue, rewriteCanonicalPdf, set, type Value } from './compact';

/**
 * Drop the `widgets` no page shows any more and every field left without one. The rewrite
 * keeps only what the file still refers to, so their values are gone from its bytes. Widgets on
 * `added` pages still name their fields by another file's numbers, so they show none here.
 */
export function removeFields(
  bytes: Uint8Array,
  widgets: ReadonlySet<number>,
  added: readonly number[],
): Uint8Array {
  const removed = new Set<number>();
  return rewriteCanonicalPdf(bytes, {
    removed,
    mutate: (pdf) => {
      // from the pages up, as a copied widget can name a field that does not list it
      const shown = new Set<number>();
      for (const page of pageNumbers(pdf)) {
        if (added.includes(page)) continue;
        const annots = resolveValue(pdf, get(pdf.object(page).value, 'Annots'));
        if (annots?.kind !== 'array') continue;
        for (let at of annots.items as (Value | undefined)[])
          while (at?.kind === 'ref' && !shown.has(at.num)) {
            shown.add(at.num);
            at = get(pdf.object(at.num).value, 'Parent');
          }
      }
      for (const widget of widgets) if (!shown.has(widget)) removed.add(widget);
      if (!removed.size) return;
      const keep = (item: Value): boolean => {
        if (item.kind !== 'ref') return true;
        if (removed.has(item.num)) return false;
        const kids = resolveValue(pdf, get(pdf.object(item.num).value, 'Kids'));
        // a field that never had a widget is not a deleted page's
        if (kids?.kind !== 'array' || !kids.items.length) return true;
        kids.items = kids.items.filter(keep);
        if (kids.items.length || shown.has(item.num)) return true;
        removed.add(item.num);
        return false;
      };
      const root = resolveValue(pdf, get(pdf.trailer, 'Root'))!;
      const form = resolveValue(pdf, get(root, 'AcroForm'));
      const fields = form && resolveValue(pdf, get(form, 'Fields'));
      if (fields?.kind === 'array') fields.items = fields.items.filter(keep);
      // the XFA form holds the values of every page a second time, as in a redaction
      if (form) set(form, 'XFA', undefined);
      set(root, 'NeedsRendering', undefined);
    },
  });
}
