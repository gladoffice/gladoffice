// Dev utility: screenshots the ribbon tabs in each UI language. Usage: node scripts/screenshot-locales.mjs <outDir>
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const out = process.argv[2] ?? '.';
const pdf = join(process.cwd(), 'tests/e2e/fixtures/sample.pdf');
const browser = await chromium.launch({ channel: 'chrome' });
for (const lng of ['fr', 'zh-CN']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript((l) => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
    localStorage.setItem('otp.language', l);
  }, lng);
  await page.goto('http://localhost:1420/');
  await page.screenshot({ path: join(out, `locale-${lng}-welcome.png`) });
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('welcome-open').click();
  await (await chooser).setFiles(pdf);
  await page.getByTestId('page-0').waitFor();
  for (const tab of ['home', 'convert', 'review', 'forms', 'protect', 'layout']) {
    await page.getByTestId(`tab-${tab}`).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(out, `locale-${lng}-${tab}.png`), clip: { x: 0, y: 0, width: 1280, height: 130 } });
  }
  await page.getByTestId('file-menu').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, `locale-${lng}-file.png`), clip: { x: 0, y: 0, width: 640, height: 480 } });
  await page.close();
}
await browser.close();
