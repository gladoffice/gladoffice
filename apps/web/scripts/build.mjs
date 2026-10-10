// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { buildSettings } from './build-options.mjs'

const require = createRequire(import.meta.url)
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const viteRoot = dirname(require.resolve('vite/package.json'))
const { heap } = buildSettings()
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
