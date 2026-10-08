// Captures the website screenshots from the real app (no mock-ups), in every site language.
// Usage: `pnpm dev` (port 1420) in one terminal, then `node site/scripts/capture.mjs`,
// then `python3 site/scripts/optimize-shots.py` to write the committed WebP files.
// Raw PNGs go to site/.shots/ (git-ignored).
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}.shots/`;
mkdirSync(out, { recursive: true });
const demo = (f) => `${root}demo/${f}`;
const LANGS = ['en', 'fr', 'zh-CN', 'zh-TW'];

const browser = await chromium.launch();

async function open(lng) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.addInitScript((l) => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
    localStorage.setItem('otp.language', l);
  }, lng);
  await page.goto('http://localhost:1420/');
  for (const [testId, file] of [['welcome-open', 'proposal.pdf'], ['document-tab-open', 'expenses.pdf']]) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId(testId).click();
    await (await chooser).setFiles(demo(file));
    await page.getByTestId('page-0').waitFor();
  }
  return page;
}

const view = (page, fn) => page.evaluate(fn);
const settle = (page, ms = 700) => page.waitForTimeout(ms);

/** Replace `from` with `to` inside the text run being edited: a real keyboard edit. */
async function editRun(page, contains, from, to) {
  await page.locator('[data-testid^="pdf-editor-run-"]', { hasText: contains }).first().click();
  await settle(page, 300);
  const found = await page.evaluate((needle) => {
    const host = document.activeElement;
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent.indexOf(needle);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at);
      range.setEnd(n, at + needle.length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      return true;
    }
    return false;
  }, from);
  if (!found) throw new Error(`"${from}" not found in the edited run`);
  await page.keyboard.type(to);
  await page.keyboard.press('Escape');
  await settle(page, 400);
}

/** Page-space helper: PDF points measured from the page's top-left corner. */
async function pagePoint(page, index) {
  const box = await page.getByTestId(`page-${index}`).boundingBox();
  const s = box.width / 595.28;
  return { box, at: (x, y) => [box.x + x * s, box.y + y * s] };
}

async function drag(page, [x1, y1], [x2, y2]) {
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 12 });
  await page.mouse.up();
}

const tab = (page, name) => page.getByTestId(`tab-${name}`).click();
const docTab = (page, i) => page.getByTestId('document-tab').nth(i).click();
const NOTE = { en: 'Can we start in week 2 instead?', fr: 'Peut-on commencer en semaine 2 ?', 'zh-CN': '能否从第 2 周开始？', 'zh-TW': '能否從第 2 週開始？' };

for (const lng of LANGS) {
  const page = await open(lng);

  // Edit: the invoice page, framed whole, with the edited line selected.
  await docTab(page, 0);
  await page.getByTestId('thumb-1').click();
  await page.getByTestId('home-edit').click();
  await page.locator('[data-testid^="pdf-editor-run-"]').first().waitFor();
  await view(page, () => { const v = window.__otp.viewStore.getState(); v.setZoom(1.25); v.goToPage(1); });
  await settle(page, 800);
  await editRun(page, 'Payment is due', '30', '14');
  await page.locator('[data-testid^="pdf-editor-run-"]', { hasText: 'Payment is due' }).first().click();
  await page.keyboard.press('Escape');
  await settle(page, 600);
  await page.screenshot({ path: `${out}edit-${lng}.png` });
  if (lng === 'en') {
    // The edited file, for the before/after renders made with Poppler (another viewer).
    const download = page.waitForEvent('download');
    await page.getByTestId('file-menu').click();
    await page.getByText('Save as…').click();
    await (await download).saveAs(demo('proposal-edited.pdf'));
  }

  // Forms: scripts on, the claim filled in; the total comes from the form's own script.
  await docTab(page, 1);
  await view(page, () => window.__otp.viewStore.getState().setZoomMode('fit-page'));
  await settle(page, 400);
  await tab(page, 'forms');
  await page.getByTestId('forms-scripts').click();
  await tab(page, 'home');
  const values = { name: 'Priya Raman', trip: 'Supplier visit, Lyon', nights: '3', centre: 'MKT-204', fares: '186.40', hotel: '372.00', meals: '96.50', local: '31.20' };
  const fields = page.locator('[data-testid^="fill-0-"]');
  for (let i = 0, n = await fields.count(); i < n; i++) {
    const field = fields.nth(i);
    const name = await field.getAttribute('title');
    if (name && values[name] !== undefined) {
      await field.fill(values[name]);
      await field.press('Enter');
      await settle(page, 250);
    }
  }
  await settle(page);
  await page.screenshot({ path: `${out}forms-${lng}.png` });
  if (lng === 'en') {
    const { box } = await pagePoint(page, 0);
    await page.screenshot({ path: `${out}forms-page.png`, clip: { x: box.x, y: box.y + box.height * 0.02, width: box.width, height: box.height * 0.68 } });
  }

  // Review: a highlight and a sticky note on the proposal's first page, comments panel open.
  await docTab(page, 0);
  await tab(page, 'home');
  await page.getByTestId('thumb-0').click();
  await tab(page, 'review');
  // A markup tool leaves edit mode, which closes the Properties panel and re-lays out
  // the page: measure only after that.
  await page.getByTestId('tool-highlight').click();
  await settle(page);
  let p = await pagePoint(page, 0);
  await drag(page, p.at(152, 256), p.at(310, 256)); // "complete identity refresh:" (pdftotext -bbox)
  await page.getByTestId('tool-note').click();
  await page.mouse.click(...p.at(330, 238));
  await page.getByTestId('prop-contents').fill(NOTE[lng]);
  await page.getByTestId('prop-contents').blur();
  await page.keyboard.press('Escape');
  await settle(page);
  if (lng === 'en') {
    p = await pagePoint(page, 0);
    await page.screenshot({ path: `${out}review-page.png`, clip: { x: p.box.x, y: p.box.y + p.box.height * 0.17, width: p.box.width, height: p.box.height * 0.26 } });
  }
  await view(page, () => window.__otp.viewStore.getState().setLeftPanel('comments'));
  await settle(page);
  await page.screenshot({ path: `${out}review-${lng}.png` });
  await view(page, () => window.__otp.viewStore.getState().setLeftPanel('pages'));
  await settle(page, 400);

  // Page layout: the Pages panel with the second page selected.
  await tab(page, 'layout');
  await page.getByTestId('thumb-1').click();
  await settle(page);
  await page.screenshot({ path: `${out}layout-${lng}.png` });

  // Convert: the conversion tools over the proposal.
  await tab(page, 'convert');
  await page.getByTestId('thumb-0').click();
  await settle(page);
  await page.screenshot({ path: `${out}convert-${lng}.png` });

  // Protect: an area redaction marked over the bank details on page 2.
  await tab(page, 'protect');
  await page.getByTestId('thumb-1').click();
  await settle(page);
  await page.getByTestId('protect-redact-area').click();
  await settle(page);
  p = await pagePoint(page, 1);
  await drag(page, p.at(78, 482), p.at(402, 504)); // "Bank: … 41780236." (pdftotext -bbox)
  await settle(page);
  await page.screenshot({ path: `${out}protect-${lng}.png` });

  await page.close();
}
await browser.close();
console.log(`screenshots in ${out}`);
