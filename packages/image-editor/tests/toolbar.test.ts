// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The tool rail, the colours, the options bar, step names and the packs' way in
// (docs/spec/image-editor.md, Tool rail, Code layout and Acceptance).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { resize } from '../src/doc-steps'
import { en } from '../src/i18n'
import { blank } from '../src/pixels'
import type { Pack, ToolHandler } from '../src/tools/context'
import { BUILTIN, defineTool, GROUPS, railGroups, VIEW_GROUPS } from '../src/tools/registry'
import options from '../src/editor/OptionsBar.svelte?raw'
import rail from '../src/editor/ToolRail.svelte?raw'
import { select } from '../src/packs/select'
import { pickColor, railWells, wellColor } from './color-field'
import FakeDialog from './fixtures/FakeDialog.svelte'
import FakeOptions from './fixtures/FakeOptions.svelte'
import FakePanel from './fixtures/FakePanel.svelte'
import { at, boxMask, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

/** the styles of the options bar and the rail (src/editor/) */
const source = options + rail

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** the rail's groups: Hand and Zoom are in the status bar (Tool rail) */
const onRail = () => railGroups(BUILTIN).filter((g) => !VIEW_GROUPS.includes(g.group.id))

/** a press of the primary button on an element and its release on another (or the same) */
const down = (at: Element) => fireEvent.pointerDown(at, { button: 0, pointerId: 1 })
const up = (at: Element) => fireEvent.pointerUp(at, { button: 0, pointerId: 1 })
/** the flyout of a group, once its module has loaded */
const flyoutOf = ($: (s: string) => HTMLElement | null, group: string) =>
  vi.waitFor(() => {
    const found = $(`[data-pe-flyout="${group}"]`)
    expect(found).not.toBeNull()
    return found!
  })

const pressed = (root: HTMLElement) =>
  root.querySelector<HTMLElement>('[data-pe-group][aria-pressed="true"]')?.dataset.peTool

it('Delete layer, turned off once one layer is left, hands the keyboard focus on', async () => {
  const doc = new PictureDoc(8, 8, solid(8, 8, [255, 255, 255, 255]))
  doc.addLayer(blank(8, 8), 'Top')
  const { $ } = mountEditor({ doc })
  // The column and its focus code come after the first open.
  await vi.dynamicImportSettled()
  const button = $<HTMLButtonElement>('[data-command="image.layers.delete"]')!
  button.focus()
  await fireEvent.keyDown(button, { key: 'Enter' })
  await fireEvent.click(button)
  await waitFor(() => expect(button.disabled).toBe(true))
  await waitFor(() => expect($('.pe-layers')!.contains(document.activeElement)).toBe(true))
  expect(document.activeElement).not.toBe(button)
})

describe('tool rail', () => {
  it('the rail shows one button a group and the flyout chooses another tool of the group', async () => {
    const { root, $ } = mountEditor({ packs: [] })
    const groups = onRail()
    const buttons = [...root.querySelectorAll<HTMLElement>('[data-pe-group]')]
    expect(buttons.map((b) => b.dataset.peGroup)).toEqual(groups.map((g) => g.group.id))
    // a right-click opens the flyout
    const healing = $('[data-pe-group="healing"]')!
    expect(healing.dataset.peTool).toBe('patch')
    await fireEvent.contextMenu(healing)
    // the flyout's module loads when one first opens (docs/spec/image-editor.md, Budgets)
    const flyout = await flyoutOf($, 'healing')
    expect(
      [...flyout.querySelectorAll<HTMLElement>('[data-pe-flyout-tool]')].map(
        (r) => r.dataset.peFlyoutTool,
      ),
    ).toEqual(['patch', 'contentAwareFill'])
    expect(flyout.textContent).toContain('Content-aware fill')
    // the arrow keys move through it, Escape closes it
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-pe-flyout-tool')).toBe('patch'),
    )
    await press('ArrowDown', {}, document.activeElement!)
    expect(document.activeElement?.getAttribute('data-pe-flyout-tool')).toBe('contentAwareFill')
    await press('Escape', {}, document.activeElement!)
    expect($('[data-pe-flyout]')).toBeNull()
    // a click on a row chooses that tool, which the group then shows
    await fireEvent.contextMenu(healing)
    await fireEvent.click(
      (await flyoutOf($, 'healing')).querySelector('[data-pe-flyout-tool="contentAwareFill"]')!,
    )
    expect($('[data-pe-flyout]')).toBeNull()
    expect(healing.dataset.peTool).toBe('contentAwareFill')
    expect(pressed(root)).toBe('contentAwareFill')
    await found($, '[data-pe-fill]')
  })

  it('a group is one button with the corner arrow and ArrowDown opens its flyout', async () => {
    const { root, $ } = mountEditor({ packs: [] })
    const groups = onRail()
    // no wrapper and no second button: the tools are the rail's own children
    expect(root.querySelector('.pe-group, [data-pe-more]')).toBeNull()
    for (const button of root.querySelectorAll<HTMLElement>('[data-pe-group]')) {
      expect(button.parentElement!.classList.contains('pe-rail'), button.dataset.peGroup).toBe(true)
      expect(button.querySelector('button, a, input, [tabindex]')).toBeNull()
      // a group of one tool is a command; a group with more is a menu button, its tools the commands
      const menu = button.getAttribute('aria-haspopup') === 'menu'
      expect(button.hasAttribute('aria-expanded')).toBe(menu)
      expect(button.hasAttribute('data-command')).toBe(!menu)
    }
    // only groups with more than one tool, and Crop (its flyout lists Smart Upscale & Enhance…),
    // are menu buttons (and draw the corner arrow)
    expect(
      [...root.querySelectorAll<HTMLElement>('[data-pe-group][aria-haspopup="menu"]')].map(
        (b) => b.dataset.peGroup,
      ),
    ).toEqual(
      groups.filter((g) => g.tools.length > 1 || g.group.id === 'crop').map((g) => g.group.id),
    )
    // Enter on a group that is not the current one chooses its shown tool (a click)
    const healing = $('[data-pe-group="healing"]')!
    healing.focus()
    await fireEvent.click(healing)
    expect(pressed(root)).toBe('patch')
    expect($('[data-pe-flyout]')).toBeNull()
    // ArrowDown opens the flyout, its current tool focused, and says so on the button
    await press('ArrowDown', {}, healing)
    await flyoutOf($, 'healing')
    expect(healing.getAttribute('aria-expanded')).toBe('true')
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-pe-flyout-tool')).toBe('patch'),
    )
    // Home and End go to its ends, the arrow keys on past them
    const rows = [...root.querySelectorAll('[data-pe-flyout] [role^="menuitem"]')]
    for (const [key, row] of [
      ['End', rows.at(-1)],
      ['ArrowDown', rows[0]],
      ['ArrowUp', rows.at(-1)],
      ['Home', rows[0]],
    ] as const) {
      await press(key, {}, document.activeElement!)
      expect(document.activeElement, key).toBe(row)
    }
    // Escape closes it and gives the focus back to the button
    await press('Escape', {}, document.activeElement!)
    expect($('[data-pe-flyout]')).toBeNull()
    expect(healing.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(healing)
    // Alt+ArrowDown opens it too; a single-tool group has no flyout
    await press('ArrowDown', { altKey: true }, healing)
    await flyoutOf($, 'healing')
    await press('Escape', {}, document.activeElement!)
    const single = groups.find((g) => g.tools.length === 1)!
    await press('ArrowDown', {}, $(`[data-pe-group="${single.group.id}"]`)!)
    expect($('[data-pe-flyout]')).toBeNull()
  })

  it("the flyout lists the tools without letters and shows the group's keys once in its footer", async () => {
    const { $ } = mountEditor({ packs: [] })
    await fireEvent.contextMenu($('[data-pe-group="healing"]')!)
    const flyout = await flyoutOf($, 'healing')
    expect(flyout.querySelectorAll('[data-pe-flyout-tool] kbd')).toHaveLength(0)
    const footer = flyout.querySelector<HTMLElement>('[data-pe-flyout-keys]')!
    expect([...footer.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['J', 'Shift+J'])
    expect(footer.textContent).toContain('Next tool in the group')
    // not a row the arrow keys reach
    expect(footer.closest('[role^="menuitem"]')).toBeNull()
    expect(footer.getAttribute('role')).toBe('none')
  })

  it("a short press chooses the group's tool and a long press opens its flyout at 350 ms", async () => {
    const { root, $ } = mountEditor({ packs: [select] })
    const lasso = $('[data-pe-group="lasso"]')!
    await down(lasso)
    await up(lasso)
    // the click after the release is the press's: nothing more
    await fireEvent.click(lasso)
    expect(pressed(root)).toBe('lasso')
    expect($('[data-pe-flyout]')).toBeNull()
    vi.useFakeTimers()
    const marquee = $('[data-pe-group="marquee"]')!
    await down(marquee)
    vi.advanceTimersByTime(349)
    expect($('[data-pe-flyout]')).toBeNull()
    vi.advanceTimersByTime(1)
    await flyoutOf($, 'marquee')
    // released on the button: its shown tool, the flyout stays open
    await up(marquee)
    expect(pressed(root)).toBe('selectRect')
    expect($('[data-pe-flyout="marquee"]')).not.toBeNull()
  })

  it('releasing on a flyout tool after a long press chooses it and closes the flyout', async () => {
    const { root, $ } = mountEditor({ packs: [select] })
    vi.useFakeTimers()
    const lasso = $('[data-pe-group="lasso"]')!
    await down(lasso)
    vi.advanceTimersByTime(350)
    await flyoutOf($, 'lasso')
    // released elsewhere: nothing chosen, the flyout stays
    await up(root.querySelector('.pe-status')!)
    expect(pressed(root)).toBe('brush')
    expect($('[data-pe-flyout="lasso"]')).not.toBeNull()
    // the press closes the open flyout and opens it again at the threshold
    await down(lasso)
    vi.advanceTimersByTime(350)
    await up((await flyoutOf($, 'lasso')).querySelector('[data-pe-flyout-tool="lassoPolygon"]')!)
    expect(pressed(root)).toBe('lassoPolygon')
    expect($('[data-pe-flyout]')).toBeNull()
  })

  it('a press on the current group opens its flyout at once and a release on the button keeps it open', async () => {
    const { root, $ } = mountEditor({ packs: [select] })
    await press('m')
    expect(pressed(root)).toBe('selectRect')
    const marquee = $('[data-pe-group="marquee"]')!
    await down(marquee)
    const flyout = await flyoutOf($, 'marquee')
    await up(marquee)
    await fireEvent.click(marquee)
    expect(pressed(root)).toBe('selectRect')
    expect($('[data-pe-flyout="marquee"]')).not.toBeNull()
    // a press on the current group again, released on a tool: that tool, the flyout closed
    await down(marquee)
    await up(flyout.querySelector('[data-pe-flyout-tool="selectEllipse"]')!)
    expect(pressed(root)).toBe('selectEllipse')
    expect($('[data-pe-flyout]')).toBeNull()
  })

  it("a group's letter chooses its tool and Shift+letter steps through the group", async () => {
    const { root } = mountEditor({ packs: [] })
    expect(pressed(root)).toBe('brush')
    await press('e')
    expect(pressed(root)).toBe('eraser')
    await press('J', { shiftKey: true })
    expect(pressed(root)).toBe('contentAwareFill')
    await press('J', { shiftKey: true })
    expect(pressed(root)).toBe('patch')
    // the letter brings back the group's tool used last
    await press('v')
    expect(pressed(root)).toBe('move')
    await press('j')
    expect(pressed(root)).toBe('patch')
    // Shift+letter steps on from the group's tool used last
    await press('J', { shiftKey: true })
    expect(pressed(root)).toBe('contentAwareFill')
    // H and Z choose the status bar's Hand and Zoom
    await press('z')
    await waitFor(() =>
      expect(root.querySelector('[data-view-tool="zoom"]')?.getAttribute('aria-pressed')).toBe(
        'true',
      ),
    )
    expect(pressed(root)).toBeUndefined()
  })

  it('X swaps and D resets the foreground and background colours', async () => {
    const { $ } = mountEditor()
    const { fg, bg } = await railWells($)
    const colours = () => [wellColor(fg), wellColor(bg)]
    expect(colours()).toEqual(['#000000', '#ffffff'])
    await pickColor(fg, '#ff0000')
    await press('x')
    expect(colours()).toEqual(['#ffffff', '#ff0000'])
    await fireEvent.click($('[data-pe-swap]')!)
    expect(colours()).toEqual(['#ff0000', '#ffffff'])
    await press('d')
    expect(colours()).toEqual(['#000000', '#ffffff'])
  })

  it('the rail has no Hand or Zoom; the tooltips name the letter and Shift+letter', async () => {
    const { root, $ } = mountEditor({ packs: [select] })
    expect($('[data-pe-group="hand"], [data-pe-group="zoom"]')).toBeNull()
    for (const button of root.querySelectorAll<HTMLElement>('[data-pe-group]')) {
      const id = button.dataset.peGroup!
      const { letter } = GROUPS.find((g) => g.id === id)!
      expect(button.title).toMatch(
        new RegExp(
          // Shift+letter steps through a group's tools: none for Crop, whose flyout adds a command
          button.hasAttribute('aria-haspopup') && id !== 'crop'
            ? ` \\(${letter}, Shift\\+${letter}\\)$`
            : ` \\(${letter}\\)$`,
        ),
      )
    }
    expect($('[data-pe-group="lasso"]')!.title).toBe('Lasso (L, Shift+L)')
    expect($('[data-pe-swap]')!.title).toBe('Swap colors (X)')
    expect($('[data-pe-reset]')!.title).toBe('Default colors (D)')
    expect($('[data-shortcuts-button]')!.title).toBe('Keyboard shortcuts (?)')
    // the menus show the keys at the end of their rows
    await clickMenu($, 'select')
    expect(root.querySelector('[data-pe-menu="select"]')!.textContent).toContain('Ctrl+Shift+D')
  })

  it('the options bar keeps one row for every tool', async () => {
    const { root, $ } = mountEditor()
    const bar = $('[data-pe-options]')!
    for (const g of railGroups(BUILTIN))
      for (const def of g.tools) {
        const view = VIEW_GROUPS.includes(g.group.id)
        // Hand and Zoom: their letters (they are in the status bar)
        if (view) await press(g.group.letter.toLowerCase())
        else await fireEvent.contextMenu($(`[data-pe-group="${g.group.id}"]`)!)
        if (view)
          await waitFor(() =>
            expect($(`[data-view-tool="${g.group.id}"]`)?.getAttribute('aria-pressed')).toBe(
              'true',
            ),
          )
        else if (g.tools.length > 1)
          await fireEvent.click(
            await vi.waitFor(() => {
              const found = $(`[data-pe-flyout-tool="${def.id}"]`)
              expect(found).not.toBeNull()
              return found!
            }),
          )
        else await fireEvent.click($(`[data-pe-group="${g.group.id}"]`)!)
        if (!view) expect(pressed(root)).toBe(def.id)
        expect($('[data-pe-options]')).toBe(bar)
        // only inline controls in it (the shared Select's own box aside), and no menu (they sit
        // beside File)
        expect(
          bar.querySelector(':is(div, p, ul, ol, section, table, br):not(.gladoffice-select)'),
        ).toBeNull()
        expect(
          bar.querySelector('[aria-haspopup="menu"][data-pe-edit-menu], [data-pe-image-menu]'),
        ).toBeNull()
      }
    // one row of a fixed height that scrolls sideways instead of wrapping
    const rule = [...source.matchAll(/\n {2}\.pe-options(?:,\n[^{]*)? \{([^}]*)\}/g)]
      .map((found) => found[1])
      .join('')
    expect(rule).not.toMatch(/flex-wrap/)
    expect(rule).toMatch(/\bheight: \d+px/)
    expect(rule).toMatch(/overflow: auto hidden/)
    expect(rule).toMatch(/white-space: nowrap/)
  })

  it('a pending Apply stays in sight at the end of a scrolled options bar', async () => {
    const { $ } = mountEditor({ packs: [select] })
    // the pending Cancel and Apply stick to the bar's end edge
    const rule = /\.pe-pending\b[^{]*\{([^}]*)\}/.exec(source)![1]!
    expect(rule).toMatch(/position: sticky/)
    expect(rule).toMatch(/inset-inline-end:/)
    expect(rule).toMatch(/background: var\(/)
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]'))
    expect($('.pe-pending [data-pe-transform-apply]')).not.toBeNull()
    await press('Enter')
    await press('c')
    await waitFor(() => expect($('.pe-pending [data-pe-crop-apply]')).not.toBeNull())
  })
})

describe('history names and size', () => {
  it('every undo step has a name', async () => {
    const { edit, doc, $ } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [0, 0, 10, 10])))
    await press('Backspace', { altKey: true })
    await press('Delete')
    await press('j', { ctrlKey: true })
    await press('e', { ctrlKey: true })
    await press('n', { ctrlKey: true, shiftKey: true })
    await press('h')
    await press('5')
    await fireEvent.click($('[data-pe-new-layer]')!)
    await edit(() => doc.duplicateLayer())
    await edit(() => doc.moveLayer(doc.active, 0))
    await edit(() => doc.setLayer(0, { visible: false }))
    await edit(() => doc.setLayer(0, { name: 'Renamed' }))
    await edit(() => doc.removeLayer())
    await edit(() =>
      resize(
        doc,
        20,
        10,
        doc.layers.map(() => blank(20, 10)),
        'crop',
      ),
    )
    const steps = doc.history.steps
    expect(steps.length).toBe(13)
    for (const s of steps) expect(Object.keys(en)).toContain(s.label)
    expect(steps.map((s) => s.label).slice(0, 6)).toEqual([
      'stepFill',
      'stepDelete',
      'layerViaCopy',
      'mergeDown',
      'newLayer',
      'stepLayerOpacity',
    ])
    expect(steps.at(-1)!.label).toBe('crop')
    // the undone steps stay after the done ones
    await edit(() => doc.undo())
    await edit(() => doc.undo())
    expect(doc.history.position).toBe(11)
    expect(doc.history.steps.map((s) => s.label).slice(-2)).toEqual(['deleteLayer', 'crop'])
  })

  it("a step that changes the picture's size undoes and redoes", async () => {
    const doc = new PictureDoc(4, 2, solid(4, 2, [255, 0, 0, 255]))
    doc.addLayer(solid(4, 2, [0, 0, 255, 128]), 'Top')
    doc.selection = new Uint8Array(8).fill(255)
    const { edit, root } = mountEditor({ doc })
    expect(root.textContent).toContain('4 × 2 px')
    const cropped = doc.layers.map((l) => solid(2, 1, at(l.pixels, 0, 0)))
    await expect(edit(() => resize(doc, 2, 2, cropped, 'crop'))).rejects.toThrow()
    await edit(() => resize(doc, 2, 1, cropped, 'crop'))
    expect([doc.width, doc.height, doc.selection]).toEqual([2, 1, null])
    expect(doc.layers.map((l) => [l.pixels.width, l.pixels.height])).toEqual([
      [2, 1],
      [2, 1],
    ])
    await waitFor(() => expect(root.textContent).toContain('2 × 1 px'))
    expect(doc.flatten().width).toBe(2)
    await edit(() => doc.undo())
    expect([doc.width, doc.height]).toEqual([4, 2])
    expect(at(doc.layers[1]!.pixels, 3, 1)).toEqual([0, 0, 255, 128])
    await waitFor(() => expect(root.textContent).toContain('4 × 2 px'))
    await edit(() => doc.redo())
    expect([doc.width, doc.height, doc.layers[0]!.pixels.width]).toEqual([2, 1, 2])
    // the steps before the crop still undo
    await edit(() => doc.undo())
    await edit(() => doc.undo())
    expect(doc.layers.length).toBe(1)
  })
})

