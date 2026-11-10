// SPDX-License-Identifier: Apache-2.0
// The top bar is the title bar of the desktop app and the installed web app
// (docs/spec/shell.md, Header, The bar is the title bar).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { followControlsOverlay, windowFrame, type ControlsOverlay } from '../src/title-bar'

const agents = {
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
  linux: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
}

it('the desktop app on Windows and Linux draws its own window buttons, macOS keeps the traffic lights and a browser gets neither', () => {
  expect(windowFrame('desktop', agents.windows)).toBe('own')
  expect(windowFrame('desktop', agents.linux)).toBe('own')
  expect(windowFrame('desktop', agents.mac)).toBe('mac')
  for (const agent of Object.values(agents)) {
    expect(windowFrame(undefined, agent)).toBeUndefined()
    expect(windowFrame('mobile', agent)).toBeUndefined()
  }
})

class FakeOverlay extends EventTarget implements ControlsOverlay {
  visible = false
  rect = { x: 0, y: 0, width: 0, height: 0 }
  getTitlebarAreaRect() {
    return this.rect
  }
  change(visible: boolean, rect = this.rect) {
    this.visible = visible
    this.rect = rect
    this.dispatchEvent(new Event('geometrychange'))
  }
}
function fakeRoot() {
  const properties = new Map<string, string>()
  return {
    properties,
    dataset: {} as DOMStringMap,
    style: {
      setProperty: (name: string, value: string) => void properties.set(name, value),
      removeProperty: (name: string) => {
        const value = properties.get(name) ?? ''
        properties.delete(name)
        return value
      },
    },
  }
}

it('the installed app follows the window controls overlay and its geometry changes', () => {
  const overlay = new FakeOverlay()
  const root = fakeRoot()
  const seen: boolean[] = []
  overlay.visible = true
  overlay.rect = { x: 0, y: 0, width: 1100, height: 33 }
  const stop = followControlsOverlay(root, overlay, (visible) => seen.push(visible))
  // already on when the page starts
  expect(root.dataset.titleBarOverlay).toBe('')
  expect(Object.fromEntries(root.properties)).toEqual({
    '--title-bar-x': '0px',
    '--title-bar-width': '1100px',
    '--title-bar-height': '33px',
  })
  // the window grew
  overlay.change(true, { x: 0, y: 0, width: 1500, height: 33 })
  expect(root.properties.get('--title-bar-width')).toBe('1500px')
  // the user turned the overlay off: the normal layout returns
  overlay.change(false, { x: 0, y: 0, width: 0, height: 0 })
  expect(root.dataset.titleBarOverlay).toBeUndefined()
  expect(root.properties.size).toBe(0)
  expect(seen).toEqual([true, true, false])
  stop()
  overlay.change(true)
  expect(root.dataset.titleBarOverlay).toBeUndefined()
})

it('a browser without the window controls overlay keeps the normal bar', () => {
  const root = fakeRoot()
  const stop = followControlsOverlay(root, undefined)
  expect(root.dataset.titleBarOverlay).toBeUndefined()
  expect(root.properties.size).toBe(0)
  stop()
})

it('the manifest asks for the window controls overlay before standalone', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  ) as { display: string; display_override?: string[] }
  expect(manifest.display_override).toEqual(['window-controls-overlay', 'standalone'])
  expect(manifest.display).toBe('standalone')
})
