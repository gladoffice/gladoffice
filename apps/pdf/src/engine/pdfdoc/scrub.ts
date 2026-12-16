// SPDX-License-Identifier: Apache-2.0
/**
 * Copies of removed content that live outside the page content, dropped in the full
 * rewrite of a redaction or Remove metadata (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out).
 */
import { get, set, type CanonicalPdf, type Value } from './compact';

export interface Scrub {
  /** object numbers of the pages a redaction touched */
  pages: Set<number>;
  /** the form's XFA data (a second copy of field values and page text) */
  xfa: boolean;
  /** the catalog's XMP metadata stream */
  xmp: boolean;
}

const ALTERNATES = ['Alt', 'ActualText', 'E'];

export function scrubCopies(pdf: CanonicalPdf, scrub: Scrub): void {
  const present = new Set(pdf.numbers);
  const resolve = (value: Value | undefined): Value | undefined =>
    value?.kind === 'ref'
      ? present.has(value.num)
        ? pdf.object(value.num).value
        : undefined
      : value;
  const root = resolve(get(pdf.trailer, 'Root'));
  if (root?.kind !== 'dict') return;
  for (const num of scrub.pages)
    if (present.has(num)) set(pdf.object(num).value, 'Thumb', undefined);
  if (scrub.xmp) set(root, 'Metadata', undefined);
  if (scrub.xfa) {
    const form = resolve(get(root, 'AcroForm'));
    if (form?.kind === 'dict') set(form, 'XFA', undefined);
    set(root, 'NeedsRendering', undefined);
  }
  if (!scrub.pages.size) return;
  const onPage = (value: Value | undefined) => value?.kind === 'ref' && scrub.pages.has(value.num);
  const seen = new Set<Value>();
  // an element touches a page through its own or an inherited /Pg, or any kid's
  const visit = (value: Value | undefined, inherited: boolean): boolean => {
    const node = resolve(value);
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