describe('packs', () => {
  it("a pack's tool, command and panel reach the editor", async () => {
    const log: string[] = []
    const fake: Pack = {
      tools: [
        defineTool('crop', {
          create: (ctx): ToolHandler => ({
            activate: () => log.push('activate'),
            deactivate: () => log.push('deactivate'),
            down: (p) => log.push(`down ${p.x},${p.y} ${p.clicks}`),
            move: (p) => log.push(`move ${p.x},${p.y} ${p.buttons}`),
            up: () => void log.push('up'),
            key: (e) => e.key === 'Backspace' && log.push('key Backspace') > 0,
            cancel: () => log.push('cancel') > 0,
            commit: () => log.push('commit') > 0,
            overlay: () => void log.push(`overlay ${ctx.view.zoom}`),
            amount: (percent) => log.push(`amount ${percent}`) > 0,
            options: FakeOptions,
          }),
        }),
      ],
      commands: [
        {
          id: 'fake',
          name: 'curves',
          menu: 'image',
          shortcut: ['Mod+M'],
          run: (ctx) => ctx.dialog(FakeDialog, { log, value: 7 }),
        },
      ],
      panels: [{ id: 'fake', name: 'history', component: FakePanel }],
    }
    const { doc, root, $ } = mountEditor({ packs: [fake] })
    // the tool: its group shows, its options mount, it gets the pointer, keys and the overlay
    await press('c')
    expect(pressed(root)).toBe('crop')
    expect(log).toEqual(['activate'])
    expect($('[data-fake-options]')!.textContent).toBe('16')
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 140,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerMove(canvas, { clientX: 192, clientY: 141, buttons: 1, pointerId: 1 })
    await fireEvent.pointerUp(canvas, { clientX: 192, clientY: 141, button: 0, pointerId: 1 })
    expect(log.slice(1, 4)).toEqual(['down 10,5 1', 'move 12,6 1', 'up'])
    await waitFor(() => expect(log).toContain('overlay 1'))
    log.length = 0
    await press('Backspace')
    await press('5')
    await press('Enter')
    await press('Escape')
    expect(log).toEqual(['key Backspace', 'amount 50', 'commit', 'cancel'])
    // Backspace went to the tool, not to Delete
    expect(doc.history.steps.length).toBe(0)
    // the command: in the Image menu with its key, and on that key; its dialog takes Enter
    await clickMenu($, 'image')
    const row = $('[data-pe-command-fake]')!
    expect(row.textContent!.trim()).toBe('Curves Ctrl+M')
    await press('Escape')
    await press('m', { ctrlKey: true })
    expect($('[data-fake-dialog]')!.textContent).toBe('7')
    log.length = 0
    await press('Enter')
    expect(log).toEqual(['ok 7'])
    expect($('[data-fake-dialog]')).toBeNull()
    // the panel: under Layers, following the document
    const panel = $('[data-pe-panel="fake"]')!
    expect(panel.querySelector('h3')!.textContent).toBe('History')
    expect(panel.querySelector('[data-fake-panel]')!.textContent).toBe('0')
    await press('Delete')
    await waitFor(() => expect(panel.querySelector('[data-fake-panel]')!.textContent).toBe('1'))
    // another tool: the pack's tool commits and steps aside
    log.length = 0
    await press('b')
    expect(log).toEqual(['commit', 'deactivate'])
  })

  it("while a tool's code loads the canvas is busy and refuses a press; once loaded the tool takes it", async () => {
    const downs: number[] = []
    let loaded!: () => void
    const lazy: Pack = {
      tools: [
        defineTool('crop', {
          load: () =>
            new Promise((resolve) => {
              loaded = () =>
                resolve(() => ({ down: (p) => void downs.push(p.x), move() {}, up() {} }))
            }),
        }),
      ],
      commands: [],
      panels: [],
    }
    const { root, $ } = mountEditor({ packs: [lazy] })
    const canvas = $('[data-pe-canvas]')!
    const click = async () => {
      await fireEvent.pointerDown(canvas, {
        clientX: 190,
        clientY: 140,
        button: 0,
        buttons: 1,
        pointerId: 1,
      })
      await fireEvent.pointerUp(canvas, { clientX: 190, clientY: 140, button: 0, pointerId: 1 })
    }
    expect(canvas.getAttribute('aria-busy')).toBeNull()
    await press('c')
    expect(pressed(root)).toBe('crop')
    expect(canvas.getAttribute('aria-busy')).toBe('true')
    await click()
    expect(downs).toEqual([])
    loaded()
    await waitFor(() => expect(canvas.getAttribute('aria-busy')).toBeNull())
    await click()
    expect(downs).toEqual([10])
  })

  /** Crop and Gradient, whose code arrives when the test says; `starts` lists each start */
  function slowTools() {
    const starts: string[] = []
    const loads: Record<string, { arrive: () => void; fail: () => void }[]> = {
      crop: [],
      gradient: [],
    }
    const slow = (id: 'crop' | 'gradient') =>
      defineTool(id, {
        load: () =>
          new Promise((resolve, reject) => {
            const handler = { activate: () => void starts.push(id), down() {}, move() {}, up() {} }
            loads[id]!.push({
              arrive: () => resolve(() => handler),
              fail: () => reject(new Error('offline')),
            })
          }),
      })
    const pack: Pack = { tools: [slow('crop'), slow('gradient')], commands: [], panels: [] }
    return { starts, loads, pack }
  }
  const busy = ($: (s: string) => HTMLElement | null) =>
    $('[data-pe-canvas]')!.getAttribute('aria-busy')

  it('a tool whose code failed to load is tried again by the next press', async () => {
    const { starts, loads, pack } = slowTools()
    const { root, $ } = mountEditor({ packs: [pack] })
    // the app tells the person of the failed file (stale-build.ts); here it is only kept from failing the run
    const failed = vi.fn()
    process.on('unhandledRejection', failed)
    try {
      await press('c')
      await press('c')
      expect(loads.crop).toHaveLength(1)
      loads.crop![0]!.fail()
      await waitFor(() => expect(busy($)).toBeNull())
      await waitFor(() => expect(failed).toHaveBeenCalledOnce())
    } finally {
      process.off('unhandledRejection', failed)
    }
    await press('c')
    expect(loads.crop).toHaveLength(2)
    loads.crop![1]!.arrive()
    await waitFor(() => expect(starts).toEqual(['crop']))
    expect(pressed(root)).toBe('crop')
    await press('c')
    expect(loads.crop).toHaveLength(2)
  })

  it('tools chosen in turn while their code loads: the last one starts, once, and the canvas is busy until then', async () => {
    const { starts, loads, pack } = slowTools()
    const { $ } = mountEditor({ packs: [pack] })
    await press('c')
    await press('g')
    loads.crop![0]!.arrive()
    await new Promise((done) => setTimeout(done))
    expect(starts).toEqual([])
    expect(busy($)).toBe('true')
    await press('c')
    await press('g')
    for (const load of [...loads.crop!, ...loads.gradient!]) load.arrive()
    await waitFor(() => expect(busy($)).toBeNull())
    await new Promise((done) => setTimeout(done))
    expect(starts).toEqual(['gradient'])
    // a tool of the first open is ready at once, whatever still loads
    await press('c')
    await press('b')
    expect(busy($)).toBeNull()
  })

  it('a mode asked for twice while its code loads starts once', async () => {
    const log: string[] = []
    let arrive!: () => void
    const code = new Promise<void>((resolve) => (arrive = resolve))
    const pack: Pack = {
      tools: [],
      commands: [],
      panels: [],
      modes: [
        {
          id: 'meshWarp',
          name: 'warp',
          tool: 'move',
          load: () =>
            code.then(() => () => ({
              activate: () => void log.push('on'),
              deactivate: () => void log.push('off'),
              down() {},
              move() {},
              up() {},
            })),
        },
      ],
    }
    const { $ } = mountEditor({ packs: [pack] })
    await press('v')
    const button = $('[data-pe-mode="meshWarp"]')!
    await fireEvent.click(button)
    await fireEvent.click(button)
    arrive()
    await waitFor(() => expect(busy($)).toBeNull())
    await new Promise((done) => setTimeout(done, 20))
    expect(log).toEqual(['on'])
  })
})

