// SPDX-License-Identifier: Apache-2.0
/** Rebuild the inline DSP program from its WAT source; all intermediates stay in scratch. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const work = process.argv[2]
if (!work) throw new Error('usage: spectral-kernel-build.ts <scratch-directory>')
const path = join(import.meta.dirname, '../../src/synth/spectral/kernel.ts')
const source = readFileSync(path, 'utf8')
const wat = source.match(/\/\* WAT\n([\s\S]*?)\n\*\//)?.[1]
if (!wat) throw new Error('the DSP kernel has no WAT source')
mkdirSync(work, { recursive: true })
const input = join(work, 'kernels.wat')
const output = join(work, 'kernels.wasm')
writeFileSync(input, wat)
execFileSync('bunx', ['--package', 'wabt', 'wat2wasm', input, '-o', output], { stdio: 'inherit' })
const bytes = readFileSync(output)
writeFileSync(
  path,
  source.replace(
    /const wasmBase64 =\s*'[^']*'/,
    `const wasmBase64 = '${bytes.toString('base64')}'`,
  ),
)
console.log(`${bytes.length} bytes of DSP code`)
