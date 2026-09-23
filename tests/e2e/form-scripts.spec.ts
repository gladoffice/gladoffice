import { expect, test } from '@playwright/test';
import { join } from 'node:path';

const form = join(process.cwd(), 'tests', 'e2e', 'fixtures', 'form-scripts.pdf');
// Field order in the fixture: a, b, total, double, age (annotation indices 0–4 on page 0).
const field = (i: number) => `fill-0-${i}`;

test('runs calculation and validation scripts in the sandbox worker once enabled', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(form);
  await expect(page.getByTestId(field(0))).toHaveValue('2');

  // Off by default: filling works, nothing is calculated, a hint explains why.
  await page.getByTestId(field(0)).fill('10');
  await page.getByTestId(field(0)).press('Enter');
  await expect(page.getByText('This form has calculation or validation scripts.', { exact: false })).toBeVisible();
  await expect(page.getByTestId(field(2))).toHaveValue('');

  await page.getByRole('tab', { name: 'Forms' }).click();
  await page.getByTestId('forms-scripts').click();
  await expect(page.getByTestId('forms-scripts')).toHaveAttribute('aria-pressed', 'true');
  // The Forms tab shows fields in design mode; fill them from Home.
  await page.getByRole('tab', { name: 'Home' }).click();

  await page.getByTestId(field(1)).fill('5');
  await page.getByTestId(field(1)).press('Enter');
  await expect(page.getByTestId(field(2))).toHaveValue('15');
  await expect(page.getByTestId(field(3))).toHaveValue('30');

  // Validation: rejected value is explained and the control goes back to the stored value.
  await page.getByTestId(field(4)).fill('150');
  await page.getByTestId(field(4)).press('Enter');
  await expect(page.getByText('The value must be between 0 and 120.')).toBeVisible();
  await expect(page.getByTestId(field(4))).toHaveValue('');
});
