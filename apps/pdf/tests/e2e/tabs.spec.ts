import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';

const sample = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'sample.pdf');
const fonts = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'subset-fonts.pdf');

async function openVia(page: Page, testId: string, file: string) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId(testId).click();
  await (await chooser).setFiles(file);
}

test.beforeEach(async ({ page }) => {
  // Fall back to <input type=file>, which Playwright can drive.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
});

test('keeps several documents open in tabs and asks before closing unsaved ones', async ({ page }) => {
  const tabs = page.getByTestId('document-tab');
  await openVia(page, 'welcome-open', sample);
  await expect(page.getByTestId('page-count')).toHaveText(/2/);
  await expect(tabs).toHaveCount(1);

  await openVia(page, 'document-tab-open', fonts);
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('page-count')).toHaveText(/1/);

  // Change the second document, then switch away and back: the change and the dirty mark stay.
  await page.getByRole('tab', { name: 'Page Layout' }).click();
  await page.getByTestId('layout-rotate').click();
  await page.getByTestId('rotate-right').click();
  await expect(tabs.nth(1).getByTestId('document-tab-dirty')).toBeVisible();

  await tabs.nth(0).click();
  await expect(page.getByTestId('page-count')).toHaveText(/2/);
  await expect(tabs.nth(0).getByTestId('document-tab-dirty')).toHaveCount(0);
  await page.keyboard.press('Control+Tab');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('page-count')).toHaveText(/1/);

  // Closing the unsaved tab asks first; Cancel keeps it.
  await tabs.nth(1).getByTestId('document-tab-close').click();
  await expect(page.getByTestId('unsaved-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(tabs).toHaveCount(2);

  // A clean tab closes without asking.
  await tabs.nth(0).getByTestId('document-tab-close').click();
  await expect(page.getByTestId('unsaved-dialog')).toHaveCount(0);
  await expect(tabs).toHaveCount(1);
  await expect(page.getByTestId('document-tab-name')).toHaveText('subset-fonts.pdf');

  // Discarding closes the last tab and returns to the welcome screen.
  await page.getByTestId('document-tab-close').click();
  await page.getByTestId('unsaved-discard').click();
  await expect(page.getByTestId('document-tabs')).toHaveCount(0);
  await expect(page.getByTestId('welcome-open')).toBeVisible();
});

test('warns before leaving the page with unsaved changes', async ({ page }) => {
  await openVia(page, 'welcome-open', sample);
  await expect(page.getByTestId('page-count')).toHaveText(/2/);
  // A clean document leaves without a prompt…
  const clean = await page.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(clean).toBe(false);
  await page.getByRole('tab', { name: 'Page Layout' }).click();
  await page.getByTestId('layout-rotate').click();
  await page.getByTestId('rotate-right').click();
  await expect(page.getByTestId('document-tab-dirty')).toBeVisible();
  // …an edited one asks.
  const dirty = await page.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(dirty).toBe(true);
});
