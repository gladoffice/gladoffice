// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const viteRoot = dirname(require.resolve('vite/package.json'))
// Rollup keeps every module it loads until the files are written: about 5 GiB of live heap
// (docs/spec/architecture.md, Build memory). 8 GiB since 2026-11-28; it was 12 GiB from
// 2026-11-26, when the build still loaded modules it then dropped
const heap = process.env.GLADOFFICE_BUILD_HEAP_MB ?? '8192'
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
