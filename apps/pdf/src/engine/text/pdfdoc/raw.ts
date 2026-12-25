// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
/**
 * A deliberately small read-only view over raw PDF bytes.
 *
 * PDFium's public API cannot express some of the repairs the editor needs
 * (see `pdfdoc/passes/*`), so those passes work on the file itself. This is
 * the shared substrate: one scan builds the object index, one walk builds
 * the page list, and everything else is lookups.
 *
 * Everything here is best-effort by design. A file this cannot understand
 * makes every accessor return null, and the calling pass leaves the bytes
 * untouched rather than guessing.
 */
import { concatBytes, fromLatin1, inflate, toLatin1, undoPngPredictor } from './bytes';

/** No legitimate PDF object body runs longer than this. */
const MAX_OBJECT_BYTES = 32 * 1024 * 1024;

const WHITESPACE = new Set([' ', '\t', '\r', '\n', '\f', '\0']);
const DELIMITER = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);

const TABLE = /\s*xref\b/y;
/** A run's first object number and count, then a row for each. */
const RUN = /\s*(\d+)\s+(\d+)(?=\s)/y;
const ROW = /\s*(\d{10})\s+\d{5}\s+([nf])\b/y;
const TRAILER = /\s*trailer\b/y;
const OBJECT = /\s*(\d+)\s+(\d+)\s+obj\b/y;
/** After a dictionary; `scanValueEnd` leaves a `>` of one that ends in a hex string. */
const STREAM = /[\s>]*stream\r?\n?/y;
const ENDSTREAM = /\s*endstream\b/y;

/**
 * Where the cross-reference sections have each object: its offset, the number of its object stream
 * as a negative, or null for a free one. Plain numbers, as a large file has millions.
 */
type XrefEntries = Map<number, number | null>;

/** Span of a dictionary entry's value inside an object body. */
interface ValueSpan {
  /** Index of the first character of the value. */
  start: number;
  /** Index one past the last character of the value. */
  end: number;
  text: string;
}

interface ObjectSource {
  /** Generation the file declares for this object; almost always 0. */
  gen: number;
  /** Byte offset of the object's `obj` keyword, for top-level objects. */
  offset?: number;
  /** Pre-extracted body, for objects unpacked from an object stream. */
  body?: string;
}

export class RawPdf {
  rootNum = -1;
  /** True when the file's newest cross-reference section is a stream. */
  usesXrefStream = false;
  startXref = -1;
  trailerId: string | null = null;
  /** The reference to the file's title, author and dates. */
  trailerInfo: string | null = null;
  trailerEncrypt: string | null = null;
  /** True when the file has an /Encrypt dictionary. */
  encrypted = false;

  private readonly objects = new Map<number, ObjectSource>();
  /** Which object stream holds an object, by the file's cross-reference sections. */
  private compressed: Map<number, number> | null = null;
  private readonly bodyCache = new Map<number, string | null>();
  private pageNums: number[] | null = null;
  /** The catalogue, the page tree or a page it names is not in the file as read. */
  private pagesLost = false;
  /** Highest object number the file has ever used, across all revisions. */
  private highestObj = 0;

  /** `bytes` and `src` are `file` from its header on, where readers count offsets from. */
  private constructor(
    readonly file: Uint8Array,
    readonly bytes: Uint8Array,
    readonly src: string,
    private readonly lazy: boolean,
  ) {}

  /** `lazy` reads the page tree alone; `load` then reads each other object that is asked for. */
  static async parse(file: Uint8Array, lazy = false): Promise<RawPdf | null> {
    // of a view of its own, or the string would be held as long as the file, by the undo history too
    const src = toLatin1(file.subarray());
    const header = src.indexOf('%PDF-');
    if (header > 1024) return null;
    const pdf =
      header > 0
        ? new RawPdf(file, file.subarray(header), src.slice(header), lazy)
        : new RawPdf(file, file, src, lazy);
    return (await pdf.index()) ? pdf : null;
  }

