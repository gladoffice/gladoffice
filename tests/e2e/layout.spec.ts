import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');

test('rotates, deletes, inserts, adds a watermark and saves', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(sample);
  await expect(page.getByTestId('page-0')).toBeVisible();

  await page.getByTestId('tab-layout').click();
  // Rotate page 1 (current page) to the right.
  await page.getByTestId('layout-rotate').click();
  await page.getByTestId('rotate-right').click();
  await expect(page.getByTestId('status-bar')).toContainText('Modified');

  // Delete page 2 through the dialog (range 2).
  await page.getByTestId('layout-delete').click();
  await page.getByText('Range').click();
  await page.getByTestId('scope-range').fill('2');
  await page.getByTestId('delete-submit').click();
  await expect(page.getByTestId('page-count')).toHaveText(/1/);

  // Insert one blank page at the end.
  await page.getByTestId('layout-insert').click();
  await page.getByText('At the end').click();
  await page.getByTestId('insert-submit').click();
  await expect(page.getByTestId('page-count')).toHaveText(/2/);

  // Watermark on all pages.
  await page.getByRole('button', { name: 'Watermark' }).click();
  await page.getByTestId('watermark-text').fill('DRAFT');
  await page.getByText('All (2)').click();
  await page.getByTestId('watermark-submit').click();
  await expect(page.getByTestId('busy')).toHaveCount(0);

  // Undo the watermark, redo it.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');

  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const saved = new Uint8Array(readFileSync(await (await download).path()));
  const doc = await PdfDocument.open(saved);
  expect(doc.pageCount).toBe(2);
  expect(doc.pageInfo(0).rotation).toBe(1);
  expect(extractPageText(doc, 0)).toContain('Sample page 1');
  expect(extractPageText(doc, 0)).toContain('DRAFT');
  expect(extractPageText(doc, 1)).toContain('DRAFT');
  expect(extractPageText(doc, 1)).not.toContain('Sample page');
  doc.dispose();
});
