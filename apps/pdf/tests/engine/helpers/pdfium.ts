// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { configurePdfium } from '@/engine/pdfium/module';
import { configureSubsetWasm } from './ownOrigin';

const require = createRequire(import.meta.url);
const wasmPath = require.resolve('@embedpdf/pdfium/pdfium.wasm');

configurePdfium({ wasmBinary: readFileSync(wasmPath) });
// the editor embeds subsets made with HarfBuzz, read from the workspace
configureSubsetWasm();