  private async index(): Promise<boolean> {
    const { src } = this;
    const at = src.lastIndexOf('startxref');
    // Readers look for it in the last 4096 bytes: one before them is an older revision's, in a
    // file whose newest was cut off.
    const start =
      at < Math.max(0, src.length - 4096) ? -1 : parseInt(src.slice(at + 9, at + 40).trim(), 10);
    if (await this.readFrom(start)) return true;
    // a wrong or lost startxref: the file ends with its newest section, unless its tail is cut off
    let last = -1;
    for (const m of src.matchAll(/(?<=[\r\n])xref\b|(?<!\d)\d+\s+\d+\s+obj\b/g)) last = m.index;
    if (last !== start && (await this.readFrom(last))) return true;
    this.begin(start);
    return this.take(this.scan());
  }

  private async readFrom(section: number): Promise<boolean> {
    if (!(section >= 0)) return false;
    this.begin(section);
    const trailers = await this.readChain();
    if (!trailers || !(await this.take(trailers))) return false;
    // of a protected file the object streams cannot be read
    if (!this.encrypted) this.pageNumbers();
    return !this.pagesLost;
  }

  private begin(section: number): void {
    this.startXref = section >= 0 ? section : -1;
    this.usesXrefStream = section >= 0 && !matchAt(TABLE, this.src, section);
    this.objects.clear();
    this.bodyCache.clear();
    this.compressed = null;
    this.pageNums = null;
    this.pagesLost = false;
    this.highestObj = 0;
  }

  /** What the trailers tell, and the objects in object streams. */
  private async take(trailers: string[]): Promise<boolean> {
    // Updated files chain trailers and the newest one may carry only /Size
    // and /ID, so each key comes from the newest trailer that has it.
    const values = (key: string) => trailers.flatMap((t) => this.valueSpan(t, key)?.text ?? []);
    const root = /^(\d+)\s+\d+\s+R\b/.exec(values('Root')[0] ?? '');
    if (!root) return false;
    this.rootNum = parseInt(root[1], 10);
    this.trailerId = values('ID')[0] ?? null;
    this.trailerInfo = values('Info')[0] ?? null;
    this.trailerEncrypt = values('Encrypt')[0] ?? null;
    this.encrypted = (this.trailerEncrypt ?? 'null') !== 'null';

    // Appended objects must number past every revision the file has, not
    // just the newest one, so /Size takes the maximum of all trailers.
    for (const size of values('Size'))
      this.highestObj = Math.max(this.highestObj, (parseInt(size, 10) || 0) - 1);
    if (this.lazy && this.compressed) await this.loadPages();
    else await this.indexObjectStreams();
    return true;
  }

  /**
   * Finds the objects as a reader does, from `startxref` through the cross-reference sections,
   * and returns their trailers, newest first. An attached PDF holds the same words, so the file is
   * not searched for them. Null when the chain is broken or an entry does not lead to its object.
   */
  private async readChain(): Promise<string[] | null> {
    const trailers: string[] = [];
    const found: XrefEntries = new Map();
    const seen = new Set<number>();
    for (let at: number | null = this.startXref; at !== null && !seen.has(at);) {
      seen.add(at);
      const trailer = this.trailerAt(at);
      const hybrid = this.dictInt(trailer, 'XRefStm');
      // first the stream: a hybrid file's table calls free what only its stream tells of
      for (const from of hybrid === null ? [at] : [hybrid, at]) {
        if (!(await this.readSection(from, found))) return null;
        trailers.push(this.trailerAt(from));
      }
      at = this.dictInt(trailer, 'Prev') || null;
    }
    const compressed = new Map<number, number>();
    for (const [num, entry] of found) {
      this.highestObj = Math.max(this.highestObj, num);
      if (entry === null) continue;
      if (entry < 0) {
        compressed.set(num, -entry);
        continue;
      }
      const object = objectAt(this.src, entry);
      if (object?.num !== num) return null;
      this.objects.set(num, object);
    }
    for (const container of compressed.values()) if (!this.objects.has(container)) return null;
    if (!trailers.some((trailer) => this.valueSpan(trailer, 'Root'))) return null;
    this.compressed = compressed;
    return trailers;
  }

  /** The file from the trailer on of the table at `at`, or from the dictionary of the stream. */
  private trailerAt(at: number): string {
    const from = matchAt(TABLE, this.src, at)
      ? this.src.indexOf('trailer', at)
      : (objectAt(this.src, at)?.offset ?? -1);
    return from < 0 ? '' : this.src.slice(from);
  }

