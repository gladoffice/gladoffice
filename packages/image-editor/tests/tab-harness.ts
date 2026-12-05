// SPDX-License-Identifier: Apache-2.0
// The Image tab as the shell mounts it, for tests that save through its handle.
import { onTestFinished, vi } from 'vitest'
import { encodeTga } from '../src/formats/tga'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { found, solid } from './harness'

export const slow = { timeout: 10_000 }

export async function openTab(picture = solid(40, 30, [255, 255, 255, 255])) {
  const container = document.body.appendChild(document.createElement('div'))
  /** what the editor told the shell about unsaved changes, in order */
  const dirty: boolean[] = []
  const handle = await mountTab(container, {
    file: {
      id: 'picture',
      name: 'picture.tga',
      mimeType: 'image/x-tga',
      bytes: encodeTga(picture),
      lastModified: 1,
    },
    lang: 'en',
    agentSessionId: 'session',
    platform: {},
    onDirty: (unsaved: boolean) => dirty.push(unsaved),
    onTitle() {},
  } as never)
  onTestFinished(() => handle.dispose())
  const $ = (selector: string) => container.querySelector<HTMLElement>(selector)
  const canvas = await found($, '[data-pe-canvas]', slow.timeout)
  // the canvas takes presses once the mode's check has loaded
  await vi.dynamicImportSettled()
  $('[data-image-editor]')!.focus()
  return { handle, $, canvas, dirty }
}

// The tab fits the 40 × 30 image at 800% in the harness's 400 × 300 viewport.
export function pointer(canvas: HTMLElement, type: string, x: number, y: number, zoom = 8) {
  canvas.dispatchEvent(
    new PointerEvent(type, {
      clientX: 200 + zoom * (x - 20),
      clientY: 150 + zoom * (y - 15),
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1,
      pointerType: 'mouse',
      bubbles: true,
    }),
  )
}

export function clickPixel(canvas: HTMLElement, x: number, y: number) {
  pointer(canvas, 'pointerdown', x, y)
  pointer(canvas, 'pointerup', x, y)
}
