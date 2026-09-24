import { chromium } from '@playwright/test';
const [,, url, out, w, h, scheme] = process.argv;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: +h }, colorScheme: scheme || 'light', deviceScaleFactor: 1 });
const errors = [];
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
p.on('pageerror', (e) => errors.push(e.message));
await p.addInitScript(() => { try { localStorage.setItem('otp.site.lang', 'en'); } catch {} });
await p.goto(url, { waitUntil: 'networkidle' });
// Trigger reveal observers by scrolling through the page.
for (let y = 0; y < 12000; y += 600) { await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(120); }
await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(1800);
await p.screenshot({ path: out, fullPage: true });
console.log('errors:', JSON.stringify(errors));
await b.close();
