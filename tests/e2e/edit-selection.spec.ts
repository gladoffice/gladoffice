import { expect, test } from '@playwright/test';
import { join } from 'node:path';

// The edit box's text is transparent over the rendered page, so its selection highlight
// is the only sign that text is selected.
test('a selection inside an untouched line is visible', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(join(process.cwd(), 'tests', 'fixtures', 'chromium-subset.pdf'));
  await page.getByTestId('home-edit').click();
  const run = page.locator('[data-testid^="pdf-editor-run-"]', { hasText: 'We propose' }).first();
  await run.click({ position: { x: 4, y: 4 } });
  const background = await run.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    return getComputedStyle(el.querySelector('[data-pdf-editor-token]') ?? el, '::selection').backgroundColor;
  });
  expect(background).not.toMatch(/^(rgba\(0, 0, 0, 0\)|transparent)$/);
});
