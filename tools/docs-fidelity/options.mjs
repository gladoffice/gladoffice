// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { TMP } from './paths.mjs'

export function parseRunOptions(argv = process.argv.slice(2)) {
  const { values: args, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      manifest: { type: 'string', default: join(TMP, 'office-corpus/MANIFEST.tsv') },
      dir: { type: 'string', multiple: true },
      confidence: { type: 'string', default: 'high' },
      flag: { type: 'string', multiple: true },
      sample: { type: 'string' },
      seed: { type: 'string', default: '1' },
      limit: { type: 'string' },
      'max-bytes': { type: 'string' },
      out: { type: 'string', default: join(TMP, 'docs-fidelity/run') },
      images: { type: 'string', default: 'worst' },
      'retry-errors': { type: 'boolean', default: false },
      'keep-work': { type: 'boolean', default: false },
      'no-report': { type: 'boolean', default: false },
      worst: { type: 'string', default: '40' },
      url: { type: 'string', default: 'http://127.0.0.1:4179/' },
      'word-pdfs': { type: 'string' },
      'font-hinting': { type: 'string', default: 'full' },
      workers: { type: 'string', default: '1' },
      timeout: { type: 'string', default: '240' },
      dpi: { type: 'string', default: '96' },
      'max-pages': { type: 'string', default: '30' },
      nice: { type: 'string', default: '10' },
      help: { type: 'boolean', default: false },
    },
  })
  const fontHinting = args['font-hinting']
  if (fontHinting !== 'full' && fontHinting !== 'none') {
    throw new Error(`--font-hinting must be full or none (got ${JSON.stringify(fontHinting)})`)
  }
  return {
    args,
    positionals,
    fontHinting,
    launchOptions: { headless: true, args: [`--font-render-hinting=${fontHinting}`] },
  }
}
