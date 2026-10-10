// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract GenOffice N-up geometry for PDFium output and Svelte previews.
// Adapted from legacy-web-v0:apps/pdf/src/main/save-pdf.ts.
import { PdfError } from '../errors';
import type { PaperSize } from './page-tools-size';

export interface NupOptions {
  perSheet: number;
  direction: 'horizontal' | 'vertical';
  separator: boolean;
}

export function pageGrid(count: number): { cols: number; rows: number } {
  if (!Number.isInteger(count) || count < 2 || count > 16)
    throw new PdfError('INVALID_ARGUMENT', 'Pages per sheet must be an integer from 2 to 16');
  const cols = count === 2 ? 2 : Math.ceil(Math.sqrt(count));
  return { cols, rows: Math.ceil(count / cols) };
}

export function nupSheet(first: PaperSize, options: NupOptions) {
  if (options.direction !== 'horizontal' && options.direction !== 'vertical')
    throw new PdfError('INVALID_ARGUMENT', 'Unknown page sequence');
  const { cols, rows } = pageGrid(options.perSheet);
  return {
    cols,
    rows,
    width: options.perSheet === 2 ? first.height : first.width,
    height: options.perSheet === 2 ? first.width : first.height,
  };
}

export function nupCell(
  index: number,
  sheet: ReturnType<typeof nupSheet>,
  direction: NupOptions['direction'],
) {
  const col = direction === 'vertical' ? Math.floor(index / sheet.rows) : index % sheet.cols;
  const row = direction === 'vertical' ? index % sheet.rows : Math.floor(index / sheet.cols);
  const width = sheet.width / sheet.cols;
  const height = sheet.height / sheet.rows;
  return { col, row, width, height, left: col * width, bottom: sheet.height - (row + 1) * height };
}

// Presets from legacy-web-v0:apps/pdf/src/renderer/view-config.ts (PDF points).
export const PAPER_PRESETS = [
  { name: 'A3', width: 842, height: 1191 },
  { name: 'A4', width: 595, height: 842 },
  { name: 'A5', width: 420, height: 595 },
  { name: 'Letter', width: 612, height: 792 },
  { name: 'Legal', width: 612, height: 1008 },
] as const;
