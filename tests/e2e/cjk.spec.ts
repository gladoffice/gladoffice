import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

const fixture = join(process.cwd(), 'tests/fixtures/subset-fonts.pdf');

async function openForEditing(page: Page) {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(fixture);
  await page.getByTestId('home-edit').click();
  const run = page.locator('[data-testid^="pdf-editor-run-"]').first();
  await expect(run).toContainText('quick brown fox');
  await run.click();
  await page.keyboard.press('End');
}

async function saveText(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…', { exact: true }).click();
  const file = await download;
  const doc = await PdfDocument.open(new Uint8Array(readFileSync(await file.path())));
  try { return extractPageText(doc, 0); } finally { doc.dispose(); }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
});

test('loads the shipped CJK font on first input, saves Chinese, and reuses its cache after reload', async ({ page }) => {
  test.setTimeout(120_000);
  await openForEditing(page);
  const font = page.waitForResponse('**/fonts/NotoSansSC-Regular.ttf');
  await page.keyboard.insertText(' 中文测试');
  expect((await font).ok()).toBe(true);
  await expect(page.getByTestId('busy')).toHaveCount(0);
  await expect(page.getByTestId('error-dialog')).toHaveCount(0);
  expect(await saveText(page)).toContain('中文测试');

  let networkRequests = 0;
  await page.route('**/fonts/NotoSansSC-Regular.ttf', (route) => {
    networkRequests++;
    return route.abort();
  });
  await openForEditing(page);
  await page.keyboard.insertText(' 日本語');
  await expect(page.getByTestId('busy')).toHaveCount(0);
  expect(await saveText(page)).toContain('日本語');
  expect(networkRequests).toBe(0);
});

test('reports a cold font download failure and keeps the original text', async ({ page }) => {
  await page.route('**/fonts/NotoSansSC-Regular.ttf', (route) => route.abort());
  await openForEditing(page);
  await page.keyboard.insertText(' 中文测试');
  await expect(page.getByTestId('error-dialog')).toBeVisible();
  await expect(page.getByTestId('error-dialog')).toContainText('The edit was not applied');
  await expect(page.getByTestId('status-bar')).not.toContainText('Modified');
  await expect(page.locator('[data-testid^="pdf-editor-run-"]').first()).toContainText('lazy dog.');
});
