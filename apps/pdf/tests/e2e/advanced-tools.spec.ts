import { test, expect, type Page } from '@playwright/test';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { readAnnotations } from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';
const sample = join(process.cwd(), 'tests/e2e/fixtures/sample.pdf');
async function start(page: Page, open = true) {
  await page.addInitScript(() => { const w = window as unknown as Record<string, unknown>; delete w.showOpenFilePicker; delete w.showSaveFilePicker; });
  await page.goto('/');
  if (open) { const chooser = page.waitForEvent('filechooser'); await page.getByTestId('welcome-open').click(); await (await chooser).setFiles(sample); await expect(page.getByTestId('page-0')).toBeVisible(); }
}
async function saved(page: Page) {
  const download = page.waitForEvent('download'); await page.getByTestId('file-menu').click(); await page.getByText('Save as…').click();
  return PdfDocument.open(new Uint8Array(readFileSync(await (await download).path())));
}
test('Bates numbering and comparison expose saved and original differences', async ({ page }) => {
  await start(page); await page.getByTestId('tab-layout').click(); await page.getByTestId('layout-bates').click();
  await page.getByLabel('Prefix', { exact: true }).fill('CASE-'); await page.getByTestId('bates-submit').click(); await expect(page.getByTestId('bates-dialog')).toHaveCount(0);
  await page.getByTestId('tab-review').click(); await page.getByTestId('review-compare').click();
  const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Choose the second PDF…' }).click(); await (await chooser).setFiles(sample);
  await page.getByTestId('compare-run').click(); await expect(page.getByTestId('compare-dialog')).toContainText('2 of 2 pages differ');
  await page.getByRole('combobox', { name: 'View', exact: true }).selectOption('text'); await expect(page.getByTestId('compare-dialog').locator('pre').first()).toContainText('CASE-000001');
  await page.getByTestId('compare-dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
  const doc = await saved(page); expect(extractPageText(doc, 1)).toContain('CASE-000002'); doc.dispose();
});
test('calibrated measurements save annotations and labels', async ({ page }) => {
  await start(page); await page.getByTestId('tab-review').click(); await page.getByTestId('review-measure').click();
  const svg = page.getByTestId('measure-canvas'); await expect(svg).toBeVisible();
  await svg.click({ position: { x: 100, y: 100 } }); await svg.click({ position: { x: 200, y: 100 } });
  await expect(page.getByTestId('measure-result')).toContainText('mm'); await page.getByTestId('measure-save').click(); await expect(page.getByTestId('measure-dialog')).toHaveCount(0);
  const doc = await saved(page); const annotations = readAnnotations(doc, 0); expect(annotations.some((a) => a.subject === 'Measurement: distance')).toBe(true); expect(annotations.filter((a) => a.hasAppearance)).toHaveLength(2); doc.dispose();
});
test('batch exports sequential Bates files and a report', async ({ page }) => {
  await start(page, false); await page.getByTestId('tab-convert').click(); await page.getByTestId('convert-batch').click();
  const chooser = page.waitForEvent('filechooser'); await page.getByTestId('batch-choose').click();
  const bytes = readFileSync(sample); await (await chooser).setFiles([{ name: 'first.pdf', mimeType: 'application/pdf', buffer: bytes }, { name: 'second.pdf', mimeType: 'application/pdf', buffer: bytes }]);
  await page.getByTestId('batch-rotate').uncheck(); await page.getByTestId('batch-bates').check(); await page.getByTestId('batch-run').click();
  await expect(page.getByTestId('batch-dialog')).toContainText('2 of 2 files completed');
  const download = page.waitForEvent('download'); await page.getByTestId('batch-download').click(); const files = unzipSync(new Uint8Array(readFileSync(await (await download).path())));
  expect(JSON.parse(strFromU8(files['manifest.json']!)).files[1].firstBates).toBe(3);
  const doc = await PdfDocument.open(files['second-processed.pdf']!); expect(extractPageText(doc, 1)).toContain('000004'); doc.dispose();
});
test('HTML conversion paginates visible content and never executes scripts or requests external resources', async ({ page }) => {
  const external: string[] = []; page.on('request', (r) => { if (r.url().includes('html-test.invalid')) external.push(r.url()); });
  await start(page, false); await page.getByTestId('tab-convert').click(); await page.getByTestId('convert-html').click();
  await page.getByTestId('html-source').fill('<style>h1{color:rgb(200,0,0)} .next{break-before:page}</style><h1>FIRST PAGE</h1><p>Offline document</p><div class="next"><h1>SECOND PAGE</h1></div><script>parent.htmlExecutedForTest=true</script><img src="https://html-test.invalid/a.png"><p style="background-image:url(https://html-test.invalid/b.png)">END</p>');
  await page.getByTestId('html-convert').click(); await expect(page.getByTestId('html-dialog')).toHaveCount(0, { timeout: 30000 }); await expect(page.getByTestId('page-count')).toHaveText(/2/);
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).htmlExecutedForTest)).toBeUndefined(); expect(external).toEqual([]);
  const doc = await saved(page); expect(doc.pageCount).toBe(2);
  for (let i = 0; i < 2; i++) { const bitmap = renderPage(doc, i, { scale: 0.5 }); let red = 0; for (let j = 0; j < bitmap.data.length; j += 4) if (bitmap.data[j]! > 100 && bitmap.data[j + 1]! < 80) red++; expect(red).toBeGreaterThan(40); }
  doc.dispose();
});
