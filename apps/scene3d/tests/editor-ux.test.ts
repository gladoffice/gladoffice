// SPDX-License-Identifier: Apache-2.0
// The 3D editor's usability fixes (docs/spec/scene3d.md, The editor; review of 2026-11-13)
// with the in-memory document and view of fake-doc.ts in place of core.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { IS_MAC } from '@gladoffice/i18n'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { DEFAULTS, FakeDoc, FakeView, node } from './fake-doc'

let nextDoc: FakeDoc | undefined
vi.mock('../src/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core')>()
  return {
    ...real,
    createDoc: () => nextDoc ?? new FakeDoc(),
    openDoc: (bytes: Uint8Array, name: string) => FakeDoc.open(bytes, name),
    createView: (_root: unknown, options: import('../src/core').ViewOptions) =>
      new FakeView(options),
    primitiveDefaults: (shape: string) => DEFAULTS[shape] ?? {},
  }
})

const { mountEditor } = await import('../src/index')
const { SceneController } = await import('../src/controller.svelte')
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
  return ctx
}

async function settle() {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve()
    await tick()
  }
  flushSync()
}

const editor = () => host.querySelector<HTMLElement>('.s3-editor')!
const row = (id: string) => host.querySelector<HTMLElement>(`[role="treeitem"][data-id="${id}"]`)!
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
  options: { mod?: boolean; shift?: boolean; target?: HTMLElement; code?: string } = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    code: options.code ?? '',
    bubbles: true,
    cancelable: true,
    shiftKey: options.shift ?? false,
    ctrlKey: Boolean(options.mod && !IS_MAC),
    metaKey: Boolean(options.mod && IS_MAC),
  })
  ;(options.target ?? editor()).dispatchEvent(event)
  return event
}
const field = (section: string, label: string, nth = 0) => {
  const box = [...host.querySelectorAll('section')].find(
    (s) => s.querySelector('h3')?.textContent === section,
  )!
  const scrub = [...box.querySelectorAll('label')].filter((l) => l.textContent?.trim() === label)[
    nth
  ]!
  return document.getElementById(scrub.htmlFor) as HTMLInputElement
}
function change(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
}
const three = () => [
  node('a', 'primitive', { name: 'A', shape: 'box' }),
  node('b', 'primitive', { name: 'B', shape: 'box' }),
  node('c', 'light', { name: 'C' }),
]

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
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('3D editor usability', () => {
  it('the outliner menu opens at the pointer inside a page that starts 64 px down', async () => {
    await open(three())
    // the editor page's containing block starts 64 px down (contain: strict)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      // the shared placement's probe covers the containing block: the page, 64 px down
      if (this.style.visibility === 'hidden')
        return { left: 0, top: 64, width: innerWidth, height: innerHeight - 64 } as DOMRect
      const left = parseFloat(this.style.left) || 0
      const top = parseFloat(this.style.top) || 0
      return { left, top: top + 64, width: 200, height: 120 } as DOMRect
    })
    row('b').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, clientX: 30, clientY: 150 }),
    )
    flushSync()
    await tick()
    const menu = host.querySelector<HTMLElement>('[role="menu"]')!
    expect([menu.style.left, menu.style.top]).toEqual(['30px', '86px'])
  })

  it('a long touch press on an outliner row opens its menu', async () => {
    await open(three())
    vi.useFakeTimers()
    const press = (type: string, pointerType = 'touch', x = 20, y = 40) =>
      row('b').dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerType, clientX: x, clientY: y }),
      )
    // a short tap opens nothing
    press('pointerdown')
    vi.advanceTimersByTime(200)
    press('pointerup')
    vi.advanceTimersByTime(600)
    flushSync()
    expect(host.querySelector('[role="menu"]')).toBeNull()
    // a mouse press held long opens nothing either
    press('pointerdown', 'mouse')
    vi.advanceTimersByTime(600)
    flushSync()
    expect(host.querySelector('[role="menu"]')).toBeNull()
    press('pointerup', 'mouse')
    // a press that moves is a scroll or a drag
    press('pointerdown')
    press('pointermove', 'touch', 20, 70)
    vi.advanceTimersByTime(600)
    flushSync()
    expect(host.querySelector('[role="menu"]')).toBeNull()
    press('pointerup')
    // 500 ms held: the row menu, on the pressed row
    press('pointerdown')
    vi.advanceTimersByTime(500)
    flushSync()
    expect(host.querySelector('[role="menu"]')).not.toBeNull()
    expect(menuItem('Delete')).toBeDefined()
    expect(FakeView.last!.selected).toEqual(['b'])
    // the click that ends the press does not select again or close the menu
    press('pointerup')
    row('b').click()
    flushSync()
    expect(host.querySelector('[role="menu"]')).not.toBeNull()
    vi.useRealTimers()
    menuItem('Delete')!.click()
    await settle()
    expect(doc.describe().map((n) => n.id)).toEqual(['a', 'c'])
  })

  it('a typed number keeps its full precision within the limits', async () => {
    await open([
      node('a', 'primitive', {
        name: 'Box',
        shape: 'box',
        params: { width: 1, height: 1, depth: 1 },
        material: { color: '#cccccc', metalness: 0, roughness: 0.5 },
      }),
    ])
    row('a').click()
    flushSync()
    change(field('Transform', 'X'), '0.25')
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'transform', id: 'a', position: [0.25, 0, 0] }])
    change(field('Transform', 'X'), '1.234')
    await settle()
    expect(doc.describe()[0]!.position[0]).toBe(1.234)
    change(field('Transform', 'Y', 1), '22.5')
    await settle()
    expect(doc.describe()[0]!.rotation[1]).toBe(22.5)
    // the limits still hold: metalness is 0 to 1
    change(field('Material', 'Metalness'), '1.5')
    await settle()
    expect(doc.describe()[0]!.material!.metalness).toBe(1)
  })

  it('Ctrl+Z works after deleting the focused row', async () => {
    await open(three())
    row('b').click()
    flushSync()
    row('b').focus()
    key('Delete', { target: row('b') })
    await settle()
    expect(doc.describe().map((n) => n.id)).toEqual(['a', 'c'])
    // the row is gone: the focus is back on the editor, so its keys still work
    await vi.waitFor(() => expect(document.activeElement).toBe(editor()))
    key('z', { mod: true, target: document.activeElement as HTMLElement })
    await settle()
    expect(doc.describe().map((n) => n.id)).toEqual(['a', 'b', 'c'])
    // the same from the row menu
    row('a').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }))
    flushSync()
    await tick()
    menuItem('Delete')!.click()
    await settle()
    expect(doc.describe().map((n) => n.id)).toEqual(['b', 'c'])
    await vi.waitFor(() => expect(document.activeElement).toBe(editor()))
  })

  it('Tab enters edit mode only on a selected mesh node and otherwise moves the focus', async () => {
    await open(three())
    const toggle = vi.spyOn(SceneController.prototype, 'toggleEditMode').mockResolvedValue()
    // nothing selected, or a light: Tab is the browser's
    expect(key('Tab').defaultPrevented).toBe(false)
    row('c').click()
    flushSync()
    expect(key('Tab').defaultPrevented).toBe(false)
    expect(toggle).not.toHaveBeenCalled()
    expect(host.querySelector('.s3-message')).toBeNull()
    // one box selected: Tab enters edit mode
    row('a').click()
    flushSync()
    expect(key('Tab').defaultPrevented).toBe(true)
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  it('Ctrl+A selects every node, Escape clears the selection, Shift+arrow nudges 1 m', async () => {
    await open([
      node('a', 'primitive', { name: 'A', shape: 'box' }),
      node('g', 'group', { name: 'G', children: [node('c', 'light', { name: 'C' })] }),
    ])
    const all = key('a', { mod: true })
    expect(all.defaultPrevented).toBe(true)
    flushSync()
    expect(FakeView.last!.selected).toEqual(['a', 'g', 'c'])
    // a Russian layout's key at the same place does the same
    key('Escape')
    key('ф', { mod: true, code: 'KeyA' })
    flushSync()
    expect(FakeView.last!.selected).toEqual(['a', 'g', 'c'])
    // a group and its child move once
    key('ArrowRight', { shift: true })
    await settle()
    expect(doc.describe()[0]!.position).toEqual([1, 0, 0])
    expect(doc.describe()[1]!.position).toEqual([1, 0, 0])
    expect(doc.describe()[1]!.children[0]!.position).toEqual([0, 0, 0])
    key('ArrowUp')
    await settle()
    expect(doc.describe()[0]!.position).toEqual([1, 0, -0.1])
    // Escape clears the selection when nothing else takes it
    expect(key('Escape').defaultPrevented).toBe(true)
    flushSync()
    expect(FakeView.last!.selected).toEqual([])
    expect(row('a').getAttribute('aria-selected')).toBe('false')
    // with nothing selected Escape is not taken
    expect(key('Escape').defaultPrevented).toBe(false)
  })

  it('Escape leaves the camera view before it clears the selection', async () => {
    await open([
      node('cam', 'camera', {
        name: 'Cam',
        camera: { camera: 'perspective', fov: 50, size: 5, near: 0.1, far: 100 },
      }),
    ])
    row('cam').click()
    flushSync()
    button('Look through')!.click()
    flushSync()
    expect(button('Look through')!.getAttribute('aria-pressed')).toBe('true')
    expect(key('Escape').defaultPrevented).toBe(true)
    flushSync()
    expect(button('Look through')!.getAttribute('aria-pressed')).toBe('false')
    expect(FakeView.last!.selected).toEqual(['cam'])
    key('Escape')
    flushSync()
    expect(FakeView.last!.selected).toEqual([])
  })

  it('Shift+click selects a range of outliner rows and Ctrl or Cmd+click toggles one', async () => {
    await open([
      ...three(),
      node('d', 'primitive', { name: 'D', shape: 'box' }),
      node('e', 'primitive', { name: 'E', shape: 'box' }),
    ])
    const click = (id: string, mods: MouseEventInit = {}) => {
      row(id).dispatchEvent(new MouseEvent('click', { bubbles: true, ...mods }))
      flushSync()
    }
    const mod = IS_MAC ? { metaKey: true } : { ctrlKey: true }
    click('b')
    click('d', { shiftKey: true })
    expect(FakeView.last!.selected).toEqual(['b', 'c', 'd'])
    // upwards from the same anchor
    click('a', { shiftKey: true })
    expect(FakeView.last!.selected).toEqual(['b', 'a'])
    click('e', mod)
    expect(FakeView.last!.selected).toEqual(['b', 'a', 'e'])
    click('a', mod)
    expect(FakeView.last!.selected).toEqual(['b', 'e'])
    // the toggled row is the next range's anchor
    click('c', { shiftKey: true })
    expect(FakeView.last!.selected).toEqual(['a', 'b', 'c'])
  })

  it('the selected row scrolls into view in the outliner', async () => {
    await open(three())
    const scrolled: Element[] = []
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this)
    }
    try {
      row('a').click()
      key('d', { mod: true })
      await settle()
      const copy = FakeView.last!.selected[0]!
      expect(copy).not.toBe('a')
      expect(scrolled.at(-1)).toBe(row(copy))
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
    }
  })

  it('a toolbar menu shows under its button outside the scrolling toolbar', async () => {
    await open()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('aria-haspopup'))
        return { left: 50, right: 110, top: 64, bottom: 92, width: 60, height: 28 } as DOMRect
      if (this.style.visibility === 'hidden')
        return { left: 0, top: 64, width: innerWidth, height: innerHeight - 64 } as DOMRect
      const left = parseFloat(this.style.left) || 0
      const top = parseFloat(this.style.top) || 0
      return { left, top: top + 64, width: 200, height: 300 } as DOMRect
    })
    button('Add')!.click()
    flushSync()
    await tick()
    const menu = host.querySelector<HTMLElement>('[role="menu"]')!
    // fixed under the button, so the toolbar's horizontal scroll does not clip it
    expect([menu.style.left, menu.style.top]).toEqual(['50px', '28px'])
  })

  it("the Background well shows the theme's canvas while it follows the theme", async () => {
    await open()
    const well = () => host.querySelector<HTMLButtonElement>('.s3-props .color-well')!
    expect(well().style.background).toBe('rgb(32, 32, 32)')
    well().click()
    // the palette loads lazily after the click
    await vi.waitFor(() => {
      flushSync()
      expect(host.querySelector('.gcp-auto')).not.toBeNull()
    })
    host.querySelector<HTMLButtonElement>('.gcp-auto')!.click()
    await settle()
    expect(doc.log.at(-1)!.ops).toEqual([{ op: 'scene', background: null }])
    // not white: the well is painted with the viewport's own --canvas token
    expect(well().style.background).toBe('')
    expect(well().closest('.s3-color')!.classList.contains('s3-color-auto')).toBe(true)
    well().click()
    await vi.waitFor(() => {
      flushSync()
      expect(host.querySelector('.gcp-auto')).not.toBeNull()
    })
    // the picker marks "Follow the theme", not a white swatch
    expect(host.querySelector('.gcp-auto')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('the message bar lies over the top of the viewport', async () => {
    await open()
    button('Views')!.click()
    flushSync()
    menuItem('Camera')!.click()
    flushSync()
    const bar = host.querySelector<HTMLElement>('[role="alert"]')!
    // inside the viewport's column, not a row that pushes the editor down
    expect(bar.parentElement!.classList.contains('s3-center')).toBe(true)
    button('Dismiss')!.click()
    flushSync()
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })
})
