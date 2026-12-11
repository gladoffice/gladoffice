// SPDX-License-Identifier: Apache-2.0
// Builds the addon and the sheets engine for a development run and copies them into this
// checkout's electron/out/, which main.ts loads (docs/spec/desktop-electron.md, Where the files
// come from). Worktrees share one CARGO_TARGET_DIR to share its cache, so the target's own
// files are whichever branch built last: loading them from there crashed a run whose branch
// had an export the other lacked.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const native = join(here, '../native')
const built = spawnSync(
  'cargo',
  [
    'build',
    '--manifest-path',
    join(native, 'Cargo.toml'),
    '-p',
    'gladoffice-desktop-node',
    '-p',
    'gladoffice-desktop-core',
  ],
  { stdio: 'inherit' },
)
if (built.status !== 0) process.exit(built.status ?? 1)

const debug = join(process.env.CARGO_TARGET_DIR ?? join(native, 'target'), 'debug')
const library = {
  linux: 'libgladoffice_desktop_node.so',
  darwin: 'libgladoffice_desktop_node.dylib',
  win32: 'gladoffice_desktop_node.dll',
}[process.platform]
const engine = process.platform === 'win32' ? 'gladoffice-engine.exe' : 'gladoffice-engine'
const out = join(here, 'out')
mkdirSync(out, { recursive: true })
copyFileSync(join(debug, library), join(out, 'gladoffice-desktop-node.node'))
if (existsSync(join(debug, engine))) copyFileSync(join(debug, engine), join(out, engine))
