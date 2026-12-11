// SPDX-License-Identifier: Apache-2.0
// The built addon loaded as Electron's processes will load it (docs/spec/desktop-electron.md,
// Rust layout): every command the addon serves is exported under its own name, a plain
// command and a native-compute command answer, and a panic in native work is a rejection,
// never the end of the process. Run after `cargo build -p gladoffice-desktop-node`.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const file = {
  linux: 'libgladoffice_desktop_node.so',
  darwin: 'libgladoffice_desktop_node.dylib',
  win32: 'gladoffice_desktop_node.dll',
}[process.platform]
const target = process.env.CARGO_TARGET_DIR ?? join(here, '../target')
const built = join(target, 'debug', file)

function load() {
  assert.ok(existsSync(built), `build the addon first: ${built}`)
  const module = { exports: {} }
  // dlopen, as require() takes only a `.node` name
  process.dlopen(module, built)
  return module.exports
}

/** The compute process's commands (electron/compute.ts), which the gate's table does not list. */
const NATIVE = [
  'native_caps',
  'native_echo',
  'native_onnx_load',
  'native_onnx_run',
  'native_onnx_release',
  'native_sheets_call',
  'native_libreoffice_convert',
  'native_ocr_recognize',
  'native_ocr_release',
  'native_image_encode',
  'native_pdf_open',
  'native_pdf_render',
  'native_pdf_close',
  'native_trace_run',
  'native_mp3_encode',
]

/** The gate's commands that the addon serves: all but those marked `electron: true`. */
function gateCommands() {
  const source = readFileSync(join(here, '../../electron/commands.ts'), 'utf8')
  const table = source.slice(source.indexOf('export const COMMANDS'))
  const entries = table.matchAll(/^ {2}([a-z0-9_]+): (\{[^\n]*\}|\{\n[\s\S]*?\n {2}\}),?$/gm)
  return [...entries]
    .filter(([, , body]) => !body.includes('electron: true'))
    .map(([, name]) => name)
}

test('the addon exports every command the gate hands it and every native command', () => {
  const addon = load()
  const wanted = [...gateCommands(), ...NATIVE]
  assert.ok(wanted.length > 40)
  assert.ok(wanted.includes('agent_settings_set') && !wanted.includes('pick_open_files'))
  for (const command of wanted) assert.equal(typeof addon[command], 'function', command)
})

test('a plain command and a native-compute command answer', async () => {
  const addon = load()
  const region = addon.system_region()
  // the system's locale as it names it (en_US.UTF-8, en-US), or none
  assert.ok(region === null || (typeof region === 'string' && region.length > 0), String(region))

  const folder = mkdtempSync(join(tmpdir(), 'gladoffice-addon-'))
  try {
    addon.startCompute({ config: folder, data: folder, cache: folder, resources: [] }, () => {})
    const bytes = Uint8Array.from({ length: 1 << 20 }, (_, at) => at % 251)
    const echoed = await addon.native_echo(bytes)
    assert.ok(Buffer.from(bytes).equals(echoed))
    const caps = await addon.native_caps()
    assert.equal(typeof caps, 'object')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('a command before the app started is refused, not a crash', async () => {
  await assert.rejects(load().read_file('/nowhere'), /has not started/)
})

test('a panicking native call answers an error through napi', async () => {
  await assert.rejects(load().native_test_panic(), /internal error\. a test panic/)
  // the process lives on and answers the next call
  assert.equal(typeof load().system_region, 'function')
})
