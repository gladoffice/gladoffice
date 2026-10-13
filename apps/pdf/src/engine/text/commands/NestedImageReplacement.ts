// SPDX-License-Identifier: Apache-2.0
import { zlibSync } from 'fflate';
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { EditorDocument } from '../model/EditorDocument';
import type { ImageObject } from '../model/ImageObject';
import type { Page } from '../model/Page';
import type { DecodedImage } from '../pdfiumBitmapUtils';
import type { Affine } from '../types';
import { composeAffine, imageMatrixBounds, invertAffine } from '../model/affine';
import { readCanonicalPdf, get, set, type Value, type CanonicalPdf } from '../../pdfdoc/compact';
import { concatBytes, fromLatin1, toLatin1 } from '../pdfdoc/bytes';
import { withAlloc, readF32 } from '../../pdfium/memory';
import { decodeFormContent } from '../pdfdoc/formContent';
import { parseOps, tokenize, type ContentOp } from '../pdfdoc/contentOps';

interface ObjectData {
  value: Value;
  stream?: Uint8Array;
  gen: number;
}
interface PathStep {
  ordinal: number;
  count: number;
  objects: number[];
}
const atom = (raw: string): Value => ({ kind: 'atom', raw });
const dict = (): Value => ({ kind: 'dict', pairs: [] });
const ref = (num: number): Value => ({ kind: 'ref', num, gen: 0 });
const copy = (value: Value): Value => structuredClone(value);
function fail(): never {
  throw new Error('Cannot safely replace this nested image');
}

function children(m: WrappedPdfiumModule, pointer: number, page = false): number[] {
  const n = page ? m.FPDFPage_CountObjects(pointer) : m.FPDFFormObj_CountObjects(pointer);
  if (n < 0 || n > 100_000) fail();
  return Array.from({ length: n }, (_, i) =>
    page ? m.FPDFPage_GetObject(pointer, i) : m.FPDFFormObj_GetObject(pointer, i),
  );
}
function xobjects(m: WrappedPdfiumModule, objects: number[]): number[] {
  return objects.filter((object) => [3, 5].includes(m.FPDFPageObj_GetType(object)));
}
function findPath(
  m: WrappedPdfiumModule,
  pointer: number,
  target: number,
  page = true,
  depth = 0,
): PathStep[] | null {
  if (depth > 32) fail();
  const objects = xobjects(m, children(m, pointer, page));
  for (let ordinal = 0; ordinal < objects.length; ordinal++) {
    const object = objects[ordinal],
      step = { ordinal, count: objects.length, objects };
    if (object === target) return [step];
    if (m.FPDFPageObj_GetType(object) === 5) {
      const tail = findPath(m, object, target, false, depth + 1);
      if (tail) return [step, ...tail];
    }
  }
  return null;
}

/** A copy-on-write Form replacement, prepared before touching the live object list. */
export class NestedImageReplacement {
  private readonly oldMatrix: Affine;
  private readonly oldBounds: ImageObject['bounds'];
  private readonly forward = new Map<number, number>();
  private readonly backward = new Map<number, number>();
  private readonly original: number;
  private readonly replacement: number;
  private readonly index: number;

