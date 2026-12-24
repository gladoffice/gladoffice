// SPDX-License-Identifier: Apache-2.0
// The 3D editor's toolbar, Views, outliner and viewport commands (docs/spec/scene3d.md, The
// editor) and what each one does to the document or the view, with the in-memory document and
// view of fake-doc.ts in place of core.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { IS_MAC } from '@gladoffice/i18n'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { DEFAULTS, FakeDoc, FakeView, node } from './fake-doc'

/** the fake view, recording the directions Views asks for */
class View extends FakeView {
  views: string[] = []
  override setView(direction?: string) {
    this.views.push(direction!)
  }
}

let nextDoc: FakeDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? new FakeDoc(),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) => new View(options),
    primitiveDefaults: (shape: string) => DEFAULTS[shape] ?? {},
  }
})

const { mountEditor } = await import('../src/index')
type SceneNode = import('../src/core').SceneNode

let handle: EditorHandle | undefined
let host: HTMLElement
let doc: FakeDoc

async function open(tree: SceneNode[] = []) {
  host = document.body.appendChild(document.createElement('div'))
  doc = new FakeDoc(tree)
  nextDoc = doc
  const ctx: EditorContext = {
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  handle = await mountEditor(host, ctx)
  flushSync()
  return FakeView.last as View
}

async function settle() {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve()
    await tick()
  }
  flushSync()
}

const editor = () => host.querySelector<HTMLElement>('.s3-editor')!
const row = (id: string) => host.querySelector<HTMLElement>(`[role="treeitem"][data-id="${id}"]`)
const ids = () =>
  [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((r) => r.dataset.id)
const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )
const menuItem = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (b) => b.textContent?.trim() === name,
  )
