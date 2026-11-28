// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { spawnSync } from 'node:child_process'
import { mkdirSync, copyFileSync, writeFileSync, cpSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = fileURLToPath(new URL('..', import.meta.url))
const profiles = process.argv.includes('--all')
  ? ['release', 'small', 'speed']
  : [process.env.XLSX_WASM_PROFILE ?? 'speed']
function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      // All supported browsers provide SIMD; zlib-rs uses it for archive I/O.
      CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS:
        `${process.env.CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS ?? ''} -Ctarget-feature=+simd128`.trim(),
    },
  })
  if (result.error)
    throw new Error(
      `${command} is unavailable. Install the Rust wasm32 target and wasm-bindgen-cli 0.2.114.`,
      { cause: result.error },
    )
  if (result.status !== 0) throw new Error(`${command} failed with exit ${result.status}`)
}
for (const profile of profiles) {
  if (!['release', 'small', 'speed'].includes(profile))
    throw new Error(`Unknown profile: ${profile}`)
  run('cargo', [
    'build',
    '--manifest-path',
    'rust/Cargo.toml',
    '--target',
    'wasm32-unknown-unknown',
    '--profile',
    profile,
    '--locked',
  ])
  const out = path.join(root, 'profiles', profile)
  mkdirSync(out, { recursive: true })
  run('wasm-bindgen', [
    path.join('rust/target/wasm32-unknown-unknown', profile, 'gladoffice_xlsx_wasm.wasm'),
    '--target',
    'web',
    '--out-dir',
    out,
    '--out-name',
    'gladoffice_xlsx_wasm',
  ])
  // wasm-bindgen-generated glue is an ES module even in standalone benchmarks.
  writeFileSync(
    path.join(out, 'package.json'),
    JSON.stringify({ type: 'module', license: 'Apache-2.0' }),
  )
  if (process.env.WASM_OPT) {
    const optimized = `${out}-${profile === 'speed' ? 'o3' : 'oz'}`
    cpSync(out, optimized, { recursive: true })
    const wasm = path.join(out, 'gladoffice_xlsx_wasm_bg.wasm')
    run(process.env.WASM_OPT, [
      wasm,
      profile === 'speed' ? '-O3' : '-Oz',
      '--enable-bulk-memory',
      '--enable-nontrapping-float-to-int',
      '-o',
      path.join(optimized, 'gladoffice_xlsx_wasm_bg.wasm'),
    ])
  }
}
const selected = process.env.XLSX_WASM_PROFILE ?? 'speed'
mkdirSync(path.join(root, 'generated'), { recursive: true })
for (const file of [
  'gladoffice_xlsx_wasm.js',
  'gladoffice_xlsx_wasm.d.ts',
  'gladoffice_xlsx_wasm_bg.wasm',
  'gladoffice_xlsx_wasm_bg.wasm.d.ts',
]) {
  copyFileSync(path.join(root, 'profiles', selected, file), path.join(root, 'generated', file))
}
console.log(`Selected XLSX WASM profile: ${selected}`)
