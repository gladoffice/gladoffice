// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '../pdfium/document';
import { renderPage, type RenderedBitmap } from '../pdfium/render';
import { extractPageText } from '../pdfium/text';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';

export interface PageComparison {
  page: number;
  status: 'same' | 'changed' | 'added' | 'removed';
  changedPixels: number;
  totalPixels: number;
  textBefore: string;
  textAfter: string;
}
export interface ComparisonPreview extends PageComparison {
  before?: RenderedBitmap;
  after?: RenderedBitmap;
  difference: RenderedBitmap;
}

/** Same page indices and one common scale; includes graphics, annotations and forms. */
export function comparePage(
  before: PdfDocument,
  after: PdfDocument,
  page: number,
  maxDimension = 1200,
  threshold = 24,
): ComparisonPreview {
  if (!Number.isInteger(page) || page < 0 || page >= Math.max(before.pageCount, after.pageCount))
    throw new Error('Invalid comparison page');
  if (
    !Number.isFinite(maxDimension) ||
    maxDimension < 64 ||
    maxDimension > 2048 ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 255
  )
    throw new Error('Invalid comparison resolution');
  const a = page < before.pageCount ? before.pageInfo(page) : undefined;
  const b = page < after.pageCount ? after.pageInfo(page) : undefined;
  const scale =
    maxDimension / Math.max(a?.width ?? 0, a?.height ?? 0, b?.width ?? 0, b?.height ?? 0);
  const first = a ? renderPage(before, page, { scale }) : undefined;
  const second = b ? renderPage(after, page, { scale }) : undefined;
  const width = Math.max(first?.width ?? 0, second?.width ?? 0),
    height = Math.max(first?.height ?? 0, second?.height ?? 0);
  const data = new Uint8ClampedArray(width * height * 4);
  let changedPixels = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const pa = first && x < first.width && y < first.height ? (y * first.width + x) * 4 : -1;
      const pb = second && x < second.width && y < second.height ? (y * second.width + x) * 4 : -1;
      const ar = pa < 0 ? 255 : first!.data[pa]!,
        ag = pa < 0 ? 255 : first!.data[pa + 1]!,
        ab = pa < 0 ? 255 : first!.data[pa + 2]!;
      const br = pb < 0 ? 255 : second!.data[pb]!,
        bg = pb < 0 ? 255 : second!.data[pb + 1]!,
        bb = pb < 0 ? 255 : second!.data[pb + 2]!;
      const changed = Math.max(Math.abs(ar - br), Math.abs(ag - bg), Math.abs(ab - bb)) > threshold;
      const i = (y * width + x) * 4;
      if (changed) {
        changedPixels++;
        const removed = ar + ag + ab < br + bg + bb;
        data[i] = removed ? 220 : 37;
        data[i + 1] = removed ? 38 : 99;
        data[i + 2] = removed ? 38 : 235;
      } else {
        const shade = Math.round(((br + bg + bb) / 3) * 0.35 + 255 * 0.65);
        data[i] = shade;
        data[i + 1] = shade;
        data[i + 2] = shade;
      }
      data[i + 3] = 255;
    }
  const textBefore = a ? extractPageText(before, page) : '';
  const textAfter = b ? extractPageText(after, page) : '';
  return {
    page,
    before: first,
    after: second,
    difference: { width, height, data },
    changedPixels,
    totalPixels: width * height,
    textBefore,
    textAfter,
    status: !a
      ? 'added'
      : !b
        ? 'removed'
        : changedPixels || textBefore !== textAfter || a.width !== b.width || a.height !== b.height
          ? 'changed'
          : 'same',
  };
}
export async function compareDocuments(
  before: PdfDocument,
  after: PdfDocument,
  options: { signal?: AbortSignal; onProgress?: (page: number, total: number) => void } = {},
): Promise<PageComparison[]> {
  const result: PageComparison[] = [];
  const total = Math.max(before.pageCount, after.pageCount);
  for (let page = 0; page < total; page++) {
    options.signal?.throwIfAborted();
    const {
      before: _before,
      after: _after,
      difference: _difference,
      ...report
    } = comparePage(before, after, page, 900);
    result.push(report);
    before.releasePage(page);
    after.releasePage(page);
    options.onProgress?.(page + 1, total);
    await yieldToMain();
  }
  return result;
}
