import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { FIELD, readFields } from '@/engine/pdfium/forms';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');

test('creates, fills and exports form fields', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Fit page' }).click();
  await page.getByTestId('tab-forms').click();
  const box = (await page.getByTestId('page-0').boundingBox())!;
  const s = box.width / 595;
  const tx = (x: number) => box.x + x * s;
  const ty = (y: number) => box.y + (842 - y) * s;

  // Text field by dragging, check box by clicking.
  await page.getByTestId('field-text').click();
  await page.mouse.move(tx(72), ty(500));
  await page.mouse.down();
  await page.mouse.move(tx(300), ty(476), { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="field-0-"][data-field-type="6"]')).toHaveCount(1);
  await expect(page.getByTestId('field-properties')).toBeVisible();
  await page.getByTestId('field-name').fill('email');
  await page.getByTestId('field-name').blur();
  await expect(page.locator('[data-testid^="field-0-"]', { hasText: 'email' })).toHaveCount(1);

  await page.getByTestId('field-checkbox').click();
  await page.mouse.click(tx(72), ty(440));
  await expect(page.locator('[data-testid^="field-0-"][data-field-type="2"]')).toHaveCount(1);

  // Back to the Home tab: the fields become fillable controls.
  await page.getByTestId('tab-home').click();
  const text = page.locator('input[data-testid^="fill-0-"]').first();
  await text.fill('ada@example.org');
  await text.blur();
  await expect(page.getByTestId('status-bar')).toContainText('Modified');
  await page.locator('button[data-testid^="fill-0-"]').first().click();
  await expect(page.locator('button[data-testid^="fill-0-"][aria-pressed="true"]')).toHaveCount(1);

  // Export XFDF.
  await page.getByTestId('tab-forms').click();
  const xfdf = page.waitForEvent('download');
  await page.getByTestId('forms-export').click();
  const xml = readFileSync(await (await xfdf).path(), 'utf8');
  expect(xml).toContain('<field name="email">');
  expect(xml).toContain('<value>ada@example.org</value>');

  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const saved = new Uint8Array(readFileSync(await (await download).path()));
  const doc = await PdfDocument.open(saved);
  const fields = readFields(doc, 0);
  expect(fields.map((f) => f.type)).toEqual([FIELD.TEXTFIELD, FIELD.CHECKBOX]);
  expect(fields[0]).toMatchObject({ name: 'email', value: 'ada@example.org' });
  expect(fields[1]!.checked).toBe(true);
  doc.dispose();
});
