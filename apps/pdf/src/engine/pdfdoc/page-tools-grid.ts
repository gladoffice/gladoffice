// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { PdfDocument } from '../pdfium/document';
import { openToWrite } from '../text/pdfdoc/prepareForEditing';
import { createBlankDocument } from '../pdfium/create';
import { deletePages, getPageBoxes, importPages } from '../pdfium/pages';
import { DisplayTransform } from '../text/model/DisplayTransform';
import { pageGrid } from './page-tools-layout';
import { flattenPageWidgets } from './page-tools-widgets';
import { pageToolCheckpoint } from './page-tools-lifetime';

export type GridCount = 2 | 4 | 9;

/** The parts of a page in displayed reading order, in user space, and the part that shows a place. */
function cellsOf(source: PdfDocument, index: number, count: GridCount) {
  const { cols, rows } = pageGrid(count);
  const { width, height } = source.pageInfo(index);
  const transform = DisplayTransform.fromPage(source.m, source.page(index), width, height);
  const boxes = Array.from({ length: count }, (_, cell) => {
    const col = cell % cols;
    const row = Math.floor(cell / cols);
    const first = transform.invert((col * width) / cols, height - (row * height) / rows);
    const opposite = transform.invert(
      ((col + 1) * width) / cols,
      height - ((row + 1) * height) / rows,
    );
    return [
      Math.min(first.x, opposite.x),
      Math.min(first.y, opposite.y),
      Math.max(first.x, opposite.x),
      Math.max(first.y, opposite.y),
    ] as const;
  });
  // a place on the line between two cells is in the one after it
  const at = (part: number, cells: number) =>
    Math.min(cells - 1, Math.max(0, Math.floor(part * cells + 0.001)));
  const cellAt = (x: number | undefined, y: number) => {
    const place = transform.apply(x ?? getPageBoxes(source, index).crop.left, y);
    return at(1 - place.y / height, rows) * cols + at(place.x / width, cols);
  };
  return { boxes, cellAt };
}

/** Copy and crop each source page in displayed reading order, keeping vector objects. */
export async function createGridSplit(
  bytes: Uint8Array,
  count: GridCount,
  password?: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (![2, 4, 9].includes(count))
    throw new PdfError('INVALID_ARGUMENT', 'Grid split requires 2, 4 or 9 cells');
  const source = await openToWrite(bytes, password);
  let output: PdfDocument | undefined;
  let appearances: PdfDocument | undefined;
  try {
    output = await PdfDocument.open(await createBlankDocument());
    appearances = await PdfDocument.open(bytes, password);
    const copies: number[] = [];
    for (let index = 0; index < source.pageCount; index++) {
      await pageToolCheckpoint(signal);
      flattenPageWidgets(source, appearances, index);
      copies.push(...Array.from({ length: count }, () => index));
    }
    // One import for all: each import copies the fonts and pictures its pages share anew.
    const cells = Array.from({ length: source.pageCount }, (_, i) => cellsOf(source, i, count));
    // A link opens the cell that shows its place, one to a whole page the top of the first.
    importPages(output, source, 1, copies, ({ pageIndex, x, y }) => {
      const { boxes, cellAt } = cells[pageIndex]!;
      const cell = y === undefined ? 0 : cellAt(x, y);
      return { page: 1 + pageIndex * count + cell, y: y ?? boxes[cell]![3] };
    });
    for (let index = 0; index < source.pageCount; index++) {
      await pageToolCheckpoint(signal);
      const start = 1 + index * count;
      for (const [cell, box] of cells[index]!.boxes.entries()) {
        const page = output.page(start + cell);
        output.m.FPDFPage_SetMediaBox(page, ...box);
        output.m.FPDFPage_SetCropBox(page, ...box);
        output.releasePage(start + cell);
        output.invalidatePageInfo(start + cell);
      }
    }
    deletePages(output, [0]);
    return output.save();
  } finally {
    appearances?.dispose();
    output?.dispose();
    source.dispose();
  }
}
