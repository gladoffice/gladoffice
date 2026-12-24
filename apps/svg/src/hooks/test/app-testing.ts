// SPDX-License-Identifier: Apache-2.0
// The whole SVG editor mounted in jsdom for command tests (test helper, never exported).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { vi } from 'vitest'
import App from '../../App.svelte'
import { makeProject, rect } from '../../bones/testing'
import type { BoneNode } from '../../bones/types'
import { Editor, type EditorMode } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'

/**
 * The artboard is 800 × 600 and drawn at 800 × 600 client pixels from the page's corner, so a
 * client point is the same artboard point; pointer capture is a no-op. Call in `beforeEach`
 * (and `vi.restoreAllMocks()` after).
 */
export function stubCanvasLayout(): void {
  vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON: () => ({}),
  })
  for (const name of ['setPointerCapture', 'releasePointerCapture'] as const)
    Object.defineProperty(Element.prototype, name, { configurable: true, value: () => undefined })
  Object.assign(systemClipboard, { data: {}, files: [] })
  document.execCommand = (type) => clipboardEvent(type).defaultPrevented
  Object.defineProperty(Element.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => false,
  })
}

/** The system clipboard, as the browser's own copy, cut and paste events see it. */
export const systemClipboard = { data: {} as Record<string, string>, files: [] as File[] }

/** The browser's event for a clipboard key or `execCommand`; a taken copy replaces what is there. */
export function clipboardEvent(type: string, target: EventTarget = document.body): Event {
  const held = type === 'paste' ? systemClipboard : { data: {}, files: [] }
  const data: Record<string, string> = { ...held.data }
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, {
    clipboardData: {
      files: held.files,
      types: [...Object.keys(data), ...(held.files.length ? ['Files'] : [])],
      getData: (format: string) => data[format] ?? '',
      setData: (format: string, value: string) => (data[format] = value),
    },
  })
  target.dispatchEvent(event)
  if (type !== 'paste' && event.defaultPrevented)
    Object.assign(systemClipboard, { data, files: [] })
  flushSync()
  return event
}

/** Two visible rectangles `a` (10, 10) and `b` (100, 100), each 40 × 20, by default. */
export function mountApp(
  nodes: BoneNode[] = [rect('a', { x: 10, y: 10 }), rect('b', { x: 100, y: 100 })],
  mode: EditorMode = 'design',
) {
  // keys reach the editor from anywhere inside it, as in mount.ts
  const host = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ keyTarget: host })
  editor.document.replaceProject(makeProject({ bones: [], nodes }), true)
  enterMode(editor, mode)
  const view = render(App, { target: host, props: { editor, onImportLottie: () => undefined } })
  const viewport = view.container.querySelector<HTMLElement>('.canvas-viewport')!
  const key = (init: KeyboardEventInit, target: EventTarget = editor.keyTarget) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    flushSync()
    // a clipboard key no handler took: the browser goes on to its own event
    const type = { c: 'copy', x: 'cut', v: 'paste' }[init.key ?? '']
    if (type && init.ctrlKey && !event.defaultPrevented) clipboardEvent(type, target)
    return event
  }
  const pointer = { pointerId: 1, button: 0 }
  /** A press, moves and a release on the canvas, in client (= artboard) points. */
  const drag = (
    points: [number, number][],
    init: PointerEventInit = {},
    target: Element = viewport,
  ) => {
    const [first, ...rest] = points
    fireEvent.pointerDown(target, { ...pointer, ...init, clientX: first![0], clientY: first![1] })
    for (const [x, y] of rest)
      fireEvent.pointerMove(viewport, { ...pointer, ...init, clientX: x, clientY: y })
    const [x, y] = points.at(-1)!
    fireEvent.pointerUp(viewport, { ...pointer, ...init, clientX: x, clientY: y })
    flushSync()
  }
  const click = (x: number, y: number, init: PointerEventInit = {}, target?: Element) =>
    drag([[x, y]], init, target)
  /** Opens a top menu (Edit, View, Help) and clicks one of its items. */
  const menu = (name: string, item: string | RegExp) => {
    view.getByRole('button', { name }).click()
    flushSync()
    const items = [...document.querySelectorAll<HTMLElement>('.gladoffice-menu [role^="menuitem"]')]
    const entry = items.find((element) =>
      typeof item === 'string'
        ? element.textContent?.replace(/\s+/g, ' ').trim().startsWith(item)
        : item.test(element.textContent ?? ''),
    )
    if (!entry) throw new Error(`no menu item ${String(item)} in ${name}`)
    ;(entry as HTMLButtonElement).click()
    flushSync()
  }
  /** Right-clicks a layer on the canvas and clicks an item of the layer menu. */
  const contextMenu = (id: string, item: string) => {
    const shape = viewport.querySelector(`[data-node-id="${id}"]`)!
    fireEvent.contextMenu(shape, { clientX: 20, clientY: 20 })
    flushSync()
    view.getByRole('menuitem', { name: item }).click()
    flushSync()
  }
  const project = () => editor.document.project
  return { editor, view, viewport, key, drag, click, menu, contextMenu, project }
}
