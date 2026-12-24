// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A move past the canvas's edge that lands before the code of pixels outside the canvas has
// loaded (docs/spec/image-editor.md, Pixels outside the canvas, Loading). Nothing here may
// import src/outside.ts: the gate below holds its first load.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { beyond } from '../src/pixels'
import { at, mountEditor, press, solid, stubBrowser } from './harness'

const gate = vi.hoisted(() => {
  let open!: () => void
  return { wait: new Promise<void>((resolve) => (open = resolve)), open: () => open() }
})
vi.mock('../src/outside', async (original) => {
  await gate.wait
  return await original()
})

beforeEach(stubBrowser)
afterEach(async () => {
  gate.open()
  await vi.dynamicImportSettled()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('a Move drag released before the code has loaded waits for it and keeps what left the canvas', async () => {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const red = solid(40, 30, [0, 0, 0, 0])
  for (let y = 10; y < 20; y++)
    for (let x = 20; x < 30; x++) red.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
  const layer = doc.addLayer(red, 'red')
  const { $, edit } = mountEditor({ doc })
  await press('v')
  const canvas = $('[data-pe-canvas]')!
  const pointer = { button: 0, buttons: 1, pointerId: 1 }
  // the red block dragged 15 px right: its right half leaves the canvas
  await fireEvent.pointerDown(canvas, { clientX: 205, clientY: 150, ...pointer })
  await fireEvent.pointerMove(canvas, { clientX: 220, clientY: 150, ...pointer })
  await fireEvent.pointerUp(canvas, { clientX: 220, clientY: 150, ...pointer })
  expect(beyond.code).toBeUndefined()
  expect(doc.history.steps.at(-1)!.label).not.toBe('move')
  gate.open()
  await waitFor(() => expect(doc.history.steps.at(-1)!.label).toBe('move'), { timeout: 10_000 })
  expect(at(layer.pixels, 39, 15)).toEqual([255, 0, 0, 255])
  expect(layer.outside).toMatchObject({ x: 40, y: 10 })
  expect(layer.outside!.pixels.width).toBe(5)
  await edit(() => doc.undo())
  expect(layer.outside).toBeUndefined()
  expect(at(layer.pixels, 25, 15)).toEqual([255, 0, 0, 255])
})
