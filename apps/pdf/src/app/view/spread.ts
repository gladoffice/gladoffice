// SPDX-License-Identifier: Apache-2.0
import type { ZoomMode } from '@/app/stores/viewStore';

export const PAGE_GAP = 16;
export const STAGE_PADDING = 24;
export interface PageSize {
  width: number;
  height: number;
}
export interface PageMarginGeometry {
  side: 'left' | 'right';
  width: number;
  height?: number;
}
export type PageMargins = number | readonly (PageMarginGeometry | undefined)[];
const marginAt = (margins: PageMargins, index: number): PageMarginGeometry =>
  typeof margins === 'number'
    ? { side: 'right', width: Math.max(0, margins) }
    : (margins[index] ?? { side: 'right', width: 0 });
export interface SpreadRow {
  pages: number[];
  top: number;
  width: number;
  height: number;
}
export interface SpreadLayout {
  rows: SpreadRow[];
  tops: number[];
  lefts: number[];
  rowForPage: number[];
  total: number;
  width: number;
}

/** Display sizes supplied by PDFium already incorporate rotation and crop boxes. */
export function layoutRows(
  pages: readonly PageSize[],
  facing: boolean,
  zoom: number,
  viewportWidth: number,
  margins: PageMargins = 0,
): SpreadLayout {
  const rows: SpreadRow[] = [];
  const tops: number[] = [],
    lefts: number[] = [],
    rowForPage: number[] = [];
  const scale = Number.isFinite(zoom) ? Math.min(8, Math.max(0.1, zoom)) : 1;
  const stride = facing ? 2 : 1;
  let top = STAGE_PADDING;
  for (let i = 0; i < pages.length; i += stride) {
    const indices = Array.from({ length: Math.min(stride, pages.length - i) }, (_, j) => i + j);
    const width =
      indices.reduce(
        (sum, j) => sum + Math.round(pages[j]!.width * scale) + marginAt(margins, j).width,
        0,
      ) +
      PAGE_GAP * (indices.length - 1);
    const height = Math.max(
      ...indices.map((j) =>
        Math.max(Math.round(pages[j]!.height * scale), marginAt(margins, j).height ?? 0),
      ),
    );
    rows.push({ pages: indices, top, width, height });
    top += height + PAGE_GAP;
  }
  const width = Math.max(viewportWidth, ...rows.map((r) => r.width + STAGE_PADDING * 2));
  rows.forEach((row, rowIndex) => {
    let left = Math.max(STAGE_PADDING, (width - row.width) / 2);
    row.pages.forEach((page) => {
      tops[page] = row.top;
      lefts[page] =
        left + (marginAt(margins, page).side === 'left' ? marginAt(margins, page).width : 0);
      rowForPage[page] = rowIndex;
      left += Math.round(pages[page]!.width * scale) + marginAt(margins, page).width + PAGE_GAP;
    });
  });
  return {
    rows,
    tops,
    lefts,
    rowForPage,
    total: pages.length ? top - PAGE_GAP + STAGE_PADDING : STAGE_PADDING * 2,
    width,
  };
}

export function fitRows(
  pages: readonly PageSize[],
  facing: boolean,
  mode: ZoomMode,
  viewport: PageSize,
  currentPage: number,
  margins: PageMargins = 0,
): number {
  if (!pages.length || viewport.width <= 0 || viewport.height <= 0) return 1;
  const stride = facing ? 2 : 1;
  const rowStart =
    Math.floor(Math.max(0, Math.min(pages.length - 1, currentPage)) / stride) * stride;
  const starts =
    mode === 'fit-page'
      ? [rowStart]
      : Array.from({ length: Math.ceil(pages.length / stride) }, (_, i) => i * stride);
  let result = 8;
  for (const start of starts) {
    const row = pages.slice(start, start + stride);
    const usableWidth =
      viewport.width -
      STAGE_PADDING * 2 -
      PAGE_GAP * (row.length - 1) -
      row.reduce((sum, _, j) => sum + marginAt(margins, start + j).width, 0);
    const rowWidth = row.reduce((sum, page) => sum + page.width, 0);
    let scale = usableWidth / rowWidth;
    if (mode === 'fit-page')
      scale = Math.min(
        scale,
        (viewport.height - STAGE_PADDING * 2) / Math.max(...row.map((p) => p.height)),
      );
    result = Math.min(result, scale);
  }
  return Number.isFinite(result) ? Math.min(8, Math.max(0.1, result)) : 1;
}

export function stepRow(
  pageCount: number,
  facing: boolean,
  page: number,
  direction: 1 | -1,
): number {
  if (pageCount < 1) return 0;
  const stride = facing ? 2 : 1;
  const row = Math.floor(Math.max(0, Math.min(pageCount - 1, page)) / stride);
  return Math.max(0, Math.min(Math.floor((pageCount - 1) / stride), row + direction)) * stride;
}
