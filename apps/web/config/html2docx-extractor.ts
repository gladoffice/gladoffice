// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

export const HTML2DOCX_EXTRACTOR = 'virtual:html2docx-extractor'
const ID = `\0${HTML2DOCX_EXTRACTOR}`

// The order of packages/html2docx/src/extract.ts: the extractor's body slices, then the
// helper scripts it calls into.
const BODY = [
  'core/styles.js',
  'core/runs-screenshots.js',
  'core/tables-lists.js',
  'core/layouts-controls.js',
  'core/decorators.js',
  'core/classifier.js',
  'core/paragraphs-document.js',
]
const HELPERS = ['table.js', 'forms-media.js', 'visual-effects.js', 'pages.js']

/**
 * html2docx's in-page extractor is plain JavaScript its converter injects as strings
 * (evaluated by a browser it drives). The app's CSP forbids eval, so for the page that
 * converts HTML to Word (src/html2docx-host.ts) the build turns the same sources into
 * code: `extractIR()` and `installHelpers()`, which installs the `__html2docx*` globals.
 */
export function html2docxExtractorModule(): string {
  const browser = new URL('../../../packages/html2docx/src/browser/', import.meta.url)
  const read = (file: string) => readFileSync(fileURLToPath(new URL(file, browser)), 'utf8')
  return [
    '// html2docx (Apache-2.0) in-page extractor, assembled by apps/web/config/html2docx-extractor.ts.',
    `export function installHelpers() {\n${HELPERS.map(read).join('\n')}\n}`,
    `export function extractIR() {\n${BODY.map(read).join('\n')}\n}`,
  ].join('\n')
}

export function html2docxExtractor(): Plugin {
  return {
    name: 'gladoffice-html2docx-extractor',
    resolveId: (id) => (id === HTML2DOCX_EXTRACTOR ? ID : undefined),
    load: (id) => (id === ID ? html2docxExtractorModule() : undefined),
  }
}
