// SPDX-License-Identifier: Apache-2.0
/** Rebuild glint.wasm with binaryen@123.0.0, installed outside the application.
 * Usage: node apps/music/scripts/prepare-mp3.mjs /path/to/binaryen/index.js
 * This development tool is never imported by the editor or its Workers.
 */
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { default: binaryen } = await import(pathToFileURL(resolve(process.argv[2])).href)
const revision = '77738f3ed9b15f627196cc5bbd7f6406814ba2fb'
const response = await fetch(
  `https://raw.githubusercontent.com/CrispStrobe/glint/${revision}/bindings/wasm/glint.wasm`,
)
if (!response.ok) throw new Error(`Could not fetch glint: ${response.status}`)
const module = binaryen.readBinary(new Uint8Array(await response.arrayBuffer()))
module.setFeatures(
  binaryen.Features.BulkMemory |
    binaryen.Features.BulkMemoryOpt |
    binaryen.Features.MutableGlobals |
    binaryen.Features.NontrappingFPToInt |
    binaryen.Features.SignExt,
)
const encode = binaryen.getExportInfo(module.getExport('t')).value
const info = binaryen.getFunctionInfo(module.getFunction(encode))
module.removeFunction(encode)
// Fix the format argument to MP3 before optimization: AAC and Opus become unreachable.
module.addFunction(
  encode,
  info.params,
  info.results,
  info.vars,
  module.block(null, [module.local.set(4, module.i32.const(0)), info.body], info.results),
)
for (const name of ['p', 'q', 'r', 's', 'u', 'v', 'w', 'x', 'y']) module.removeExport(name)
binaryen.setOptimizeLevel(3)
binaryen.setShrinkLevel(2)
module.optimize()
module.runPasses(['remove-unused-module-elements'])
if (!module.validate()) throw new Error('Invalid optimized MP3 encoder')
writeFileSync(new URL('../src/glint.wasm', import.meta.url), module.emitBinary())
module.dispose()
// Binaryen's internal worker pool may keep Node alive after the output is written.
process.exit(0)