  /** Adds what the cross-reference table or stream at `at` lists and no newer one did. */
  private async readSection(at: number, found: XrefEntries): Promise<boolean> {
    const { src } = this;
    const add = (num: number, entry: number | null) => {
      if (!found.has(num)) found.set(num, entry);
    };
    const table = matchAt(TABLE, src, at);
    if (table) {
      let pos = at + table[0].length;
      for (let head = matchAt(RUN, src, pos); head; head = matchAt(RUN, src, pos)) {
        pos += head[0].length;
        for (let k = 0; k < Number(head[2]); k += 1) {
          const row = matchAt(ROW, src, pos);
          if (!row) return false;
          pos += row[0].length;
          add(Number(head[1]) + k, row[2] === 'n' ? Number(row[1]) : null);
        }
      }
      return matchAt(TRAILER, src, pos) !== null;
    }

    const trailer = this.trailerAt(at);
    if (this.dictName(trailer, 'Type') !== 'XRef') return false;
    const data = await this.dataAt(src.length - trailer.length);
    const ints = (key: string) =>
      [...(this.valueSpan(trailer, key)?.text ?? '').matchAll(/\d+/g)].map((m) => Number(m[0]));
    const w = ints('W');
    const rowLength = w[0] + w[1] + w[2];
    if (!data || !(rowLength > 0)) return false;
    let pos = 0;
    const field = (width: number) => {
      let value = 0;
      for (const end = pos + width; pos < end; pos += 1) value = value * 256 + data[pos];
      return value;
    };
    const index = ints('Index');
    if (!index.length) index.push(0, this.dictInt(trailer, 'Size') ?? 0);
    for (let g = 0; g + 1 < index.length; g += 2) {
      for (let k = 0; k < index[g + 1]; k += 1) {
        if (pos + rowLength > data.length) return false;
        const type = w[0] ? field(w[0]) : 1;
        const value = field(w[1]);
        field(w[2]);
        add(index[g] + k, type === 1 ? value : type === 2 ? -value : null);
      }
    }
    return true;
  }

  /**
   * The same in a file whose chain is broken: every object and trailer in it but those in a
   * stream's data, in ONE pass, as a scan per lookup is quadratic on a large book.
   */
  private scan(): string[] {
    const { src } = this;
    const lengths = new Map<number, number[]>();
    for (const m of src.matchAll(/(?<!\d)(\d+)\s+\d+\s+obj\s+(\d+)\s+endobj\b/g)) {
      const num = Number(m[1]);
      lengths.set(num, [...(lengths.get(num) ?? []), Number(m[2])]);
    }
    const trailers: string[] = [];
    // "12 0 obj" must not match inside "912 0 obj". The lookbehind also keeps the scan linear:
    // without it the regex retries the number at every digit of a long run (a signature's
    // /Contents placeholder is tens of thousands of zeros), which is quadratic.
    const words = /(?<!\d)(\d+)[\t\r\n\f ]+(\d+)[\t\r\n\f ]+obj\b|\btrailer(?=\s*<<)/g;
    for (let m = words.exec(src); m !== null; m = words.exec(src)) {
      if (m[1] === undefined) {
        trailers.push(src.slice(m.index));
        continue;
      }
      const num = Number(m[1]);
      const offset = words.lastIndex;
      // Later revisions shadow earlier ones, so the last definition wins.
      this.objects.set(num, { gen: Number(m[2]), offset });
      this.highestObj = Math.max(this.highestObj, num);
      const start = streamStart(src, offset);
      if (start < 0) continue;
      const dict = src.slice(offset, start);
      if (this.dictName(dict, 'Type') === 'XRef') trailers.push(dict);
      const ref = this.dictRef(dict, 'Length') ?? -1;
      const end = streamEnd(src, start, [
        this.dictInt(dict, 'Length') ?? -1,
        ...(lengths.get(ref) ?? []),
      ]);
      words.lastIndex = Math.max(end, src.indexOf('endstream', end));
    }
    return trailers.reverse();
  }

  /**
   * Unpack `/Type /ObjStm` containers so objects stored inside them are
   * reachable. In a PDF 1.5+ file most of the structure - page dictionaries
   * included - lives in these, so without this step the passes see almost
   * nothing.
   */
  private async indexObjectStreams(): Promise<void> {
    const { compressed } = this;
    const place = (num: number) => this.objects.get(num)?.offset ?? -1;
    const containers = compressed
      ? new Set(compressed.values())
      : [...this.objects.keys()]
          .filter((num) => this.dictName(this.objectBody(num) ?? '', 'Type') === 'ObjStm')
          .sort((a, b) => place(a) - place(b));
    for (const num of containers) await this.unpack(num);
  }