function key(
  key: string,
  options: { mod?: boolean; shift?: boolean; target?: HTMLElement } = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    shiftKey: options.shift ?? false,
    ctrlKey: Boolean(options.mod && !IS_MAC),
    metaKey: Boolean(options.mod && IS_MAC),
  })
  ;(options.target ?? editor()).dispatchEvent(event)
  flushSync()
  return event
}
/** a click in the viewport where the view finds `id` */
function pick(id: string | null, shift = false) {
  FakeView.last!.nextPick = id
  const canvas = host.querySelector<HTMLElement>('.s3-viewport canvas')!
  canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, shiftKey: shift }))
  canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, shiftKey: shift }))
  flushSync()
}
function contextMenu(id: string) {
  row(id)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  flushSync()
}
const box = (id: string, name = id) => node(id, 'primitive', { name, shape: 'box' })

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  handle?.dispose()
  handle = undefined
  nextDoc = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('Quick access and the toolbar', () => {
  it('Redo in Quick access puts back the step Undo took', async () => {
    await open()
    button('Add')!.click()
    flushSync()
    menuItem('Cube')!.click()
    await settle()
    const redo = button('Redo')!
    expect(redo.disabled).toBe(true)
    button('Undo')!.click()
    await settle()
    expect(doc.describe()).toEqual([])
    expect(redo.disabled).toBe(false)
    redo.click()
    await settle()
    expect(doc.describe()).toMatchObject([{ kind: 'primitive', shape: 'box', name: 'Cube' }])
    expect(ids()).toEqual([doc.describe()[0]!.id])
    expect(redo.disabled).toBe(true)
  })

  it('the tool buttons choose the gizmo and show which is on', async () => {
    const view = await open()
    for (const [label, mode] of [
      ['Move', 'move'],
      ['Rotate', 'rotate'],
      ['Scale', 'scale'],
      ['Select', null],
    ] as const) {
      button(label)!.click()
      await settle()
      expect(view.mode, label).toBe(mode)
      expect(button(label)!.getAttribute('aria-pressed')).toBe('true')
    }
  })

  it('Snapping, Grid and the shading buttons set the view and show their state', async () => {
    const view = await open()
    const snapping = button('Snapping')!
    snapping.click()
    await settle()
    expect(view.snapping).toEqual([0.1, 15])
    expect(snapping.getAttribute('aria-pressed')).toBe('true')
    // a gizmo chosen after it snaps as well
    button('Move')!.click()
    await settle()
    expect(view.snapping).toEqual([0.1, 15])
    snapping.click()
    await settle()
    expect(view.snapping).toEqual([null, null])
    expect(snapping.getAttribute('aria-pressed')).toBe('false')

    const grid = button('Grid')!
    expect(view.grid).toBe(true)
    grid.click()
    flushSync()
    expect(view.grid).toBe(false)
    expect(grid.getAttribute('aria-pressed')).toBe('false')
    grid.click()
    flushSync()
    expect(view.grid).toBe(true)

    for (const [label, shading] of [
      ['Wireframe', 'wireframe'],
      ['Rendered', 'rendered'],
      ['Solid', 'solid'],
    ] as const) {
      button(label)!.click()
      flushSync()
      expect(view.shading, label).toBe(shading)
      expect(button(label)!.getAttribute('aria-pressed')).toBe('true')
    }
    // none of these is an edit of the document
    expect(doc.steps).toBe(0)
  })

  it('Views look from the front, the right and the top, and Camera looks through the render camera', async () => {
    const view = await open([box('a'), node('c1', 'camera'), node('c2', 'camera')])
    const lenses = new Map([
      ['c1', { lens: 'c1' }],
      ['c2', { lens: 'c2' }],
    ])
    vi.spyOn(doc, 'node').mockImplementation((id: string) => lenses.get(id) as never)
    const views = (entry: string) => {
      button('Views')!.click()
      flushSync()
      menuItem(entry)!.click()
      flushSync()
    }
    views('Front')
    views('Right')
    views('Top')
    expect(view.views).toEqual(['front', 'right', 'top'])
    // without a render camera: the first camera of the scene
    views('Camera')
    expect(view.camera).toBe(lenses.get('c1'))
    // a view from Views leaves the camera
    views('Front')
    expect(view.camera).toBeNull()
    expect(view.views.at(-1)).toBe('front')
    // with a render camera: that one
    await doc.apply([{ op: 'scene', activeCamera: 'c2' }])
    await settle()
    views('Camera')
    expect(view.camera).toBe(lenses.get('c2'))
    // Escape goes back to the free camera
    key('Escape')
    expect(view.camera).toBeNull()
  })

  it('Frame selection and F frame the selected objects', async () => {
    const view = await open([box('a'), box('b')])
    row('a')!.click()
    flushSync()
    button('Frame selection')!.click()
    expect(view.framed.at(-1)).toEqual(['a'])
    row('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    flushSync()
    key('f')
    expect(view.framed.at(-1)).toEqual(['a', 'b'])
  })

  it('Escape closes an open drawer before it clears the selection', async () => {
    await open([box('a')])
    row('a')!.click()
    flushSync()
    button('Properties')!.click()
    flushSync()
    const right = host.querySelector<HTMLElement>('.s3-right')!
    expect(right.hidden).toBe(false)
    key('Escape')
    expect(right.hidden).toBe(true)
    expect(row('a')!.getAttribute('aria-selected')).toBe('true')
    key('Escape')
    expect(row('a')!.getAttribute('aria-selected')).toBe('false')
  })

  it('Add › Model from file… adds every chosen model, each as one step', async () => {
    await open()
    const files = [
      new File([new Uint8Array([1])], 'robot.glb'),
      new File([new Uint8Array([2])], 'chair.obj'),
    ]
    let accept = ''
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
      this: HTMLInputElement,
    ) {
      accept = this.accept
      expect(this.multiple).toBe(true)
      Object.defineProperty(this, 'files', { value: files })
      this.dispatchEvent(new Event('change'))
    })
    button('Add')!.click()
    flushSync()
    menuItem('Model from file…')!.click()
    await vi.waitFor(() => expect(doc.describe()).toHaveLength(2))
    await settle()
    expect(accept).toBe('.glb,.gltf,.obj,.stl')
    expect(doc.describe().map((n) => [n.kind, n.name])).toEqual([
      ['model', 'robot'],
      ['model', 'chair'],
    ])
    expect(doc.log.map((step) => step.ops[0])).toMatchObject([
      { op: 'add', node: { kind: 'model', asset: 'asset1' } },
      { op: 'add', node: { kind: 'model', asset: 'asset2' } },
    ])
    // the last one added is selected
    expect(row(doc.describe()[1]!.id)!.getAttribute('aria-selected')).toBe('true')
  })
})

describe('the viewport', () => {
  it('a click picks the object under it; Shift adds and removes', async () => {
    const view = await open([box('a'), box('b')])
    pick('a')
    expect(view.selected).toEqual(['a'])
    expect(row('a')!.getAttribute('aria-selected')).toBe('true')
    pick('b', true)
    expect(view.selected).toEqual(['a', 'b'])
    pick('a', true)
    expect(view.selected).toEqual(['b'])
    pick('a')
    expect(view.selected).toEqual(['a'])
    // Shift on nothing keeps the selection, a plain click on nothing clears it
    pick(null, true)
    expect(view.selected).toEqual(['a'])
    pick(null)
    expect(view.selected).toEqual([])
  })
})

