// Dev utility: screenshots the running dev server (welcome + document view).
// Usage: node scripts/screenshot.mjs <outDir> [pdfPath]
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const out = process.argv[2] ?? '.';
const rest = process.argv.slice(3);
const pdf = rest[0]?.endsWith('.pdf') ? rest.shift() : join(process.cwd(), 'tests/e2e/fixtures/sample.pdf');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
await page.goto('http://localhost:1420/');
await page.screenshot({ path: join(out, 'welcome.png') });
const chooser = page.waitForEvent('filechooser');
await page.getByTestId('welcome-open').click();
await (await chooser).setFiles(pdf);
await page.getByTestId('page-0').waitFor();
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, 'doc.png') });
for (const tab of rest) {
  await page.getByTestId(`tab-${tab}`).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, `tab-${tab}.png`) });
}
await browser.close();
