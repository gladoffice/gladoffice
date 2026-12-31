// SPDX-License-Identifier: Apache-2.0
/**
 * Compact a full PDFium save after redaction. Only objects reachable from the
 * trailer survive; removed annotations/fields are pruned from dictionaries and
 * arrays. Object numbers/generations and encrypted string/stream bytes stay intact.
 *
 * This accepts PDFium's canonical classic-xref output, not arbitrary input PDFs.
 * Parsing is driven by xref offsets and stream lengths, never by searching inside
 * strings or binary streams for object headers. Unsupported output fails closed.
 */
import { unzlibSync, zlibSync } from 'fflate';
import { concatBytes, fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { PdfError } from '../errors';

export type Value =
  | { kind: 'atom'; raw: string }
  | { kind: 'ref'; num: number; gen: number }
  | { kind: 'array'; items: Value[] }
  | { kind: 'dict'; pairs: { key: string; value: Value }[] };

function fail(): never {
  throw new PdfError('SAVE', 'Cannot safely rewrite the PDF structure');
}
const white = { test: (ch: string) => ch === '\0' || /[\t\n\f\r ]/.test(ch) };
const delimiter = { test: (ch: string) => white.test(ch) || '()<>[]{}/%'.includes(ch) };
export const name = (raw: string) =>
  raw
    .slice(1)
    .replace(/#([a-f\d]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

class Reader {
  constructor(
    readonly src: string,
    public at = 0,
  ) {}
  space(): void {
    while (this.at < this.src.length) {
      if (white.test(this.src[this.at]!)) this.at++;
      else if (this.src[this.at] === '%') {
        while (this.at < this.src.length && !/[\r\n]/.test(this.src[this.at]!)) this.at++;
      } else break;
    }
  }
  token(): string {
    this.space();
    const start = this.at;
    if (this.src[this.at] === '/') this.at++;
    while (this.at < this.src.length && !delimiter.test(this.src[this.at]!)) this.at++;
    if (start === this.at) fail();
    return this.src.slice(start, this.at);
  }
  expect(token: string): void {
    if (this.token() !== token) fail();
  }
  integer(): number {
    const token = this.token();
    if (!/^\d+$/.test(token)) fail();
    const value = Number(token);
    if (!Number.isSafeInteger(value)) fail();
    return value;
  }
  value(depth = 0): Value {
    if (depth > 100) fail();
    this.space();
    const start = this.at;
    const ch = this.src[this.at];
    if (ch === '(') {
      let nesting = 1;
      this.at++;
      while (this.at < this.src.length && nesting) {
        const c = this.src[this.at++]!;
        if (c === '\\') this.at++;
        else if (c === '(') nesting++;
        else if (c === ')') nesting--;
      }
      if (nesting || this.at > this.src.length) fail();
      return { kind: 'atom', raw: this.src.slice(start, this.at) };
    }
    if (ch === '[') {
      this.at++;
      const items: Value[] = [];
      this.space();
      while (this.src[this.at] !== ']') {
        items.push(this.value(depth + 1));
        this.space();
      }
      this.at++;
      return { kind: 'array', items };
    }
    if (this.src.startsWith('<<', this.at)) {
      this.at += 2;
      const pairs: { key: string; value: Value }[] = [];
      this.space();
      while (!this.src.startsWith('>>', this.at)) {
        const key = this.token();
        if (!key.startsWith('/')) fail();
        pairs.push({ key, value: this.value(depth + 1) });
        this.space();
      }
      this.at += 2;
      return { kind: 'dict', pairs };
    }
    if (ch === '<') {
      const end = this.src.indexOf('>', this.at + 1);
      if (end < 0 || !/^[\da-f\s]*$/i.test(this.src.slice(this.at + 1, end))) fail();
      this.at = end + 1;
      return { kind: 'atom', raw: this.src.slice(start, this.at) };
    }
    const raw = this.token();
    if (/^\d+$/.test(raw)) {
      const after = this.at;
      this.space();
      const ref = /^(\d+)\s+R(?=[\s<>[\]()/]|$)/.exec(this.src.slice(this.at));
      if (ref) {
        this.at += ref[0].length;
        const num = Number(raw),
          gen = Number(ref[1]);
        if (!Number.isSafeInteger(num) || !Number.isSafeInteger(gen)) fail();
        return { kind: 'ref', num, gen };
      }
      this.at = after;
    }
    if (!raw.startsWith('/') && !/^(true|false|null|[+-]?(?:\d+\.?\d*|\.\d+))$/.test(raw)) fail();
    return { kind: 'atom', raw };
  }
}

/** The key that marks a profile whose alternate is the colour space the file had (liftResources.ts). */
export const KEPT_SPACE = 'GladOfficeSpace';

export const get = (value: Value, key: string) =>
  value.kind === 'dict' ? value.pairs.find((p) => name(p.key) === key)?.value : undefined;

export interface CanonicalPdf {
  trailer: Value;
  numbers: number[];
  object(num: number): { value: Value; stream?: Uint8Array; gen: number };
}

export const parseValue = (source: string): Value => new Reader(source, 0).value();

export function resolveValue(pdf: CanonicalPdf, value: Value | undefined): Value | undefined {
  const seen = new Set<number>();
  while (value?.kind === 'ref') {
    if (seen.has(value.num)) return undefined;
    seen.add(value.num);
    const object = pdf.object(value.num);
    if (object.gen !== value.gen) return undefined;
    value = object.value;
  }
  return value;
}

/** The resources a page or form draws from, a page's also from the page tree. */
export function resourcesOf(pdf: CanonicalPdf, object: Value): Value | undefined {
  const seen = new Set<Value>();
  let holder: Value | undefined = object;
  while (holder && !get(holder, 'Resources')) {
    if (seen.has(holder)) return undefined;
    seen.add(holder);
    holder = resolveValue(pdf, get(holder, 'Parent'));
  }
  return holder && get(holder, 'Resources');
}

/** The object numbers of the pages in the page tree. */
export function pageNumbers(pdf: CanonicalPdf): Set<number> {
  const pages = new Set<number>();
  const seen = new Set<number>();
  const visit = (node: Value | undefined): void => {
    if (node?.kind !== 'ref' || seen.has(node.num)) return;
    seen.add(node.num);
    const kids = resolveValue(pdf, get(pdf.object(node.num).value, 'Kids'));
    if (kids?.kind === 'array') kids.items.forEach(visit);
    else pages.add(node.num);
  };
  const root = resolveValue(pdf, get(pdf.trailer, 'Root'));
  if (root) visit(get(root, 'Pages'));
  return pages;
}

export type Ref = Extract<Value, { kind: 'ref' }>;

/** `value` as a PDF file has it; an entry whose reference `refText` gives null for is left out. */
export function valueText(
  value: Value,
  refText: (ref: Ref) => string | null = ({ num, gen }) => `${num} ${gen} R`,
): string | null {
  if (value.kind === 'atom') return value.raw;
  if (value.kind === 'ref') return refText(value);
  if (value.kind === 'array')
    return `[${value.items
      .map((item) => valueText(item, refText))
      .filter((v) => v !== null)
      .join(' ')}]`;
  return `<<${value.pairs
    .flatMap(({ key, value: v }) => {
      const out = valueText(v, refText);
      return out === null ? [] : [`${key} ${out}`];
    })
    .join(' ')}>>`;
}

/** A rewrite can also add objects; they are written only when something refers to them. */
export interface EditablePdf extends CanonicalPdf {
  add(value: Value, stream?: Uint8Array): Ref;
}

export function set(value: Value, key: string, next: Value | undefined): void {
  if (value.kind !== 'dict') fail();
  value.pairs = value.pairs.filter((pair) => name(pair.key) !== key);
  if (next) value.pairs.push({ key: `/${key}`, value: next });
}

export function compactRedactedPdf(bytes: Uint8Array, removed: ReadonlySet<number>): Uint8Array {
  return rewriteCanonicalPdf(bytes, { removed });
}

function parseCanonical(bytes: Uint8Array) {
  // nearly all of a large file is its streams: only what stands around them becomes text
  const text = (from: number, to = bytes.length) => toLatin1(bytes.subarray(from, to));
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text(Math.max(0, bytes.length - 1024)));
  if (!start) fail();
  const src = text(Number(start[1]));
  const reader = new Reader(src);
  reader.expect('xref');
  const offsets = new Map<number, { offset: number; gen: number }>();
  while (true) {
    reader.space();
    if (src.startsWith('trailer', reader.at)) break;
    const first = reader.integer(),
      count = reader.integer();
    if (count > bytes.length / 18 || first + count > 10_000_000) fail();
    for (let i = 0; i < count; i++) {
      const offset = reader.integer(),
        gen = reader.integer(),
        status = reader.token();
      if (status !== 'f' && status !== 'n') fail();
      if (status === 'n') offsets.set(first + i, { offset, gen });
    }
  }
  reader.expect('trailer');
  const trailer = reader.value();
  if (
    trailer.kind !== 'dict' ||
    get(trailer, 'Prev') ||
    get(trailer, 'XRefStm') ||
    !get(trailer, 'Root')
  )
    fail();
  const parsed = new Map<number, { value: Value; stream?: Uint8Array; gen: number }>();
  const parsing = new Set<number>();
  const object = (num: number): { value: Value; stream?: Uint8Array; gen: number } => {
    const cached = parsed.get(num);
    if (cached) return cached;
    const entry = offsets.get(num);
    // ISO 32000-1 7.3.10: a reference to an object the file does not have is null
    if (!entry) return { value: { kind: 'atom', raw: 'null' }, gen: 0 };
    if (entry.offset <= 0 || parsing.has(num)) fail();
    parsing.add(num);
    let result: ReturnType<typeof read> = null;
    for (let size = 1024; !result; size *= 8) {
      const end = entry.offset + size;
      try {
        result = read(num, entry, end);
      } catch (error) {
        // it may only have been cut off: more text says
        if (end >= bytes.length) throw error;
      }
    }
    parsed.set(num, result);
    parsing.delete(num);
    return result;
  };
  /** The object as the text up to `end` has it, or null when that may stop inside it. */
  const read = (num: number, { offset, gen }: { offset: number; gen: number }, end: number) => {
    let r = new Reader(text(offset, end));
    if (r.integer() !== num || r.integer() !== gen) fail();
    r.expect('obj');
    const value = r.value();
    r.space();
    // the longest that follows: endobj, or stream and the end of its line
    if (end < bytes.length && r.at + 16 > r.src.length) return null;
    let stream: Uint8Array | undefined;
    if (r.src.startsWith('stream', r.at)) {
      if (value.kind !== 'dict') fail();
      r.at += 6;
      if (r.src[r.at] === '\r') r.at++;
      if (r.src[r.at++] !== '\n') fail();
      let length = get(value, 'Length');
      if (length?.kind === 'ref') length = object(length.num).value;
      if (length?.kind !== 'atom' || !/^\d+$/.test(length.raw)) fail();
      const from = offset + r.at;
      const to = from + Number(length.raw);
      if (!Number.isSafeInteger(to) || to > bytes.length) fail();
      stream = bytes.subarray(from, to);
      r = new Reader(text(to, to + 256));
      r.expect('endstream');
    }
    r.expect('endobj');
    return { value, stream, gen };
  };
  return { src: text(0, 1024), offsets, trailer, object };
}

/** Read-only view of PDFium's canonical output (e.g. to follow /AcroForm /CO). */
export function readCanonicalPdf(bytes: Uint8Array): CanonicalPdf {
  const { trailer, offsets, object } = parseCanonical(bytes);
  return { trailer, numbers: [...offsets.keys()], object };
}

const setLength = (value: Value, stream: Uint8Array) =>
  set(value, 'Length', { kind: 'atom', raw: String(stream.length) });

/** PDFium takes the /Filter off a compressed XMP and leaves it compressed: no reader can read it. */
export function unpackXmp(object: { value: Value; stream?: Uint8Array }): void {
  const { value, stream } = object;
  const type = get(value, 'Type');
  if (type?.kind !== 'atom' || type.raw !== '/Metadata' || get(value, 'Filter')) return;
  if (stream?.[0] !== 0x78) return;
  try {
    object.stream = unzlibSync(stream);
  } catch {
    return;
  }
  set(value, 'DecodeParms', undefined);
  setLength(value, object.stream);
}

function isPictureOrFont(value: Value): boolean {
  const subtype = get(value, 'Subtype');
  return (
    !!get(value, 'Length1') ||
    (subtype?.kind === 'atom' &&
      ['/Image', '/Type1C', '/CIDFontType0C', '/OpenType'].includes(subtype.raw))
  );
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

export function rewriteCanonicalPdf(
  bytes: Uint8Array,
  options: {
    removed?: ReadonlySet<number>;
    mutate?: (pdf: EditablePdf) => void;
    /** Into object streams, which `readCanonicalPdf` cannot read; not for a protected file. */
    packed?: boolean;
    /** What nothing refers to stays: a new Info has its place in the trailer only later. */
    whole?: boolean;
  },
): Uint8Array {
  const removed = options.removed ?? new Set<number>();
  const { src, offsets, trailer, object: parsed } = parseCanonical(bytes);
  const added = new Map<number, { value: Value; stream?: Uint8Array; gen: number }>();
  let next = [...offsets.keys()].reduce((max, n) => Math.max(max, n), 0) + 1;
  const object = (num: number) => added.get(num) ?? parsed(num);
  const add = (value: Value, stream?: Uint8Array): Ref => {
    added.set(next, { value, stream, gen: 0 });
    return { kind: 'ref', num: next++, gen: 0 };
  };
  options.mutate?.({ trailer, numbers: [...offsets.keys()], object, add });
  const needed = new Set(options.whole ? [...offsets.keys()].filter((n) => !removed.has(n)) : []);
  // each object of a protected file is encrypted in its own way
  const isProtected = !!get(trailer, 'Encrypt');
  const alike = new Map<string, { num: number; stream: Uint8Array }[]>();
  const written = new Map<number, number>();
  /** The object that is written for `num`: another one when that is the same picture or font program. */
  const writtenAs = (num: number): number => {
    const known = written.get(num);
    if (known !== undefined) return known;
    written.set(num, num);
    const { value, stream, gen } = object(num);
    if (!stream || gen || isProtected || !isPictureOrFont(value)) return num;
    setLength(value, stream);
    // a picture's mask is in it as the object that is written for it
    const key = emit(value)!;
    const others = alike.get(key) ?? [];
    alike.set(key, others);
    const same = others.find((other) => sameBytes(other.stream, stream));
    if (same) written.set(num, same.num);
    else others.push({ num, stream });
    return same?.num ?? num;
  };
  const emit = (value: Value): string | null =>
    valueText(value, (ref) => {
      if (removed.has(ref.num)) return null;
      const entry = added.get(ref.num) ?? offsets.get(ref.num);
      if (!entry) return 'null';
      if (entry.gen !== ref.gen) fail();
      const num = writtenAs(ref.num);
      needed.add(num);
      return `${num} ${ref.gen} R`;
    });
  // PDFium leaves the last two of a cross-reference stream's dictionary in the trailer
  trailer.pairs = trailer.pairs.filter(
    (p) => !['Size', 'Type', 'DecodeParms'].includes(name(p.key)),
  );
  const packed = options.packed && !isProtected;
  const trailerText = emit(trailer)!;
  const parts = [fromLatin1(src.slice(0, src.indexOf('\n') + 1) + '%\xE2\xE3\xCF\xD3\n')];
  let at = parts[0]!.length;
  const positions = new Map<number, { offset: number; gen: number }>();
  const write = (num: number, gen: number, body: string, stream?: Uint8Array) => {
    positions.set(num, { offset: at, gen });
    const chunk = [fromLatin1(`${num} ${gen} obj\n${body}`)];
    if (stream) chunk.push(fromLatin1('\nstream\n'), stream, fromLatin1('\nendstream'));
    chunk.push(fromLatin1('\nendobj\n'));
    for (const part of chunk) {
      parts.push(part);
      at += part.length;
    }
  };
  const loose: { num: number; body: string }[] = [];
  // Iteration visits references discovered while serialising earlier objects.
  for (const num of needed) {
    const obj = object(num);
    if (!isProtected) unpackXmp(obj);
    // a length must not be in a pack: a reader needs it to find where a stream ends
    if (packed && obj.stream) setLength(obj.value, obj.stream);
    const body = emit(obj.value) ?? 'null';
    if (packed && !obj.stream && !obj.gen) loose.push({ num, body });
    else write(num, obj.gen, body, obj.stream);
  }
  if (packed) {
    const deflated = (num: number, dict: string, data: Uint8Array) => {
      const stream = zlibSync(data);
      write(num, 0, `<<${dict} /Filter /FlateDecode /Length ${stream.length}>>`, stream);
    };
    const inPack: { num: number; pack: number; index: number }[] = [];
    // a reader unpacks a whole pack for one object of it
    for (let from = 0; from < loose.length; from += 200) {
      let [header, bodies] = ['', ''];
      const pack = loose.slice(from, from + 200);
      pack.forEach(({ num, body }, index) => {
        header += `${num} ${bodies.length} `;
        bodies += `${body}\n`;
        inPack.push({ num, pack: next, index });
      });
      deflated(
        next++,
        `/Type /ObjStm /N ${pack.length} /First ${header.length}`,
        fromLatin1(header + bodies),
      );
    }
    const start = at;
    positions.set(next, { offset: start, gen: 0 });
    const rows = new DataView(new ArrayBuffer((next + 1) * 7));
    const row = (num: number, kind: number, place: number, last: number) => {
      rows.setUint8(num * 7, kind);
      rows.setUint32(num * 7 + 1, place);
      rows.setUint16(num * 7 + 5, last);
    };
    row(0, 0, 0, 65535);
    for (const [num, { offset, gen }] of positions) row(num, 1, offset, gen);
    for (const { num, pack, index } of inPack) row(num, 2, pack, index);
    deflated(
      next,
      `${trailerText.slice(2, -2)} /Type /XRef /Size ${next + 1} /W [1 4 2]`,
      new Uint8Array(rows.buffer),
    );
    parts.push(fromLatin1(`startxref\n${start}\n%%EOF\n`));
    return concatBytes(parts);
  }
  let xref = 'xref\n0 1\n0000000000 65535 f \n';
  for (const [num, pos] of [...positions].sort((a, b) => a[0] - b[0])) {
    xref += `${num} 1\n${String(pos.offset).padStart(10, '0')} ${String(pos.gen).padStart(5, '0')} n \n`;
  }
  const size = [...positions.keys()].reduce((max, n) => Math.max(max, n), 0) + 1;
  xref += `trailer\n${trailerText.slice(0, -2)} /Size ${size}>>\nstartxref\n${at}\n%%EOF\n`;
  parts.push(fromLatin1(xref));
  return concatBytes(parts);
}