describe('focus', () => {
  it('the canvas takes the focus, so a linked tab gets the keys at once', () => {
    const { $ } = mountEditor()
    const canvas = $('[data-pe-canvas]')!
    canvas.focus()
    expect(document.activeElement).toBe(canvas)
    expect(canvas.tabIndex).toBe(-1)
  })
})

describe('fit the window', () => {
  it('the tool rail wraps into a second column when the window is short', () => {
    const rule = /\n {2}\.pe-rail \{([^}]*)\}/.exec(source)![1]!
    // a vertical writing mode makes the wrapped lines widen the rail (a column-wrap flexbox does not)
    expect(rule).toMatch(/writing-mode: vertical-lr/)
    expect(rule).toMatch(/flex-wrap: wrap/)
    expect(rule).not.toMatch(/overflow-y: auto/)
  })

  it('a flyout near the bottom of the window opens inside it', async () => {
    const { $ } = mountEditor()
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset.peGroup) return new DOMRect(0, 540, 36, 36)
      if (this.classList.contains('pe-popup'))
        return new DOMRect(40, parseFloat(this.style.top) || 0, 200, 212)
      return new DOMRect()
    })
    await fireEvent.contextMenu($('[data-pe-group="healing"]')!)
    const popup = await vi.waitFor(() => {
      const found = $('[data-pe-flyout]')
      expect(found).not.toBeNull()
      return found!
    })
    // the shared menu placement (docs/spec/shell.md, Menus stay in the window): no room
    // below the group at 540, so the 212 px flyout flips up and ends where the group starts
    await waitFor(() => expect(parseFloat(popup.style.top)).toBe(540 - 212))
    const top = parseFloat(popup.style.top)
    expect(top).toBeGreaterThanOrEqual(8)
    expect(top + 212).toBeLessThanOrEqual(600 - 8)
  })
})

