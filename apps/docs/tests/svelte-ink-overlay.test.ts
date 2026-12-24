// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { HIGHLIGHTER_ALPHA, type InkAnnotation } from '@gladoffice/docs-core/editor/ink'
import Overlay from '../src/web-svelte/InkOverlay.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

vi.mock('react', () => {
  throw new Error('Svelte ink must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function setup() {
  const resized = { run: () => {}, disconnect: vi.fn() }
  const mutated = { run: () => {}, disconnect: vi.fn() }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized.run = callback
      }
      observe() {}
      disconnect = resized.disconnect
    },
  )
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        mutated.run = callback
      }
      observe() {}
      disconnect = mutated.disconnect
    },
  )
  const page = document.body.appendChild(document.createElement('div'))
  page.className = 'page-wrap'
  const editor = page.appendChild(document.createElement('div'))
  editor.className = 'ProseMirror'
  const paragraph = editor.appendChild(document.createElement('p'))
  paragraph.dataset.idx = '7'
  const rect = (left: number, top: number) => ({
    left,
    top,
    width: 400,
    height: 500,
    right: left + 400,
    bottom: top + 500,
    x: left,
    y: top,
    toJSON() {},
  })
  let top = 80
  paragraph.getBoundingClientRect = () => rect(120, top)
  const target = page.appendChild(document.createElement('div'))
  target.style.display = 'contents'
  const add = vi.fn((annotation: InkAnnotation) => {
    props.annotations = [...props.annotations, annotation]
  })
  const remove = vi.fn((ids: string[]) => {
    props.annotations = props.annotations.filter((ann: InkAnnotation) => !ids.includes(ann.id))
  })
  const props: ComponentProps<typeof Overlay> = createComponentProps({
    tool: 'pen',
    color: '123456',
    width: 3.5,
    zoom: 200,
    annotations: [],
    onAdd: add,
    onRemove: remove,
  })
  const component = mount(Overlay, { target, props })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  flushSync()
  const overlay = target.querySelector<HTMLDivElement>('.ink-overlay')!
  overlay.getBoundingClientRect = () => rect(100, 40)
  overlay.setPointerCapture = vi.fn()
  overlay.releasePointerCapture = vi.fn()
  overlay.hasPointerCapture = () => true
  resized.run()
  flushSync()
  const pointer = (type: string, x = 140, y = 100, id = 1) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: x,
      clientY: y,
    })
    Object.defineProperty(event, 'pointerId', { value: id })
    overlay.dispatchEvent(event)
    return event
  }
  return {
    props,
    overlay,
    pointer,
    add,
    remove,
    resized,
    mutated,
    dispose,
    moveAnchor: () => {
      top = 120
      mutated.run()
    },
  }
}

it('Docs Svelte ink normalizes zoom and follows paragraph anchors', async () => {
  const ui = setup()
  expect(ui.pointer('pointerdown').defaultPrevented).toBe(true)
  ui.pointer('pointermove', 180, 120)
  ui.pointer('pointerup', 180, 120)
  await tick()
  expect(ui.add).toHaveBeenCalledOnce()
  expect(ui.add.mock.lastCall?.[0]).toMatchObject({
    anchorIndex: 7,
    stroke: {
      tool: 'pen',
      color: '123456',
      width: 3.5,
      points: [
        { x: 10, y: 10 },
        { x: 30, y: 20 },
      ],
    },
  })
  const path = ui.overlay.querySelector('path')!
  expect(path.getAttribute('stroke')).toBe('#123456')
  expect(path.getAttribute('stroke-width')).toBe('3.5')
  expect(path.getAttribute('transform')).toBe('translate(10 20)')
  ui.moveAnchor()
  await tick()
  expect(path.getAttribute('transform')).toBe('translate(10 40)')
})

it('Docs Svelte ink retains highlighter opacity and finishes only the captured pointer', async () => {
  const ui = setup()
  ui.props.tool = 'highlighter'
  ui.props.width = 10
  await tick()
  ui.pointer('pointerdown')
  ui.pointer('pointermove', 200, 200, 2)
  ui.pointer('pointerup', 200, 200, 2)
  expect(ui.add).not.toHaveBeenCalled()
  ui.pointer('pointermove', 180, 120)
  ui.pointer('pointerup', 180, 120)
  await tick()
  expect(ui.add.mock.lastCall?.[0].stroke?.points).toHaveLength(2)
  expect(ui.overlay.querySelector('path')?.getAttribute('stroke-opacity')).toBe(
    String(HIGHLIGHTER_ALPHA),
  )
})

it('Docs Svelte ink erases vectors and imported images once per gesture', async () => {
  const ui = setup()
  ui.props.annotations = [
    {
      id: 'vector',
      anchorIndex: 7,
      stroke: {
        tool: 'pen',
        color: '123456',
        width: 2,
        points: [
          { x: 10, y: 10 },
          { x: 30, y: 20 },
        ],
      },
    },
    {
      id: 'image',
      anchorIndex: 7,
      image: {
        dataUrl: 'data:image/png;base64,x',
        offsetXPx: 50,
        offsetYPx: 10,
        widthPx: 20,
        heightPx: 20,
      },
    },
  ]
  ui.props.tool = 'eraser'
  await tick()
  expect(ui.overlay.querySelector('image')?.getAttribute('href')).toBe('data:image/png;base64,x')
  ui.pointer('pointerdown')
  ui.pointer('pointermove')
  await tick()
  expect(ui.overlay.querySelectorAll('path')).toHaveLength(0)
  expect(ui.remove).not.toHaveBeenCalled()
  ui.pointer('pointermove', 230, 110)
  ui.pointer('pointerup', 230, 110)
  await tick()
  // one change for the whole drag, so one undo step
  expect(ui.remove.mock.calls).toEqual([[['vector', 'image']]])
  expect(ui.overlay.querySelectorAll('path, image')).toHaveLength(0)
})

it.each(['cancel', 'select', 'eraser', 'zoom', 'dispose'] as const)(
  'Docs Svelte ink cancels unfinished gestures and releases observers: %s',
  async (action) => {
    const ui = setup()
    ui.pointer('pointerdown')
    ui.pointer('pointermove', 180, 120)
    if (action === 'cancel') ui.pointer('pointercancel')
    else if (action === 'select' || action === 'eraser') ui.props.tool = action
    else if (action === 'zoom') ui.props.zoom = 100
    else await ui.dispose()
    await tick()
    ui.pointer('pointerup', 180, 120)
    expect(ui.add).not.toHaveBeenCalled()
    expect(ui.remove).not.toHaveBeenCalled()
    await ui.dispose()
    expect(ui.resized.disconnect).toHaveBeenCalled()
    expect(ui.mutated.disconnect).toHaveBeenCalled()
  },
)
