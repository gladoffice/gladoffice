// SPDX-License-Identifier: Apache-2.0
// The Edit menu, its shortcuts and the layer context menu, each checked by its result on the
// document (docs/spec/svg-editor.md, Editing; docs/testing/coverage/svg.json).
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { group, rect } from '../bones/testing'
import { loadLazyParts } from '../lazy-parts'
import { createEllipse, createRect } from '../model/factories'
import { getNodeWorldBBox } from '../model/geometry'
import { mountApp, stubCanvasLayout } from './test/app-testing'

// the layer menu and the shape handles load on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
beforeEach(() => {
  stubCanvasLayout()
  // the menu's Paste may read the clipboard, which shows a page no mark of the copied layers
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { read: async () => [] },
  })
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard')
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const ellipse = (id: string, x: number, y: number) =>
  createEllipse({ id, name: id, rx: 30, ry: 30, transform: { x, y } })

// the whole editor mounts in each test: generous on a loaded machine
describe('Edit commands', { timeout: 30_000 }, () => {
  it('Duplicate copies the selection 10 units down and right, selects the copy, and undoes', () => {
    const { editor, menu, key, contextMenu, project } = mountApp()
    for (const run of [
      () => menu('Edit', 'Duplicate'),
      () => key({ key: 'd', ctrlKey: true }),
      () => contextMenu('a', 'Duplicate'),
    ]) {
      editor.selection.select(['a'])
      flushSync()
      run()
      const [copy] = editor.selection.selectedIds
      expect(copy).toBeDefined()
      expect(copy).not.toBe('a')
      const node = project().nodes[copy!]!
      expect(node).toMatchObject({ type: 'rect', width: 40, height: 20 })
      expect(node.transform).toMatchObject({ x: 20, y: 20 })
      // the copy sits right above its original
      expect(project().rootIds.indexOf(copy!)).toBe(project().rootIds.indexOf('a') + 1)
      key({ key: 'z', ctrlKey: true })
      expect(project().nodes[copy!]).toBeUndefined()
      expect(project().rootIds).toEqual(['a', 'b'])
    }
  })

  it('Copy then Paste adds copies with new ids, 10 units further each time', async () => {
    const { editor, menu, key, project } = mountApp()
    editor.selection.select(['a', 'b'])
    flushSync()
    menu('Edit', 'Copy')
    // copying changes nothing
    expect(project().rootIds).toEqual(['a', 'b'])
    menu('Edit', 'Paste')
    await vi.waitFor(() => expect(project().rootIds).toHaveLength(4))
    const first = editor.selection.selectedIds
    expect(first).toHaveLength(2)
    expect(first).not.toContain('a')
    expect(first).not.toContain('b')
    expect(first.map((id) => project().nodes[id]!.transform)).toMatchObject([
      { x: 20, y: 20 },
      { x: 110, y: 110 },
    ])
    key({ key: 'v', ctrlKey: true })
    const second = editor.selection.selectedIds
    expect(second.some((id) => first.includes(id))).toBe(false)
    expect(second.map((id) => project().nodes[id]!.transform)).toMatchObject([
      { x: 30, y: 30 },
      { x: 120, y: 120 },
    ])
    expect(project().rootIds).toHaveLength(6)
    // Ctrl+C copies too: a new copy restarts the offset
    editor.selection.select(['b'])
    key({ key: 'c', ctrlKey: true })
    key({ key: 'v', ctrlKey: true })
    const [third] = editor.selection.selectedIds
    expect(project().nodes[third!]!.transform).toMatchObject({ x: 110, y: 110 })
  })

  it('Cut, Delete and Select All from the Edit menu', async () => {
    const { editor, menu, project } = mountApp()
    menu('Edit', 'Select All')
    expect(editor.selection.selectedIds).toEqual(['a', 'b'])
    editor.selection.select(['a'])
    menu('Edit', 'Cut')
    expect(project().rootIds).toEqual(['b'])
    menu('Edit', 'Paste')
    await vi.waitFor(() => expect(project().rootIds).toHaveLength(2))
    editor.selection.select(['b'])
    menu('Edit', 'Delete')
    expect(project().nodes.b).toBeUndefined()
    expect(editor.selection.selectedIds).toEqual([])
  })

  it('Undo and Redo in the Edit menu and quick access, and Ctrl+Shift+Z, walk the history', () => {
    const { editor, view, menu, key, project } = mountApp()
    editor.selection.select(['a'])
    key({ key: 'ArrowRight' })
    expect(project().nodes.a!.transform.x).toBe(11)
    menu('Edit', 'Undo')
    expect(project().nodes.a!.transform.x).toBe(10)
    menu('Edit', 'Redo')
    expect(project().nodes.a!.transform.x).toBe(11)
    key({ key: 'z', ctrlKey: true })
    key({ key: 'z', ctrlKey: true, shiftKey: true })
    expect(project().nodes.a!.transform.x).toBe(11)
    view.getByRole('button', { name: /^Undo/ }).click()
    flushSync()
    expect(project().nodes.a!.transform.x).toBe(10)
    view.getByRole('button', { name: /^Redo/ }).click()
    flushSync()
    expect(project().nodes.a!.transform.x).toBe(11)
  })

  it('Group puts the selection in one new selected group; Ungroup gives the children back', () => {
    const { editor, menu, key, contextMenu, project } = mountApp([
      rect('a', { x: 10, y: 10 }),
      rect('b', { x: 100, y: 100 }),
      rect('c', { x: 200, y: 200 }),
    ])
    const groupNow = (run: () => void) => {
      editor.selection.select(['a', 'b'])
      flushSync()
      run()
      const [id] = editor.selection.selectedIds
      const node = project().nodes[id!]!
      expect(node.type).toBe('group')
      expect(node.type === 'group' && node.children).toEqual(['a', 'b'])
      expect(project().rootIds).toEqual([id, 'c'])
      // the children stay where they were on the artboard
      expect(project().nodes.b!.transform).toMatchObject({ x: 100, y: 100 })
      return id!
    }
    const ungroupNow = (id: string, run: () => void) => {
      editor.selection.select([id])
      flushSync()
      run()
      expect(project().nodes[id]).toBeUndefined()
      expect(project().rootIds).toEqual(['a', 'b', 'c'])
      expect(editor.selection.selectedIds).toEqual(['a', 'b'])
    }
    ungroupNow(
      groupNow(() => menu('Edit', 'Group')),
      () => menu('Edit', 'Ungroup'),
    )
    ungroupNow(
      groupNow(() => key({ key: 'g', ctrlKey: true })),
      () => key({ key: 'g', ctrlKey: true, shiftKey: true }),
    )
    const id = groupNow(() => contextMenu('a', 'Group'))
    // the context menu selected the layer it was opened on; keep the group selected
    ungroupNow(id, () => contextMenu(id, 'Ungroup'))
  })

  it('the context menu deletes and reorders the layer it opens on', () => {
    const { editor, contextMenu, project } = mountApp([
      rect('a', { x: 10, y: 10 }),
      rect('b', { x: 100, y: 100 }),
      rect('c', { x: 200, y: 200 }),
    ])
    contextMenu('c', 'Send to Back')
    expect(project().rootIds).toEqual(['c', 'a', 'b'])
    contextMenu('c', 'Bring Forward')
    expect(project().rootIds).toEqual(['a', 'c', 'b'])
    contextMenu('c', 'Send Backward')
    expect(project().rootIds).toEqual(['c', 'a', 'b'])
    // each reorder is one undo step, and the canvas paints in the new order (bottom first)
    const painted = () => [
      ...new Set(
        [...document.querySelectorAll<SVGElement>('.canvas-viewport [data-node-id]')].map(
          (shape) => shape.dataset.nodeId,
        ),
      ),
    ]
    expect(painted()).toEqual(['c', 'a', 'b'])
    editor.document.undo()
    flushSync()
    expect(project().rootIds).toEqual(['a', 'c', 'b'])
    editor.document.undo()
    expect(project().rootIds).toEqual(['c', 'a', 'b'])
    editor.document.undo()
    expect(project().rootIds).toEqual(['a', 'b', 'c'])
    editor.document.redo()
    flushSync()
    expect(project().rootIds).toEqual(['c', 'a', 'b'])
    expect(painted()).toEqual(['c', 'a', 'b'])
    contextMenu('a', 'Delete')
    expect(project().nodes.a).toBeUndefined()
    expect(editor.selection.selectedIds).toEqual([])
  })

  it('Edit stacking items reorder the selection', () => {
    const { editor, menu, project } = mountApp([
      rect('a', { x: 10, y: 10 }),
      rect('b', { x: 100, y: 100 }),
      rect('c', { x: 200, y: 200 }),
    ])
    editor.selection.select(['a'])
    menu('Edit', 'Bring Forward')
    expect(project().rootIds).toEqual(['b', 'a', 'c'])
    menu('Edit', 'Send Backward')
    expect(project().rootIds).toEqual(['a', 'b', 'c'])
    editor.selection.select(['c'])
    menu('Edit', 'Send to Back')
    expect(project().rootIds).toEqual(['c', 'a', 'b'])
    // one undo step each, and Redo puts it back
    menu('Edit', 'Undo')
    expect(project().rootIds).toEqual(['a', 'b', 'c'])
    menu('Edit', 'Undo')
    expect(project().rootIds).toEqual(['b', 'a', 'c'])
    menu('Edit', 'Redo')
    expect(project().rootIds).toEqual(['a', 'b', 'c'])
  })

  it('Convert to Path turns the selected shapes into paths in one undo step', () => {
    const { editor, menu, key, project } = mountApp([
      rect('a', { x: 10, y: 10 }),
      ellipse('e', 200, 200),
      group('g', [], {}),
    ])
    editor.selection.select(['a', 'e'])
    menu('Edit', 'Convert to Path')
    expect(project().nodes.a!.type).toBe('path')
    expect(project().nodes.e!.type).toBe('path')
    const d = (id: string) => {
      const node = project().nodes[id]!
      return node.type === 'path' ? node.d : ''
    }
    expect(d('a')).toMatch(/^M/)
    expect(d('e')).toMatch(/C|A/)
    key({ key: 'z', ctrlKey: true })
    expect(project().nodes.a!.type).toBe('rect')
    expect(project().nodes.e!.type).toBe('ellipse')
    key({ key: 'c', ctrlKey: true, shiftKey: true })
    expect(project().nodes.a!.type).toBe('path')
    expect(project().nodes.e!.type).toBe('path')
  })

  it('Intersect and Exclude from the Edit menu combine two overlapping shapes into one path', async () => {
    // two 100 × 100 squares overlapping by half: (75, 50) is in both, (25, 50) only in the
    // lower one, (125, 50) only in the upper one; Subtract would keep (25, 50) but not (125, 50)
    for (const [mode, inside, outside] of [
      [
        'Intersect',
        [[75, 50]],
        [
          [25, 50],
          [125, 50],
        ],
      ],
      [
        'Exclude',
        [
          [25, 50],
          [125, 50],
        ],
        [[75, 50]],
      ],
    ] as const) {
      const square = (id: string, x: number) =>
        createRect({ id, name: id, width: 100, height: 100, transform: { x } })
      const { editor, menu, project } = mountApp([square('low', 0), square('high', 50)])
      editor.selection.select(['low', 'high'])
      menu('Edit', mode)
      await vi.waitFor(() => expect(project().rootIds).toHaveLength(1))
      const [id] = project().rootIds
      const node = project().nodes[id!]!
      expect(node.type).toBe('path')
      expect(editor.selection.selectedIds).toEqual([id])
      const { x, y } = node.transform
      const path = new Outline(node.type === 'path' ? node.d : '')
      const local = ([px, py]: readonly [number, number]) => [px - x, py - y] as const
      for (const point of inside) {
        expect(path.contains(local(point)), `${mode} keeps ${point}`).toBe(true)
      }
      for (const point of outside) {
        expect(path.contains(local(point)), `${mode} drops ${point}`).toBe(false)
      }
      // one undo step brings both shapes back, Redo the combined path
      editor.document.undo()
      expect(project().rootIds).toEqual(['low', 'high'])
      editor.document.redo()
      expect(project().rootIds).toEqual([id])
      document.body.replaceChildren()
    }
  })
})