describe('shortcuts list', () => {
  it('a long row keeps its keys beside the first line of its name', async () => {
    // the shared list (docs/spec/editors.md, Keyboard shortcuts button)
    const { readFileSync } = await import('node:fs')
    const { createRequire } = await import('node:module')
    const dialog = readFileSync(
      createRequire(import.meta.url).resolve('@gladoffice/ui/svelte/ShortcutsDialog.svelte'),
      'utf8',
    )
    const row = /\.shortcuts-row \{([^}]*)\}/.exec(dialog)![1]!
    expect(row).toMatch(/flex-wrap: nowrap/)
    expect(row).toMatch(/align-items: (flex-start|baseline)/)
  })
})

describe('cursors', () => {
  it('the Move tool shows move inside its frame and resize cursors over its handles', async () => {
    const { $ } = mountEditor()
    const canvas = $('[data-pe-canvas]')!
    await press('v')
    const at = async (x: number, y: number) => {
      await fireEvent.pointerMove(canvas, { clientX: x, clientY: y, buttons: 0, pointerId: 1 })
      return canvas.style.cursor
    }
    // no frame yet: a drag moves the layer
    expect(await at(200, 150)).toBe('move')
    await fireEvent.click($('[data-pe-flip-h]')!)
    // the 40 × 30 picture at (180, 135): its corners, an edge's middle and its inside
    expect(await at(180, 135)).toBe('nwse-resize')
    expect(await at(220, 135)).toBe('nesw-resize')
    expect(await at(220, 150)).toBe('ew-resize')
    expect(await at(200, 165)).toBe('ns-resize')
    expect(await at(200, 150)).toBe('move')
  })
})
