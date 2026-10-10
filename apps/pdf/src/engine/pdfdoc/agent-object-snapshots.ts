// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { PdfDocument } from '../pdfium/document';
import type { Pdfium } from '../pdfium/module';
import { readU32, readUtf16, withAlloc } from '../pdfium/memory';
import { get, set, readCanonicalPdf, type CanonicalPdf, type Value } from './compact';
import { parseOps, type ContentOp } from '../text/pdfdoc/contentOps';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import { concatBytes, fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';

const PREFIX = 'GladOfficeAgentObject-v1-';
const LIMIT = 32 * 1024 * 1024;
type ObjectData = ReturnType<CanonicalPdf['object']>;
export interface AgentValueSnapshot {
  value: Value;
  objects: { number: number; value: Value; gen: number; stream?: Uint8Array }[];
}
export function geometryConflict(message = 'The original PDF geometry changed'): never {
  throw new PdfError('UNSUPPORTED', message);
}
const copy = <T>(value: T): T => structuredClone(value);
const decodeName = (value: string) =>
  value.replace(/#([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** Persistent identity is a content mark, never a transient PDFium pointer. */
export function agentObjectIdentity(m: Pdfium, object: number): string | undefined {
  let found: string | undefined;
  for (let i = 0; i < m.FPDFPageObj_CountMarks(object); i++) {
    const mark = m.FPDFPageObj_GetMark(object, i);
    const name = withAlloc(m, 4, (length) =>
      readUtf16(m, (buffer, size) =>
        m.FPDFPageObjMark_GetName(mark, buffer, size, length) ? readU32(m, length) : 0,
      ),
    );
    if (!name.startsWith(PREFIX)) continue;
    if (found || !/^GladOfficeAgentObject-v1-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(name))
      geometryConflict('Ambiguous PDF object identity');
    found = name;
  }
  return found;
}
export function identifyPageObjects(
  doc: PdfDocument,
  index: number,
  create = false,
): Map<string, { object: number; index: number }> {
  const { m } = doc,
    page = doc.page(index),
    result = new Map<string, { object: number; index: number }>();
  const count = m.FPDFPage_CountObjects(page);
  if (count < 0 || count > 10000) geometryConflict('Too many PDF objects for a geometry inverse');
  let changed = false;
  for (let i = 0; i < count; i++) {
    const object = m.FPDFPage_GetObject(page, i);
    let id = agentObjectIdentity(m, object);
    if (!id && create) {
      id = PREFIX + crypto.randomUUID();
      if (!m.FPDFPageObj_AddMark(object, id)) geometryConflict('Cannot mark PDF object');
      changed = true;
    }
    if (!id) continue;
    if (result.has(id)) geometryConflict('Duplicate PDF object identity');
    result.set(id, { object, index: i });
  }
  if (changed && !m.FPDFPage_GenerateContent(page))
    geometryConflict('Cannot persist PDF object identity');
  return result;
}

/** One transaction bounds repeated native cloning before it can reach live adoption. */
export class NativeObjectSnapshotBudget {
  private copied = 0;
  private count = 0;
  assertCapacity(bytes: number, count = 1): void {
    if (
      !Number.isSafeInteger(bytes) ||
      bytes < 0 ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      bytes > LIMIT ||
      this.copied + bytes * 3 * count > 512 * 1024 * 1024 ||
      this.count + count > 1024
    )
      geometryConflict('Native PDF snapshot work exceeds the transaction budget');
  }
  consume(bytes: number): void {
    // Each capture saves, reopens and saves a disposable source-sized document.
    this.assertCapacity(bytes);
    this.copied += bytes * 3;
    this.count++;
  }
}

export interface NativeObjectSnapshot {
  content: string;
  resources: { category: string; name: string; value: AgentValueSnapshot; fingerprint: string }[];
}
function resolve(pdf: CanonicalPdf, value: Value | undefined): Value | undefined {
  for (let depth = 0; value?.kind === 'ref'; depth++) {
    if (depth > 100) geometryConflict();
    value = pdf.object(value.num).value;
  }
  return value;
}
function inheritedResources(pdf: CanonicalPdf, pageNumber: number): Value | undefined {
  for (let depth = 0; depth < 64; depth++) {
    const page = pdf.object(pageNumber).value,
      resources = get(page, 'Resources');
    if (resources) return resolve(pdf, resources);
    const parent = get(page, 'Parent');
    if (parent?.kind !== 'ref') return undefined;
    pageNumber = parent.num;
  }
  return geometryConflict();
}
function resourceOperand(op: ContentOp): { category: string; index: number } | undefined {
  if (op.op === 'Tf') return { category: 'Font', index: 0 };
  if (op.op === 'gs') return { category: 'ExtGState', index: 0 };
  if (op.op === 'Do') return { category: 'XObject', index: 0 };
  if (op.op === 'sh') return { category: 'Shading', index: 0 };
  if (
    ['CS', 'cs'].includes(op.op) &&
    !['/DeviceGray', '/DeviceRGB', '/DeviceCMYK', '/Pattern'].includes(op.operands[0])
  )
    return { category: 'ColorSpace', index: 0 };
  if (['SCN', 'scn'].includes(op.op) && op.operands.at(-1)?.startsWith('/'))
    return { category: 'Pattern', index: op.operands.length - 1 };
  if (['BDC', 'DP'].includes(op.op) && op.operands[1]?.startsWith('/'))
    return { category: 'Properties', index: 1 };
  return undefined;
}
function technicalIdentity(op: ContentOp): { name: string; family: string } | undefined {
  if (op.op !== 'BMC' || op.operands.length !== 1) return undefined;
  const name = op.operands[0];
  const match =
    /^\/(GladOfficeAgentObject-v1-|GladOfficeDecorationAnchor-v1-|GladOfficeRedactionResult-v1-)[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.exec(
      name,
    ) ??
    /^\/(GladOfficeRedactionObject-v1-)[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}-(?:0|[1-9]\d{0,5})$/.exec(
      name,
    );
  return match ? { name, family: match[1] } : undefined;
}

/** Keep later tools' technical anchors when an earlier inverse restores original content. */
export function preserveNativeObjectIdentityMarks(
  original: NativeObjectSnapshot,
  current: NativeObjectSnapshot,
): NativeObjectSnapshot {
  const before = new Set(
    parseOps(original.content).flatMap((op) => {
      const mark = technicalIdentity(op);
      return mark ? [mark.name] : [];
    }),
  );
  const added = parseOps(current.content).flatMap((op) => {
    const mark = technicalIdentity(op);
    return mark && !before.has(mark.name) ? [mark.name] : [];
  });
  const result = {
    ...original,
    content:
      added.map((name) => `${name} BMC\n`).join('') +
      original.content +
      'EMC\n'.repeat(added.length),
  };
  nativeObjectFingerprint(result);
  return result;
}

function rewriteObjectContent(
  snapshot: NativeObjectSnapshot,
  resourceName: (resource: NativeObjectSnapshot['resources'][number]) => string,
  ignoreTechnicalMarks = false,
): string {
  const operations = parseOps(snapshot.content);
  if (operations.some((op) => ['BI', 'ID', 'EI'].includes(op.op)))
    geometryConflict('Inline image serialization is unsupported');
  const marks: boolean[] = [],
    families = new Set<string>();
  return (
    operations
      .flatMap((op) => {
        if (ignoreTechnicalMarks && (op.op === 'BMC' || op.op === 'BDC')) {
          const match = technicalIdentity(op);
          marks.push(!!match);
          if (match) {
            if (families.has(match.family))
              geometryConflict('Ambiguous technical PDF identity marks');
            families.add(match.family);
            return [];
          }
        } else if (ignoreTechnicalMarks && op.op === 'EMC' && marks.pop()) return [];
        const args = [...op.operands],
          operand = resourceOperand(op);
        if (operand) {
          const resource = snapshot.resources.find(
            (r) => r.category === operand.category && r.name === decodeName(args[operand.index]),
          );
          if (!resource) geometryConflict('An object references a missing PDF resource');
          args[operand.index] = resourceName(resource);
        }
        return [...args, op.op].join(' ');
      })
      .join('\n') + '\n'
  );
}

/** Serialize in the original resource context; detaching imported children loses resources. */
export async function snapshotNativePageObject(
  doc: PdfDocument,
  pageIndex: number,
  objectIndex: number,
  budget = new NativeObjectSnapshotBudget(),
): Promise<NativeObjectSnapshot> {
  if (doc.m.FPDF_GetSignatureCount(doc.handle) > 0)
    geometryConflict('Signed PDF object snapshots are not supported');
  const bytes = doc.save();
  budget.consume(bytes.length);
  if (get(readCanonicalPdf(bytes).trailer, 'Encrypt'))
    geometryConflict('Encrypted PDF object snapshots are not supported');
  const clone = await PdfDocument.open(bytes);
  try {
    const { m } = clone,
      page = clone.page(pageIndex),
      count = m.FPDFPage_CountObjects(page);
    if (!Number.isInteger(objectIndex) || objectIndex < 0 || objectIndex >= count)
      geometryConflict();
    for (let index = count - 1; index >= 0; index--) {
      if (index === objectIndex) continue;
      const object = m.FPDFPage_GetObject(page, index);
      if (!m.FPDFPage_RemoveObject(page, object)) geometryConflict();
      m.FPDFPageObj_Destroy(object);
    }
    m.FPDFPageObj_Transform(m.FPDFPage_GetObject(page, 0), 1, 0, 0, 1, 0, 0);
    if (!m.FPDFPage_GenerateContent(page))
      geometryConflict('Cannot serialize the native PDF object');
    const number = m.EPDFPage_GetObjectNumber(page),
      pdf = readCanonicalPdf(clone.save());
    const resourceDict = inheritedResources(pdf, number);
    const contentReferences = new Set<number>();
    const readContent = (value: Value | undefined, depth = 0): string => {
      if (depth > 100) geometryConflict('Cyclic or deeply nested content streams');
      if (value?.kind === 'array')
        return value.items.map((item) => readContent(item, depth + 1)).join('\n');
      if (value?.kind !== 'ref') return geometryConflict('Unsupported native content stream');
      if (contentReferences.has(value.num)) geometryConflict('Cyclic content stream references');
      contentReferences.add(value.num);
      const object = pdf.object(value.num);
      const result = object.stream
        ? decodeFormContent(pdf, object)
        : readContent(object.value, depth + 1);
      contentReferences.delete(value.num);
      return result;
    };
    const content = readContent(get(pdf.object(number).value, 'Contents'));
    const snapshot: NativeObjectSnapshot = { content, resources: [] };
    let retained = content.length;
    for (const op of parseOps(content)) {
      const operand = resourceOperand(op);
      if (!operand) continue;
      const name = decodeName(op.operands[operand.index]);
      if (snapshot.resources.some((r) => r.category === operand.category && r.name === name))
        continue;
      const category = resourceDict && resolve(pdf, get(resourceDict, operand.category));
      const value = category && get(category, name.slice(1));
      if (!value) geometryConflict('An object references a missing PDF resource');
      const graph = captureAgentValue(pdf, value),
        fingerprint = agentValueFingerprint(pdf, value);
      retained +=
        fingerprint.length +
        graph.objects.reduce((size, object) => size + (object.stream?.length ?? 0), 0);
      if (retained > LIMIT)
        geometryConflict('Native PDF object snapshot exceeds its resource budget');
      snapshot.resources.push({ category: operand.category, name, value: graph, fingerprint });
    }
    // Validate the supported resource operators before returning a receipt.
    nativeObjectFingerprint(snapshot);
    return snapshot;
  } finally {
    clone.dispose();
  }
}
export function nativeObjectFingerprint(snapshot: NativeObjectSnapshot): string {
  return rewriteObjectContent(
    snapshot,
    (resource) => JSON.stringify([resource.category, resource.fingerprint]),
    true,
  );
}

export function captureAgentValue(pdf: CanonicalPdf, value: Value): AgentValueSnapshot {
  const objects = new Map<number, AgentValueSnapshot['objects'][number]>();
  let bytes = 0,
    nodes = 0;
  const visit = (item: Value, depth = 0): void => {
    if (++nodes > 100000 || depth > 100 || objects.size > 10000)
      geometryConflict('PDF snapshot graph exceeds limits');
    if (item.kind === 'ref') {
      if (objects.has(item.num)) return;
      const object = pdf.object(item.num);
      if (object.gen !== item.gen) geometryConflict();
      bytes += object.stream?.length ?? 0;
      if (bytes > LIMIT) geometryConflict('PDF snapshot resources exceed limits');
      objects.set(item.num, { number: item.num, ...copy(object) });
      visit(object.value, depth + 1);
    } else if (item.kind === 'array') item.items.forEach((v) => visit(v, depth + 1));
    else if (item.kind === 'dict') item.pairs.forEach((p) => visit(p.value, depth + 1));
  };
  visit(value);
  return { value: copy(value), objects: [...objects.values()] };
}
/** Number-independent graph equality; resource and stream bytes are part of the comparison. */
export function agentValueFingerprint(pdf: CanonicalPdf, value: Value | undefined): string {
  if (!value) return 'absent';
  const visited = new Map<number, number>();
  let size = 0,
    nodes = 0;
  const visit = (item: Value, depth = 0): unknown => {
    if (++nodes > 100000 || depth > 100 || visited.size > 10000)
      geometryConflict('PDF comparison graph exceeds limits');
    if (item.kind === 'atom') return ['atom', item.raw];
    if (item.kind === 'array') return item.items.map((v) => visit(v, depth + 1));
    if (item.kind === 'dict')
      return [...item.pairs]
        .sort((a, b) => decodeName(a.key).localeCompare(decodeName(b.key)))
        .map((p) => [decodeName(p.key), visit(p.value, depth + 1)]);
    const seen = visited.get(item.num);
    if (seen !== undefined) return ['ref', seen];
    const id = visited.size;
    visited.set(item.num, id);
    const object = pdf.object(item.num);
    if (object.gen !== item.gen) geometryConflict();
    size += object.stream?.length ?? 0;
    if (size > LIMIT) geometryConflict('PDF comparison resources exceed limits');
    return [
      'object',
      id,
      visit(object.value, depth + 1),
      object.stream ? toLatin1(object.stream) : null,
    ];
  };
  return JSON.stringify(visit(value));
}
/** Append graph clones without altering any unrelated current resource objects. */
export class AgentSnapshotWriter {
  private readonly added = new Map<number, ObjectData>();
  private next: number;
  constructor(readonly pdf: CanonicalPdf) {
    if (get(pdf.trailer, 'Encrypt'))
      geometryConflict('Encrypted geometry inverses are not supported');
    if (pdf.numbers.some((number) => get(pdf.object(number).value, 'ByteRange')))
      geometryConflict('Signed geometry inverses are not supported');
    this.next = pdf.numbers.reduce((maximum, number) => Math.max(maximum, number), 0) + 1;
  }
  import(snapshot: AgentValueSnapshot | undefined): Value | undefined {
    if (!snapshot) return undefined;
    const remap = new Map(snapshot.objects.map((object) => [object.number, this.next++]));
    const convert = (value: Value): Value => {
      if (value.kind === 'ref') {
        const number = remap.get(value.num);
        if (number === undefined) geometryConflict();
        return { kind: 'ref', num: number, gen: 0 };
      }
      if (value.kind === 'array') return { kind: 'array', items: value.items.map(convert) };
      if (value.kind === 'dict')
        return {
          kind: 'dict',
          pairs: value.pairs.map((p) => ({ key: p.key, value: convert(p.value) })),
        };
      return copy(value);
    };
    for (const object of snapshot.objects)
      this.added.set(remap.get(object.number)!, {
        value: convert(object.value),
        stream: object.stream?.slice(),
        gen: 0,
      });
    return convert(snapshot.value);
  }
  /** Rebuild only this page's native objects in current order, with isolated resource names. */
  replacePageObjects(pageNumber: number, objects: readonly NativeObjectSnapshot[]): void {
    const resources: Value = copy(
      inheritedResources(this.pdf, pageNumber) ?? { kind: 'dict', pairs: [] },
    );
    if (resources.kind !== 'dict') geometryConflict('Invalid PDF page resources');
    const content = objects
      .map((snapshot, index) => {
        const names = new Map<NativeObjectSnapshot['resources'][number], string>();
        snapshot.resources.forEach((resource, ordinal) => {
          let name = `GladOfficeAgent${this.next}Object${index}Resource${ordinal}`;
          let category = resolve(this.pdf, get(resources, resource.category));
          category = category ? copy(category) : { kind: 'dict', pairs: [] };
          if (category.kind !== 'dict') geometryConflict('Invalid PDF resource category');
          set(resources, resource.category, category);
          while (get(category, name)) name += 'x';
          set(category, name, this.import(resource.value));
          names.set(resource, '/' + name);
        });
        return 'q\n' + rewriteObjectContent(snapshot, (resource) => names.get(resource)!) + 'Q\n';
      })
      .join('');
    const number = this.next++,
      stream = fromLatin1(content);
    this.added.set(number, {
      value: {
        kind: 'dict',
        pairs: [{ key: '/Length', value: { kind: 'atom', raw: String(stream.length) } }],
      },
      stream,
      gen: 0,
    });
    const page = this.pdf.object(pageNumber).value;
    set(page, 'Resources', resources);
    set(page, 'Contents', { kind: 'ref', num: number, gen: 0 });
  }
  save(): Uint8Array {
    const needed = new Set<number>(),
      positions = new Map<number, { offset: number; gen: number }>();
    const emit = (value: Value): string => {
      if (value.kind === 'atom') return value.raw;
      if (value.kind === 'ref') {
        needed.add(value.num);
        return `${value.num} ${value.gen} R`;
      }
      if (value.kind === 'array') return `[${value.items.map(emit).join(' ')}]`;
      return `<<${value.pairs.map((p) => `${p.key} ${emit(p.value)}`).join(' ')}>>`;
    };
    const trailer = copy(this.pdf.trailer);
    set(trailer, 'Size', undefined);
    set(trailer, 'Prev', undefined);
    set(trailer, 'XRefStm', undefined);
    const trailerText = emit(trailer),
      parts = [fromLatin1('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n')];
    let at = parts[0].length;
    for (const number of needed) {
      const object = this.added.get(number) ?? this.pdf.object(number);
      if (object.stream)
        set(object.value, 'Length', { kind: 'atom', raw: String(object.stream.length) });
      positions.set(number, { offset: at, gen: object.gen });
      const body = [fromLatin1(`${number} ${object.gen} obj\n${emit(object.value)}`)];
      if (object.stream)
        body.push(fromLatin1('\nstream\n'), object.stream, fromLatin1('\nendstream'));
      body.push(fromLatin1('\nendobj\n'));
      for (const chunk of body) {
        parts.push(chunk);
        at += chunk.length;
      }
    }
    let xref = 'xref\n0 1\n0000000000 65535 f \n';
    for (const [number, position] of [...positions].sort((a, b) => a[0] - b[0]))
      xref += `${number} 1\n${String(position.offset).padStart(10, '0')} ${String(position.gen).padStart(5, '0')} n \n`;
    parts.push(
      fromLatin1(
        `${xref}trailer\n${trailerText.slice(0, -2)} /Size ${this.next}>>\nstartxref\n${at}\n%%EOF\n`,
      ),
    );
    return concatBytes(parts);
  }
}