describe('panel buttons and menus that open things', { timeout: 30_000 }, () => {
  it('the align buttons line up the selection and the distribute buttons space it', () => {
    const { editor, view, project } = mountApp([
      rect('a', { x: 0, y: 0 }),
      rect('b', { x: 100, y: 50 }),
      rect('c', { x: 400, y: 200 }),
    ])
    const x = (id: string) => project().nodes[id]!.transform.x
    const y = (id: string) => project().nodes[id]!.transform.y
    editor.selection.select(['a', 'b', 'c'])
    flushSync()
    const click = (name: string) => {
      view.getByRole('button', { name }).click()
      flushSync()
    }
    click('Distribute horizontally')
    // 40 wide: centres 20, 220, 420
    expect(x('b')).toBeCloseTo(200, 6)
    click('Distribute vertically')
    // 20 high: centres 10, 110, 210
    expect(y('b')).toBeCloseTo(100, 6)
    click('Align left')
    expect([x('a'), x('b'), x('c')]).toEqual([0, 0, 0])
    click('Align right')
    expect([x('a'), x('b'), x('c')]).toEqual([0, 0, 0])
    click('Align top')
    expect([y('a'), y('b'), y('c')]).toEqual([0, 0, 0])
    click('Align bottom')
    expect([y('a'), y('b'), y('c')]).toEqual([0, 0, 0])
    editor.selection.select(['a', 'c'])
    click('Align horizontal centers')
    click('Align vertical centers')
    expect(x('a')).toBe(x('c'))
    expect(y('a')).toBe(y('c'))
    editor.document.undo()
    expect(y('a')).toBe(0)
  })

  it('each align button lines up two layers of different sizes on its edge or centre, one undo step', () => {
    // a 40 × 20 at (0, 0) and a 100 × 60 at (400, 200): the selection spans 0–500 by 0–260
    const { editor, view, project } = mountApp([
      createRect({ id: 'a', name: 'a', width: 40, height: 20, transform: { x: 0, y: 0 } }),
      createRect({ id: 'c', name: 'c', width: 100, height: 60, transform: { x: 400, y: 200 } }),
    ])
    editor.selection.select(['a', 'c'])
    flushSync()
    const box = (id: string) => getNodeWorldBBox(project(), id)
    const start = project()
    for (const [name, expected] of [
      ['Align left', { a: { x: 0 }, c: { x: 0 } }],
      ['Align horizontal centers', { a: { x: 230 }, c: { x: 200 } }],
      ['Align right', { a: { x: 460 }, c: { x: 400 } }],
      ['Align top', { a: { y: 0 }, c: { y: 0 } }],
      ['Align vertical centers', { a: { y: 120 }, c: { y: 100 } }],
      ['Align bottom', { a: { y: 240 }, c: { y: 200 } }],
    ] as const) {
      view.getByRole('button', { name }).click()
      flushSync()
      expect(box('a'), name).toMatchObject(expected.a)
      expect(box('c'), name).toMatchObject(expected.c)
      // the canvas draws the moved layer where the model has it
      const drawn = view.container.querySelector('.canvas-viewport [data-node-id="a"]')!
      const { x, y } = box('a')
      expect(drawn.getAttribute('transform'), name).toMatch(new RegExp(`^translate\\(${x} ${y}\\)`))
      editor.document.undo()
      expect(project(), `${name} undoes`).toBe(start)
    }
    view.getByRole('button', { name: 'Align bottom' }).click()
    flushSync()
    editor.document.undo()
    editor.document.redo()
    expect(box('a').y).toBe(240)
  })

  it('the Properties boolean buttons combine the selection like the Edit menu', async () => {
    const square = (id: string, x: number) =>
      createRect({ id, name: id, width: 100, height: 100, transform: { x } })
    const { editor, view, project } = mountApp([square('low', 0), square('high', 50)])
    editor.selection.select(['low', 'high'])
    flushSync()
    view.getByRole('button', { name: 'Union' }).click()
    await vi.waitFor(() => expect(project().rootIds).toHaveLength(1))
    const node = project().nodes[project().rootIds[0]!]!
    expect(node).toMatchObject({ type: 'path', name: 'low' })
  })

  it('the zoom bar has Hand and Zoom before Zoom out and the rail has no Hand', async () => {
    const { editor, view } = mountApp()
    expect(view.container.querySelector('[data-command="svg.tool.hand"]')).toBeNull()
    const hand = await vi.waitFor(() => {
      const found = view.container.querySelector<HTMLElement>(
        '.zoom-controls [data-view-tool="hand"]',
      )
      expect(found).not.toBeNull()
      return found!
    })
    const zoom = view.container.querySelector<HTMLElement>(
      '.zoom-controls [data-view-tool="zoom"]',
    )!
    expect(hand.dataset.command).toBe('svg.tool.hand')
    // Zoom is a menu button: its menu's Zoom in and Zoom out are the commands
    expect(zoom.dataset.command).toBeUndefined()
    expect(zoom.getAttribute('aria-haspopup')).toBe('menu')
    expect(hand.title).toBe('Pan (H)')
    expect(zoom.title).toBe('Zoom tool (Z)')
    expect(
      view.container.querySelector(
        '.toolbar [data-view-tool], .toolbar [data-command="svg.tool.hand"]',
      ),
    ).toBeNull()
    hand.click()
    flushSync()
    expect(editor.tool.active).toBe('hand')
    expect(hand.getAttribute('aria-pressed')).toBe('true')
    // the Zoom menu sets the tool's mode and chooses it
    await fireEvent.contextMenu(zoom)
    const out = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-view-zoom-mode="out"]')
      expect(found).not.toBeNull()
      return found!
    })
    out.click()
    flushSync()
    expect(editor.tool.active).toBe('zoom')
    expect(editor.tool.zoomOut).toBe(true)
    expect(zoom.getAttribute('aria-pressed')).toBe('true')
  })

  it('the shortcuts button, File › Export and the mode switch open what they name', async () => {
    const { editor, view } = mountApp()
    // the last control before Zoom out (editors.md, Keyboard shortcuts button); no Help menu
    expect(view.queryByRole('button', { name: 'Help' })).toBeNull()
    const zoomOut = await vi.waitFor(() => {
      const found = view.container.querySelector<HTMLElement>(
        '.zoom-controls button[aria-label="Zoom out"]',
      )
      expect(found).not.toBeNull()
      return found!
    })
    const shortcuts = zoomOut
      .closest('.zoom-controls')!
      .querySelector<HTMLButtonElement>(':scope > button')!
    expect(shortcuts.hasAttribute('data-shortcuts-button')).toBe(true)
    expect(shortcuts.title).toBe('Keyboard Shortcuts (?)')
    // then Hand and Zoom (editors.md, View tools)
    expect(
      [...view.container.querySelectorAll<HTMLElement>('.zoom-controls button')]
        .slice(0, 4)
        .map((b) => b.dataset.viewTool ?? b.getAttribute('aria-label')),
    ).toEqual(['Keyboard Shortcuts', 'hand', 'zoom', 'Zoom out'])
    shortcuts.click()
    flushSync()
    await vi.waitFor(() => expect(document.querySelector('[data-shortcuts-dialog]')).not.toBeNull())
    view.getByRole('button', { name: 'Close keyboard shortcuts' }).click()
    flushSync()
    await vi.waitFor(() => expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull())

    view.container.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const exportItem = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (item) => item.textContent?.startsWith('Export…'),
    )!
    exportItem.click()
    flushSync()
    await vi.waitFor(() => expect(document.querySelector('.export-dialog')).not.toBeNull())

    view
      .getByRole('radiogroup', { name: 'Editor mode' })
      .querySelector<HTMLButtonElement>('[data-command="svg.mode.animate"]')!
      .click()
    flushSync()
    expect(editor.mode.mode).toBe('animate')
    expect(editor.timeline.autoKey).toBe(true)
  })
})

/**
 * Even-odd point-in-polygon over a path's flattened outline: the boolean result's subpaths
 * (curves sampled as their end points and controls) are enough for points well inside.
 */
class Outline {
  private rings: [number, number][][] = []
  constructor(d: string) {
    let ring: [number, number][] = []
    for (const [, command, args] of d.matchAll(/([MLCQZmlcqz])([^MLCQZmlcqz]*)/g)) {
      const numbers = (args!.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
      if (command === 'M' && ring.length) this.rings.push(ring)
      if (command === 'M') ring = []
      for (let i = 0; i + 1 < numbers.length; i += 2) ring.push([numbers[i]!, numbers[i + 1]!])
      if (command === 'Z' && ring.length) {
        this.rings.push(ring)
        ring = []
      }
    }
    if (ring.length) this.rings.push(ring)
  }
  contains([x, y]: readonly [number, number]): boolean {
    let inside = false
    for (const ring of this.rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!
        const [xj, yj] = ring[j]!
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
      }
    return inside
  }
}
