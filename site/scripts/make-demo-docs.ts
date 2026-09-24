/**
 * Builds the demo PDFs used for the website screenshots (committed in site/demo/):
 *   proposal.pdf  two pages rendered by Chromium, so the text uses genuine subset fonts
 *                 (static Geist headings from node_modules, Noto Serif body from the system)
 *   expenses.pdf  a form: Chromium artwork, AcroForm fields added with the app's engine,
 *                 plus a calculation script (total) and a validation script (nights).
 * Usage: pnpm exec tsx site/scripts/make-demo-docs.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { configurePdfium } from '@/engine/pdfium/module';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, FIELD_FLAG } from '@/engine/pdfium/forms';
import { get, rewriteCanonicalPdf, set, type Value } from '@/engine/pdfdoc/compact';

const require = createRequire(import.meta.url);
configurePdfium({ wasmBinary: readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm')) });
const demo = (name: string) => fileURLToPath(new URL(`../demo/${name}`, import.meta.url));

const PX_TO_PT = 0.75; // Chromium prints 96 CSS px per inch; PDF uses 72 pt.
const PAGE_HEIGHT_PT = 841.89;

const browser = await chromium.launch();
async function render(html: string) {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(demo(html)).href);
  await page.evaluate(() => document.fonts.ready);
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-field]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { name: el.dataset.field!, left: r.left, top: r.top, width: r.width, height: r.height };
    }),
  );
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.close();
  return { pdf: new Uint8Array(pdf), boxes };
}

const proposal = await render('proposal.html');
writeFileSync(demo('proposal.pdf'), proposal.pdf);

const expenses = await render('expenses.html');
await browser.close();

const SCRIPTS: Record<string, { calculate?: string; validate?: string }> = {
  total: {
    calculate: [
      'var sum = 0;',
      '["fares", "hotel", "meals", "local"].forEach(function (name) {',
      '  sum += AFMakeNumber(this.getField(name).value) || 0;',
      '}, this);',
      'event.value = sum ? util.printf("%,0.2f", sum) : "";',
    ].join('\n'),
  },
  nights: { validate: 'AFRange_Validate(true, 1, true, 30);' },
};

const doc = await PdfDocument.open(expenses.pdf);
for (const box of expenses.boxes) {
  const inset = 2;
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: box.name,
    rect: {
      left: box.left * PX_TO_PT + inset,
      right: (box.left + box.width) * PX_TO_PT - inset,
      top: PAGE_HEIGHT_PT - box.top * PX_TO_PT - inset,
      bottom: PAGE_HEIGHT_PT - (box.top + box.height) * PX_TO_PT + inset,
    },
    fontSize: 11,
    borderColor: null,
    backgroundColor: null,
    flags: box.name === 'total' ? FIELD_FLAG.READONLY : 0,
  });
}
const saved = doc.save();
doc.dispose();

const atom = (raw: string): Value => ({ kind: 'atom', raw });
const pdfString = (s: string) => `(${s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/\n/g, '\\n')})`;
const js = (code: string): Value => ({ kind: 'dict', pairs: [{ key: '/S', value: atom('/JavaScript') }, { key: '/JS', value: atom(pdfString(code)) }] });

const withScripts = rewriteCanonicalPdf(saved, {
  mutate(pdf) {
    const byName = new Map<string, number>();
    for (const num of pdf.numbers) {
      const t = get(pdf.object(num).value, 'T');
      if (t?.kind === 'atom' && t.raw.startsWith('(')) byName.set(t.raw.slice(1, -1), num);
    }
    for (const [name, scripts] of Object.entries(SCRIPTS)) {
      const num = byName.get(name);
      if (!num) throw new Error(`field ${name} not found`);
      const aa: Value = { kind: 'dict', pairs: [] };
      if (scripts.calculate) aa.pairs.push({ key: '/C', value: js(scripts.calculate) });
      if (scripts.validate) aa.pairs.push({ key: '/V', value: js(scripts.validate) });
      set(pdf.object(num).value, 'AA', aa);
    }
    const root = get(pdf.trailer, 'Root');
    const catalog = root?.kind === 'ref' ? pdf.object(root.num).value : root!;
    const acroRef = get(catalog, 'AcroForm');
    const acroForm = acroRef?.kind === 'ref' ? pdf.object(acroRef.num).value : acroRef!;
    set(acroForm, 'CO', { kind: 'array', items: [{ kind: 'ref', num: byName.get('total')!, gen: 0 }] });
  },
});
writeFileSync(demo('expenses.pdf'), withScripts);
console.log('wrote site/demo/proposal.pdf and site/demo/expenses.pdf');