  private async unpack(num: number): Promise<void> {
    const { compressed } = this;
    const from = this.objects.get(num)?.offset ?? -1;
    const data = await this.streamData(num);
    if (!data) return;
    const body = this.objectBody(num);
    if (!body) return;
    const n = this.dictInt(body, 'N');
    const first = this.dictInt(body, 'First');
    if (n === null || first === null || first < 0) return;
    const text = toLatin1(data);
    const header = text.slice(0, first).trim();
    const nums = header.length ? header.split(/\s+/).map(Number) : [];
    for (let i = 0; i < n; i += 1) {
      const objNum = nums[i * 2];
      const off = nums[i * 2 + 1];
      if (!Number.isFinite(objNum) || !Number.isFinite(off)) continue;
      // Without cross-reference sections, what comes later in the file is newer.
      if (compressed ? compressed.get(objNum) !== num : this.bodyOffset(objNum) > from) continue;
      const nextOff = i + 1 < n ? nums[i * 2 + 3] : data.length - first;
      const end = Number.isFinite(nextOff) ? first + nextOff : text.length;
      // Objects inside an object stream are generation 0 by definition.
      this.objects.set(objNum, {
        gen: 0,
        body: text.slice(first + off, end),
      });
      // The container scan above cached the stale top-level body.
      this.bodyCache.delete(objNum);
      if (objNum > this.highestObj) this.highestObj = objNum;
    }
  }

  /** `objectBody` of a file read lazily. */
  async load(num: number): Promise<string | null> {
    const container = this.objects.has(num) ? undefined : this.compressed?.get(num);
    if (container !== undefined) await this.unpack(container);
    return this.objectBody(num);
  }

  private async loadPages(): Promise<void> {
    const seen = new Set([this.rootNum]);
    for (const num of seen) {
      const body = (await this.load(num)) ?? '';
      const list = this.dictRef(body, 'Kids');
      const kids = list === null ? this.valueSpan(body, 'Kids')?.text : await this.load(list);
      for (const [, kid] of (kids ?? '').matchAll(/(\d+)\s+\d+\s+R/g)) seen.add(Number(kid));
      const pages = num === this.rootNum ? this.dictRef(body, 'Pages') : null;
      if (pages !== null) seen.add(pages);
    }
  }

  /** Object numbers appended by a revision must start above this. */
  get highestObjectNumber(): number {
    return this.highestObj;
  }

  /** Raw text of an object's body: everything between `obj` and `endobj`. */
  objectBody(num: number): string | null {
    const cached = this.bodyCache.get(num);
    if (cached !== undefined) return cached;
    const entry = this.objects.get(num);
    // not cached: a cross-reference stream's /Length is asked for before the objects are known
    if (!entry) return null;
    let body: string | null = null;
    if (entry.body !== undefined) {
      body = entry.body;
    } else if (entry.offset !== undefined) {
      // Bounded: an unterminated object in a hostile file would otherwise
      // make every lookup scan to end of file.
      const limit = Math.min(this.src.length, entry.offset + MAX_OBJECT_BYTES);
      const end = this.src.indexOf('endobj', entry.offset);
      body = end < 0 || end > limit ? null : this.src.slice(entry.offset, end);
    }
    this.bodyCache.set(num, body);
    return body;
  }

  /** Generation the file declares for an object, 0 when unknown. */
  generationOf(num: number): number {
    return this.objects.get(num)?.gen ?? 0;
  }

  hasObject(num: number): boolean {
    return this.objects.has(num);
  }

  /** Byte offset of the object body, or -1 when it lives in an ObjStm. */
  bodyOffset(num: number): number {
    return this.objects.get(num)?.offset ?? -1;
  }

  /** `/Key 12 0 R` -> 12. */
  dictRef(body: string, key: string): number | null {
    const span = this.valueSpan(body, key);
    if (!span) return null;
    const m = span.text.match(/^(\d+)\s+\d+\s+R\b/);
    return m ? parseInt(m[1], 10) : null;
  }

