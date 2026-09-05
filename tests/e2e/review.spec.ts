import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import '../engine/helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');

test('highlights, comments, draws, signs and saves annotations', async ({ page }) => {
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
  await page.getByTestId('tab-review').click();
  const box = (await page.getByTestId('page-0').boundingBox())!;
  const s = box.width / 595;
  const tx = (x: number) => box.x + x * s;
  const ty = (y: number) => box.y + (842 - y) * s;

  // Highlight the heading by dragging across it.
  await page.getByTestId('tool-highlight').click();
  await page.mouse.move(tx(70), ty(748));
  await page.mouse.down();
  await page.mouse.move(tx(280), ty(748), { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="9"]')).toHaveCount(1);

  // A sticky note with a comment typed in the properties panel.
  await page.getByTestId('tool-note').click();
  await page.mouse.click(tx(400), ty(720));
  await expect(page.getByTestId('prop-contents')).toBeVisible();
  await page.getByTestId('prop-contents').fill('Please check this');
  await page.getByTestId('prop-contents').blur();
  await expect(page.getByTestId('comments-panel')).toContainText('Please check this');

  // A rectangle and a pencil stroke.
  await page.getByTestId('tool-rect').click();
  await page.mouse.move(tx(320), ty(600));
  await page.mouse.down();
  await page.mouse.move(tx(500), ty(450), { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="5"]')).toHaveCount(1);
  await page.getByTestId('tool-ink').click();
  await page.mouse.move(tx(100), ty(300));
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(tx(100 + i * 15), ty(300 + (i % 2) * 20));
  await page.mouse.up();
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="15"]')).toHaveCount(1);

  // Reply to the note from the comments panel.
  const noteComment = page.locator('[data-testid^="comment-0-"]', { hasText: 'Please check this' });
  await noteComment.click();
  await noteComment.getByRole('button', { name: 'Reply' }).click();
  await page.getByTestId('reply-input').fill('Done');
  await page.getByTestId('reply-submit').click();
  await expect(page.getByTestId('comments-panel')).toContainText('Done');

  // QuickSign: typed signature placed as a stamp.
  await page.getByTestId('tab-home').click();
  await page.getByTestId('home-quicksign').click();
  await page.getByTestId('quicksign-tab-type').click();
  await page.getByTestId('quicksign-typed').fill('Tom Chen');
  await page.getByTestId('quicksign-place').click();
  await page.mouse.click(tx(400), ty(200));
  await expect(page.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(1);

  // Find.
  await page.getByTestId('home-find').click();
  await page.getByTestId('find-input').fill('Sample');
  await expect(page.getByTestId('find-count')).toContainText('1 of 2');
  await page.getByTestId('find-next').click();
  await expect(page.getByTestId('find-count')).toContainText('2 of 2');

  const download = page.waitForEvent('download');
  await page.getByTestId('file-menu').click();
  await page.getByText('Save as…').click();
  const saved = new Uint8Array(readFileSync(await (await download).path()));
  const doc = await PdfDocument.open(saved);
  const list = readAnnotations(doc, 0);
  const subtypes = list.map((a) => a.subtype).sort((a, b) => a - b);
  expect(subtypes).toEqual([ANNOT.TEXT, ANNOT.TEXT, ANNOT.SQUARE, ANNOT.HIGHLIGHT, ANNOT.STAMP, ANNOT.INK].sort((a, b) => a - b));
  const note = list.find((a) => a.subtype === ANNOT.TEXT && !a.inReplyTo)!;
  expect(note.contents).toBe('Please check this');
  const reply = list.find((a) => a.inReplyTo === note.name)!;
  expect(reply.contents).toBe('Done');
  for (const a of list) if (a.subtype !== ANNOT.TEXT) expect(a.hasAppearance).toBe(true);
  doc.dispose();
});
