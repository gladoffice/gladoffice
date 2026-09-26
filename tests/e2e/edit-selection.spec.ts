import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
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

test('double-click a word, type over it, save: the file reads back in its own font', async ({ page }) => {
  let poppler = true;
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
  } catch {
    poppler = false;
  }
  test.skip(!poppler, 'needs poppler-utils');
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
  const word = await run.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent!.indexOf('complete');
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at + 2);
      range.setEnd(n, at + 3);
      const box = range.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }
    return null;
  });
  await page.mouse.dblclick(word!.x, word!.y);
  await expect.poll(() => page.evaluate(() => getSelection()!.toString())).toBe('complete');
  await page.keyboard.type('whole', { delay: 30 });
  await page.keyboard.press('Escape');

  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const file = await (await download).path();
  const text = execFileSync('pdftotext', ['-f', '1', '-l', '1', file!, '-']).toString();
  expect(text).toContain('We propose a whole identity refresh');
  const fonts = execFileSync('pdffonts', [file!]).toString();
  expect(fonts).not.toMatch(/Times|Helvetica/);
});
