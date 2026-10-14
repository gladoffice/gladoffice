// SPDX-License-Identifier: Apache-2.0
// Bundles src/diagram-page.ts, the page script of the CLI's diagram renderer, for the
// browser: Mermaid, WaveDrom and the rasterizer of @gladoffice/markdown-docx/diagrams in
// one classic script. build.mjs writes it to dist/diagram-page.js; a checkout running
// the sources builds it in memory on first use (src/resources.ts).
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** @returns {Promise<{ code: string, metafile: import('esbuild').Metafile }>} */
export async function bundleDiagramPage() {
  const markdownDocx = createRequire(join(here, '..', 'markdown-docx', 'package.json'))
  const { outputFiles, metafile } = await build({
    entryPoints: [join(here, 'src', 'diagram-page.ts')],
    absWorkingDir: here,
    bundle: true,
    write: false,
    outfile: 'diagram-page.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome120',
    minify: true,
    legalComments: 'none',
    metafile: true,
    logLevel: 'warning',
    // as in apps/web/vite.config.ts: WaveDrom's renderer without its eval-based parser
    alias: {
      'wavedrom/render-any': resolve(dirname(markdownDocx.resolve('wavedrom')), 'render-any.js'),
    },
  })
  return { code: outputFiles[0].text, metafile }
}
