// SPDX-License-Identifier: Apache-2.0
// Runs the TypeScript 7 compiler (the `@typescript/native` alias in the root package.json)
// with the arguments given: `node ../../tools/tsgo.mjs --noEmit` in a package's `typecheck`
// script. The alias also links its own `tsc` into node_modules/.bin next to TypeScript 6's, so
// a script must never say a bare `tsc`: this wrapper (TypeScript 7) or
// `node ../../node_modules/typescript/bin/tsc` (TypeScript 6, the two `.mjs` tool checks)
// names the compiler it means (tools/tests/tsgo.test.mjs).
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const bin = join(dirname(require.resolve('@typescript/native/package.json')), 'bin', 'tsc')
const result = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { stdio: 'inherit' })
if (result.error) {
  console.error(`Unable to run TypeScript 7: ${result.error.message}`)
  process.exit(1)
}
process.exit(result.status ?? 1)
