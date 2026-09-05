// Copies tesseract.js's worker and the LSTM core builds into public/tesseract so OCR works offline.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const out = join(process.cwd(), 'public', 'tesseract');
mkdirSync(out, { recursive: true });
const workerSrc = join(dirname(require.resolve('tesseract.js/package.json')), 'dist', 'worker.min.js');
copyFileSync(workerSrc, join(out, 'worker.min.js'));
// tesseract.js-core is a dependency of tesseract.js (not hoisted under pnpm): resolve it from there.
const fromTesseract = createRequire(workerSrc);
const coreDir = dirname(fromTesseract.resolve('tesseract.js-core/package.json'));
let n = 1;
for (const f of readdirSync(coreDir)) {
  if (/^tesseract-core(-relaxedsimd|-simd)?-lstm\.wasm\.js$/.test(f)) {
    copyFileSync(join(coreDir, f), join(out, f));
    n++;
  }
}
if (!existsSync(join(out, 'tesseract-core-lstm.wasm.js'))) throw new Error('tesseract core not found');
console.log(`tesseract assets: ${n} files → public/tesseract`);
