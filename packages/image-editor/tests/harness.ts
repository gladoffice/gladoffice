// SPDX-License-Identifier: Apache-2.0
// The editor in jsdom for the rail, colour and key tests: canvas, ImageData, Path2D and
// ResizeObserver stand-ins, and a viewport of 400 × 300 px, where a 40 × 30 picture fits at
// 100 % with its top-left corner at (180, 135).
import { fireEvent, render } from '@testing-library/svelte'
import { vi } from 'vitest'
import type { FrontSignal } from '@gladoffice/platform/front'
import { PictureDoc } from '../src/doc'
import ImageEditor from '../src/ImageEditor.svelte'
import type { Pack } from '../src/tools/context'

/**
 * a 2D context that draws each text as a filled red box, one size-wide cell a character, so
 * pixels show where it is; its font's ascent fills the line (1.25 em: ascent 1 em, descent
 * 0.25 em), so a line's box starts at the line's top (text-edit and agent-layer-extras tests)
 */
export function boxes(canvas: HTMLCanvasElement) {
  const data = new Uint8ClampedArray(canvas.width * canvas.height * 4)
  const state: Record<string, unknown> = { font: '10px sans-serif' }
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  // the context's transform (setTransform): a text's box is filled where its corners land
  let m = [1, 0, 0, 1, 0, 0]
  const api = {
    canvas,
    setTransform: (...t: number[]) => void (m = t),
    getTransform: () => ({ a: m[0]!, b: m[1]!, c: m[2]!, d: m[3]!, e: m[4]!, f: m[5]! }),
    measureText: (text: string) => ({
      width: [...text].length * size(),
      fontBoundingBoxAscent: size(),
      fontBoundingBoxDescent: size() * 0.25,
    }),
    fillText(text: string, x: number, baseline: number) {
      const y = state.textBaseline === 'alphabetic' ? baseline - size() : baseline
      const corners = [
        [x, y],
        [x + [...text].length * size(), y + size()],
      ].map(([px, py]) => [m[0]! * px! + m[2]! * py! + m[4]!, m[1]! * px! + m[3]! * py! + m[5]!])
      const [x0, x1] = [
        Math.min(corners[0]![0]!, corners[1]![0]!),
        Math.max(corners[0]![0]!, corners[1]![0]!),
      ]
      const [y0, y1] = [
        Math.min(corners[0]![1]!, corners[1]![1]!),
        Math.max(corners[0]![1]!, corners[1]![1]!),
      ]
      for (let yy = Math.round(y0); yy < Math.round(y1); yy++)
        for (let xx = Math.round(x0); xx < Math.round(x1); xx++)
          if (xx >= 0 && yy >= 0 && xx < canvas.width && yy < canvas.height)
            data.set([255, 0, 0, 255], (yy * canvas.width + xx) * 4)
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(data),
    }),
  }
  return new Proxy(api, {
    get: (target, key: string) =>
      key in target ? target[key as keyof typeof target] : (state[key] ?? (() => {})),
    set: (_, key: string, value) => ((state[key] = value), true),
  })
}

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
      constructor(private callback: (entries: unknown[]) => void) {}
      observe(target: Element) {
        this.callback([{ target, contentRect: { width: 400, height: 300 } }])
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
    start?: { open(): void; library?(): void; libraryHref?: string }
    /** the host's Add image as layer picker */
    openPicture?: () => Promise<File | null>
    /** the tab's long action closing would stop (EditorContext.onBusy) */
    onBusy?: (message: string | null) => void
    /** whether the tab is in front (EditorContext.front) */
    front?: FrontSignal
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
      ...(options.onBusy ? { onBusy: options.onBusy } : {}),
      ...(options.front ? { front: options.front } : {}),
    },
    ...(options.target ? { target: options.target } : {}),
  })
  const root = result.container.querySelector<HTMLElement>('[data-image-editor]')!
  const $ = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)
  const component = result.component as ReturnType<typeof ImageEditor>
  return { doc, root, $, ...result, component, edit: component.context().enqueue }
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

/**
 * clicks a menu button beside File (`id`: edit, select, image, layer or filter); when the click
 * opens the menu, waits for its rows, which load on first use, up to 10 s like the other
 * lazy-load waits (image-editor.md, Budgets)
 */
export async function clickMenu(
  $: (selector: string) => Element | null,
  id: 'edit' | 'select' | 'image' | 'layer' | 'filter',
) {
  const button = $(`[data-pe-${id}-menu]`) as HTMLElement
  await fireEvent.click(button)
  if (button.getAttribute('aria-expanded') !== 'true') return
  await vi.waitFor(
    () => {
      const panel = $(`[data-pe-menu="${id}"]`)
      if (!panel?.querySelector('[data-command]')) throw new Error(`the ${id} menu has no rows yet`)
      // a submenu row draws once the menu bar's submenu code is there
      if (panel.firstElementChild?.getAttribute('role') === 'separator')
        throw new Error(`the ${id} menu's first rows are not drawn yet`)
    },
    { timeout: 10_000 },
  )
}

/**
 * points at a submenu row of the open Image menu (`id`: adjustments or image-rotation) and
 * waits for its rows, up to 10 s like the other lazy-load waits (image-editor.md, Menus beside File;
 * the submenu's code loads on first use)
 */
export async function openSubmenu(
  $: (selector: string) => Element | null,
  id: 'adjustments' | 'image-rotation',
) {
  const row = await vi.waitFor(
    () => {
      const found = $(`[data-pe-${id}]`)
      if (!found) throw new Error(`the ${id} row is not drawn yet`)
      return found
    },
    { timeout: 10_000 },
  )
  // as a pointer moving onto it: over (another open submenu closes), then enter
  await fireEvent.pointerOver(row)
  await fireEvent.pointerEnter(row)
  await vi.waitFor(
    () => {
      if (!$('[data-menubar-submenu] [data-command]'))
        throw new Error(`the ${id} submenu has no rows yet`)
    },
    { timeout: 10_000 },
  )
}

/** the element once it is there: a part that loads on first use (image-editor.md, Budgets) */
export async function found<T extends Element = HTMLElement>(
  $: (selector: string) => Element | null,
  selector: string,
  /** Allow the first compilation of a lazy component on a shared test worker. */
  timeout = 10_000,
): Promise<T> {
  return vi.waitFor(
    () => {
      const element = $(selector)
      if (!element) throw new Error(`no ${selector} yet`)
      return element as T
    },
    { timeout },
  )
}
