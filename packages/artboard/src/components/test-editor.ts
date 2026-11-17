// SPDX-License-Identifier: Apache-2.0
// The mounted editor for jsdom tests of the canvas, its menus and its bars
// (canvas/canvas-gestures.test.ts, canvas/menus.test.ts, dialogs/palette.test.ts,
// panels/bars.test.ts): the browser APIs jsdom lacks, an editor opened on a document,
// controls found by their coverage id (`data-command`) and pointer events.
import { flushSync } from 'svelte'
import { vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import type { ArtboardDocument, CanvasElement } from '../types'

/** what jsdom does not have; call in a beforeAll */
export function stubBrowser() {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  // CSS.escape (the canvas finds an element's nodes by id): ids here are plain words
  globalThis.CSS ??= { escape: (s: string) => s } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
}

let disposeOpen: (() => void) | undefined

/** unmount the editor opened last; call in an afterEach */
export function closeEditor() {
  disposeOpen?.()
  disposeOpen = undefined
  document.body.replaceChildren()
}

/**
 * The editor mounted on a blank document of `kind`, its first page holding `elements`, at
 * zoom 1 with no pan (a client point is then a page point: jsdom's boxes are at 0, 0).
 */
export async function openEditor(
  elements: CanvasElement[] = [],
  opts: {
    kind?: ArtboardDocument['kind']
    width?: number
    height?: number
    context?: Partial<ArtboardEditorContext>
  } = {},
) {
  closeEditor()
  const width = opts.width ?? 1080
  const height = opts.height ?? 1080
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: { settings: { get: async (_: string, d: unknown) => d, set: async () => {} } },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank: { width, height, ...(opts.kind ? { kind: opts.kind } : {}) },
    ...opts.context,
  } as unknown as ArtboardEditorContext)
  disposeOpen = () => handle.dispose()
  const doc = { ...createDocument({ width, height }), kind: opts.kind ?? 'design' }
  doc.pages[0]!.elements = elements
  editor.loadDoc(doc)
  flushSync()
  editor.setViewport(1, { x: 0, y: 0 })
  flushSync()
  return { host, handle }
}

/** the control of the coverage entry `id` (its `data-command`; docs/testing/coverage.md) */
export function cmd<T extends HTMLElement = HTMLElement>(id: string, root: ParentNode = document) {
  return root.querySelector<T>(`[data-command="${id.replace(/"/g, '\\"')}"]`)
}

/** a pointer event of `type` at a client point, as the browser sends it */
export function pointer(
  target: EventTarget,
  type: string,
  clientX: number,
  clientY: number,
  init: PointerEventInit = {},
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'mouse',
      clientX,
      clientY,
      ...init,
    }),
  )
  flushSync()
}

/** a drag: down on `target`, moves in steps to the end point, up there (keys held on all) */
export function drag(
  target: Element,
  from: { x: number; y: number },
  to: { x: number; y: number },
  init: PointerEventInit = {},
) {
  pointer(target, 'pointerdown', from.x, from.y, init)
  for (const f of [0.25, 0.5, 1])
    pointer(window, 'pointermove', from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f, init)
  pointer(window, 'pointerup', to.x, to.y, init)
}

/** the page's elements, top level */
export const elements = () => editor.doc.pages[editor.pageIndex]!.elements

/** the canvas node of an element */
export const nodeOf = (id: string) =>
  cmd('canvas.marquee')!.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`)!
