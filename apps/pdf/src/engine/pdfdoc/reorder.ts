// SPDX-License-Identifier: Apache-2.0
/**
 * Reorder pages by rewriting the page tree in an appended revision. Unlike
 * importing pages into a fresh document this keeps every object's identity,
 * so bookmarks, links, form fields and named destinations keep working.
 */
import { PdfError } from '../errors';
import { PdfDocument } from '../pdfium/document';
import { countSignatures } from '../pdfium/signatures';
import { withAlloc, writeI32 } from '../pdfium/memory';
import { keepLabels, labelNames, labelTree } from './page-labels';
import { textValue } from './stringSecurity';
import { RawPdf, spliceValue } from '../text/pdfdoc/raw';
import { appendRevision, type RevisionObject } from '../text/pdfdoc/revision';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';

/** The same move in a protected PDF, whose bytes cannot be read here: PDFium's own. */
export function movePages(doc: PdfDocument, order: number[]): void {
  keepLabels(doc);
  doc.releaseAllPages();
  const moved = withAlloc(doc.m, order.length * 4, (ptr) => {
    order.forEach((index, k) => writeI32(doc.m, ptr + k * 4, index));
    return doc.m.FPDF_MovePages(doc.handle, ptr, order.length, 0);
  });
  if (!moved) throw new PdfError('INTERNAL', 'FPDF_MovePages failed');
  doc.invalidatePageInfo();
}

const INHERITABLE = ['Resources', 'MediaBox', 'CropBox', 'Rotate'] as const;

/**
 * Whether the last revision broke off. PDFium looks for `startxref` in the last 4 KB and else shows
 * the objects it finds, but a revision appended here would refer to the older one that is whole.
 */
const tailCut = (bytes: Uint8Array) =>
  !toLatin1(bytes.subarray(-4096)).includes('startxref') && toLatin1(bytes).includes('startxref');

/** `order[k]` is the current index of the page that should land at position k. */
export async function reorderPages(bytes: Uint8Array, order: number[]): Promise<Uint8Array> {
  if (tailCut(bytes)) return movedByPdfium(bytes, order);
  const pdf = await RawPdf.parse(bytes);
  if (!pdf) throw new PdfError('INVALID_FILE', 'Cannot parse the document structure');
  if (pdf.encrypted)
    throw new PdfError('UNSUPPORTED', 'Reordering an encrypted document is not supported');
  const pages = pdf.pageNumbers();
  const n = pages.length;
  const seen = new Set(order);
  if (order.length !== n || seen.size !== n || order.some((i) => i < 0 || i >= n)) {
    throw new PdfError('INVALID_ARGUMENT', 'Order must be a permutation of the page indices');
  }
  if (order.every((v, k) => v === k)) return bytes;

  const root = pdf.objectBody(pdf.rootNum);
  const pagesNum = root ? pdf.dictRef(root, 'Pages') : null;
  const pagesBody = pagesNum !== null ? pdf.objectBody(pagesNum) : null;
  if (pagesNum === null || !pagesBody) throw new PdfError('INVALID_FILE', 'No page tree');

  const objects: RevisionObject[] = [];

  // New root: same dictionary, Kids in the new order, Count = n.
  let newPages = pagesBody;
  const kids = pdf.valueSpan(newPages, 'Kids');
  const ref = (num: number) => `${num} ${pdf.generationOf(num)} R`;
  const kidsText = `[ ${order.map((i) => ref(pages[i]!)).join(' ')} ]`;
  newPages = kids
    ? spliceValue(newPages, kids, kidsText)
    : newPages.replace(/>>\s*$/, ` /Kids ${kidsText} >>`);
  const count = pdf.valueSpan(newPages, 'Count');
  newPages = count
    ? spliceValue(newPages, count, String(n))
    : newPages.replace(/>>\s*$/, ` /Count ${n} >>`);
  objects.push({ num: pagesNum, body: fromLatin1(newPages) });

  // Pages that hung off intermediate nodes now hang off the root: point
  // /Parent at it and materialise anything they inherited on the way.
  for (const num of pages) {
    const body = pdf.objectBody(num);
    if (!body) continue;
    if (pdf.dictRef(body, 'Parent') === pagesNum) continue;
    let next = body;
    const parent = pdf.valueSpan(next, 'Parent');
    next = parent
      ? spliceValue(next, parent, ref(pagesNum))
      : next.replace(/>>\s*$/, ` /Parent ${ref(pagesNum)} >>`);
    for (const key of INHERITABLE) {
      if (pdf.valueSpan(next, key)) continue;
      const inherited = inheritedValue(pdf, num, key, pagesNum);
      if (inherited) next = next.replace(/>>\s*$/, () => ` /${key} ${inherited} >>`);
    }
    objects.push({ num, body: fromLatin1(next) });
  }

  const labels = pdf.valueSpan(root!, 'PageLabels');
  if (labels) {
    const doc = await PdfDocument.open(bytes);
    const names = labelNames(doc);
    const { used } = keepLabels(doc);
    doc.dispose();
    const moved = order.map((i) => names[i]!);
    const tree = labelTree(moved, textValue);
    if (used)
      objects.push({ num: pdf.rootNum, body: fromLatin1(spliceValue(root!, labels, tree)) });
  }

  const out = appendRevision(pdf, objects);
  // a file without a cross-reference section has nothing a revision could follow
  return out ?? movedByPdfium(bytes, order);
}

/** The move as PDFium reads the file; a signed one keeps its bytes. */
async function movedByPdfium(bytes: Uint8Array, order: number[]): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes);
  try {
    movePages(doc, order);
    return doc.save({ incremental: countSignatures(doc) > 0 });
  } finally {
    doc.dispose();
  }
}

/** Raw value text of an inheritable key from the page's ancestors below the root. */
function inheritedValue(pdf: RawPdf, pageNum: number, key: string, rootNum: number): string | null {
  const body = pdf.objectBody(pageNum);
  let parent = body ? pdf.dictRef(body, 'Parent') : null;
  for (let depth = 0; parent !== null && parent !== rootNum && depth < 64; depth++) {
    const pbody = pdf.objectBody(parent);
    if (!pbody) return null;
    const span = pdf.valueSpan(pbody, key);
    if (span) return span.text;
    parent = pdf.dictRef(pbody, 'Parent');
  }
  return null;
}