  constructor(
    private readonly doc: EditorDocument,
    private readonly page: Page,
    private readonly image: ImageObject,
    pixels: DecodedImage,
    private readonly matrix: Affine,
  ) {
    this.oldMatrix = { ...image.matrix };
    this.oldBounds = { ...image.bounds };
    const m = doc.module;
    const path = findPath(m, page.pagePtr, image.pdfiumObjPtr);
    if (!path || path.length < 2) fail();
    this.original = xobjects(m, children(m, page.pagePtr, true))[path[0].ordinal];
    this.index = children(m, page.pagePtr, true).indexOf(this.original);
    // Flush only already-pending edits. This does not publish or clear dirty state.
    page.flushGenerate(m);
    const bytes = snapshot(doc);
    const pdf = readCanonicalPdf(bytes);
    const pageNumber = m.EPDFPage_GetObjectNumber(page.pagePtr);
    const rewritten = replacementPage(m, pdf, pageNumber, path, pixels, matrix);
    const imported = importReplacement(doc, rewritten, path[0].ordinal);
    this.replacement = imported.object;
    try {
      const textPage = m.FPDFText_LoadPage(page.pagePtr);
      try {
        this.mapObjects(
          this.original,
          this.replacement,
          IDENTITY,
          pageObjectTexts(m, textPage),
          imported.texts,
        );
      } finally {
        if (textPage) m.FPDFText_ClosePage(textPage);
      }
      for (const [before, after] of this.forward) this.backward.set(after, before);
      if (!this.forward.has(image.pdfiumObjPtr)) fail();
    } catch (error) {
      m.FPDFPageObj_Destroy(this.replacement);
      throw error;
    }
  }

  disposePrepared(): void {
    this.doc.module.FPDFPageObj_Destroy(this.replacement);
  }

  /** Frees whichever tree is off the page: the original once applied, else the replacement. */
  disposeDetached(applied: boolean): void {
    this.doc.module.FPDFPageObj_Destroy(applied ? this.original : this.replacement);
  }

  apply(): void {
    this.swap(this.original, this.replacement, this.forward, false);
  }
  revert(): void {
    this.swap(this.replacement, this.original, this.backward, true);
  }

  private mapObjects(
    before: number,
    after: number,
    parent: Affine,
    originalTexts: Map<number, string>,
    texts: Map<number, string>,
    depth = 0,
  ): void {
    const m = this.doc.module;
    const type = m.FPDFPageObj_GetType(before);
    if (depth > 32 || type !== m.FPDFPageObj_GetType(after)) fail();
    const nextMatrix = nativeMatrix(m, after);
    const globalMatrix = composeAffine(parent, nextMatrix);
    if (before === this.image.pdfiumObjPtr) assertMatrix(globalMatrix, this.matrix);
    else {
      assertMatrix(nextMatrix, nativeMatrix(m, before));
      if (graphicsFingerprint(m, before, type) !== graphicsFingerprint(m, after, type)) fail();
      if (type === 1 && (originalTexts.get(before) ?? '') !== (texts.get(after) ?? '')) fail();
    }
    withAlloc(m, 4, (pointer) => {
      if (!m.FPDFPageObj_GetIsActive(before, pointer) || !m.pdfium.getValue(pointer, 'i32')) fail();
    });
    this.forward.set(before, after);
    if (type !== 5) return;
    const a = children(m, before),
      b = children(m, after);
    if (a.length !== b.length) fail();
    a.forEach((object, index) =>
      this.mapObjects(object, b[index], globalMatrix, originalTexts, texts, depth + 1),
    );
  }

  private swap(
    before: number,
    after: number,
    mapping: Map<number, number>,
    original: boolean,
  ): void {
    const m = this.doc.module;
    const live = children(m, this.page.pagePtr, true);
    if (!live.includes(before) || live.includes(after)) fail();
    // Insert first: a failed native insertion never detaches the original.
    if (!m.FPDFPage_InsertObjectAtIndex(this.page.pagePtr, after, this.index)) fail();
    try {
      if (!m.FPDFPage_RemoveObject(this.page.pagePtr, before)) fail();
    } catch (error) {
      m.FPDFPage_RemoveObject(this.page.pagePtr, after);
      throw error;
    }
    const mapped = (pointer: number) => mapping.get(pointer) ?? pointer;
    for (const image of this.page.images) {
      image.pdfiumObjPtr = mapped(image.pdfiumObjPtr);
      image.containerPtr = mapped(image.containerPtr);
    }
    for (const run of this.page.runs) {
      run.pdfiumObjPtr = mapped(run.pdfiumObjPtr);
      run.containerPtr = mapped(run.containerPtr);
      run.topLevelContainerPtr = mapped(run.topLevelContainerPtr);
      run.coverRectPtr = mapped(run.coverRectPtr);
      run.mergedFromPtrs = run.mergedFromPtrs.map(mapped);
      run.paragraphMemberPtrs = run.paragraphMemberPtrs.map(mapped);
      run.paragraphMemberContainers = run.paragraphMemberContainers.map(mapped);
      run.paragraphLeafPtrs = run.paragraphLeafPtrs.map(mapped);
      run.paragraphLeafContainers = run.paragraphLeafContainers.map(mapped);
      for (const slot of run.paragraphLineSlots) {
        slot.containerPtr = mapped(slot.containerPtr);
        slot.mergedFromPtrs = slot.mergedFromPtrs.map(mapped);
      }
    }
    this.image.matrix = { ...(original ? this.oldMatrix : this.matrix) };
    this.image.bounds = original ? { ...this.oldBounds } : imageMatrixBounds(this.matrix);
    this.image.dirty = true;
    this.page.markDirty();
    this.page.markNeedsGenerate();
  }
}

