// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import Crop from '../src/web-svelte/CropDialog.svelte'
import Cutout from '../src/web-svelte/CutoutDialog.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import {
  moveCrop,
  type PictureDialogProps,
  type CropHandle,
} from '../src/web-svelte/picture-dialog-model'

vi.mock('react', () => {
  throw new Error('Svelte picture dialogs must not load React')
})
const disposers: (() => Promise<void>)[] = []
let images: FakeImage[] = []
class FakeImage {
  naturalWidth = 100
  naturalHeight = 80
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  src = ''
  constructor() {
    images.push(this)
  }
}
let draw: ReturnType<typeof vi.fn>
let put: ReturnType<typeof vi.fn>
let encode = vi.fn<(type?: string, quality?: number) => string>()
function pixels(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255)
  // A dark center surrounded by a white background.
  for (let y = Math.floor(h / 4); y < Math.ceil((h * 3) / 4); y++)
    for (let x = Math.floor(w / 4); x < Math.ceil((w * 3) / 4); x++)
      data.set([0, 0, 0, 255], (y * w + x) * 4)
  return { data, width: w, height: h }
}
beforeEach(() => {
  images = []
  vi.stubGlobal('Image', FakeImage)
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
  draw = vi.fn()
  put = vi.fn()
  encode = vi.fn((type = 'image/png') => `data:${type};base64,processed`)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        drawImage: draw,
        getImageData: (_x: number, _y: number, w: number, h: number) => pixels(w, h),
        putImageData: put,
      }) as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(encode)
})
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function render(component: Component<PictureDialogProps>, extra: Partial<PictureDialogProps> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps({
    dataUrl: 'data:image/png;base64,original',
    lang: 'en',
    onApply: vi.fn(),
    onCancel: vi.fn(),
    ...extra,
  } as PictureDialogProps)
  const instance = flushSync(() => mount(component, { target: host, props }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(instance)
    }
  }
  disposers.push(dispose)
  return { host, props, dispose }
}
function loaded(width = 100, height = 80) {
  const image = images.at(-1)!
  image.naturalWidth = width
  image.naturalHeight = height
  flushSync(() => image.onload?.())
}
function click(host: HTMLElement, selector = '.primary') {
  flushSync(() => host.querySelector<HTMLButtonElement>(selector)!.click())
}
function key(target: EventTarget, value: string, extras = {}) {
  flushSync(() =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: value, ...extras }),
    ),
  )
}
function pointer(type: string, init: PointerEventInit) {
  return typeof PointerEvent === 'function'
    ? new PointerEvent(type, init)
    : Object.assign(new MouseEvent(type, init), { pointerType: init.pointerType })
}
function drag(host: HTMLElement, handle: string, dx: number, dy: number, pointerType = 'mouse') {
  flushSync(() => {
    host
      .querySelector(`[data-crop-handle="${handle}"]`)!
      .dispatchEvent(
        pointer('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0, pointerType }),
      )
    window.dispatchEvent(pointer('pointermove', { clientX: dx, clientY: dy, pointerType }))
    window.dispatchEvent(pointer('pointerup', { pointerType }))
  })
}
it('crop geometry preserves bounds for every handle and tiny images', () => {
  for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'move'] as CropHandle[])
    for (const sign of [-1, 1]) {
      const rect = moveCrop({ l: 0, t: 0, r: 1, b: 1 }, handle, sign * 1000, sign * 1000, {
        w: 3,
        h: 2,
      })
      expect(rect.l).toBeGreaterThanOrEqual(0)
      expect(rect.t).toBeGreaterThanOrEqual(0)
      expect(rect.r).toBeLessThanOrEqual(1)
      expect(rect.b).toBeLessThanOrEqual(1)
      expect(rect.r).toBeGreaterThan(rect.l)
      expect(rect.b).toBeGreaterThan(rect.t)
    }
  expect(
    moveCrop({ l: 0.2, t: 0.3, r: 0.6, b: 0.7 }, 'move', 900, -900, { w: 100, h: 100 }),
  ).toEqual({ l: 0.6000000000000001, t: 0, r: 1, b: 0.39999999999999997 })
})
it.each(['png', 'jpeg'])(
  'Svelte Crop applies original-resolution coordinates and preserves JPEG output (%s)',
  (format) => {
    const { host, props } = render(Crop, { dataUrl: `data:image/${format};base64,original` })
    loaded(1000, 800)
    expect(host.querySelectorAll('[data-crop-handle]:not([data-crop-handle="move"])')).toHaveLength(
      8,
    )
    drag(host, 'nw', 130, 104)
    click(host)
    expect(draw).toHaveBeenLastCalledWith(images[0], 250, 200, 750, 600, 0, 0, 750, 600)
    expect(encode).toHaveBeenLastCalledWith(`image/${format}`, ...(format === 'jpeg' ? [0.92] : []))
    expect(props.onApply).toHaveBeenCalledExactlyOnceWith(`data:image/${format};base64,processed`)
    click(host)
    expect(props.onApply).toHaveBeenCalledTimes(1)
  },
)
it('Svelte Crop drags its handles with touch and pen as well as a mouse', () => {
  for (const pointerType of ['touch', 'pen']) {
    const { host } = render(Crop)
    loaded(1000, 800)
    const box = host.querySelector<HTMLElement>('[data-crop-handle="move"]')!
    const before = box.getAttribute('style')
    drag(host, 'se', -50, -40, pointerType)
    expect(box.getAttribute('style')).not.toBe(before)
  }
})
it('Svelte Crop scopes Enter, traps focus and restores the opener on cancellation', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const { host, props, dispose } = render(Crop, { returnFocus: opener })
  loaded()
  key(window, 'Enter')
  key(host.querySelector('.primary')!, 'Enter', { isComposing: true })
  expect(props.onApply).not.toHaveBeenCalled()
  const cancel = host.querySelector<HTMLButtonElement>('.modal-actions button')!
  const apply = host.querySelector<HTMLButtonElement>('.primary')!
  apply.focus()
  key(apply, 'Tab')
  expect(document.activeElement).toBe(cancel)
  key(cancel, 'Tab', { shiftKey: true })
  expect(document.activeElement).toBe(apply)
  key(apply, 'Escape')
  expect(props.onCancel).toHaveBeenCalledOnce()
  await dispose()
  expect(document.activeElement).toBe(opener)
  expect(document.body.classList.contains('docs-crop-active')).toBe(false)
})
it('Svelte Crop applies Enter inside its preview', () => {
  const { host, props } = render(Crop)
  loaded()
  key(host.querySelector('[data-crop-handle="move"]')!, 'Enter')
  expect(props.onApply).toHaveBeenCalledOnce()
})
it.each([Crop, Cutout])(
  'Svelte picture dialogs translate live across all 21 languages',
  (component) => {
    const { host, props } = render(component)
    loaded()
    const cancel = host.querySelector<HTMLButtonElement>('.modal-actions button')!
    cancel.focus()
    if (component === Crop) drag(host, 'nw', 20, 20)
    else
      flushSync(() => {
        const slider = host.querySelector('input')!
        slider.value = '43'
        slider.dispatchEvent(new Event('input', { bubbles: true }))
      })
    const focus = document.activeElement
    const cropStyle = host.querySelector('[data-crop-handle="move"]')?.getAttribute('style')
    for (const code of LANGS) {
      flushSync(() => {
        props.lang = code
      })
      expect(host.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe(
        translate(code, component === Crop ? 'ribbonCrop' : 'ribbonRemoveBg'),
      )
      expect(host.querySelector('.primary')!.textContent).toBe(translate(code, 'ribbonApply'))
      expect(document.activeElement).toBe(focus)
      if (component === Crop)
        expect(host.querySelector('[data-crop-handle="move"]')?.getAttribute('style')).toBe(
          cropStyle,
        )
      else expect(host.querySelector('input')!.value).toBe('43')
      expect(host.querySelector('.modal-actions button')!.textContent).toBe(
        translate(code, 'ribbonCancel'),
      )
    }
  },
)
it.each(['source', 'document', 'permission', 'target'] as const)(
  'Svelte picture dialogs reject stale sources, documents and permissions (%s)',
  async (reason) => {
    for (const component of [Crop, Cutout]) {
      vi.useFakeTimers()
      const { host, props, dispose } = render(component, {
        documentKey: 'first',
        canEdit: true,
        canApply: () => true,
      })
      loaded()
      flushSync(() => {
        if (reason === 'source') props.dataUrl = 'data:image/png;base64,second'
        if (reason === 'document') props.documentKey = 'second'
        if (reason === 'permission') props.canEdit = false
        if (reason === 'target') props.canApply = () => false
      })
      click(host)
      await vi.runAllTimersAsync()
      expect(props.onApply).not.toHaveBeenCalled()
      await dispose()
      vi.useRealTimers()
    }
  },
)
it('Svelte Cutout previews and applies the same border colors at full resolution', async () => {
  vi.useFakeTimers()
  const { host, props } = render(Cutout)
  loaded(1040, 800)
  const preview = host.querySelector('canvas')!
  expect([preview.width, preview.height]).toEqual([520, 400])
  const rendered = put.mock.calls[0][0]
  expect(rendered.data[3]).toBe(0)
  expect(rendered.data[(200 * 520 + 260) * 4 + 3]).toBe(255)
  const slider = host.querySelector('input')!
  flushSync(() => {
    slider.value = '100'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await vi.advanceTimersByTimeAsync(20)
  expect(
    put.mock.calls.at(-1)![0].data.every((v: number, i: number) => i % 4 !== 3 || v === 0),
  ).toBe(true)
  click(host)
  expect(host.querySelector('.primary')!.textContent).toBe(translate('en', 'ribbonProcessing'))
  await vi.advanceTimersByTimeAsync(30)
  expect(put.mock.calls.at(-1)![0]).toMatchObject({ width: 1040, height: 800 })
  expect(props.onApply).toHaveBeenCalledExactlyOnceWith('data:image/png;base64,processed')
})
it.each(['cancel', 'escape', 'unmount', 'stale'] as const)(
  'Svelte Cutout cancels deferred processing and preview frames (%s)',
  async (reason) => {
    vi.useFakeTimers()
    const { host, props, dispose } = render(Cutout)
    loaded()
    const slider = host.querySelector('input')!
    flushSync(() => {
      slider.value = '80'
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click(host)
    const paints = put.mock.calls.length
    if (reason === 'cancel') click(host, '.modal-actions button')
    if (reason === 'escape') key(host.querySelector('.modal-actions button')!, 'Escape')
    if (reason === 'unmount') await dispose()
    if (reason === 'stale')
      flushSync(() => {
        props.documentKey = 'changed'
      })
    await vi.runAllTimersAsync()
    expect(props.onApply).not.toHaveBeenCalled()
    expect(put).toHaveBeenCalledTimes(paints)
  },
)
it('Svelte Cutout leaves Processing when its apply cannot run', async () => {
  vi.useFakeTimers()
  let allowed = true
  const { host, props } = render(Cutout, { canApply: () => allowed })
  loaded()
  click(host)
  expect(host.querySelector('.primary')!.textContent).toBe(translate('en', 'ribbonProcessing'))
  allowed = false
  await vi.advanceTimersByTimeAsync(30)
  flushSync()
  expect(props.onApply).not.toHaveBeenCalled()
  expect(host.querySelector('.primary')!.textContent).toBe(translate('en', 'ribbonApply'))
})
it.each([Crop, Cutout])(
  'Svelte picture dialogs show load and processing errors without applying',
  async (component) => {
    const first = render(component)
    flushSync(() => images.at(-1)!.onerror?.())
    expect(first.host.textContent).toContain(translate('en', 'ribbonImageLoadFail'))
    click(first.host)
    expect(first.props.onApply).not.toHaveBeenCalled()
    await first.dispose()
    vi.useFakeTimers()
    const second = render(component)
    loaded()
    encode.mockImplementationOnce(() => {
      throw new Error('Canvas unavailable')
    })
    click(second.host)
    await vi.advanceTimersByTimeAsync(30)
    flushSync()
    expect(second.host.textContent).toContain(translate('en', 'ribbonImageProcessFail'))
    expect(second.props.onApply).not.toHaveBeenCalled()
  },
)
it('Svelte picture dialogs ignore late image loads after cancellation and disposal', async () => {
  for (const component of [Crop, Cutout]) {
    const { host, props, dispose } = render(component)
    const lateLoad = images.at(-1)!.onload!
    click(host, '.modal-actions button')
    await dispose()
    flushSync(lateLoad)
    expect(props.onApply).not.toHaveBeenCalled()
    expect(draw).not.toHaveBeenCalled()
  }
})

it.each([Crop, Cutout])(
  'Svelte picture dialogs can cancel while the host decodes replacement bytes',
  async (component) => {
    vi.useFakeTimers()
    let finish!: () => void
    const onApply = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const { host, props } = render(component, { onApply })
    loaded()
    click(host)
    await vi.advanceTimersByTimeAsync(30)
    expect(onApply).toHaveBeenCalledOnce()
    click(host, '.modal-actions button')
    expect(props.onCancel).toHaveBeenCalledOnce()
    finish()
    await vi.runAllTimersAsync()
  },
)

it.each([Crop, Cutout])(
  'Svelte picture dialogs handle zero-size images and unavailable canvas contexts',
  async (component) => {
    const first = render(component)
    loaded(0, 0)
    expect(first.host.textContent).toContain(translate('en', 'ribbonImageLoadFail'))
    expect(first.host.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true)
    await first.dispose()
    const second = render(component)
    if (component === Crop) loaded()
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
    if (component === Cutout) loaded()
    else click(second.host)
    expect(second.host.textContent).toContain(translate('en', 'ribbonImageProcessFail'))
    expect(second.props.onApply).not.toHaveBeenCalled()
  },
)

it('crop geometry moves each of the eight handles independently', () => {
  const start = { l: 0.2, t: 0.2, r: 0.8, b: 0.8 }
  const expected = {
    nw: [0.3, 0.4, 0.8, 0.8],
    n: [0.2, 0.4, 0.8, 0.8],
    ne: [0.2, 0.4, 0.9, 0.8],
    e: [0.2, 0.2, 0.9, 0.8],
    se: [0.2, 0.2, 0.9, 1],
    s: [0.2, 0.2, 0.8, 1],
    sw: [0.3, 0.2, 0.8, 1],
    w: [0.3, 0.2, 0.8, 0.8],
  }
  for (const [handle, coordinates] of Object.entries(expected)) {
    const rect = moveCrop(start, handle as CropHandle, 10, 20, { w: 100, h: 100 })
    Object.values(rect).forEach((value, index) => expect(value).toBeCloseTo(coordinates[index]))
  }
})

it('Svelte Cutout samples the full-resolution border when preview pixels differ', async () => {
  vi.useFakeTimers()
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
    () =>
      ({
        drawImage: draw,
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const image = pixels(w, h)
          if (w === 520) for (let i = 0; i < image.data.length; i += 4) image.data.set([0, 0, 0], i)
          return image
        },
        putImageData: put,
      }) as unknown as CanvasRenderingContext2D,
  )
  const { host, props } = render(Cutout)
  loaded(1040, 800)
  expect(put.mock.calls[0][0].data[3]).toBe(255)
  click(host)
  await vi.advanceTimersByTimeAsync(30)
  const applied = put.mock.calls.at(-1)![0]
  expect(applied.data[3]).toBe(0)
  expect(applied.data[(400 * 1040 + 520) * 4 + 3]).toBe(255)
  expect(props.onApply).toHaveBeenCalledOnce()
})
