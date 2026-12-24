// SPDX-License-Identifier: Apache-2.0
import { Unzlib } from 'fflate';
import { get, type CanonicalPdf, type Value } from '../../pdfdoc/compact';
import { toLatin1, undoPngPredictor } from './bytes';

const LIMIT = 64 * 1024 * 1024;
function fail(): never {
  throw new Error('Unsupported or malformed Form content stream');
}
class Output {
  private bytes = new Uint8Array(4096);
  private length = 0;
  constructor(private limit = LIMIT) {}
  add(values: Uint8Array | number[]): void {
    const next = this.length + values.length;
    if (next > this.limit) fail();
    if (next > this.bytes.length) {
      const grown = new Uint8Array(Math.min(LIMIT, Math.max(next, this.bytes.length * 2)));
      grown.set(this.bytes);
      this.bytes = grown;
    }
    this.bytes.set(values, this.length);
    this.length = next;
  }
  finish(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}
const stripWhitespace = (text: string) =>
  text
    .split('\0')
    .join('')
    .replace(/[\t\n\f\r ]/g, '');

/** PDF 32000-1, 7.4: content filters, with explicit termination and size limits. */
export function decodeFormContent(
  pdf: CanonicalPdf,
  object: ReturnType<CanonicalPdf['object']>,
  limit = LIMIT,
): string {
  const resolve = (value: Value): Value =>
    value.kind === 'ref' ? pdf.object(value.num).value : value;
  const filter = get(object.value, 'Filter');
  const filters = filter ? resolve(filter) : undefined;
  const list = filters?.kind === 'array' ? filters.items : filters ? [filters] : [];
  const parameters = get(object.value, 'DecodeParms');
  const resolved = parameters ? resolve(parameters) : undefined;
  const parms = resolved?.kind === 'array' ? resolved.items : resolved ? [resolved] : [];
  let bytes = object.stream ?? fail();
  if (bytes.length > limit || list.length > 8) fail();
  for (let index = 0; index < list.length; index++) {
    const item = resolve(list[index]),
      settings = parms[index] ? resolve(parms[index]) : undefined;
    const number = (key: string, fallback: number) => {
      const v = settings && get(settings, key);
      if (!v) return fallback;
      const value = resolve(v);
      if (value.kind !== 'atom' || !/^\d+$/.test(value.raw)) fail();
      return Number(value.raw);
    };
    if (item.kind !== 'atom') fail();
    switch (item.raw) {
      case '/Fl':
      case '/FlateDecode': {
        const out = new Output(limit),
          inflater = new Unzlib((chunk) => out.add(chunk));
        for (let offset = 0; offset < bytes.length; offset += 4096)
          inflater.push(bytes.subarray(offset, offset + 4096), offset + 4096 >= bytes.length);
        bytes = out.finish();
        break;
      }
      case '/AHx':
      case '/ASCIIHexDecode': {
        let text = stripWhitespace(toLatin1(bytes));
        const end = text.indexOf('>');
        if (end < 0 || !/^[\da-f]*$/i.test(text.slice(0, end))) fail();
        text = text.slice(0, end);
        if (text.length % 2) text += '0';
        bytes = Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
        break;
      }
      case '/A85':
      case '/ASCII85Decode':
        bytes = ascii85(bytes);
        break;
      case '/RL':
      case '/RunLengthDecode':
        bytes = runLength(bytes);
        break;
      case '/LZW':
      case '/LZWDecode':
        bytes = lzw(bytes, number('EarlyChange', 1));
        break;
      default:
        fail();
    }
    const predictor = number('Predictor', 1);
    if (predictor !== 1) {
      const colors = number('Colors', 1),
        bits = number('BitsPerComponent', 8),
        columns = number('Columns', 1);
      if (predictor >= 10 && predictor <= 15)
        bytes = undoPngPredictor(bytes, colors, bits, columns) ?? fail();
      else if (predictor === 2 && bits === 8 && colors > 0 && columns > 0) {
        const row = colors * columns;
        if (!Number.isSafeInteger(row) || bytes.length % row) fail();
        bytes = bytes.slice();
        for (let i = 0; i < bytes.length; i++)
          if (i % row >= colors) bytes[i] = (bytes[i] + bytes[i - colors]) & 255;
      } else fail();
    }
  }
  return toLatin1(bytes);
}
function ascii85(bytes: Uint8Array): Uint8Array {
  const text = stripWhitespace(toLatin1(bytes)),
    out = new Output();
  if (!text.endsWith('~>')) fail();
  const data = text.slice(0, -2);
  let tuple: number[] = [];
  const emit = (count: number) => {
    while (tuple.length < 5) tuple.push(84);
    const number = tuple.reduce((n, value) => n * 85 + value, 0);
    if (number > 0xffffffff) fail();
    out.add(
      [number >>> 24, (number >>> 16) & 255, (number >>> 8) & 255, number & 255].slice(0, count),
    );
    tuple = [];
  };
  for (const ch of data) {
    if (ch === 'z') {
      if (tuple.length) fail();
      out.add([0, 0, 0, 0]);
      continue;
    }
    const code = ch.charCodeAt(0) - 33;
    if (code < 0 || code > 84) fail();
    tuple.push(code);
    if (tuple.length === 5) emit(4);
  }
  if (tuple.length === 1) fail();
  if (tuple.length) emit(tuple.length - 1);
  return out.finish();
}
function runLength(bytes: Uint8Array): Uint8Array {
  const out = new Output();
  for (let i = 0; i < bytes.length;) {
    const code = bytes[i++];
    if (code === 128) return out.finish();
    if (code < 128) {
      if (i + code + 1 > bytes.length) fail();
      out.add(bytes.subarray(i, i + code + 1));
      i += code + 1;
    } else {
      if (i >= bytes.length) fail();
      out.add(new Uint8Array(257 - code).fill(bytes[i++]));
    }
  }
  return fail();
}
function lzw(bytes: Uint8Array, early: number): Uint8Array {
  if (early !== 0 && early !== 1) fail();
  let dictionary: Uint8Array[] = [],
    bits = 9,
    next = 258,
    at = 0,
    previous: Uint8Array | null = null;
  const reset = () => {
    dictionary = Array.from({ length: 256 }, (_, i) => new Uint8Array([i]));
    bits = 9;
    next = 258;
    previous = null;
  };
  const out = new Output();
  reset();
  while (at + bits <= bytes.length * 8) {
    let code = 0;
    for (let i = 0; i < bits; i++, at++)
      code = (code << 1) | ((bytes[at >>> 3] >>> (7 - (at & 7))) & 1);
    if (code === 256) {
      reset();
      continue;
    }
    if (code === 257) return out.finish();
    let value = dictionary[code];
    if (!value && code === next && previous) {
      value = new Uint8Array(previous.length + 1);
      value.set(previous);
      value[previous.length] = previous[0];
    }
    if (!value) fail();
    out.add(value);
    if (previous && next < 4096) {
      const entry = new Uint8Array(previous.length + 1);
      entry.set(previous);
      entry[previous.length] = value[0];
      dictionary[next++] = entry;
      if (bits < 12 && next + early === 1 << bits) bits++;
    }
    previous = value;
  }
  return fail();
}
