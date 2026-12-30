// SPDX-License-Identifier: Apache-2.0
// this is in the first open: only the part it needs
import forge from 'node-forge/lib/forge.js';
import 'node-forge/lib/util.js';
import { unzlibSync } from 'fflate';
import { get, name, parseValue, type Value } from '../pdfdoc/compact';
import { isText, readText } from '../pdfdoc/stringSecurity';
import { PdfError } from '../errors';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';

/** The values of an FDF file by full field name; `src` has a character for each of its bytes. */
export function parseFdfValues(src: string): Map<string, string[]> {
  // an updated file has an object twice: the later one counts
  const places = new Map(
    [...src.matchAll(/(?<!\d)(\d+)\s+\d+\s+obj\b/g)].map((m) => [
      Number(m[1]),
      m.index + m[0].length,
    ]),
  );
  const packed = new Map<number, string>();
  const resolve = (value: Value | undefined): Value | undefined => {
    if (value?.kind !== 'ref') return value;
    const place = places.get(value.num);
    const body = place === undefined ? packed.get(value.num) : src.slice(place);
    return body === undefined ? undefined : resolve(parseValue(body));
  };
  const entry = (of: Value | undefined, key: string) => of && resolve(get(of, key));
  const number = (of: Value, key: string) => {
    const value = entry(of, key);
    return value?.kind === 'atom' ? Number(value.raw) : 0;
  };
  // a file with cross-reference streams has no trailer, and its objects packed
  const last = [...src.matchAll(/\btrailer\s*(?=<<)/g)].at(-1);
  let trailer = last && parseValue(src.slice(last.index + last[0].length));
  for (const place of places.values()) {
    // cheap first: most objects are plain fields
    if (!/^\s*<<[^]{0,2000}?\/Type\s*\/(XRef|ObjStm)\b/.test(src.slice(place, place + 2100)))
      continue;
    const holder = parseValue(src.slice(place));
    // the words may be the next object's
    const type = get(holder, 'Type');
    const kind = type?.kind === 'atom' ? type.raw : '';
    if (kind === '/XRef') trailer = holder;
    else if (kind === '/ObjStm') {
      const start = place + /stream\r?\n/.exec(src.slice(place))!.index;
      const at = src.indexOf('\n', start) + 1;
      const data = fromLatin1(src.slice(at, at + number(holder, 'Length')));
      const text = toLatin1(get(holder, 'Filter') ? unzlibSync(data) : data);
      const first = number(holder, 'First');
      for (const [, num, offset] of text.slice(0, first).matchAll(/(\d+)\s+(\d+)/g))
        packed.set(Number(num), text.slice(first + Number(offset)));
    }
  }
  if (!trailer) throw new PdfError('INVALID_FILE', 'Not a readable FDF');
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
