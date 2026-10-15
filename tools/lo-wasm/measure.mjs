// SPDX-License-Identifier: Apache-2.0
// Measure the actual HTTP files separately: chunk boundaries affect Brotli sizes.
// Usage: node tools/lo-wasm/measure.mjs /path/to/convert [writer impress calc]
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'

const compress = promisify(brotliCompress)

const root = process.argv[2]
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
for (const [name, path] of Object.entries(manifest.modules)) {
  if (process.argv.length > 3 && !process.argv.slice(3).includes(name)) continue
  const dir = join(root, basename(path))
  const parts = JSON.parse(readFileSync(join(dir, 'parts.json'), 'utf8'))
  const row = { module: name, raw: 0, brotli: 0, wasm: 0, data: 0, glue: 0 }
  await Promise.all(
    [
      ...parts.wasm,
      'soffice.data',
      'soffice.data.js.metadata',
      'soffice.js',
      'runner.html',
      'runner.js',
      'convert.js',
      'parts.json',
    ].map(async (file) => {
      const bytes = readFileSync(join(dir, file))
      const size = (
        await compress(bytes, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
        })
      ).length
      row.raw += bytes.length
      row.brotli += size
      row[file.endsWith('.wasm') ? 'wasm' : file === 'soffice.data' ? 'data' : 'glue'] += size
    }),
  )
  console.log(JSON.stringify(row))
}
