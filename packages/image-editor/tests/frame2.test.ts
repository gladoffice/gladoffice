// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The frame's additions for the full image editor (docs/spec/image-editor.md, Full
// image editor): the Filter menu, "…" on dialog commands, tool modes, repeat last filter,
// extra tool options, the layer keys and the Layers panel of the layer model, the mask as
// the paint target, and the catalogue's new tools.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { keyTable } from '../src/keys'
import { layers } from '../src/packs/layers'
import type { ModeDef, Pack, ToolContext, ToolHandler } from '../src/tools/context'
import { BUILTIN, defineTool, railGroups } from '../src/tools/registry'
import FakeOptions from './fixtures/FakeOptions.svelte'
import { at, clickMenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(() => {
  stubBrowser()
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const noop = () => {}

describe('frame additions', () => {
  it('the Filter menu shows its commands, dialogs end in an ellipsis and the last filter repeats', async () => {
    // without a filter command there is no Filter menu
    const bare = mountEditor()
    expect(bare.$('[data-pe-filter-menu]')).toBeNull()
    bare.unmount()
    const log: string[] = []
    const filters: Pack = {
      tools: [],
      panels: [],
      commands: [
        {
          id: 'blurry',
          name: 'gaussianBlur',
          menu: 'filter',
          dialog: true,
          shortcut: ['Mod+Shift+B'],
          run: (ctx) => {
            log.push('blur')
            ctx.setLastFilter!(() => void log.push('again'))
          },
        },
      ],
    }
    const { $ } = mountEditor({ packs: [filters] })
    // nothing to repeat yet: the key goes on
    await press('f', { ctrlKey: true, altKey: true })
    expect(log).toEqual([])
    await clickMenu($, 'filter')
    expect($('[data-pe-command-blurry]')!.textContent!.trim()).toBe('Gaussian blur… Ctrl+Shift+B')
    await fireEvent.click($('[data-pe-command-blurry]')!)
    await press('f', { ctrlKey: true, altKey: true })
    expect(log).toEqual(['blur', 'again'])
  })

  it('a tool mode takes the canvas until Enter or Escape, and its key starts it', async () => {
    const log: string[] = []
    const handler = (name: string): ToolHandler => ({
      activate: () => log.push(`${name} on`),
      deactivate: () => log.push(`${name} off`),
      down: () => log.push(`${name} down`),
      move: noop,
      up: noop,
      commit: () => log.push(`${name} commit`) > 0,
      cancel: () => log.push(`${name} cancel`) > 0,
      options: FakeOptions,
    })
    const warp: ModeDef = {
      id: 'meshWarp',
      name: 'meshWarp',
      tool: 'move',
      shortcut: ['Mod+Shift+R'],
      load: async () => () => handler('warp'),
    }
    const pack: Pack = { tools: [], commands: [], panels: [], modes: [warp] }
    const { $ } = mountEditor({ packs: [pack] })
    // the button is in the Move tool's options only
    expect($('[data-pe-mode="meshWarp"]')).toBeNull()
    await press('v')
    expect($('[data-pe-mode="meshWarp"]')!.textContent).toBe('Mesh warp')
    await fireEvent.click($('[data-pe-mode="meshWarp"]')!)
    await waitFor(() => expect(log).toEqual(['warp on']))
    expect($('[data-fake-options]')).not.toBeNull()
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 140,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerUp(canvas, { clientX: 190, clientY: 140, button: 0, pointerId: 1 })
    // no tool can be chosen meanwhile
    await press('b')
    expect($('[data-pe-group="move"]')!.getAttribute('aria-pressed')).toBe('true')
    await press('Enter')
    expect(log).toEqual(['warp on', 'warp down', 'warp commit', 'warp off'])
    expect($('[data-fake-options]')).toBeNull()
    // the key from another tool: chooses Move, starts the mode; Escape cancels it
    await press('b')
    log.length = 0
    await press('r', { ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(log).toEqual(['warp on']))
    expect($('[data-pe-group="move"]')!.getAttribute('aria-pressed')).toBe('true')
    await press('Escape')
    expect(log).toEqual(['warp on', 'warp cancel', 'warp off'])
    // a full-canvas mode from a command (Liquify)
    let context: ToolContext | null = null
    const liquify: Pack = {
      tools: [],
      panels: [],
      commands: [
        {
          id: 'liquify',
          name: 'liquify',
          menu: 'filter',
          run: (ctx) => ((context = ctx), ctx.enterMode!(handler('liquify'))),
        },
      ],
    }
    const second = mountEditor({ packs: [liquify] })
    await clickMenu(second.$, 'filter')
    await fireEvent.click(second.$('[data-pe-command-liquify]')!)
    log.length = 0
    context!.exitMode!()
    expect(log).toEqual(['liquify off'])
  })

  it('a pack adds options to a tool, and the Text tool commits through its box', async () => {
    const extra: Pack = {
      tools: [],
      commands: [],
      panels: [],
      options: [
        {
          tool: 'text',
          load: async () => (await import('./fixtures/FakeTextOptions.svelte')).default,
        },
      ],
    }
    const { $ } = mountEditor({ packs: [extra] })
    await press('t')
    await waitFor(() => expect($('[data-fake-text-options]')).not.toBeNull())
    await fireEvent.click($('[data-fake-text-options]')!)
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 140,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    // a click: the box opens on release (a drag would draw a paragraph frame)
    await fireEvent.pointerUp(canvas, { clientX: 190, clientY: 140, button: 0, pointerId: 1 })
    await waitFor(() => expect($<HTMLElement>('[data-pe-text]')).not.toBeNull())
    const box = $<HTMLElement>('[data-pe-text]')!
    expect(box.getAttribute('style')).toContain('writing-mode: vertical-rl')
  })

  it('the catalogue has Quick selection first in the Select group and the Pen group after Text', () => {
    const quick = defineTool('quickSelect', {
      create: () => ({ down: noop, move: noop, up: noop }),
    })
    const pen = defineTool('pen', { create: () => ({ down: noop, move: noop, up: noop }) })
    const rail = railGroups([...BUILTIN, pen, quick])
    const select = rail.find((g) => g.group.id === 'select')!
    expect(select.tools.map((t) => t.id)).toEqual(['quickSelect', 'selectColor'])
    const ids = rail.map((g) => g.group.id)
    expect(ids.indexOf('pen')).toBe(ids.indexOf('text') + 1)
    expect(rail.find((g) => g.group.id === 'pen')!.group.letter).toBe('P')
    const rows = keyTable(rail, layers.commands)
    expect(rows.find((r) => r.id === 'command:groupLayers')!).toMatchObject({
      section: 'layers',
      keys: ['Mod+G'],
    })
    expect(rows.find((r) => r.id === 'command:ungroupLayers')!.keys).toEqual(['Mod+Shift+G'])
    expect(rows.find((r) => r.id === 'repeatFilter')!.keys).toEqual(['Mod+Alt+F'])
  })

  it('Ctrl+G groups, the full Layers panel loads, and a mask is painted in greys', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    doc.addLayer(solid(40, 30, [0, 0, 255, 255]), 'Blue')
    const { $, root } = mountEditor({ doc, packs: [layers] })
    expect($('[data-pe-full-layers]')).toBeNull()
    await press('g', { ctrlKey: true })
    // the layer model loads on first use
    await waitFor(() => expect($('[data-pe-full-layers]')).not.toBeNull(), { timeout: 10_000 })
    expect(doc.layers.map((l) => l.kind)).toEqual([undefined, undefined, 'group'])
    expect(doc.history.steps.at(-1)!.label).toBe('groupLayers')
    // the blend select offers Pass through for the group
    const blend = $<HTMLButtonElement>('[data-pe-blend]')!
    expect(blend.value).toBe('passThrough')
    // fold and unfold
    await fireEvent.click($('[data-pe-fold]')!)
    expect(root.querySelectorAll('[data-pe-full-layers] li').length).toBe(2)
    await fireEvent.click($('[data-pe-fold]')!)
    expect(root.querySelectorAll('[data-pe-full-layers] li').length).toBe(3)
    // the Blue layer, a mask: the mask becomes the target and the brush paints it grey
    await fireEvent.click(root.querySelector('[data-pe-layer="1"] .pe-layer-name')!)
    $('[data-pe-add-mask]')!.focus()
    await fireEvent.click($('[data-pe-add-mask]')!)
    await waitFor(() => expect(doc.layers[1]!.mask).toBeDefined(), { timeout: 10_000 })
    expect(doc.target).toBe('mask')
    // the button turns itself off: the focus goes on to the next one
    await waitFor(() => expect(document.activeElement).toBe($('[data-pe-layer-style]')))
    await waitFor(() =>
      expect($('[data-pe-mask-thumb]')!.classList.contains('pe-target')).toBe(true),
    )
    await press('b')
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 190,
      clientY: 140,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerUp(canvas, { clientX: 190, clientY: 140, button: 0, pointerId: 1 })
    const painted = at(doc.layers[1]!.mask!.pixels, 10, 5)
    expect(painted[0]).toBe(painted[1])
    expect(painted[1]).toBe(painted[2])
    expect(painted[0]).toBeLessThan(255)
    // the layer itself kept its pixels
    expect(at(doc.layers[1]!.pixels, 10, 5)).toEqual([0, 0, 255, 255])
    // a click on the layer's thumbnail: the pixels again
    await fireEvent.click(root.querySelector('[data-pe-layer="1"] [data-pe-layer-thumb]')!)
    expect(doc.target).toBe('pixels')
    // Ctrl+Shift+G ungroups
    await press('g', { ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(doc.layers.some((l) => l.kind === 'group')).toBe(false))
  })
})
