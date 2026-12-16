// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync, type BuildOptions } from 'esbuild'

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
const BROWSER = fileURLToPath(new URL('../../../packages/html2docx/src/browser/', import.meta.url))
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * html2docx's in-page extractor is plain JavaScript its converter injects as strings
 * (evaluated by a browser it drives). The content origin's `html2docx` page allows scripts
 * by hash only, so the build turns the same sources into code: `extractIR()` and
 * `installHelpers()`, which installs the `__html2docx*` globals.
 */
export function html2docxExtractorModule(): string {
  const read = (file: string) => readFileSync(resolve(BROWSER, file), 'utf8')
  return [
    '// html2docx (Apache-2.0) in-page extractor, assembled by apps/web/config/html2docx-extractor.ts.',
    `export function installHelpers() {\n${HELPERS.map(read).join('\n')}\n}`,
    `export function extractIR() {\n${BODY.map(read).join('\n')}\n}`,
  ].join('\n')
}

const COMMON: BuildOptions = {
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  logLevel: 'silent',
  absWorkingDir: WEB,
}

let scripts: [string, string] | undefined

/**
 * The `html2docx` page's two scripts (apps/web/config/usercontent.ts): html2canvas as
 * `gladofficeHtml2canvas`, then the converter (src/html2docx-page.ts) as
 * `gladofficeHtml2docx.answer`. html2docx imports its in-page sources as text (`?raw`,
 * a Vite feature), which esbuild reads by the `.js` loader; so the converter's bundle loads
 * `.js` as text, takes html2canvas from the first script, and may hold no other `.js` file.
 */
export function html2docxPageScripts(): [string, string] {
  if (scripts) return scripts
  const canvas = buildSync({
    ...COMMON,
    stdin: {
      contents: "import h from 'html2canvas'\nexport default h",
      resolveDir: WEB,
    },
    globalName: 'gladofficeHtml2canvas',
  })
  const converter = buildSync({
    ...COMMON,
    stdin: {
      contents: [
        "import { answerParent } from './src/html2docx-page'",
        html2docxExtractorModule().replace(/^export function /gm, 'function '),
        'export const answer = (data) =>',
        '  answerParent(data, { html2canvas: gladofficeHtml2canvas.default, extractIR, installHelpers })',
      ].join('\n'),
      resolveDir: WEB,
      loader: 'ts',
    },
    globalName: 'gladofficeHtml2docx',
    loader: { '.js': 'text' },
    metafile: true,
  })
  const code = Object.keys(converter.metafile!.inputs)
    .map((input) => input.replace(/\?raw$/, ''))
    .filter((input) => input.endsWith('.js'))
    .filter((input) => !resolve(WEB, input).startsWith(BROWSER.replace(/[\\/]$/, '') + sep))
  if (code.length) throw new Error(`html2docx page: read as text, not code: ${code.join(', ')}`)
  scripts = [canvas.outputFiles![0]!.text.trim(), converter.outputFiles![0]!.text.trim()]
  return scripts
}