describe('the outliner', () => {
  it('Group puts the selected objects into a new group where the first was, as one undo step', async () => {
    await open([box('a'), box('b'), box('c')])
    row('b')!.click()
    row('c')!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    flushSync()
    contextMenu('c')
    menuItem('Group')!.click()
    await settle()
    expect(doc.steps).toBe(1)
    const [a, group] = doc.describe()
    expect(a!.id).toBe('a')
    expect(group).toMatchObject({ kind: 'group', name: 'Group' })
    expect(group!.children.map((n) => n.id)).toEqual(['b', 'c'])
    expect(doc.describe()).toHaveLength(2)
    expect(row(group!.id)!.getAttribute('aria-selected')).toBe('true')
    expect(doc.log.at(-1)!.label).toBe('Group')
    await handle!.undo!()
    await settle()
    expect(doc.describe().map((n) => n.id)).toEqual(['a', 'b', 'c'])
  })

  it('Rename from the menu and F2 rename the row; Escape keeps the name', async () => {
    await open([box('a', 'Box A'), box('b', 'Box B')])
    contextMenu('a')
    menuItem('Rename')!.click()
    flushSync()
    let input = row('a')!.querySelector<HTMLInputElement>('input.s3-rename')!
    expect(document.activeElement).toBe(input)
    input.value = 'Shelf'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'rename', id: 'a', name: 'Shelf' }])
    expect(row('a')!.textContent).toContain('Shelf')
    expect(document.activeElement).toBe(row('a'))
    // Rename is for one row only
    row('a')!.click()
    row('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    row('b')!.focus()
    flushSync()
    contextMenu('b')
    expect(menuItem('Rename')!.disabled).toBe(true)
    key('Escape', { target: host.querySelector<HTMLElement>('[role="menu"]')! })
    // a context menu has no button: the row it is for gets the focus back
    expect(document.activeElement).toBe(row('b'))
    // F2 on a focused row; Escape leaves the name as it was
    row('b')!.click()
    flushSync()
    key('F2', { target: row('b')! })
    input = row('b')!.querySelector<HTMLInputElement>('input.s3-rename')!
    input.value = 'Nope'
    // an input method's own Escape does not end the rename
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
    )
    flushSync()
    expect(row('b')!.querySelector('input')).toBe(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(row('b')!.querySelector('input')).toBeNull()
    expect(row('b')!.textContent).toContain('Box B')
    expect(document.activeElement).toBe(row('b'))
    expect(doc.steps).toBe(1)
  })

  it('the keyboard moves between rows, folds a group, selects and opens the row menu', async () => {
    await open([
      box('a'),
      node('g', 'group', { name: 'Group', children: [box('c', 'Inner')] }),
      box('b'),
    ])
    expect(ids()).toEqual(['a', 'g', 'c', 'b'])
    row('a')!.focus()
    key('ArrowDown', { target: row('a')! })
    expect(document.activeElement).toBe(row('g'))
    // left folds the group, right unfolds it
    key('ArrowLeft', { target: row('g')! })
    expect(ids()).toEqual(['a', 'g', 'b'])
    expect(row('g')!.getAttribute('aria-expanded')).toBe('false')
    key('ArrowDown', { target: row('g')! })
    expect(document.activeElement).toBe(row('b'))
    key('ArrowUp', { target: row('b')! })
    key('ArrowRight', { target: row('g')! })
    expect(ids()).toEqual(['a', 'g', 'c', 'b'])
    // right again goes to the first child, left on a child to its parent
    key('ArrowRight', { target: row('g')! })
    expect(document.activeElement).toBe(row('c'))
    key('ArrowLeft', { target: row('c')! })
    expect(document.activeElement).toBe(row('g'))
    row('g')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', altKey: true, bubbles: true }),
    )
    expect(document.activeElement).toBe(row('g'))
    // right to left, the two swap
    row('g')!.style.direction = row('c')!.style.direction = 'rtl'
    key('ArrowLeft', { target: row('g')! })
    expect(document.activeElement).toBe(row('c'))
    key('ArrowRight', { target: row('c')! })
    expect(document.activeElement).toBe(row('g'))
    row('g')!.style.direction = row('c')!.style.direction = ''
    key('End', { target: row('g')! })
    expect(document.activeElement).toBe(row('b'))
    key('Home', { target: row('b')! })
    expect(document.activeElement).toBe(row('a'))
    // Enter selects, Shift+Enter adds
    key('Enter', { target: row('g')! })
    expect(row('g')!.getAttribute('aria-selected')).toBe('true')
    key('Enter', { target: row('a')!, shift: true })
    expect(['a', 'g'].every((id) => row(id)!.getAttribute('aria-selected') === 'true')).toBe(true)
    key(' ', { target: row('b')! })
    expect(row('b')!.getAttribute('aria-selected')).toBe('true')
    expect(row('a')!.getAttribute('aria-selected')).toBe('false')
    // Shift+F10 opens the row's menu, whose Duplicate copies it
    key('F10', { target: row('b')!, shift: true })
    await tick()
    menuItem('Duplicate')!.click()
    await settle()
    expect(doc.log.at(-1)!.ops).toMatchObject([{ op: 'duplicate', id: 'b' }])
    expect(doc.describe()).toHaveLength(4)
  })
})
