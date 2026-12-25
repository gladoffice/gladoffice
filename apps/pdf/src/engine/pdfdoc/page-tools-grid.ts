// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { PdfDocument } from '../pdfium/document';
import { openToWrite } from '../text/pdfdoc/prepareForEditing';
import { createBlankDocument } from '../pdfium/create';
import { deletePages, importPages } from '../pdfium/pages';
import { DisplayTransform } from '../text/model/DisplayTransform';
import { pageGrid } from './page-tools-layout';
import { flattenPageWidgets } from './page-tools-widgets';
import { pageToolCheckpoint } from './page-tools-lifetime';

export type GridCount = 2 | 4 | 9;

/** Copy and crop each source page in displayed reading order, keeping vector objects. */
export async function createGridSplit(
  bytes: Uint8Array,
  count: GridCount,
  password?: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (![2, 4, 9].includes(count))
    throw new PdfError('INVALID_ARGUMENT', 'Grid split requires 2, 4 or 9 cells');
  const { cols, rows } = pageGrid(count);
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
    importPages(output, source, 1, copies);
    for (let index = 0; index < source.pageCount; index++) {
      await pageToolCheckpoint(signal);
      const info = source.pageInfo(index);
      const transform = DisplayTransform.fromPage(
        source.m,
        source.page(index),
        info.width,
        info.height,
      );
      const start = 1 + index * count;
      for (let cell = 0; cell < count; cell++) {
        const col = cell % cols;
        const row = Math.floor(cell / cols);
        const first = transform.invert(
          (col * info.width) / cols,
          info.height - (row * info.height) / rows,
        );
        const opposite = transform.invert(
          ((col + 1) * info.width) / cols,
          info.height - ((row + 1) * info.height) / rows,
        );
        const box = [
          Math.min(first.x, opposite.x),
          Math.min(first.y, opposite.y),
          Math.max(first.x, opposite.x),
          Math.max(first.y, opposite.y),
        ] as const;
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
