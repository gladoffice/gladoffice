// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const viteRoot = dirname(require.resolve('vite/package.json'))
// Rollup keeps every module it loads until the files are written, 6.5 GiB of live heap
// (docs/spec/architecture.md, Build memory), so the default limit is
// 12 GiB, which GitHub's Linux runner of 16 GB still has.
const heap = process.env.GLADOFFICE_BUILD_HEAP_MB ?? '12288'
const result = spawnSync(
  process.execPath,
  [
    `--max-old-space-size=${heap}`,
    '--expose-gc', // config/after-build.ts
    // V8 moves objects together by copying them and keeps the emptied pages: 2.5 GiB in one build
    '--no-compact',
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
