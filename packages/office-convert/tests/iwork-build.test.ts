// SPDX-License-Identifier: Apache-2.0
// A packaged converter (tools/lo-wasm/package.mjs, the folder GLADOFFICE_CONVERT_DIR names)
// lists in `reads` only the open-only formats (Apple, Visio, Publisher) its modules can open: the module's WebAssembly
// holds that format's import filter (docs/spec/viewers.md, More formats). Skipped without
// a packaged converter.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { ConvertModule, Manifest, OpenOnlyFormat } from '../src'

const dir = process.env.GLADOFFICE_CONVERT_DIR

const FILTERS: Record<OpenOnlyFormat, [ConvertModule, string]> = {
  pages: ['writer', 'PagesImportFilter'],
  numbers: ['calc', 'NumbersImportFilter'],
  key: ['impress', 'KeynoteImportFilter'],
  vsdx: ['impress', 'VisioImportFilter'],
  vsd: ['impress', 'VisioImportFilter'],
  pub: ['impress', 'MSPUBImportFilter'],
}

it.skipIf(!dir)('the packaged converter reads each open-only format it lists', () => {
  const manifest = JSON.parse(readFileSync(join(dir!, 'manifest.json'), 'utf8')) as Manifest
  for (const format of manifest.reads ?? []) {
    const [module, filter] = FILTERS[format]
    const folder = join(dir!, '..', manifest.modules[module]!)
    const { wasm } = JSON.parse(readFileSync(join(folder, 'parts.json'), 'utf8')) as {
      wasm: string[]
    }
    const found = wasm.some((part) => readFileSync(join(folder, part)).includes(filter))
    expect(found, `${format}: ${filter} in ${module}`).toBe(true)
  }
})
