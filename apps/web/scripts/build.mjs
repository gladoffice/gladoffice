// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const viteRoot = dirname(require.resolve('vite/package.json'))
const heap = process.env.GLADOFFICE_BUILD_HEAP_MB ?? '4096'
if (!/^\d+$/.test(heap) || Number(heap) < 256) {
  throw new Error('GLADOFFICE_BUILD_HEAP_MB must be a positive memory limit of at least 256 MiB.')
}
const result = spawnSync(
  process.execPath,
  [
    `--max-old-space-size=${heap}`,
    resolve(viteRoot, 'bin/vite.js'),
    'build',
    '--config',
    resolve(appRoot, 'vite.config.ts'),
    ...process.argv.slice(2),
  ],
  { cwd: appRoot, stdio: 'inherit', env: process.env },
)
if (result.error) throw result.error
if (result.signal) console.error(`The browser build was interrupted by ${result.signal}.`)
process.exitCode = result.status ?? 1