function nativeMatrix(m: WrappedPdfiumModule, object: number): Affine {
  return withAlloc(m, 24, (pointer) => {
    if (!m.FPDFPageObj_GetMatrix(object, pointer)) fail();
    const [a, b, c, d, e, f] = Array.from({ length: 6 }, (_, i) => readF32(m, pointer + i * 4));
    return { a, b, c, d, e, f };
  });
}
function assertMatrix(actual: Affine, expected: Affine): void {
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
    if (
      !Number.isFinite(actual[key]) ||
      Math.abs(actual[key] - expected[key]) > Math.max(1, Math.abs(expected[key])) * 1e-6
    )
      fail();
  }
}
function graphicsFingerprint(m: WrappedPdfiumModule, object: number, type: number): string {
  return withAlloc(m, 32, (pointer) => {
    const colors = [m.FPDFPageObj_GetFillColor, m.FPDFPageObj_GetStrokeColor].map((read) =>
      read(object, pointer, pointer + 4, pointer + 8, pointer + 12)
        ? Array.from({ length: 4 }, (_, i) => m.pdfium.getValue(pointer + i * 4, 'i32'))
        : null,
    );
    const width = m.FPDFPageObj_GetStrokeWidth(object, pointer) ? readF32(m, pointer) : null;
    const fontSize =
      type === 1 && m.FPDFTextObj_GetFontSize(object, pointer) ? readF32(m, pointer) : null;
    const mode = type === 1 ? m.FPDFTextObj_GetTextRenderMode(object) : null;
    const path: unknown[] = [];
    if (type === 2) {
      const count = m.FPDFPath_CountSegments(object);
      if (count < 0 || count > 100_000) fail();
      for (let i = 0; i < count; i++) {
        const segment = m.FPDFPath_GetPathSegment(object, i);
        if (!m.FPDFPathSegment_GetPoint(segment, pointer, pointer + 4)) fail();
        path.push([
          m.FPDFPathSegment_GetType(segment),
          m.FPDFPathSegment_GetClose(segment),
          readF32(m, pointer),
          readF32(m, pointer + 4),
        ]);
      }
    }
    return JSON.stringify([colors, width, fontSize, mode, path]);
  });
}
function pageObjectTexts(m: WrappedPdfiumModule, textPage: number): Map<number, string> {
  if (!textPage) fail();
  const result = new Map<number, string>();
  const count = m.FPDFText_CountChars(textPage);
  if (count < 0 || count > 1_000_000) fail();
  for (let index = 0; index < count; index++) {
    // PDFium infers extra line/word separators depending on page rotation.
    // Compare only the actual glyphs belonging to each source object.
    if (m.FPDFText_IsGenerated(textPage, index) > 0) continue;
    const object = m.FPDFText_GetTextObject(textPage, index);
    const unicode = m.FPDFText_GetUnicode(textPage, index);
    if (object && unicode <= 0x10ffff)
      result.set(object, (result.get(object) ?? '') + String.fromCodePoint(unicode));
  }
  return result;
}
function invertChecked(matrix: Affine): Affine {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) fail();
  return invertAffine(matrix);
}
function snapshot(doc: EditorDocument): Uint8Array {
  const m = doc.module,
    writer = m.PDFiumExt_OpenFileWriter();
  try {
    // Only this private snapshot is unencrypted; the live document keeps security.
    if (!m.FPDF_SaveAsCopy(doc.docPtr, writer, 3)) fail();
    const size = m.PDFiumExt_GetFileWriterSize(writer),
      pointer = m.pdfium.wasmExports.malloc(size);
    try {
      m.PDFiumExt_GetFileWriterData(writer, pointer, size);
      return heap(m).slice(pointer, pointer + size);
    } finally {
      m.pdfium.wasmExports.free(pointer);
    }
  } finally {
    m.PDFiumExt_CloseFileWriter(writer);
  }
}
function heap(m: WrappedPdfiumModule): Uint8Array {
  return new Uint8Array(
    (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
  );
}

function replacementPage(
  m: WrappedPdfiumModule,
  pdf: CanonicalPdf,
  pageNumber: number,
  path: PathStep[],
  pixels: DecodedImage,
  targetMatrix: Affine,
): Uint8Array {
  let next = pdf.numbers.reduce((max, value) => Math.max(max, value), 0) + 1;
  const added = new Map<number, ObjectData>();
  const add = (value: Value, stream?: Uint8Array): Value => {
    const num = next++;
    if (stream) set(value, 'Length', atom(String(stream.length)));
    added.set(num, { value, stream, gen: 0 });
    return ref(num);
  };
  const resolve = (value: Value | undefined): Value => {
    if (!value) return fail();
    return value.kind === 'ref' ? pdf.object(value.num).value : value;
  };
  const inherit = (value: Value, key: string): Value => {
    for (let depth = 0; depth < 64; depth++) {
      const found = get(value, key);
      if (found) return resolve(found);
      value = resolve(get(value, 'Parent'));
    }
    return fail();
  };
  const decode = (object: ObjectData) => decodeFormContent(pdf, object);
  const image = makeImage(pixels, add);
  const rewrite = (
    content: string,
    resources: Value,
    depth: number,
    parent: Affine,
  ): { content: string; resources: Value } => {
    const res = copy(resolve(resources)),
      xo = copy(get(res, 'XObject') ? resolve(get(res, 'XObject')) : dict());
    if (res.kind !== 'dict' || xo.kind !== 'dict') fail();
    const step = path[depth];
    const ops = inlineSafeOps(m, content, step.objects);
    const draws = ops.filter((op) => op.op === 'Do' || op.op === 'BI');
    if (!step || draws.length !== step.count) fail();
    const draw = draws[step.ordinal];
    if (
      !draw ||
      (draw.op !== 'BI' && (draw.operands.length !== 1 || !draw.operands[0].startsWith('/')))
    )
      fail();
    const name = (draw.operands[0] ?? '')
      .slice(1)
      .replace(/#([a-f\d]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    const objectRef = get(xo, name);
    if (draw.op !== 'BI' && objectRef?.kind !== 'ref') fail();
    const placement = composeAffine(parent, operatorMatrix(ops, draw));
    const object =
        objectRef?.kind === 'ref' ? pdf.object(objectRef.num) : { value: dict(), gen: 0 },
      subtype = draw.op === 'BI' ? atom('/Image') : get(object.value, 'Subtype');
    let replacement: Value,
      adjustment = '';
    if (depth === path.length - 1) {
      if (subtype?.kind !== 'atom' || subtype.raw !== '/Image') fail();
      replacement = image;
      const delta = composeAffine(invertChecked(placement), targetMatrix);
      // Source-space rendering already bakes effective image alpha and soft
      // masks. Reset those for this occurrence only, or inherited opacity is
      // multiplied a second time. Blend modes and surrounding clips stay live.
      const states = copy(get(res, 'ExtGState') ? resolve(get(res, 'ExtGState')) : dict());
      let alphaKey = 'GladOfficeImageAlpha';
      while (get(states, alphaKey)) alphaKey += '_';
      const opaque = dict();
      set(opaque, 'ca', atom('1'));
      set(opaque, 'SMask', atom('/None'));
      set(states, alphaKey, opaque);
      set(res, 'ExtGState', states);
      adjustment =
        `/${alphaKey} gs ` +
        `${[delta.a, delta.b, delta.c, delta.d, delta.e, delta.f].map(number).join(' ')} cm `;
    } else {
      if (subtype?.kind !== 'atom' || subtype.raw !== '/Form') fail();
      const nested = rewrite(
        decode(object),
        get(object.value, 'Resources') ?? resources,
        depth + 1,
        composeAffine(placement, valueMatrix(get(object.value, 'Matrix'))),
      );
      const value = copy(object.value);
      set(value, 'Resources', nested.resources);
      set(value, 'Filter', undefined);
      set(value, 'DecodeParms', undefined);
      replacement = add(value, fromLatin1(nested.content));
    }
    let key = 'GladOfficeImage';
    while (get(xo, key)) key += '_';
    set(xo, key, replacement);
    set(res, 'XObject', xo);
    return {
      content:
        content.slice(0, draw.start) + `q ${adjustment}/${key} Do Q` + content.slice(draw.end),
      resources: res,
    };
  };
  const page = pdf.object(pageNumber).value;
  const contents = resolve(get(page, 'Contents'));
  const refs = get(page, 'Contents');
  const contentRefs = contents.kind === 'array' ? contents.items : refs ? [refs] : [];
  const content = contentRefs
    .map((value) => (value.kind === 'ref' ? decode(pdf.object(value.num)) : fail()))
    .join('\n');
  const updated = rewrite(content, inherit(page, 'Resources'), 0, IDENTITY);
  const pageValue = dict(),
    pagesValue = dict(),
    rootValue = dict();
  const pageRef = add(pageValue),
    pagesRef = add(pagesValue),
    rootRef = add(rootValue);
  set(pageValue, 'Type', atom('/Page'));
  set(pageValue, 'Parent', pagesRef);
  // No page-normalization transform on the imported carrier. Original page content
  // stays in raw coordinates, including its original clipping and graphics state.
  set(pageValue, 'MediaBox', inherit(page, 'MediaBox'));
  set(pageValue, 'Resources', updated.resources);
  set(pageValue, 'Contents', add(dict(), fromLatin1(updated.content)));
  set(pagesValue, 'Type', atom('/Pages'));
  set(pagesValue, 'Count', atom('1'));
  set(pagesValue, 'Kids', { kind: 'array', items: [pageRef] });
  set(rootValue, 'Type', atom('/Catalog'));
  set(rootValue, 'Pages', pagesRef);
  return writePdf(pdf, added, rootRef);
}
const white = (ch: string | undefined) =>
  ch === '\0' || (ch !== undefined && /[\t\n\f\r ]/.test(ch));

function inlineSafeOps(m: WrappedPdfiumModule, content: string, objects: number[]): ContentOp[] {
  const result: ContentOp[] = [];
  let offset = 0,
    ordinal = 0;
  while (offset < content.length) {
    const ops = parseOps(content.slice(offset));
    const index = ops.findIndex((op) => op.op === 'BI');
    const before = index < 0 ? ops : ops.slice(0, index);
    for (const op of before) {
      result.push({ ...op, start: op.start + offset, end: op.end + offset });
      if (op.op === 'Do') ordinal++;
    }
    if (index < 0) break;
    const inline = ops[index],
      start = inline.start + offset,
      object = objects[ordinal++];
    if (!object || m.FPDFPageObj_GetType(object) !== 3) fail();
    const size = m.FPDFImageObj_GetImageDataRaw(object, 0, 0);
    if (size <= 0 || size > 64 * 1024 * 1024) fail();
    const data = withAlloc(m, size, (pointer) => {
      if (m.FPDFImageObj_GetImageDataRaw(object, pointer, size) !== size) fail();
      return toLatin1(heap(m).slice(pointer, pointer + size));
    });
    const headerStart = inline.end + offset;
    const id = tokenize(content.slice(headerStart)).find((token) => token.text === 'ID');
    if (!id) fail();
    let dataStart = headerStart + id.end;
    if (!white(content[dataStart])) fail();
    dataStart++;
    if (content.slice(dataStart, dataStart + size) !== data) {
      if (
        content[dataStart - 1] !== '\r' ||
        content[dataStart] !== '\n' ||
        content.slice(dataStart + 1, dataStart + 1 + size) !== data
      )
        fail();
      dataStart++;
    }
    let end = dataStart + size;
    if (!white(content[end])) fail();
    while (white(content[end])) end++;
    if (
      content.slice(end, end + 2) !== 'EI' ||
      !(white(content[end + 2] ?? ' ') || content[end + 2] === '/')
    )
      fail();
    end += 2;
    result.push({ op: 'BI', operands: [], start, end });
    offset = end;
  }
  return result;
}
const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
function matrixValues(values: string[]): Affine {
  if (values.length !== 6 || values.some((value) => !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value)))
    fail();
  const [a, b, c, d, e, f] = values.map(Number);
  if (![a, b, c, d, e, f].every(Number.isFinite)) fail();
  return { a, b, c, d, e, f };
}
function valueMatrix(value: Value | undefined): Affine {
  if (!value) return IDENTITY;
  if (value.kind !== 'array' || value.items.some((item) => item.kind !== 'atom')) fail();
  return matrixValues(value.items.map((item) => (item.kind === 'atom' ? item.raw : fail())));
}
function operatorMatrix(ops: ContentOp[], target: ContentOp): Affine {
  let current = IDENTITY;
  const stack: Affine[] = [];
  for (const op of ops) {
    if (op === target) return current;
    if (op.op === 'q') stack.push(current);
    else if (op.op === 'Q') current = stack.pop() ?? fail();
    else if (op.op === 'cm') current = composeAffine(current, matrixValues(op.operands));
  }
  return fail();
}
function number(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) >= 1e20) return fail();
  return n.toFixed(10).replace(/\.?0+$/, '') || '0';
}
function makeImage(pixels: DecodedImage, add: (value: Value, bytes?: Uint8Array) => Value): Value {
  const { width, height, rgba } = pixels;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    rgba.length !== width * height * 4
  )
    fail();
  const rgb = new Uint8Array(width * height * 3),
    alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
    alpha[i] = rgba[i * 4 + 3];
  }
  const image = (color: string, bytes: Uint8Array, mask?: Value): Value => {
    const value = dict();
    for (const [key, val] of Object.entries({
      Type: '/XObject',
      Subtype: '/Image',
      Width: String(width),
      Height: String(height),
      ColorSpace: color,
      BitsPerComponent: '8',
      Filter: '/FlateDecode',
    }))
      set(value, key, atom(val));
    if (mask) set(value, 'SMask', mask);
    return add(value, zlibSync(bytes));
  };
  return image('/DeviceRGB', rgb, image('/DeviceGray', alpha));
}
function writePdf(pdf: CanonicalPdf, added: Map<number, ObjectData>, root: Value): Uint8Array {
  const needed = new Set<number>(),
    offsets = new Map<number, { offset: number; gen: number }>();
  const emit = (value: Value): string => {
    if (value.kind === 'atom') return value.raw;
    if (value.kind === 'ref') {
      needed.add(value.num);
      return `${value.num} ${value.gen} R`;
    }
    if (value.kind === 'array') return `[${value.items.map(emit).join(' ')}]`;
    return `<< ${value.pairs.map(({ key, value: item }) => `${key} ${emit(item)}`).join(' ')} >>`;
  };
  const rootText = emit(root),
    parts = [fromLatin1('%PDF-1.7\n')];
  let at = parts[0].length;
  for (const num of needed) {
    const object = added.get(num) ?? pdf.object(num);
    const body = emit(object.value),
      pieces = [fromLatin1(`${num} ${object.gen} obj\n${body}`)];
    if (object.stream)
      pieces.push(fromLatin1('\nstream\n'), object.stream, fromLatin1('\nendstream'));
    pieces.push(fromLatin1('\nendobj\n'));
    offsets.set(num, { offset: at, gen: object.gen });
    for (const piece of pieces) {
      parts.push(piece);
      at += piece.length;
    }
  }
  let xref = 'xref\n0 1\n0000000000 65535 f \n';
  for (const [num, value] of [...offsets].sort((a, b) => a[0] - b[0]))
    xref += `${num} 1\n${String(value.offset).padStart(10, '0')} ${String(value.gen).padStart(5, '0')} n \n`;
  parts.push(
    fromLatin1(
      `${xref}trailer\n<< /Root ${rootText} /Size ${[...offsets.keys()].reduce((max, value) => Math.max(max, value), 0) + 1} >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  return concatBytes(parts);
}
function importReplacement(
  doc: EditorDocument,
  bytes: Uint8Array,
  ordinal: number,
): { object: number; texts: Map<number, string> } {
  const m = doc.module,
    pointer = m.pdfium.wasmExports.malloc(bytes.length);
  let source = 0,
    xobject = 0,
    carrier = 0,
    sourcePage = 0,
    textPage = 0,
    detached = 0;
  try {
    heap(m).set(bytes, pointer);
    source = m.FPDF_LoadMemDocument64(pointer, bytes.length, '');
    if (!source) fail();
    xobject = m.FPDF_NewXObjectFromPage(doc.docPtr, source, 0);
    if (!xobject) fail();
    carrier = m.FPDF_NewFormObjectFromXObject(xobject);
    if (!carrier) fail();
    const replacement = xobjects(m, children(m, carrier))[ordinal];
    if (
      !replacement ||
      m.FPDFPageObj_GetType(replacement) !== 5 ||
      !m.FPDFFormObj_RemoveObject(carrier, replacement)
    )
      fail();
    // Detached from its carrier: it is ours to free until the caller takes it.
    detached = replacement;
    sourcePage = m.FPDF_LoadPage(source, 0);
    textPage = m.FPDFText_LoadPage(sourcePage);
    const original = xobjects(m, children(m, sourcePage, true))[ordinal];
    const texts = new Map<number, string>();
    const sourceTexts = pageObjectTexts(m, textPage);
    const collect = (a: number, b: number, depth = 0): void => {
      if (depth > 32 || m.FPDFPageObj_GetType(a) !== m.FPDFPageObj_GetType(b)) fail();
      if (m.FPDFPageObj_GetType(a) === 1) texts.set(b, sourceTexts.get(a) ?? '');
      if (m.FPDFPageObj_GetType(a) !== 5) return;
      const ac = children(m, a),
        bc = children(m, b);
      if (ac.length !== bc.length) fail();
      ac.forEach((pointer, i) => collect(pointer, bc[i], depth + 1));
    };
    collect(original, replacement);
    detached = 0;
    return { object: replacement, texts };
  } finally {
    if (detached) m.FPDFPageObj_Destroy(detached);
    if (textPage) m.FPDFText_ClosePage(textPage);
    if (sourcePage) m.FPDF_ClosePage(sourcePage);
    if (carrier) m.FPDFPageObj_Destroy(carrier);
    if (xobject) m.FPDF_CloseXObject(xobject);
    if (source) m.FPDF_CloseDocument(source);
    m.pdfium.wasmExports.free(pointer);
  }
}
