// SPDX-License-Identifier: Apache-2.0
/** Build the Trace image core: a standalone zero-import WASM (no JS glue) into generated/. */
import { copyFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
// Panic messages carry source paths: map the home folder (cargo registry, rustup) to `~`.
const RUSTFLAGS = [process.env.RUSTFLAGS, `--remap-path-prefix=${homedir()}=~`]
  .filter(Boolean)
  .join(' ')
const result = spawnSync(
  'cargo',
  [
    'rustc',
    '--lib',
    '--crate-type',
    'cdylib',
    '--manifest-path',
    'rust/Cargo.toml',
    '--locked',
    '--release',
    '--target',
    'wasm32-unknown-unknown',
  ],
  { cwd: root, stdio: 'inherit', env: { ...process.env, RUSTFLAGS } },
)
if (result.error)
  throw new Error(
    'cargo is unavailable. Install Rust stable with the wasm32-unknown-unknown target.',
    {
      cause: result.error,
    },
  )
if (result.status !== 0) throw new Error(`cargo failed with exit ${result.status}`)
mkdirSync(`${root}/generated`, { recursive: true })
copyFileSync(
  `${root}/rust/target/wasm32-unknown-unknown/release/gladoffice_trace_wasm.wasm`,
  `${root}/generated/trace.wasm`,
)
