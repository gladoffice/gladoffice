// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { LANGS, type Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import ImageViewer from '../src/web-svelte/ImageViewer.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import {
  IMAGE_VIEWER_TITLES,
  fitImageScale,
  type ImageViewerProps,
} from '../src/renderer/image-viewer-model'

vi.mock('react', () => {
  throw new Error('Svelte ImageViewer must not load React')
})
vi.mock('@gladoffice/ui', () => {
  throw new Error('Svelte ImageViewer must not load the React UI barrel')
})
const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function labels(lang: Lang = 'en') {
  return {
    zoomIn: translate(lang, 'ribbonZoomIn'),
    zoomOut: translate(lang, 'ribbonZoomOut'),
    actualSize: translate(lang, 'appImgActualSize'),
    fitToWindow: translate(lang, 'appImgFitWindow'),
    save: translate(lang, 'appSaveImageAs'),
    close: translate(lang, 'appCloseEsc'),
  }
}
function render(extra: Partial<ImageViewerProps> = {}, given = (props: ImageViewerProps) => props) {
  vi.stubGlobal('innerWidth', 1096)
  vi.stubGlobal('innerHeight', 952)
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const host = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps<ImageViewerProps>({
    src: 'data:image/png;base64,first',
    labels: labels(),
    lang: 'en',
    onClose: vi.fn(),
    onSave: vi.fn(),
    documentKey: 'first',
    ...extra,
  })
  const component = flushSync(() => mount(ImageViewer, { target: host, props: given(props) }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  cleanups.push(dispose)
  return { host, props, opener, dispose }
}
function button(host: HTMLElement, name: string) {
  return host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
}
function click(element: HTMLElement) {
  flushSync(() => element.click())
}
function key(target: EventTarget, key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })
  flushSync(() => target.dispatchEvent(event))
  return event
}
function img(host: HTMLElement) {
  return host.querySelector<HTMLImageElement>('img')!
}
function load(image: HTMLImageElement, width = 2000, height = 1000) {
  Object.defineProperties(image, {
    complete: { configurable: true, value: true },
    naturalWidth: { configurable: true, value: width },
    naturalHeight: { configurable: true, value: height },
  })
  flushSync(() => image.dispatchEvent(new Event('load')))
}
function zoom(host: HTMLElement) {
  return host.querySelector('.gs-imgview-zoom')!.textContent
}
function mouse(target: EventTarget, type: string, init: MouseEventInit = {}) {
  flushSync(() =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init })),
  )
}
it('Svelte image viewer renders without React and translates all 21 languages live', () => {
  const { host, props } = render()
  load(img(host))
  click(button(host, props.labels.zoomIn))
  const close = button(host, props.labels.close)
  close.focus()
  for (const lang of LANGS) {
    flushSync(() => {
      props.lang = lang
      props.labels = labels(lang)
    })
    expect(host.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe(
      IMAGE_VIEWER_TITLES[lang],
    )
    expect(button(host, props.labels.close)).toBe(close)
    expect(document.activeElement).toBe(close)
    expect(zoom(host)).toBe('63%')
  }
})
it('loaded images fit without enlargement and resize only while fitting', () => {
  const { host, props } = render()
  expect(img(host).style.visibility).toBe('hidden')
  load(img(host))
  expect(img(host).style.width).toBe('2000px')
  expect(img(host).style.height).toBe('1000px')
  expect(img(host).style.visibility).toBe('visible')
  expect(zoom(host)).toBe('50%')
  vi.stubGlobal('innerWidth', 596)
  flushSync(() => window.dispatchEvent(new Event('resize')))
  expect(zoom(host)).toBe('25%')
  click(button(host, props.labels.actualSize))
  vi.stubGlobal('innerWidth', 1096)
  flushSync(() => window.dispatchEvent(new Event('resize')))
  expect(zoom(host)).toBe('100%')
  click(button(host, props.labels.fitToWindow))
  expect(zoom(host)).toBe('50%')
  load(img(host), 100, 50)
  expect(zoom(host)).toBe('100%')
})
it('cached images are measured when mounted', () => {
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(2000)
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(1000)
  const { host } = render()
  expect(zoom(host)).toBe('50%')
  expect(img(host).style.visibility).toBe('visible')
})
it('zoom keys buttons and wheel compound immediately and clamp to five through sixteen hundred percent', () => {
  const { host, props } = render()
  click(button(host, props.labels.zoomIn))
  expect(zoom(host)).toBe('125%')
  click(button(host, props.labels.zoomOut))
  expect(zoom(host)).toBe('100%')
  flushSync(() => {
    for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: '=' }))
  })
  expect(zoom(host)).toBe('195%')
  key(window, '0')
  flushSync(() => {
    for (let i = 0; i < 3; i++)
      host
        .querySelector('[role="dialog"]')!
        .dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true }))
  })
  expect(zoom(host)).toBe('182%')
  for (let i = 0; i < 30; i++) key(window, '+')
  expect(zoom(host)).toBe('1600%')
  for (let i = 0; i < 50; i++) key(window, '-')
  expect(zoom(host)).toBe('5%')
})
it('zoom and Escape keys stop before reaching the editor and ignore composition', () => {
  const { host, props } = render()
  const editorKey = vi.fn()
  document.addEventListener('keydown', editorKey)
  cleanups.push(() => document.removeEventListener('keydown', editorKey))
  for (const value of ['+', '=', '-', '0'])
    expect(key(button(host, props.labels.close), value).defaultPrevented).toBe(true)
  expect(editorKey).not.toHaveBeenCalled()
  const before = zoom(host)
  key(window, '+', { isComposing: true })
  expect(zoom(host)).toBe(before)
  key(button(host, props.labels.close), 'Escape')
  expect(props.onClose).toHaveBeenCalledOnce()
  expect(editorKey).not.toHaveBeenCalled()
})
it('left dragging pans until mouse release and actual size resets the offset', () => {
  const { host, props } = render()
  load(img(host))
  mouse(img(host), 'mousedown', { button: 2, clientX: 20, clientY: 30 })
  mouse(window, 'mousemove', { clientX: 60, clientY: 90 })
  expect(img(host).style.transform).toContain('translate(0px, 0px)')
  mouse(img(host), 'mousedown', { button: 0, clientX: 20, clientY: 30 })
  expect(img(host).classList.contains('dragging')).toBe(true)
  mouse(window, 'mousemove', { clientX: 60, clientY: 90 })
  expect(img(host).style.transform).toContain('translate(40px, 60px)')
  flushSync(() => window.dispatchEvent(new Event('resize')))
  expect(img(host).style.transform).toContain('translate(40px, 60px)')
  mouse(window, 'mouseup')
  mouse(window, 'mousemove', { clientX: 100, clientY: 120 })
  expect(img(host).style.transform).toContain('translate(40px, 60px)')
  expect(img(host).classList.contains('dragging')).toBe(false)
  click(button(host, props.labels.actualSize))
  expect(img(host).style.transform).toBe('translate(0px, 0px) scale(1)')
})
it('window blur ends an active image drag', () => {
  const { host } = render()
  load(img(host))
  mouse(img(host), 'mousedown', { clientX: 10, clientY: 10 })
  flushSync(() => window.dispatchEvent(new Event('blur')))
  mouse(window, 'mousemove', { clientX: 50, clientY: 60 })
  expect(img(host).style.transform).toContain('translate(0px, 0px)')
  expect(img(host).classList.contains('dragging')).toBe(false)
})
it.each(['source', 'document'] as const)(
  '%s changes reject stale loads and reset active image gestures',
  (reason) => {
    const { host, props } = render()
    const old = img(host)
    load(old)
    key(window, '+')
    mouse(old, 'mousedown', { clientX: 10, clientY: 10 })
    flushSync(() => {
      if (reason === 'source') props.src = 'data:image/png;base64,second'
      else props.documentKey = 'second'
    })
    load(old, 8000, 6000)
    mouse(window, 'mousemove', { clientX: 50, clientY: 60 })
    expect(img(host)).not.toBe(old)
    expect(img(host).style.visibility).toBe('hidden')
    expect(img(host).style.transform).toBe('translate(0px, 0px) scale(1)')
    load(img(host), 100, 50)
    expect(zoom(host)).toBe('100%')
  },
)
it('optional Save uses the current callback and image and toolbar clicks do not dismiss', () => {
  const { host, props } = render({ alt: 'A document image' })
  expect(img(host).alt).toBe('A document image')
  click(button(host, props.labels.save))
  expect(props.onSave).toHaveBeenCalledOnce()
  click(img(host))
  click(host.querySelector('.gs-imgview-bar')!)
  expect(props.onClose).not.toHaveBeenCalled()
  const latest = vi.fn()
  flushSync(() => {
    props.onSave = latest
  })
  click(button(host, props.labels.save))
  expect(latest).toHaveBeenCalledOnce()
  flushSync(() => {
    props.onSave = undefined
  })
  expect(button(host, props.labels.save)).toBeNull()
  click(host.querySelector('[role="dialog"]')!)
  expect(props.onClose).toHaveBeenCalledOnce()
})
it('the viewer is a native modal dialog; initial focus, body blur and Escape follow its contract', () => {
  const { host, props } = render()
  const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
  const last = button(host, props.labels.close)
  expect(document.activeElement).toBe(last)
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect((dialog as HTMLDialogElement).open).toBe(true)
  last.blur()
  expect(document.activeElement).toBe(dialog)
  const external = document.body.appendChild(document.createElement('button'))
  external.focus()
  external.blur()
  key(document.body, 'Escape')
  expect(props.onClose).toHaveBeenCalledOnce()
})
it('closing restores connected opener focus and explicit return target', async () => {
  const first = render()
  await first.dispose()
  expect(document.activeElement).toBe(first.opener)
  const target = document.body.appendChild(document.createElement('button'))
  const second = render({ returnFocus: target })
  await second.dispose()
  expect(document.activeElement).toBe(target)
})
it.each(['document', 'surface', 'removed'] as const)(
  'closing does not steal focus after %s changes',
  async (reason) => {
    const { props, opener, dispose } = render()
    const external = document.body.appendChild(document.createElement('button'))
    if (reason === 'document')
      flushSync(() => {
        props.documentKey = 'other'
      })
    if (reason === 'surface') external.focus()
    if (reason === 'removed') opener.remove()
    await dispose()
    expect(document.activeElement).not.toBe(opener)
    if (reason === 'surface') expect(document.activeElement).toBe(external)
  },
)
it('disposal removes old image measurement input callbacks and global event work', async () => {
  const { host, props, dispose } = render()
  const old = img(host)
  load(old)
  const close = button(host, props.labels.close)
  const save = button(host, props.labels.save)
  mouse(old, 'mousedown', { clientX: 10, clientY: 10 })
  await dispose()
  load(old, 9000, 9000)
  mouse(window, 'mousemove', { clientX: 70, clientY: 70 })
  key(window, '+')
  expect(key(window, 'Escape').defaultPrevented).toBe(false)
  flushSync(() => window.dispatchEvent(new Event('resize')))
  click(close)
  click(save)
  expect(props.onClose).not.toHaveBeenCalled()
  expect(props.onSave).not.toHaveBeenCalled()
  expect(host.children).toHaveLength(0)
})
it('fit geometry stays positive in tiny viewports and rejects invalid dimensions', () => {
  expect(fitImageScale({ w: 2000, h: 1000 }, 1096, 952)).toBe(0.5)
  expect(fitImageScale({ w: 10, h: 10 }, 1096, 952)).toBe(1)
  expect(fitImageScale({ w: 100, h: 100 }, 1, 1)).toBeGreaterThan(0)
  expect(fitImageScale(null, 1096, 952)).toBe(1)
  expect(fitImageScale({ w: 0, h: 0 }, 1096, 952)).toBe(1)
})
it('zoom and pan survive a save under another name, which leaves the picture and document as they were', () => {
  // the shell reads the document's key from its file record, made anew by each such save
  const file = createComponentProps({ record: {} })
  const { host, props } = render(
    {},
    (props) =>
      new Proxy(props, {
        get(target, key, receiver) {
          if (key === 'documentKey') void file.record
          return Reflect.get(target, key, receiver)
        },
      }),
  )
  load(img(host))
  click(button(host, props.labels.actualSize))
  flushSync(() => {
    file.record = {}
  })
  expect(zoom(host)).toBe('100%')
  flushSync(() => {
    props.documentKey = 'second'
  })
  load(img(host))
  expect(zoom(host)).toBe('50%')
})
