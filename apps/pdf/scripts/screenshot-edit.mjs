// Dev utility: screenshots edit mode on the subset-fonts fixture.
// Usage: node scripts/screenshot-edit.mjs <outDir>
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const out = process.argv[2] ?? '.';
const pdf = join(process.cwd(), 'tests/fixtures/subset-fonts.pdf');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; });
await page.goto('http://localhost:1420/');
const chooser = page.waitForEvent('filechooser');
await page.getByTestId('welcome-open').click();
await (await chooser).setFiles(pdf);
await page.getByTestId('page-0').waitFor();
await page.waitForTimeout(500);
await page.getByTestId('home-edit').click();
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, 'edit-mode.png') });
const run = page.locator('[data-testid^="pdf-editor-run-"]').first();
await run.click();
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, 'edit-selected.png') });
await page.keyboard.press('End');
await page.keyboard.type(' Edited!');
await page.waitForTimeout(1200);
await page.screenshot({ path: join(out, 'edit-typed.png') });
await browser.close();
