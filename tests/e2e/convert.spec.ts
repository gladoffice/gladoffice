import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { encodeRgbaAsPng } from '@/engine/convert';
import { extractPageText } from '@/engine/pdfium/text';
import { rasterizePage } from '@/engine/pdfium/redact';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');

function solidPng(w: number, h: number, rgb: [number, number, number]): Promise<Uint8Array> {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([...rgb, 255], i * 4);
  return encodeRgbaAsPng({ rgba, width: w, height: h });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
    w.otpPrinted = 0;
    window.print = () => {
      (window.top as unknown as Record<string, number>).otpPrinted++;
    };
  });
  await page.goto('/');
});

test('builds a PDF from images, exports images and text, prints', async ({ page }) => {
  // Images → PDF without a document open. Office conversions need the desktop app.
  await page.getByTestId('tab-convert').click();
  await expect(page.getByTestId('convert-to-word')).toBeDisabled();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('convert-from-images').click();
  await (await chooser).setFiles([
    { name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(await solidPng(200, 100, [255, 0, 0])) },
    { name: 'blue.png', mimeType: 'image/png', buffer: Buffer.from(await solidPng(100, 300, [0, 0, 255])) },
  ]);
  await expect(page.getByTestId('page-0')).toBeVisible();
  await expect(page.getByTestId('page-count')).toContainText('2');

  // To images → zip with two PNGs.
  const zipDownload = page.waitForEvent('download');
  await page.getByTestId('convert-to-images').click();
  await page.getByTestId('to-images-submit').click();
  const zip = unzipSync(new Uint8Array(readFileSync(await (await zipDownload).path())));
  expect(Object.keys(zip).sort()).toEqual(['images-1.png', 'images-2.png']);
  expect(Array.from(zip['images-1.png']!.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

  // Open the sample and extract its text.
  const chooser2 = page.waitForEvent('filechooser');
  await page.getByTestId('file-menu').click();
  await page.getByText('Open…').click();
  await (await chooser2).setFiles(sample);
  await expect(page.getByTestId('page-count')).toContainText('2');
  await page.getByTestId('convert-extract-text').click();
  await page.getByTestId('extract-text-submit').click();
  await expect(page.getByTestId('extract-text-output')).toHaveValue(/Sample page 1[\s\S]*Sample page 2/);
  await page.keyboard.press('Escape');

  // Print goes through the hidden frame.
  await page.keyboard.press('Control+p');
  await expect(page.getByTestId('print-dialog')).toBeVisible();
  await page.getByTestId('print-submit').click();
  await expect(page.getByTestId('print-frame')).toBeAttached();
  await expect.poll(() => page.evaluate(() => (window as unknown as Record<string, number>).otpPrinted)).toBe(1);
  expect(await page.frameLocator('[data-testid="print-frame"]').locator('img.page').count()).toBe(2);
});

test('OCR adds a searchable text layer in the browser', async ({ page }) => {
  test.setTimeout(180_000);
  // A "scanned" copy of the sample: both pages rasterised, no text left.
  const src = await PdfDocument.open(new Uint8Array(readFileSync(sample)));
  rasterizePage(src, 0, 150);
  rasterizePage(src, 1, 150);
  expect(extractPageText(src, 0).trim()).toBe('');
  const scanned = join(mkdtempSync(join(tmpdir(), 'otp-ocr-')), 'scanned.pdf');
  writeFileSync(scanned, src.save());
  src.dispose();

  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(scanned);
  await expect(page.getByTestId('page-0')).toBeVisible();
  await page.getByTestId('tab-convert').click();
  await page.getByTestId('convert-ocr').click();
  await page.getByTestId('ocr-submit').click();
  await expect(page.getByTestId('busy')).toBeVisible();
  await expect(page.getByTestId('busy')).toBeHidden({ timeout: 150_000 });
  await expect(page.getByTestId('status-bar')).toContainText('Modified');
  await expect(page.getByText('OCR finished: 2 page(s) processed')).toBeVisible();

  // The recognised words are searchable in the app…
  await page.keyboard.press('Control+f');
  await page.getByTestId('find-input').fill('Sample');
  await expect(page.getByTestId('find-count')).toContainText(/\d+ of \d+/);

  // …and in the saved file.
  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const saved = new Uint8Array(readFileSync(await (await download).path()));
  const doc = await PdfDocument.open(saved);
  expect(extractPageText(doc, 0)).toContain('Sample');
  expect(extractPageText(doc, 1).trim().length).toBeGreaterThan(3);
  doc.dispose();
});
