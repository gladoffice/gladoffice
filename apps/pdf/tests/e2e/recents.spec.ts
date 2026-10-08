import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test('reopens a locally stored recent file after reload without file handles and clears it', async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showOpenFilePicker');
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(join(process.cwd(), 'tests/e2e/fixtures/sample.pdf'));
  await expect(page.getByTestId('page-0')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('gladoffice-pdf');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<boolean>((resolve) => {
        const request = db.transaction('recents').objectStore('recents').get('list');
        request.onsuccess = () => resolve(!!request.result?.[0]?.snapshot?.length);
      });
    } finally { db.close(); }
  })).toBe(true);
  await page.reload();
  await page.getByTestId('welcome-recents').getByRole('button', { name: 'sample.pdf' }).click();
  await expect(page.getByTestId('page-0')).toBeVisible();
  await expect(page.getByTestId('page-count')).toContainText('2');
  await page.getByTestId('file-menu').click();
  await page.getByTestId('file-recent').hover();
  await page.getByText('Clear list', { exact: true }).click();
  await page.getByTestId('file-menu').click();
  await page.getByTestId('file-recent').hover();
  await expect(page.getByText('No recent files', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('welcome-open')).toBeVisible();
  await expect(page.getByTestId('welcome-recents')).toHaveCount(0);
});
