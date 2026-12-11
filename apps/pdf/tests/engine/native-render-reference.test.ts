// SPDX-License-Identifier: Apache-2.0
// The WASM side of native PDF rendering (docs/spec/native-compute.md, PDF rendering), run by
// hand: GLADOFFICE_PDF_REFERENCE=1 writes the page the desktop's Rust test compares its
// native render with; GLADOFFICE_PDF_BENCH=<file.pdf> times 50 pages at 150 dpi.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { encodeRgbaAsPng } from '@/engine/text/util/externalImageEdit';

const ROOT = resolve(__dirname, '../../../..');
const bench = process.env.GLADOFFICE_PDF_BENCH;

describe.skipIf(!process.env.GLADOFFICE_PDF_REFERENCE)('native render reference', () => {
  it('writes the WASM render of matrix.pdf page 1 at scale 1', async () => {
    const bytes = readFileSync(resolve(ROOT, 'e2e/fixtures/conversion-matrix/matrix.pdf'));
    const doc = await PdfDocument.open(new Uint8Array(bytes));
    const bmp = renderPage(doc, 0, { scale: 1 });
    const png = await encodeRgbaAsPng({ rgba: bmp.data, width: bmp.width, height: bmp.height });
    writeFileSync(
      resolve(ROOT, 'apps/desktop/native/core/tests/fixtures/matrix-page1-wasm-scale1.png'),
      png,
    );
    doc.dispose();
  });
});

describe.skipIf(!bench)('native render bench, WASM side', () => {
  it('draws 50 pages at 150 dpi, 3 runs', { timeout: 600_000 }, async () => {
    const doc = await PdfDocument.open(new Uint8Array(readFileSync(bench!)));
    const pages = Math.min(50, doc.pageCount);
    for (const png of [false, true]) {
      const times: number[] = [];
      for (let run = 0; run < 3; run++) {
        const start = performance.now();
        for (let p = 0; p < pages; p++) {
          const bmp = renderPage(doc, p, { scale: 150 / 72 });
          if (png) await encodeRgbaAsPng({ rgba: bmp.data, width: bmp.width, height: bmp.height });
        }
        times.push((performance.now() - start) / 1000);
        // each run parses its pages again, as the native renderer does
        doc.releaseAllPages();
      }
      times.sort((a, b) => a - b);
      console.log(
        `${pages} pages, WASM, ${png ? 'png' : 'rgba'}: median ${times[1].toFixed(2)} s ` +
          `(min ${times[0].toFixed(2)}, max ${times[2].toFixed(2)})`,
      );
    }
    doc.dispose();
  });
});
