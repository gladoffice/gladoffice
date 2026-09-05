import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText, pageTextObjectFonts } from '@/engine/pdfium/text';

const fixture = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'subset-fonts.pdf');

test('edits text in place and the saved file keeps the original subset fonts', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(fixture);
  await expect(page.getByTestId('page-0')).toBeVisible();

  await page.getByTestId('home-edit').click();
  await expect(page.getByRole('tab', { name: 'Edit' })).toBeVisible();
  const run = page.locator('[data-testid^="pdf-editor-run-"]').first();
  await expect(run).toContainText('quick brown fox');
  await run.click();
  await page.keyboard.press('End');
  // Every glyph of the addition already exists in the DejaVu subset, so the
  // edit must be re-emitted in that very font (no base-14 substitute).
  await page.keyboard.type(' the fox');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('status-bar')).toContainText('Modified');
  await expect(page.getByTestId('properties-panel')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const file = await download;
  const saved = new Uint8Array(readFileSync(await file.path()));

  const original = new Uint8Array(readFileSync(fixture));
  expect(saved.length).toBeLessThan(original.length * 1.3);
  const doc = await PdfDocument.open(saved);
  // New words are appended to the page's object list, so PDFium lists them last.
  expect(extractPageText(doc, 0)).toContain('the fox');
  const fonts = pageTextObjectFonts(doc, 0);
  expect(fonts.length).toBeGreaterThan(0);
  for (const f of fonts) {
    expect(f.baseFont).toMatch(/DejaVuSans|LiberationSerif/);
    expect(f.embedded).toBe(true);
  }
  doc.dispose();

  // After saving the editor is still attached and the document is clean.
  await expect(page.getByTestId('status-bar')).not.toContainText('Modified');
  await expect(page.locator('[data-testid^="pdf-editor-run-"]').first()).toBeVisible();
});
