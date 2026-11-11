// SPDX-License-Identifier: Apache-2.0
/** Build the pinned Rust encoder and commit its standalone WASM, without JS glue. */
import { copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('.', import.meta.url))
const binary = new URL(
  'target/wasm32-unknown-unknown/release/gladoffice_mp3_wasm.wasm',
  import.meta.url,
)
const output = new URL('../../packages/audio-core/src/encoders/rusty_mp3.wasm', import.meta.url)
// Panic messages carry source paths: map the home folder (cargo registry, rustup) to `~`, so
// the committed binary names no local user.
const RUSTFLAGS = [process.env.RUSTFLAGS, `--remap-path-prefix=${homedir()}=~`]
  .filter(Boolean)
  .join(' ')
function run(command, args) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, RUSTFLAGS },
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`)
}
run('cargo', ['build', '--locked', '--release', '--target', 'wasm32-unknown-unknown', '-j', '4'])
const opt = spawnSync('wasm-opt', ['--version'], { stdio: 'ignore' })
if (opt.error?.code === 'ENOENT') {
  copyFileSync(binary, output)
  console.info('wasm-opt unavailable; copied the stripped Rust release build.')
} else {
  if (opt.status !== 0) throw opt.error || new Error('wasm-opt is unavailable')
  run('wasm-opt', [
    '-Oz',
    '--enable-bulk-memory',
    fileURLToPath(binary),
    '-o',
    fileURLToPath(output),
  ])
}
