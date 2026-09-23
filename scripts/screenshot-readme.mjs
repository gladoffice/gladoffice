// Dev utility: the README screenshots. Usage: pnpm dev (port 1420), then node scripts/screenshot-readme.mjs
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const out = join(process.cwd(), 'docs/screenshots');
const fixtures = join(process.cwd(), 'tests/e2e/fixtures');
const browser = await chromium.launch();

async function session(lng) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
  await page.addInitScript((l) => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
    localStorage.setItem('otp.language', l);
  }, lng);
  await page.goto('http://localhost:1420/');
  for (const [testId, file] of [['welcome-open', 'subset-fonts.pdf'], ['document-tab-open', 'form-scripts.pdf'], ['document-tab-open', 'sample.pdf']]) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId(testId).click();
    await (await chooser).setFiles(join(fixtures, file));
    await page.getByTestId('page-0').waitFor();
  }
  await page.getByTestId('document-tab').first().click();
  await page.waitForTimeout(800);
  return page;
}

const en = await session('en');
await en.getByRole('button', { name: 'Edit', exact: true }).click();
await en.waitForTimeout(1500);
await en.getByText('Bold headline text').first().click().catch(() => {});
await en.waitForTimeout(500);
await en.screenshot({ path: join(out, 'editor.png') });
await en.keyboard.press('Escape');
await en.getByTestId('document-tab').nth(1).click();
await en.getByTestId('tab-forms').click();
await en.getByTestId('forms-scripts').click();
await en.getByTestId('tab-home').click();
await en.getByTestId('fill-0-0').fill('40');
await en.getByTestId('fill-0-0').press('Enter');
await en.waitForFunction(() => document.querySelector('[data-testid="fill-0-2"]')?.value === '43');
await en.waitForTimeout(500);
await en.screenshot({ path: join(out, 'forms.png') });
const zh = await session('zh-CN');
await zh.getByTestId('tab-review').click();
await zh.waitForTimeout(500);
await zh.screenshot({ path: join(out, 'chinese.png') });
await browser.close();
