import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { configurePdfium } from '@/engine/pdfium/module';

const require = createRequire(import.meta.url);
const wasmPath = require.resolve('@embedpdf/pdfium/pdfium.wasm');

configurePdfium({ wasmBinary: readFileSync(wasmPath) });
