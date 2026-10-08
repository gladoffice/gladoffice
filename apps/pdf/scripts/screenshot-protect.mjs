// Dev utility: screenshots the Protect tab flow. Usage: node scripts/screenshot-protect.mjs <outDir>
import { chromium } from '@playwright/test';
import { join } from 'node:path';

const out = process.argv[2] ?? '.';
const pdf = join(process.cwd(), 'tests/e2e/fixtures/sample.pdf');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
await page.goto('http://localhost:1420/');
const chooser = page.waitForEvent('filechooser');
await page.getByTestId('welcome-open').click();
await (await chooser).setFiles(pdf);
await page.getByTestId('page-0').waitFor();
await page.getByRole('button', { name: 'Fit page' }).click();
await page.getByTestId('tab-protect').click();
const box = await page.getByTestId('page-0').boundingBox();
const s = box.width / 595;
const tx = (x) => box.x + x * s;
const ty = (y) => box.y + (842 - y) * s;

await page.getByTestId('protect-redact-text').click();
await page.mouse.move(tx(70), ty(747));
await page.mouse.down();
await page.mouse.move(tx(170), ty(747), { steps: 8 });
await page.mouse.up();
await page.getByTestId('protect-redact-area').click();
await page.mouse.move(tx(300), ty(650));
await page.mouse.down();
await page.mouse.move(tx(500), ty(600), { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(400);
await page.screenshot({ path: join(out, 'protect-marks.png') });
await page.getByTestId('protect-apply-redactions').click();
await page.waitForTimeout(200);
await page.screenshot({ path: join(out, 'protect-apply-dialog.png') });
await page.getByTestId('apply-redactions-submit').click();
await page.waitForTimeout(600);

await page.getByTestId('protect-password').click();
await page.waitForTimeout(200);
await page.screenshot({ path: join(out, 'protect-password-dialog.png') });
await page.keyboard.press('Escape');

await page.getByTestId('protect-create-id').click();
await page.getByTestId('create-id-name').fill('Ada Lovelace');
await page.getByTestId('create-id-password').fill('pw');
await page.getByTestId('create-id-confirm').fill('pw');
await page.screenshot({ path: join(out, 'protect-create-id.png') });
const dl = page.waitForEvent('download');
await page.getByTestId('create-id-submit').click();
await dl;

await page.getByTestId('protect-sign').click();
await page.mouse.move(tx(320), ty(300));
await page.mouse.down();
await page.mouse.move(tx(540), ty(230), { steps: 6 });
await page.mouse.up();
await page.getByTestId('sign-dialog').waitFor();
await page.getByTestId('sign-reason').fill('I approve this document');
await page.getByTestId('sign-certify').click();
await page.screenshot({ path: join(out, 'protect-sign-dialog.png') });
await page.getByTestId('sign-submit').click();
await page.getByTestId('signature-0').waitFor();
await page.waitForTimeout(800);
await page.screenshot({ path: join(out, 'protect-signed.png') });
await browser.close();
