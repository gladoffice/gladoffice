// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Remove Background's shared dialog (docs/spec/editors.md, Remove Background).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const subject = vi.hoisted(() => ({
  findSubject: vi.fn(),
  isStored: vi.fn(async () => false),
}))
vi.mock('../src/client', () => subject)
const app = vi.hoisted(() => ({ desktop: false }))
vi.mock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => app.desktop }))

import RemoveBackgroundDialog from '../src/RemoveBackgroundDialog.svelte'

/** pictures load when the test says so; each is 4 × 2, white on the left, red on the right */
let loading: { onload: (() => void) | null; onerror: (() => void) | null; src: string }[] = []
const pixels = () => {
  const data = new Uint8ClampedArray(4 * 2 * 4).fill(255)
  for (const p of [2, 3, 6, 7]) data.set([255, 0, 0, 255], p * 4)
  return data
}
let read: ReturnType<typeof vi.fn>

beforeEach(() => {
  loading = []
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 4
      naturalHeight = 2
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      crossOrigin = ''
      src = ''
      constructor() {
        loading.push(this)
      }
    },
  )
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
  read = vi.fn(() => ({ data: pixels() }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    getImageData: read,
    putImageData() {},
  } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,CUT')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  subject.findSubject.mockReset()
  subject.isStored.mockImplementation(async () => false)
  app.desktop = false
  document.body.replaceChildren()
})

function open() {
  const onDone = vi.fn()
  const view = render(RemoveBackgroundDialog, {
    src: 'data:image/png;base64,AA==',
    lang: () => 'en',
    onDone,
  })
  flushSync()
  return { onDone, view }
}

it('a picture that loads after the dialog closed is not read', () => {
  const { view } = open()
  expect(loading).toHaveLength(1)
  view.unmount()
  loading[0]!.onload?.()
  expect(read).not.toHaveBeenCalled()
})

it('closing the dialog stops the one-click model it started', () => {
  let signal: AbortSignal | undefined
  subject.findSubject.mockImplementation((_pixels, _onProgress, given?: AbortSignal) => {
    signal = given
    return new Promise(() => {})
  })
  const { view } = open()
  loading[0]!.onload?.()
  flushSync()
  expect(subject.findSubject).toHaveBeenCalledTimes(1)
  expect(signal?.aborted).toBe(false)
  view.unmount()
  expect(signal?.aborted).toBe(true)
})

it('one-click remove is the default and starts at once, then Apply hands back the cut-out', async () => {
  let progress: (loaded: number, total: number) => void = () => {}
  let found: (mask: Uint8ClampedArray) => void = () => {}
  subject.findSubject.mockImplementation((_pixels, onProgress) => {
    progress = onProgress
    return new Promise((resolve) => (found = resolve))
  })
  const { onDone } = open()
  const one = document.querySelector('[data-cutout-method="subject"]')!
  expect(one.getAttribute('aria-checked')).toBe('true')
  expect(one.textContent).toBe('One-click remove')
  loading[0]!.onload?.()
  flushSync()
  expect(subject.findSubject).toHaveBeenCalledTimes(1)
  const apply = document.querySelector<HTMLButtonElement>('[data-cutout-apply]')!
  expect(apply.disabled).toBe(true)
  // the first use downloads the model, with its size and progress
  progress(40, 100)
  await tick()
  expect(document.querySelector('[data-cutout-first-use]')?.textContent).toMatch(
    /^Downloads about 5 MB, once$/,
  )
  expect(document.body.textContent).toContain('Downloading… 40%')
  progress(100, 100)
  found(new Uint8ClampedArray([0, 0, 255, 255, 0, 0, 255, 255]))
  await tick()
  await tick()
  expect(apply.disabled).toBe(false)
  await fireEvent.click(apply)
  expect(onDone).toHaveBeenCalledTimes(1)
  const result = onDone.mock.calls[0]![0]
  expect(result.dataUrl).toBe('data:image/png;base64,CUT')
  // the white left half is gone, the red right half kept
  expect([...result.pixels.data].filter((_, i) => i % 4 === 3)).toEqual([
    0, 0, 255, 255, 0, 0, 255, 255,
  ])
})

it('in the desktop app the model is built in: no first-use note and no download progress', async () => {
  app.desktop = true
  subject.isStored.mockImplementation(async () => true)
  let progress: (loaded: number, total: number) => void = () => {}
  subject.findSubject.mockImplementation((_pixels, onProgress) => {
    progress = onProgress
    return new Promise(() => {})
  })
  open()
  loading[0]!.onload?.()
  flushSync()
  await tick()
  progress(40, 100)
  await tick()
  expect(document.querySelector('[data-cutout-first-use]')).toBeNull()
  expect(document.body.textContent).not.toContain('Downloading')
  expect(document.body.textContent).toContain('Finding')
})

it('By color removes the corner colour without the model, and Cancel gives nothing', async () => {
  subject.findSubject.mockReturnValue(new Promise(() => {}))
  const { onDone } = open()
  await fireEvent.click(document.querySelector('[data-cutout-method="colour"]')!)
  loading[0]!.onload?.()
  flushSync()
  expect(subject.findSubject).not.toHaveBeenCalled()
  expect(document.querySelector('[data-cutout-tolerance]')).not.toBeNull()
  const apply = document.querySelector<HTMLButtonElement>('[data-cutout-apply]')!
  expect(apply.disabled).toBe(false)
  await fireEvent.click(document.querySelector('[data-close]')!)
  expect(onDone).toHaveBeenCalledWith(null)
})

it('says so when one-click remove cannot run', async () => {
  subject.findSubject.mockRejectedValue(new Error('no WebAssembly'))
  open()
  loading[0]!.onload?.()
  flushSync()
  await tick()
  await tick()
  expect(document.querySelector('[data-cutout-status]')?.getAttribute('data-cutout-status')).toBe(
    'failed',
  )
})

it('a failed download says so, and Try again runs one-click remove again', async () => {
  subject.findSubject
    .mockRejectedValueOnce(new Error('Cannot load /cutout/abc/u2netp.onnx'))
    .mockResolvedValueOnce(new Uint8ClampedArray([0, 0, 255, 255, 0, 0, 255, 255]))
  open()
  loading[0]!.onload?.()
  flushSync()
  await tick()
  await tick()
  const status = document.querySelector('[data-cutout-status]')!
  expect(status.getAttribute('data-cutout-status')).toBe('offline')
  expect(status.textContent).toContain(
    'The model could not be downloaded. Check the connection and try again.',
  )
  expect(status.textContent).not.toContain('does not work on this device')
  const retry = document.querySelector<HTMLButtonElement>('[data-cutout-retry]')!
  expect(retry.textContent).toBe('Try again')
  await fireEvent.click(retry)
  await tick()
  await tick()
  expect(subject.findSubject).toHaveBeenCalledTimes(2)
  expect(document.querySelector<HTMLButtonElement>('[data-cutout-apply]')!.disabled).toBe(false)
})

it('stays usable over a busy editor: the panel is marked data-busy-exempt', () => {
  open()
  expect(
    document.body.querySelector('[data-remove-background]')!.hasAttribute('data-busy-exempt'),
  ).toBe(true)
})
