// SPDX-License-Identifier: Apache-2.0
// The editor in jsdom for the rail, colour and key tests: canvas, ImageData, Path2D and
// ResizeObserver stand-ins, and a viewport of 400 × 300 px, where a 40 × 30 picture fits at
// 100 % with its top-left corner at (180, 135).
import { fireEvent, render } from '@testing-library/svelte'
import { vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import ImageEditor from '../src/ImageEditor.svelte'
import type { Pack } from '../src/tools/context'

export function stubBrowser(): void {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe() {
        this.callback()
      }
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
    },
  )
  const noop = new Proxy({}, { get: () => () => ({ data: new Uint8ClampedArray(4) }) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    noop as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
}

/** the editor on a picture (white, 40 × 30 by default), with the packs given (none by default: the frame alone) */
export function mountEditor(
  options: {
    doc?: PictureDoc
    packs?: readonly Pack[]
    target?: HTMLElement
    start?: { open(): void }
    /** the host's Add image as layer picker */
    openPicture?: () => Promise<{ width: number; height: number; data: Uint8ClampedArray } | null>
  } = {},
) {
  const doc = options.doc ?? new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const result = render(ImageEditor, {
    props: {
      doc,
      lang: () => 'en',
      packs: options.packs ?? [],
      zoomUpTo: 1,
      ...(options.start ? { start: options.start } : {}),
      ...(options.openPicture ? { openPicture: options.openPicture } : {}),
    },
    ...(options.target ? { target: options.target } : {}),
  })
  const root = result.container.querySelector<HTMLElement>('[data-image-editor]')!
  const $ = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)
  return { doc, root, $, ...result }
}

export function solid(width: number, height: number, rgba: number[]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { width, height, data }
}

export function at(p: { width: number; data: Uint8ClampedArray }, x: number, y: number): number[] {
  const i = (y * p.width + x) * 4
  return [...p.data.subarray(i, i + 4)]
}

/** a key on the window, as the browser sends it */
export async function press(
  key: string,
  init: KeyboardEventInit = {},
  target: Element | Document | Window = document.body,
) {
  await fireEvent.keyDown(target, { key, bubbles: true, ...init })
  await fireEvent.keyUp(target, { key, bubbles: true, ...init })
}

/** a mask with the pixels of the box [x0, y0, x1, y1) selected */
export function boxMask(width: number, height: number, [x0, y0, x1, y1]: number[]) {
  const mask = new Uint8Array(width * height)
  for (let y = y0!; y < y1!; y++) mask.fill(255, y * width + x0!, y * width + x1!)
  return mask
}
