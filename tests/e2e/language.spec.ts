import { expect, test } from '@playwright/test';

test('switches to the OpenCC-generated Traditional Chinese UI and remembers it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Not just a viewer. The one true editor.')).toBeVisible();
  await page.getByTestId('file-menu').click();
  await page.getByTestId('file-language').click();
  await page.getByTestId('language-zh-TW').click();
  await expect(page.getByText('查看，更能編輯PDF')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-TW');
  await expect(page.getByTestId('welcome-open')).toContainText('開啟');
  await page.reload();
  await expect(page.getByText('查看，更能編輯PDF')).toBeVisible();
});

test.describe('Traditional Chinese browser locale', () => {
  test.use({ locale: 'zh-HK' });
  test('is picked automatically', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('查看，更能編輯PDF')).toBeVisible();
  });
});
