// SPDX-License-Identifier: Apache-2.0
// Browser image/canvas hardware for editor integration tests; the dialog and cut-out run normally.
import { vi } from 'vitest'
import '../src/RemoveBackgroundDialog.svelte'

vi.mock('../src/client', () => ({
  isStored: async () => true,
  findSubject: async () => {
    throw new Error('Use By color in this test')
  },
}))

export const cutoutPng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

export function installCutoutCanvas() {
  const source = new Uint8ClampedArray(4 * 4 * 4).fill(255)
  for (const p of [5, 6, 9, 10]) source.set([0, 0, 0, 255], p * 4)
  const paints: ImageData[] = []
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
    'Image',
    class {
      naturalWidth = 4
      naturalHeight = 4
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    getImageData: () => ({ width: 4, height: 4, data: source.slice() }),
    putImageData: (pixels: ImageData) => paints.push(pixels),
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(cutoutPng)
  return { source, paints }
}
