import { expect, test } from '@playwright/test';
import { join } from 'node:path';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');

test('opens a PDF, renders pages, navigates and zooms', async ({ page }) => {
  // Chrome would open the native File System Access picker, which Playwright cannot
  // drive; removing it makes the app fall back to a classic <input type=file>.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
  await expect(page.getByText('Not just a viewer. The one true editor.')).toBeVisible();

  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(sample);

  await expect(page.getByTestId('page-0')).toBeVisible();
  await expect(page.getByTestId('page-count')).toHaveText(/2/);
  await expect(page.getByTestId('thumb-1')).toBeVisible();

  // The first page must have actually been painted (not all white).
  const painted = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('canvas[data-page="0"]');
    if (!c || !c.width) return false;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4) if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255) return true;
    return false;
  });
  expect(painted).toBe(true);

  await page.getByTestId('thumb-1').click();
  await expect(page.getByTestId('page-input')).toHaveValue('2');

  await page.getByTestId('zoom-in').click();
  await expect(page.getByTestId('zoom-select')).not.toHaveValue('1');

  await page.getByRole('tab', { name: 'Protect' }).click();
  await expect(page.getByText('Digital signatures')).toBeVisible();
});
