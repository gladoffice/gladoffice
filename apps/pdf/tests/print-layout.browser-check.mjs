// SPDX-License-Identifier: Apache-2.0
/** Standalone local check; needs the exact HTML emitted by pdf-print-permissions.test.ts. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const [input, output] = process.argv.slice(2);
assert(input, 'Usage: node apps/pdf/tests/print-layout.browser-check.mjs PRINT_HTML [OUTPUT_PDF]');
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(await readFile(input, 'utf8'));
  await page.waitForFunction(() =>
    [...globalThis.document.images].every((img) => img.complete && img.naturalWidth > 0),
  );
  const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  if (output) await writeFile(output, bytes);
  const task = getDocument({ data: Uint8Array.from(bytes), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const expected = [
      [842, 595],
      [360, 500],
      [595, 842],
    ];
    assert.equal(pdf.numPages, expected.length, 'No extra blank or clipped sheets');
    for (let i = 0; i < expected.length; i++) {
      const view = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
      assert(Math.abs(view.width - expected[i][0]) < 0.75, `Page ${i + 1} width: ${view.width}`);
      assert(Math.abs(view.height - expected[i][1]) < 0.75, `Page ${i + 1} height: ${view.height}`);
    }
    console.log(
      'PASS: 3 printed PDF pages retain selected order and all paper sizes (0.75 pt tolerance).',
    );
  } finally {
    await task.destroy();
  }
} finally {
  await browser.close();
}
