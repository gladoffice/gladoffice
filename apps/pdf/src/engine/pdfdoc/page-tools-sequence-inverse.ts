// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import { deletePages, importPages, insertBlankPage, getPageBoxes } from '../pdfium/pages';
import { toLatin1 } from '../text/pdfdoc/bytes';
import { get, readCanonicalPdf, set, type CanonicalPdf, type Value } from './compact';
import {
  AgentSnapshotWriter,
  NativeObjectSnapshotBudget,
  geometryConflict,
  nativeObjectFingerprint,
  snapshotNativePageObject,
} from './agent-object-snapshots';
import {
  captureAgentGraphInverse,
  preflightAgentGraphInverse,
  reserveAgentGraphIdentities,
  type AgentGraphInverse,
} from './agent-graph-inverses';

export type PageSequenceOperation =
  | { kind: 'delete'; indices: number[] }
  | { kind: 'insert'; index: number; size: { width: number; height: number }; count?: number }
  | { kind: 'duplicate'; indices: number[]; index?: number };
export interface PageSequenceSnapshot {
  version: 1;
  beforePages: number[];
  deletedPages: number[];
  createdPages: { number: number; fingerprint: string }[];
  graph: AgentGraphInverse;
}
const clone = <T>(value: T): T => structuredClone(value);
const fail = (message: string): never => geometryConflict(message);
const decoded = (key: string) =>
  key
    .replace(/^\//, '')
    .replace(/#([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
function pageNumbers(doc: PdfDocument): number[] {
  if (doc.pageCount < 1 || doc.pageCount > 1000) fail('PDF page sequence exceeds its budget');
  const result = Array.from({ length: doc.pageCount }, (_, i) =>
    doc.m.EPDFPage_GetObjectNumber(doc.page(i)),
  );
  if (result.some((n) => n <= 0) || new Set(result).size !== result.length)
    fail('Ambiguous PDF page identity');
  return result;
}
function pageRoot(pdf: CanonicalPdf): Extract<Value, { kind: 'ref' }> {
  const root = get(pdf.trailer, 'Root');
  if (root?.kind !== 'ref') return fail('Missing PDF catalog');
  const pages = get(pdf.object(root.num).value, 'Pages');
  if (pages?.kind !== 'ref') return fail('Missing PDF page tree');
  return pages;
}
function inherited(pdf: CanonicalPdf, number: number, key: string): Value | undefined {
  const seen = new Set<number>();
  for (let depth = 0; depth < 100; depth++) {
    if (seen.has(number)) return fail('Cyclic PDF page inheritance');
    seen.add(number);
    const value = pdf.object(number).value,
      direct = get(value, key);
    if (direct) return clone(direct);
    const parent = get(value, 'Parent');
    if (!parent) return undefined;
    if (parent.kind !== 'ref') return fail('Unsupported PDF page parent');
    number = parent.num;
  }
  return fail('PDF page inheritance exceeds its budget');
}
/** Current inheritance is materialized before changing parent membership. */
function arrangePages(pdf: CanonicalPdf, numbers: number[]): void {
  const root = pageRoot(pdf),
    values = numbers.map((number) => ({
      number,
      attributes: ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map((key) => ({
        key,
        value: inherited(pdf, number, key),
      })),
    }));
  for (const { number, attributes } of values) {
    const page = pdf.object(number).value;
    if (page.kind !== 'dict') fail('An original PDF page changed');
    for (const { key, value } of attributes) if (value) set(page, key, value);
    set(page, 'Parent', clone(root));
  }
  const tree = pdf.object(root.num).value;
  set(tree, 'Kids', {
    kind: 'array',
    items: numbers.map((num) => ({ kind: 'ref', num, gen: pdf.object(num).gen })),
  });
  set(tree, 'Count', { kind: 'atom', raw: String(numbers.length) });
}
const pageTreeNumbers = (pdf: CanonicalPdf) =>
  pdf.numbers.filter((n) => {
    const type = get(pdf.object(n).value, 'Type');
    return type?.kind === 'atom' && type.raw === '/Pages';
  });
function annotationNumbers(pdf: CanonicalPdf, number: number): number[] {
  let value = get(pdf.object(number).value, 'Annots');
  if (value?.kind === 'ref') value = pdf.object(value.num).value;
  if (!value) return [];
  if (value.kind !== 'array') return fail('Unsupported PDF annotations');
  return value.items.map((item) =>
    item.kind === 'ref' ? item.num : fail('Unsupported direct PDF annotation'),
  );
}
/** Compare page-owned dictionaries/resources without following links to other pages or fields. */
function pageProperties(pdf: CanonicalPdf, number: number): string {
  const root = clone(pdf.object(number).value);
  for (const key of ['Contents', 'Resources', 'Parent', 'MediaBox', 'CropBox', 'Rotate'])
    set(root, key, undefined);
  const seen = new Map<number, number>();
  let nodes = 0,
    bytes = 0;
  const visit = (value: Value, depth = 0, key?: string): unknown => {
    if (++nodes > 100_000 || depth > 100 || seen.size > 10_000)
      fail('PDF page graph exceeds its budget');
    if (value.kind === 'atom') return ['atom', value.raw];
    if (value.kind === 'array') return value.items.map((v) => visit(v, depth + 1, key));
    if (value.kind === 'dict')
      return value.pairs
        .map((p) => [decoded(p.key), visit(p.value, depth + 1, decoded(p.key))])
        .sort(([a], [b]) => String(a).localeCompare(String(b)));
    if (key === 'Parent' || key === 'P') return ['external', value.num, value.gen];
    const object = pdf.object(value.num),
      type = get(object.value, 'Type');
    if (type?.kind === 'atom' && ['/Page', '/Pages', '/Catalog'].includes(type.raw))
      return ['external', value.num, value.gen];
    if (object.gen !== value.gen) fail('Changed PDF resource generation');
    const previous = seen.get(value.num);
    if (previous !== undefined) return ['reference', previous];
    const ordinal = seen.size;
    seen.set(value.num, ordinal);
    bytes += object.stream?.length ?? 0;
    if (bytes > 32 * 1024 * 1024) fail('PDF page resources exceed their budget');
    return [
      'object',
      ordinal,
      visit(object.value, depth + 1),
      object.stream ? toLatin1(object.stream) : null,
    ];
  };
  return JSON.stringify(visit(root));
}
async function pageFingerprint(
  doc: PdfDocument,
  pdf: CanonicalPdf,
  index: number,
  budget: NativeObjectSnapshotBudget,
): Promise<string> {
  const content: string[] = [];
  const count = doc.m.FPDFPage_CountObjects(doc.page(index));
  if (count < 0 || count > 10_000) fail('PDF page objects exceed their budget');
  for (let i = 0; i < count; i++)
    content.push(nativeObjectFingerprint(await snapshotNativePageObject(doc, index, i, budget)));
  const fingerprint = JSON.stringify({
    properties: pageProperties(pdf, doc.m.EPDFPage_GetObjectNumber(doc.page(index))),
    boxes: getPageBoxes(doc, index),
    rotation: doc.m.FPDFPage_GetRotation(doc.page(index)),
    content,
  });
  if (fingerprint.length > 32 * 1024 * 1024) fail('PDF page inverse exceeds its retained budget');
  return fingerprint;
}
export function supportsPageSequenceInverse(doc: PdfDocument): boolean {
  return (
    !doc.isDisposed &&
    !doc.m.EPDF_IsEncrypted(doc.handle) &&
    doc.m.FPDF_GetSignatureCount(doc.handle) === 0
  );
}
export async function preparePageSequenceInverse(
  bytes: Uint8Array,
  operation: PageSequenceOperation,
  password?: string,
): Promise<{ bytes: Uint8Array; snapshot: PageSequenceSnapshot }> {
  if (bytes.length > 32 * 1024 * 1024) fail('PDF page sequence input exceeds its budget');
  let source = await PdfDocument.open(bytes, password);
  let beforeBytes: Uint8Array, afterBytes: Uint8Array, beforePages: number[], afterPages: number[];
  try {
    if (!supportsPageSequenceInverse(source))
      fail('Signed or encrypted page sequence inverses are unsupported');
    beforePages = pageNumbers(source);
    const canonical = source.save();
    if (canonical.length > 32 * 1024 * 1024) fail('PDF page sequence input exceeds its budget');
    const pdf = readCanonicalPdf(canonical);
    if (pdf.numbers.length > 10_000) fail('PDF page sequence graph exceeds its budget');
    arrangePages(pdf, beforePages);
    beforeBytes = new AgentSnapshotWriter(pdf).save();
    source.dispose();
    source = await PdfDocument.open(beforeBytes);
    if (operation.kind === 'insert') {
      const count = operation.count ?? 1;
      if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > 100 ||
        source.pageCount + count > 1000 ||
        !Number.isInteger(operation.index) ||
        operation.index < 0 ||
        operation.index > source.pageCount ||
        !Number.isFinite(operation.size.width) ||
        !Number.isFinite(operation.size.height) ||
        operation.size.width <= 0 ||
        operation.size.height <= 0
      )
        fail('Invalid PDF blank page insertion');
      for (let offset = 0; offset < count; offset++)
        insertBlankPage(source, operation.index + offset, operation.size);
    } else {
      const indices = [...new Set(operation.indices)].sort((a, b) => a - b);
      if (
        !indices.length ||
        indices.some((i) => !Number.isInteger(i) || i < 0 || i >= source.pageCount)
      )
        fail('Invalid PDF page selection');
      if (operation.kind === 'delete') deletePages(source, indices);
      else {
        const index = operation.index ?? indices[indices.length - 1] + 1;
        if (!Number.isInteger(index) || index < 0 || index > source.pageCount)
          fail('Invalid PDF page duplication position');
        await importPages(source, source, index, indices);
      }
    }
    afterPages = pageNumbers(source);
    afterBytes = reserveAgentGraphIdentities(beforeBytes, source.save());
  } finally {
    source.dispose();
  }
  const deletedPages = beforePages.filter((n) => !afterPages.includes(n)),
    created = afterPages.filter((n) => !beforePages.includes(n));
  const before = readCanonicalPdf(beforeBytes),
    after = readCanonicalPdf(afterBytes);
  const ignoreObjects = [
    ...new Set([
      ...pageTreeNumbers(before),
      ...pageTreeNumbers(after),
      ...created,
      ...created.flatMap((n) => annotationNumbers(after, n)),
    ]),
  ];
  const graph = captureAgentGraphInverse(beforeBytes, afterBytes, {
    ignoreObjects,
    ignoreKeys: beforePages.map((objectNumber) => ({ objectNumber, key: 'Parent' })),
    restoreObjects: deletedPages,
  });
  const doc = await PdfDocument.open(afterBytes),
    budget = new NativeObjectSnapshotBudget();
  try {
    const createdPages: PageSequenceSnapshot['createdPages'] = [];
    budget.assertCapacity(
      afterBytes.length,
      created.reduce(
        (n, number) => n + doc.m.FPDFPage_CountObjects(doc.page(afterPages.indexOf(number))),
        0,
      ),
    );
    let retained = beforeBytes.length + afterBytes.length;
    for (const number of created) {
      const fingerprint = await pageFingerprint(doc, after, afterPages.indexOf(number), budget);
      retained += fingerprint.length;
      if (retained > 64 * 1024 * 1024) fail('PDF page sequence receipt exceeds its budget');
      createdPages.push({ number, fingerprint });
    }
    return {
      bytes: afterBytes,
      snapshot: { version: 1, beforePages, deletedPages, createdPages, graph },
    };
  } finally {
    doc.dispose();
  }
}
export async function restorePageSequenceInverse(
  currentBytes: Uint8Array,
  snapshot: PageSequenceSnapshot,
  password?: string,
): Promise<Uint8Array> {
  if (snapshot.version !== 1) fail('Unsupported PDF page sequence receipt');
  if (currentBytes.length > 32 * 1024 * 1024) fail('PDF page sequence input exceeds its budget');
  const doc = await PdfDocument.open(currentBytes, password);
  try {
    if (!supportsPageSequenceInverse(doc))
      fail('Signed or encrypted page sequence inverses are unsupported');
    const currentPages = pageNumbers(doc),
      canonical = doc.save(),
      pdf = readCanonicalPdf(canonical),
      budget = new NativeObjectSnapshotBudget();
    if (canonical.length > 32 * 1024 * 1024 || pdf.numbers.length > 10_000)
      fail('PDF page sequence input exceeds its budget');
    budget.assertCapacity(
      canonical.length,
      snapshot.createdPages.reduce((sum, page) => {
        const index = currentPages.indexOf(page.number);
        if (index < 0) return fail('A created PDF page is missing');
        return sum + doc.m.FPDFPage_CountObjects(doc.page(index));
      }, 0),
    );
    for (const page of snapshot.createdPages) {
      const index = currentPages.indexOf(page.number);
      if (index < 0) fail('A created PDF page is missing');
      if ((await pageFingerprint(doc, pdf, index, budget)) !== page.fingerprint)
        fail('A created PDF page changed');
    }
    const created = new Set(snapshot.createdPages.map((p) => p.number));
    const order = currentPages.filter((n) => !created.has(n));
    if (snapshot.deletedPages.length) {
      const survivors = snapshot.beforePages.filter((n) => !snapshot.deletedPages.includes(n));
      if (
        currentPages.filter((n) => survivors.includes(n)).join() !== survivors.join() ||
        snapshot.deletedPages.some((n) => currentPages.includes(n))
      )
        fail('Deleted PDF page anchors changed');
      for (const number of snapshot.deletedPages) {
        const following = snapshot.beforePages
          .slice(snapshot.beforePages.indexOf(number) + 1)
          .find((n) => order.includes(n));
        order.splice(following === undefined ? order.length : order.indexOf(following), 0, number);
      }
    }
    if (!order.length) fail('A PDF must retain a page');
    const overlay = preflightAgentGraphInverse(pdf, snapshot.graph);
    arrangePages(overlay, order);
    return new AgentSnapshotWriter(overlay).save();
  } finally {
    doc.dispose();
  }
}