  /**
   * `/Key 42` -> 42, and null for anything else. Strict on purpose: a lax
   * match reads `/Length 12 0 R` as the integer 12 and truncates the stream.
   */
  dictInt(body: string, key: string): number | null {
    const span = this.valueSpan(body, key);
    if (!span) return null;
    return /^-?\d+$/.test(span.text.trim()) ? parseInt(span.text, 10) : null;
  }

  dictName(body: string, key: string): string | null {
    const span = this.valueSpan(body, key);
    if (!span) return null;
    const m = span.text.match(/^\/([^\s/<>()[\]{}%]*)/);
    return m ? m[1] : null;
  }

  /** Follow `/Key n 0 R` when indirect, else return the direct value text. */
  resolve(body: string, key: string): string | null {
    const span = this.valueSpan(body, key);
    if (!span) return null;
    const m = span.text.match(/^(\d+)\s+\d+\s+R\b/);
    if (m) return this.objectBody(parseInt(m[1], 10));
    return span.text;
  }

  /**
   * Locate the value of `/Key` in the object's OUTERMOST dictionary.
   *
   * Depth-aware on purpose: a naive regex happily matches a `/Contents`
   * buried in a nested annotation dictionary, and rewriting that instead of
   * the page's own entry produces a file that opens but renders nothing.
   */
  valueSpan(body: string, key: string): ValueSpan | null {
    const open = body.indexOf('<<');
    if (open < 0) return null;
    let i = open + 2;
    let depth = 1;
    while (i < body.length) {
      const ch = body[i];
      if (ch === '%') {
        while (i < body.length && body[i] !== '\n' && body[i] !== '\r') i += 1;
        continue;
      }
      if (ch === '(') {
        i = skipLiteralString(body, i);
        continue;
      }
      if (ch === '<' && body[i + 1] === '<') {
        depth += 1;
        i += 2;
        continue;
      }
      if (ch === '>' && body[i + 1] === '>') {
        depth -= 1;
        i += 2;
        if (depth === 0) return null;
        continue;
      }
      if (ch === '[' || ch === ']') {
        i += 1;
        continue;
      }
      if (ch === '/' && depth === 1) {
        const nameEnd = scanNameEnd(body, i + 1);
        if (body.slice(i + 1, nameEnd) === key) {
          const start = skipWhitespace(body, nameEnd);
          const end = scanValueEnd(body, start);
          return { start, end, text: body.slice(start, end) };
        }
        i = nameEnd;
        continue;
      }
      i += 1;
    }
    return null;
  }

  /** Decoded stream payload for an object, or null when unsupported. */
  async streamData(num: number): Promise<Uint8Array | null> {
    const offset = this.objects.get(num)?.offset;
    return offset === undefined ? null : this.dataAt(offset);
  }

  private async dataAt(offset: number): Promise<Uint8Array | null> {
    const dataStart = streamStart(this.src, offset);
    if (dataStart < 0) return null;
    const body = this.src.slice(offset, dataStart);

    let length = this.dictInt(body, 'Length');
    if (length === null) {
      const ref = this.dictRef(body, 'Length');
      if (ref !== null) {
        const lenBody = this.objectBody(ref);
        const m = lenBody?.match(/-?\d+/);
        if (m) length = parseInt(m[0], 10);
      }
    }
    const dataEnd = streamEnd(this.src, dataStart, [length ?? -1]);
    let data = this.bytes.subarray(dataStart, dataEnd);

    const filters = this.filterNames(body);
    if (filters === null) return null;
    if (filters.length === 0) return data;
    if (filters.some((f) => f !== 'FlateDecode')) return null;
    for (let i = 0; i < filters.length; i += 1) {
      const out = await inflate(data);
      if (!out) return null;
      data = out;
    }
    return this.applyPredictor(body, data);
  }

  /** Null means "there is a filter here I cannot read", never "no filter". */
  private filterNames(body: string): string[] | null {
    const span = this.valueSpan(body, 'Filter');
    if (!span) return [];
    // An indirect /Filter would otherwise look like no filter at all, and the
    // still-compressed bytes would be handed back as decoded content.
    if (/^\d+\s+\d+\s+R\b/.test(span.text)) return null;
    if (span.text.startsWith('/')) {
      const m = span.text.match(/^\/([^\s/<>()[\]{}%]*)/);
      return m ? [m[1]] : [];
    }
    if (span.text.startsWith('[')) {
      return [...span.text.matchAll(/\/([^\s/<>()[\]{}%]+)/g)].map((m) => m[1]);
    }
    return null;
  }

