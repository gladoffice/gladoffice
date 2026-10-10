// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import { getPageBoxes, type Box } from '../pdfium/pages';
import { get, set, readCanonicalPdf, type CanonicalPdf, type Value } from './compact';
import { scalePagesToPaper, type PaperSize } from './page-tools-size';
import {
  AgentSnapshotWriter,
  NativeObjectSnapshotBudget,
  nativeObjectFingerprint,
  preserveNativeObjectIdentityMarks,
  agentValueFingerprint,
  captureAgentValue,
  geometryConflict,
  identifyPageObjects,
  snapshotNativePageObject,
  type AgentValueSnapshot,
  type NativeObjectSnapshot,
} from './agent-object-snapshots';

interface AnnotationChange {
  objectNumber: number;
  key: string;
  before?: AgentValueSnapshot;
  after: string;
}
interface GeometryPage {
  objectNumber: number;
  before: { media: Box; crop: Box };
  after: { media: Box; crop: Box };
  objects: { id: string; before: NativeObjectSnapshot; after: string }[];
  annotations: AnnotationChange[];
}
export interface PageGeometrySnapshot {
  version: 1;
  pages: GeometryPage[];
}
const names = (value: Value): string[] =>
  value.kind === 'dict'
    ? value.pairs.map((p) =>
        p.key
          .slice(1)
          .replace(/#([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
      )
    : geometryConflict();
function annotationNumbers(pdf: CanonicalPdf, pageNumber: number): number[] {
  let annotations = get(pdf.object(pageNumber).value, 'Annots');
  if (annotations?.kind === 'ref') annotations = pdf.object(annotations.num).value;
  if (!annotations) return [];
  if (annotations.kind !== 'array') geometryConflict();
  return annotations.items.map((item) =>
    item.kind === 'ref' ? item.num : geometryConflict('Unsupported direct annotation dictionary'),
  );
}
function changedAnnotations(
  before: CanonicalPdf,
  after: CanonicalPdf,
  pageNumber: number,
): AnnotationChange[] {
  const originals = annotationNumbers(before, pageNumber),
    next = annotationNumbers(after, pageNumber);
  if (JSON.stringify(originals) !== JSON.stringify(next))
    geometryConflict('Scaling changed annotation identity');
  return originals.flatMap((objectNumber) => {
    const a = before.object(objectNumber).value,
      b = after.object(objectNumber).value;
    return [...new Set([...names(a), ...names(b)])].flatMap((key) => {
      const oldValue = get(a, key),
        newValue = get(b, key);
      if (
        ![
          'Rect',
          'QuadPoints',
          'Border',
          'BS',
          'RD',
          'DA',
          'L',
          'Vertices',
          'InkList',
          'CL',
          'AP',
        ].includes(key)
      ) {
        if (JSON.stringify(oldValue) !== JSON.stringify(newValue))
          geometryConflict('Scaling changed an unsupported annotation property');
        return [];
      }
      const afterFingerprint = agentValueFingerprint(after, newValue);
      if (agentValueFingerprint(before, oldValue) === afterFingerprint) return [];
      // Parent/page references must never be cloned as an annotation property.
      if (key === 'P' || key === 'Parent' || key === 'Kids')
        geometryConflict('Scaling changed annotation relationships');
      return [
        {
          objectNumber,
          key,
          before: oldValue ? captureAgentValue(before, oldValue) : undefined,
          after: afterFingerprint,
        },
      ];
    });
  });
}
function pageNumbers(doc: PdfDocument): number[] {
  const values = Array.from({ length: doc.pageCount }, (_, index) =>
    doc.m.EPDFPage_GetObjectNumber(doc.page(index)),
  );
  if (values.some((value) => value <= 0) || new Set(values).size !== values.length)
    geometryConflict('Ambiguous page identity');
  return values;
}
function checkPlain(pdf: CanonicalPdf): void {
  if (get(pdf.trailer, 'Encrypt'))
    geometryConflict('Encrypted geometry inverses are not supported');
}

/** Cheap advertisement gate; exact resource/structure budgets are checked during staging. */
export function supportsPageGeometryInverse(doc: PdfDocument): boolean {
  return (
    !doc.isDisposed &&
    !doc.m.EPDF_IsEncrypted(doc.handle) &&
    doc.m.FPDF_GetSignatureCount(doc.handle) === 0
  );
}

/** Staging only. The caller owns source authority, cancellation and atomic adoption. */
export async function preparePageGeometryInverse(
  bytes: Uint8Array,
  target: PaperSize,
  password?: string,
): Promise<{ bytes: Uint8Array; snapshot: PageGeometrySnapshot }> {
  const source = await PdfDocument.open(bytes, password);
  let beforeBytes: Uint8Array, afterBytes: Uint8Array;
  try {
    if (source.m.FPDF_GetSignatureCount(source.handle) > 0)
      geometryConflict('Signed geometry inverses are not supported');
    const canonical = source.save();
    checkPlain(readCanonicalPdf(canonical));
    const count = source
      .allPageInfos()
      .reduce((sum, page) => sum + source.m.FPDFPage_CountObjects(source.page(page.index)), 0);
    new NativeObjectSnapshotBudget().assertCapacity(canonical.length, count * 2);
    for (let index = 0; index < source.pageCount; index++) identifyPageObjects(source, index, true);
    beforeBytes = source.save();
    scalePagesToPaper(source, target);
    afterBytes = source.save();
  } finally {
    source.dispose();
  }
  const before = await PdfDocument.open(beforeBytes);
  let after: PdfDocument | undefined;
  try {
    after = await PdfDocument.open(afterBytes);
    const beforePdf = readCanonicalPdf(beforeBytes),
      afterPdf = readCanonicalPdf(afterBytes);
    const numbers = pageNumbers(before);
    if (JSON.stringify(numbers) !== JSON.stringify(pageNumbers(after)))
      geometryConflict('Scaling changed page identity');
    let retained = 0;
    const budget = new NativeObjectSnapshotBudget();
    const pages: GeometryPage[] = [];
    for (let index = 0; index < numbers.length; index++) {
      const objectNumber = numbers[index],
        oldObjects = identifyPageObjects(before, index),
        newObjects = identifyPageObjects(after, index);
      if (oldObjects.size !== newObjects.size) geometryConflict('Scaling changed object identity');
      const objects: GeometryPage['objects'] = [];
      for (const [id, oldObject] of oldObjects) {
        const next = newObjects.get(id);
        if (!next) geometryConflict('Scaling lost an object identity');
        const original = await snapshotNativePageObject(before, index, oldObject.index, budget);
        const fingerprint = nativeObjectFingerprint(
          await snapshotNativePageObject(after, index, next.index, budget),
        );
        retained += JSON.stringify(original).length + fingerprint.length;
        if (retained > 64 * 1024 * 1024)
          geometryConflict('Geometry inverse exceeds the retained snapshot limit');
        objects.push({ id, before: original, after: fingerprint });
      }
      const annotations = changedAnnotations(beforePdf, afterPdf, objectNumber);
      retained += JSON.stringify(annotations).length;
      if (retained > 64 * 1024 * 1024)
        geometryConflict('Geometry inverse exceeds the retained snapshot limit');
      pages.push({
        objectNumber,
        before: getPageBoxes(before, index),
        after: getPageBoxes(after, index),
        objects,
        annotations,
      });
    }
    return { bytes: afterBytes, snapshot: { version: 1, pages } };
  } finally {
    before.dispose();
    after?.dispose();
  }
}

/** Complete conflict preflight precedes mutation of the disposable staged document. */
export async function restorePageGeometryInverse(
  bytes: Uint8Array,
  snapshot: PageGeometrySnapshot,
  password?: string,
): Promise<Uint8Array> {
  if (snapshot.version !== 1 || !snapshot.pages.length)
    geometryConflict('Invalid geometry inverse');
  const current = await PdfDocument.open(bytes, password);
  try {
    if (current.m.FPDF_GetSignatureCount(current.handle) > 0)
      geometryConflict('Signed geometry inverses are not supported');
    const canonical = current.save(),
      pdf = readCanonicalPdf(canonical);
    checkPlain(pdf);
    const numbers = pageNumbers(current);
    const budget = new NativeObjectSnapshotBudget();
    const plans: { page: GeometryPage; index: number; objects: NativeObjectSnapshot[] }[] = [];
    const totalObjects = snapshot.pages.reduce((sum, page) => {
      const index = numbers.indexOf(page.objectNumber);
      if (index < 0) geometryConflict('An original page was removed');
      return sum + current.m.FPDFPage_CountObjects(current.page(index));
    }, 0);
    budget.assertCapacity(canonical.length, totalObjects);
    for (const page of snapshot.pages) {
      const index = numbers.indexOf(page.objectNumber);
      if (index < 0) geometryConflict('An original page was removed');
      if (JSON.stringify(getPageBoxes(current, index)) !== JSON.stringify(page.after))
        geometryConflict('An original page box changed');
      const identities = identifyPageObjects(current, index),
        objects: NativeObjectSnapshot[] = [];
      for (let i = 0; i < current.m.FPDFPage_CountObjects(current.page(index)); i++)
        objects.push(await snapshotNativePageObject(current, index, i, budget));
      for (const item of page.objects) {
        const target = identities.get(item.id);
        if (!target || nativeObjectFingerprint(objects[target.index]) !== item.after)
          geometryConflict('An original page object changed');
        objects[target.index] = preserveNativeObjectIdentityMarks(
          item.before,
          objects[target.index],
        );
      }
      const annotations = annotationNumbers(pdf, page.objectNumber);
      for (const change of page.annotations) {
        if (!annotations.includes(change.objectNumber))
          geometryConflict('An original annotation was removed');
        if (
          agentValueFingerprint(pdf, get(pdf.object(change.objectNumber).value, change.key)) !==
          change.after
        )
          geometryConflict('An original annotation property changed');
      }
      plans.push({ page, index, objects });
    }
    // All affected pages, original objects and annotation properties passed preflight.
    const writer = new AgentSnapshotWriter(pdf);
    for (const { page, objects } of plans) {
      writer.replacePageObjects(page.objectNumber, objects);
      const dictionary = writer.pdf.object(page.objectNumber).value;
      for (const [key, box] of [
        ['MediaBox', page.before.media],
        ['CropBox', page.before.crop],
      ] as const)
        set(dictionary, key, {
          kind: 'array',
          items: [box.left, box.bottom, box.right, box.top].map((n) => ({
            kind: 'atom',
            raw: String(n),
          })),
        });
      for (const change of page.annotations)
        set(writer.pdf.object(change.objectNumber).value, change.key, writer.import(change.before));
    }
    return writer.save();
  } finally {
    current.dispose();
  }
}
