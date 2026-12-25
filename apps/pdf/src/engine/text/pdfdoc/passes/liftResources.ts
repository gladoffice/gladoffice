// SPDX-License-Identifier: Apache-2.0
import { parseValue } from '@/engine/pdfdoc/compact';
import { RawPdf, spliceValue } from '../raw';
import { appendRevision, plainObject } from '../revision';

/** In a protected file a string is encrypted for the number of the object that holds it. */
const STRING = /\(|(?<!<)<(?!<)/;

/**
 * Gives each gradient and pattern that a page's resources hold inline an object of its own: PDFium
 * names them by object number in the content it writes, and `0 0 R` is nothing. Null when none is.
 */
export async function liftResources(bytes: Uint8Array): Promise<Uint8Array | null> {
  const pdf = await RawPdf.parse(bytes);
  if (!pdf) return null;
  const bodies = new Map<number, string>();
  let next = pdf.highestObjectNumber + 1;

  const lift = (dict: string, [key, ...path]: string[]): string => {
    const span = key ? pdf.valueSpan(dict, key) : null;
    if (!span) return key ? dict : liftEntries(dict);
    const ref = /^(\d+)\s+\d+\s+R\b/.exec(span.text);
    if (!ref) return spliceValue(dict, span, lift(span.text, path));
    visit(Number(ref[1]), path);
    return dict;
  };
  const liftEntries = (table: string): string => {
    const value = parseValue(table);
    for (const entry of value.kind === 'dict' ? value.pairs : []) {
      const span = pdf.valueSpan(table, entry.key.slice(1));
      if (entry.value.kind !== 'dict' || !span) continue;
      if (pdf.encrypted && STRING.test(span.text)) continue;
      bodies.set(next, span.text);
      table = spliceValue(table, span, `${next++} 0 R`);
    }
    return table;
  };
  const visit = (num: number, path: string[]): void => {
    const body = bodies.get(num) ?? pdf.objectBody(num);
    const lifted = body && lift(body, path);
    if (lifted && lifted !== body) bodies.set(num, lifted);
  };

  const seen = new Set<number>();
  for (let at of pdf.pageNumbers() as (number | null)[])
    // a page without resources of its own has its parent's
    for (; at !== null && !seen.has(at); at = pdf.dictRef(pdf.objectBody(at) ?? '', 'Parent')) {
      seen.add(at);
      for (const table of ['Shading', 'Pattern']) visit(at, ['Resources', table]);
    }
  const objects = [...bodies].map(([num, body]) => ({ num, body: plainObject(body) }));
  return objects.length ? appendRevision(pdf, objects, true) : null;
}