  private applyPredictor(body: string, data: Uint8Array): Uint8Array | null {
    const parms = this.valueSpan(body, 'DecodeParms');
    if (!parms) return data;
    if (/^\d+\s+\d+\s+R\b/.test(parms.text)) return null;
    const dict = parms.text;
    const int = (key: string, dflt: number): number => {
      const m = dict.match(new RegExp(`/${key}\\s+(\\d+)`));
      return m ? parseInt(m[1], 10) : dflt;
    };
    const predictor = int('Predictor', 1);
    if (predictor < 10) return data;
    return undoPngPredictor(data, int('Colors', 1), int('BitsPerComponent', 8), int('Columns', 1));
  }

  /**
   * Object numbers of every page, in document order.
   *
   * Walked once and cached: re-walking from the root per page index turns a
   * few-hundred-page document into a quadratic traversal.
   */
  pageNumbers(): number[] {
    if (this.pageNums) return this.pageNums;
    const out: number[] = [];
    const root = this.objectBody(this.rootNum);
    const pagesNum = root ? this.dictRef(root, 'Pages') : null;
    this.pagesLost = pagesNum === null;
    const seen = new Set<number>();
    const visit = (num: number, depth: number): void => {
      if (depth > 64 || seen.has(num)) return;
      seen.add(num);
      const body = this.objectBody(num);
      if (!body) {
        this.pagesLost = true;
        return;
      }
      const type = this.dictName(body, 'Type');
      if (type === 'Page') {
        out.push(num);
        return;
      }
      const kids = this.resolve(body, 'Kids');
      if (!kids) {
        if (type === null) out.push(num);
        return;
      }
      for (const m of kids.matchAll(/(\d+)\s+\d+\s+R/g)) {
        visit(parseInt(m[1], 10), depth + 1);
      }
    };
    if (pagesNum !== null) visit(pagesNum, 0);
    this.pageNums = out;
    return out;
  }

  pageNumberAt(pageIndex: number): number | null {
    const pages = this.pageNumbers();
    return pageIndex >= 0 && pageIndex < pages.length ? pages[pageIndex] : null;
  }

  /**
   * Resolve a key on a page, walking `/Parent` for the inheritable ones
   * (`/Resources`, `/MediaBox`, `/CropBox`, `/Rotate`). A page that inherits
   * its resources is common, and treating it as having none silently
   * disables every pass that needs them.
   */
  pageInherited(pageNum: number, key: string): string | null {
    let num: number | null = pageNum;
    for (let depth = 0; num !== null && depth < 64; depth += 1) {
      const body: string | null = this.objectBody(num);
      if (!body) return null;
      const direct = this.resolve(body, key);
      if (direct !== null) return direct;
      num = this.dictRef(body, 'Parent');
    }
    return null;
  }

  /** Concatenated, decoded content stream(s) of a page. */
  async pageContent(pageNum: number): Promise<Uint8Array | null> {
    const body = this.objectBody(pageNum);
    if (!body) return null;
    const refs = this.contentRefs(body);
    if (refs.length === 0) return null;
    const parts: Uint8Array[] = [];
    for (const ref of refs) {
      const data = await this.streamData(ref);
      if (!data) return null;
      parts.push(data);
      parts.push(fromLatin1('\n'));
    }
    return concatBytes(parts);
  }

  /** Object numbers backing a page's `/Contents`, in order. */
  contentRefs(pageBody: string): number[] {
    const span = this.valueSpan(pageBody, 'Contents');
    if (!span) return [];
    if (span.text.startsWith('[')) {
      return [...span.text.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => parseInt(m[1], 10));
    }
    const m = span.text.match(/^(\d+)\s+\d+\s+R\b/);
    return m ? [parseInt(m[1], 10)] : [];
  }
}

function matchAt(sticky: RegExp, text: string, at: number): RegExpExecArray | null {
  sticky.lastIndex = at;
  return sticky.exec(text);
}

