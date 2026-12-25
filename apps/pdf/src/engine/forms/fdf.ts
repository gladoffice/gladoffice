// SPDX-License-Identifier: Apache-2.0
// this is in the first open: only the part it needs
import forge from 'node-forge/lib/forge.js';
import 'node-forge/lib/util.js';
import { get, name, parseValue, type Value } from '../pdfdoc/compact';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { PdfError } from '../errors';

/** The values of an FDF file by full field name; `src` has a character for each of its bytes. */
export function parseFdfValues(src: string): Map<string, string[]> {
  // an updated file has an object twice: the later one counts
  const places = new Map(
    [...src.matchAll(/(?<!\d)(\d+)\s+\d+\s+obj\b/g)].map((m) => [
      Number(m[1]),
      m.index + m[0].length,
    ]),
  );
  const resolve = (value: Value | undefined): Value | undefined => {
    if (value?.kind !== 'ref') return value;
    const place = places.get(value.num);
    return place === undefined ? undefined : resolve(parseValue(src.slice(place)));
  };
  const entry = (of: Value | undefined, key: string) => of && resolve(get(of, key));
  const trailer = parseValue(src.slice(src.lastIndexOf('trailer') + 'trailer'.length));
  const fdf = entry(entry(trailer, 'Root'), 'FDF');
  if (!fdf || get(trailer, 'Encrypt')) throw new PdfError('INVALID_FILE', 'Not a readable FDF');
  const out = new Map<string, string[]>();
  const read = (fields: Value | undefined, path: string[]) => {
    for (const item of fields?.kind === 'array' ? fields.items : []) {
      const field = resolve(item);
      const own = entry(field, 'T');
      const names = own && isText(own) ? [...path, readText(own)] : path;
      const value = entry(field, 'V');
      const texts = (value?.kind === 'array' ? value.items : [value]).flatMap((part) => {
        const text = resolve(part);
        if (text && isText(text)) return [readText(text)];
        if (text?.kind !== 'atom' || !text.raw.startsWith('/')) return [];
        // PDFium, which names the buttons' states, reads the bytes of a name as text
        const raw = `<${forge.util.bytesToHex(name(text.raw))}>`;
        return [readText({ kind: 'atom', raw })];
      });
      if (texts.length || value?.kind === 'array') out.set(names.join('.'), texts);
      read(entry(field, 'Kids'), names);
    }
  };
  read(entry(fdf, 'Fields'), []);
  return out;
}
