// Dev utility: screenshots the newer dialogs, the tab bar and the Forms ribbon in every UI
// language at a desktop and a small window size.
// Usage: pnpm dev (port 1420), then node scripts/screenshot-dialogs.mjs <outDir>
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const out = process.argv[2] ?? '.';
const sample = join(process.cwd(), 'tests/e2e/fixtures/sample.pdf');
const form = join(process.cwd(), 'tests/e2e/fixtures/form-scripts.pdf');
const DIALOGS = ['compare', 'bates', 'measure', 'batch', 'html', 'trust', 'compress', 'protect'];
const SIZES = { desktop: { width: 1280, height: 800 }, small: { width: 800, height: 560 } };
const browser = await chromium.launch();
for (const lng of ['en', 'fr', 'zh-CN', 'zh-TW']) {
  for (const [size, viewport] of Object.entries(SIZES)) {
    const page = await browser.newPage({ viewport });
    await page.addInitScript((l) => {
      delete window.showOpenFilePicker;
      delete window.showSaveFilePicker;
      localStorage.setItem('otp.language', l);
    }, lng);
    await page.goto('http://localhost:1420/');
    for (const [testId, file] of [['welcome-open', sample], ['document-tab-open', form]]) {
      const chooser = page.waitForEvent('filechooser');
      await page.getByTestId(testId).click();
      await (await chooser).setFiles(file);
      await page.getByTestId('page-0').waitFor();
    }
    await page.getByTestId('tab-forms').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(out, `${lng}-${size}-forms.png`) });
    await page.getByTestId('tab-home').click();
    for (const kind of DIALOGS) {
      await page.evaluate((k) => window.__otp.uiStore.getState().openDialog(k), kind);
      await page.waitForTimeout(350);
      await page.screenshot({ path: join(out, `${lng}-${size}-${kind}.png`) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
    await page.close();
  }
}
await browser.close();
