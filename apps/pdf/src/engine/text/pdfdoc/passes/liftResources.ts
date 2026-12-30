// SPDX-License-Identifier: Apache-2.0
import { KEPT_SPACE, parseValue } from '../../../pdfdoc/compact';
import { holds, toLatin1 } from '../bytes';
import { RawPdf, spliceValue } from '../raw';
import { appendRevision, plainObject } from '../revision';

/** In a protected file a string is encrypted for the number of the object that holds it. */
const STRING = /\(|(?<!<)<(?!<)/;
/** How a picture within a content names a colour space of the resources. */
const INLINE_SPACE = /\/(?:CS|ColorSpace)\s*(\/[^\s/<>()[\]]+)/g;
/** Without one of these words a file has nothing to lift, unless it is in an object stream. */
const LIFTED = /\/(?:ObjStm|Shading|Pattern|Separation|DeviceN|Lab|CalRGB|CalGray|Indexed)\b/;

/** The components of a colour space that PDFium does not write, where an ICC profile can have as many. */
function componentsOf(space: string): number {
  const family = /^\s*\[\s*\/(\w+)/.exec(space)?.[1] ?? '';
  if (/^(CalRGB|Lab)$/.test(family)) return 3;
  if (/^(CalGray|Separation|Indexed)$/.test(family)) return 1;
  const value = family === 'DeviceN' ? parseValue(space) : null;
  const inks = value?.kind === 'array' ? value.items[1] : undefined;
  return inks?.kind === 'array' && [1, 3, 4].includes(inks.items.length) ? inks.items.length : 0;
}

/**
 * Makes what the pages' resources name survive PDFium's writing of a page (docs/spec/editors/pdf.md,
 * What an edit keeps of its page). Null when there is nothing to do.
 *
 * - An inline gradient or pattern gets an object of its own: PDFium names it by its number, and
 *   `0 0 R` is nothing.
 * - Of the colour spaces of an array PDFium writes only ICC-based ones. The others become the
 *   alternate of a profile that nobody can read, which draws the same, until PDFium has written
 *   the file (`withSpaces`, scrub.ts).
 *
 * `imageSpaces` are the colour spaces that stay, as pictures in the page's content use them.
 */
export async function liftResources(
  bytes: Uint8Array,
  read?: RawPdf | null,
  imageSpaces?: ReadonlySet<string>,
): Promise<Uint8Array | null> {
  // a signed file must stay as it is
  if (!holds(bytes, LIFTED) || holds(bytes, /\/ByteRange/)) return null;
  const pdf = read ?? (await RawPdf.parse(bytes, true));
  if (!pdf) return null;
  const bodies = new Map<number, string>();
  const spaces = new Map<string, number>();
  /** The spaces whose numbers a picture reads otherwise than a profile's. */
  const decoding = new Set<string>();
  let next = pdf.highestObjectNumber + 1;

  const lift = async (dict: string, [key, ...path]: string[], table: string): Promise<string> => {
    if (!key) return liftEntries(dict, table);
    const span = pdf.valueSpan(dict, key);
    if (!span) return dict;
    const ref = pdf.dictRef(dict, key);
    if (ref === null) return spliceValue(dict, span, await lift(span.text, path, table));
    await visit(ref, path, table);
    return dict;
  };
  const liftEntries = async (dict: string, table: string): Promise<string> => {
    const value = parseValue(dict);
    for (const { key, value: held } of value.kind === 'dict' ? value.pairs : []) {
      const span = pdf.valueSpan(dict, key.slice(1));
      if (!span || (held.kind !== 'ref' && pdf.encrypted && STRING.test(span.text))) continue;
      if (table !== 'ColorSpace') {
        if (held.kind !== 'dict') continue;
        bodies.set(next, span.text);
        dict = spliceValue(dict, span, `${next++} 0 R`);
        continue;
      }
      const space = held.kind === 'ref' ? ((await pdf.load(held.num)) ?? '') : span.text;
      const n = key.startsWith('/Default') || imageSpaces?.has(key) ? 0 : componentsOf(space);
      if (!n) continue;
      if (/^\s*\[\s*\/(Indexed|Lab)/.test(space)) decoding.add(span.text);
      const profile = spaces.get(span.text) ?? next++;
      spaces.set(span.text, profile);
      const kept = `/N ${n} /Alternate ${span.text} /${KEPT_SPACE} true /Length 48`;
      // PDFium takes profiles of equal data for one. Of the three blocks a protected file would
      // have, the first one alone makes what is read differ.
      bodies.set(profile, `<< ${kept} >>\nstream\n${String(profile).padEnd(48)}\nendstream`);
      dict = spliceValue(dict, span, `[/ICCBased ${profile} 0 R]`);
    }
    return dict;
  };
  const visit = async (num: number, path: string[], table: string): Promise<void> => {
    const body = bodies.get(num) ?? (await pdf.load(num));
    const lifted = body && (await lift(body, path, table));
    if (lifted && lifted !== body) bodies.set(num, lifted);
  };

  const seen = new Set<number>();
  for (const page of pdf.pageNumbers())
    // a page without resources of its own has its parent's
    for (let at: number | null = page; at !== null && !seen.has(at);) {
      seen.add(at);
      for (const table of ['Shading', 'Pattern', 'ColorSpace'])
        await visit(at, ['Resources', table], table);
      at = pdf.dictRef(pdf.objectBody(at) ?? '', 'Parent');
    }
  if (decoding.size && !imageSpaces) {
    const names = new Set<string>();
    for (const num of pdf.pageNumbers()) {
      const resources = pdf.pageInherited(num, 'Resources') ?? '';
      const table = pdf.resolve(resources, 'ColorSpace') ?? '';
      if (![...decoding].some((space) => table.includes(space))) continue;
      const contents = [await pdf.pageContent(num)];
      // a form without resources of its own has the page's
      for (const [ref] of (pdf.resolve(resources, 'XObject') ?? '').matchAll(/\d+(?= \d+ R)/g))
        if (pdf.dictName(pdf.objectBody(+ref) ?? '', 'Subtype') === 'Form')
          contents.push(await pdf.streamData(+ref));
      for (const content of contents)
        for (const [, name] of toLatin1(content ?? new Uint8Array()).matchAll(INLINE_SPACE))
          names.add(name!);
    }
    if (names.size) return liftResources(bytes, pdf, names);
  }
  const objects = [...bodies].map(([num, body]) => ({ num, body: plainObject(body) }));
  return objects.length ? appendRevision(pdf, objects, true) : null;
}
