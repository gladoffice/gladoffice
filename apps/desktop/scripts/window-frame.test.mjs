// SPDX-License-Identifier: Apache-2.0
// The tab row is the window's title bar (docs/spec/desktop.md, Window frame).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../src-tauri/${name}`, import.meta.url)), 'utf8'))

test('the Linux and Windows window has no native title bar and macOS keeps its traffic lights over the tab row', () => {
  const [main] = read('tauri.conf.json').app.windows
  assert.equal(main.label, 'main')
  assert.equal(main.decorations, false)
  // Windows' shadow and rounded corners stay
  assert.notEqual(main.shadow, false)
  // a platform file replaces the whole window list, so the macOS window is the same
  // window with only its title bar changed
  const [mac] = read('tauri.macos.conf.json').app.windows
  const { decorations, titleBarStyle, hiddenTitle, trafficLightPosition, ...rest } = mac
  assert.deepEqual(rest, (({ decorations: _, ...base }) => base)(main))
  assert.equal(decorations, true)
  assert.equal(titleBarStyle, 'Overlay')
  assert.equal(hiddenTitle, true)
  // the traffic lights (about 14 px tall) sit centred on the app's 50 px bar
  assert.equal(trafficLightPosition.y, 18)
  assert.ok(trafficLightPosition.x >= 12 && trafficLightPosition.x <= 24)
  // Linux and Windows take the main configuration's window as it is
  for (const name of ['tauri.linux.conf.json'])
    assert.equal(read(name).app?.windows, undefined, name)
})

test('the window may minimize, maximize, close and be dragged from the page and nothing more', () => {
  const { permissions } = read('capabilities/default.json')
  const window = permissions.filter((permission) => permission.startsWith('core:window:'))
  assert.deepEqual(window.sort(), [
    'core:window:allow-close',
    'core:window:allow-internal-toggle-maximize',
    'core:window:allow-minimize',
    'core:window:allow-start-dragging',
    'core:window:allow-toggle-maximize',
  ])
  // the phone app has no window to move
  const mobile = read('capabilities/mobile.json').permissions
  assert.equal(mobile.filter((permission) => permission.startsWith('core:window:')).length, 0)
})