function objectAt(src: string, at: number) {
  const head = matchAt(OBJECT, src, at);
  return head && { num: Number(head[1]), gen: Number(head[2]), offset: at + head[0].length };
}

/** Where the data of the stream object begins whose body is at `at`, or -1 for another object. */
function streamStart(src: string, at: number): number {
  const end = src.indexOf('endobj', at);
  const body = end < 0 ? src.slice(at) : src.slice(at, end);
  const open = skipWhitespace(body, 0);
  if (!body.startsWith('<<', open)) return -1;
  const dictEnd = scanValueEnd(body, open);
  const word = matchAt(STREAM, body, dictEnd);
  return word ? at + dictEnd + word[0].length : -1;
}

/**
 * Where the data from `start` ends: by the first of `lengths` that leads to the endstream keyword.
 * A wrong /Length is common enough in the wild that trusting it blindly truncates real content.
 */
function streamEnd(src: string, start: number, lengths: number[]): number {
  const ends = lengths.filter((n) => n >= 0).map((n) => start + n);
  const sound = ends.find((end) => matchAt(ENDSTREAM, src, end));
  if (sound !== undefined) return sound;
  const marker = src.indexOf('endstream', start);
  if (ends[0] <= marker) return ends[0];
  let end = marker < 0 ? src.length : marker;
  while (end > start && (src[end - 1] === '\n' || src[end - 1] === '\r')) end -= 1;
  return end;
}

/**
 * Replace a dictionary entry's value, keeping the result lexable.
 *
 * Producers write `/Contents[8 0 R]` with no separator, so splicing a plain
 * `11 0 R` straight in yields the single name token `/Contents11` and the
 * page silently loses its content.
 */
export function spliceValue(body: string, span: ValueSpan, replacement: string): string {
  const before = body[span.start - 1];
  const needsGap =
    before !== undefined &&
    !WHITESPACE.has(before) &&
    !DELIMITER.has(before) &&
    !WHITESPACE.has(replacement[0]) &&
    !DELIMITER.has(replacement[0]);
  return body.slice(0, span.start) + (needsGap ? ' ' : '') + replacement + body.slice(span.end);
}

function skipWhitespace(text: string, at: number): number {
  let i = at;
  while (i < text.length && WHITESPACE.has(text[i])) i += 1;
  return i;
}

function scanNameEnd(text: string, at: number): number {
  let i = at;
  while (i < text.length && !WHITESPACE.has(text[i]) && !DELIMITER.has(text[i])) {
    i += 1;
  }
  return i;
}

function skipLiteralString(text: string, at: number): number {
  let i = at + 1;
  let depth = 1;
  while (i < text.length && depth > 0) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    i += 1;
  }
  return i;
}

/** End index of one complete object starting at `at`. */
function scanValueEnd(text: string, at: number): number {
  let i = at;
  if (text[i] === '(') return skipLiteralString(text, i);
  if (text[i] === '<' && text[i + 1] === '<') {
    let depth = 0;
    while (i < text.length) {
      if (text[i] === '(') {
        i = skipLiteralString(text, i);
        continue;
      }
      if (text[i] === '<' && text[i + 1] === '<') {
        depth += 1;
        i += 2;
        continue;
      }
      if (text[i] === '>' && text[i + 1] === '>') {
        depth -= 1;
        i += 2;
        if (depth === 0) return i;
        continue;
      }
      i += 1;
    }
    return i;
  }
  if (text[i] === '<') {
    const close = text.indexOf('>', i);
    return close < 0 ? text.length : close + 1;
  }
  if (text[i] === '[') {
    let depth = 0;
    while (i < text.length) {
      if (text[i] === '(') {
        i = skipLiteralString(text, i);
        continue;
      }
      if (text[i] === '[') depth += 1;
      else if (text[i] === ']') {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
      i += 1;
    }
    return i;
  }
  // Bare token(s). An indirect reference is three tokens, so consume them
  // together or `/Length 12 0 R` reads back as the integer 12.
  const refMatch = /^\d+\s+\d+\s+R\b/.exec(text.slice(i));
  if (refMatch) return i + refMatch[0].length;
  if (text[i] === '/') return scanNameEnd(text, i + 1);
  while (i < text.length && !WHITESPACE.has(text[i]) && !DELIMITER.has(text[i])) {
    i += 1;
  }
  return i;
}
