// SPDX-License-Identifier: Apache-2.0
/** PDF pages → PNG files. */
import { yieldToMain } from '@gladoffice/platform/yield-to-main';
import type { PdfDocument } from '../pdfium/document';
import { renderPage } from '../pdfium/render';
import { encodeRgbaAsPng } from '../text/util/externalImageEdit';

interface OutputFile {
  name: string;
  bytes: Uint8Array;
}

interface RenderedPage {
  pageIndex: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/** Render pages at `dpi`, handing each bitmap to `onPage` (for a custom encoder). */
export async function renderPages(
  doc: PdfDocument,
  pages: number[],
  dpi: number,
  onPage: (page: RenderedPage) => Promise<void> | void,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const scale = dpi / 72;
  for (let k = 0; k < pages.length; k++) {
    if (k) await yieldToMain();
    const i = pages[k]!;
    const bmp = renderPage(doc, i, { scale, annotations: true, forms: true, printing: true });
    await onPage({ pageIndex: i, width: bmp.width, height: bmp.height, rgba: bmp.data });
    onProgress?.(k + 1, pages.length);
  }
}

/** Render pages to PNG files named `<base>-<n>.png`. */
export async function renderPagesToPng(
  doc: PdfDocument,
  pages: number[],
  dpi: number,
  base = 'page',
  onProgress?: (done: number, total: number) => void,
): Promise<OutputFile[]> {
  const out: OutputFile[] = [];
  await renderPages(
    doc,
    pages,
    dpi,
    async (p) => {
      const png = await encodeRgbaAsPng({
        rgba: new Uint8Array(p.rgba.buffer, p.rgba.byteOffset, p.rgba.byteLength),
        width: p.width,
        height: p.height,
      });
      out.push({ name: `${base}-${p.pageIndex + 1}.png`, bytes: png });
    },
    onProgress,
  );
  return out;
}
