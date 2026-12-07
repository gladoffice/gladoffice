// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Menus beside File and a picture dropped on the canvas (docs/spec/image-editor.md, Tool
// rail › Menus beside File and A picture dropped on the canvas; owner decision 2026-11-14, #40).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { PACKS } from '../src/packs'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { at, clickMenu, mountEditor, solid, stubBrowser } from './harness'

// the decoder stands in for the browser's: a blob 'W×H' is a red picture of that size
vi.mock('../src/codec', async (original) => ({
  ...(await original<object>()),
  decode: async (blob: Blob) => {
    const [w, h] = (await blob.text()).split('x').map(Number)
    if (!w || !h) throw new Error('not a picture')
    return { pixels: solid(w, h, [255, 0, 0, 255]), type: blob.type }
  },
}))

beforeEach(() => {
  stubBrowser()
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a drop of `files` on `target`, as the browser sends it */
function drop(target: Element, files: File[]) {
  const event = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', {
    value: { files, types: ['Files'], items: files.map((f) => ({ kind: 'file', type: f.type })) },
  })
  target.dispatchEvent(event)
  return event
}

describe('menus beside File', () => {
  it('a menu opened before its rows arrive shows them when they do (image-editor.md, Budgets)', async () => {
    const { $ } = mountEditor({ packs: PACKS })
    // the four buttons are in the first paint; their rows load on first use
    for (const id of ['edit', 'select', 'image', 'filter'])
      expect($(`[data-pe-${id}-menu]`)).not.toBeNull()
    await fireEvent.click($('[data-pe-select-menu]')!)
    expect($('[data-pe-menu="select"]')).not.toBeNull()
    await waitFor(() =>
      expect($('[data-pe-menu="select"] [data-command="image.select.select-all"]')).not.toBeNull(),
    )
    expect($('[data-pe-menu="select"] [data-command="image.select.feather"]')).not.toBeNull()
  })

  it('the Edit, Select, Image and Filter menus sit in the head row after File', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const context = {
      platform: {} as Platform,
      lang: 'en',
      onDirty() {},
      onTitle() {},
    } as unknown as EditorContext
    const handle = await mountTab(container, context)
    const row = await vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>('.pe-file-row')
      expect(found?.querySelector('[data-pe-filter-menu]')).not.toBeNull()
      return found!
    })
    const order = [
      '.gladoffice-file-menu-trigger',
      '[data-pe-edit-menu]',
      '[data-pe-select-menu]',
      '[data-pe-image-menu]',
      '[data-pe-filter-menu]',
    ].map((selector) => row.querySelector(selector)!)
    for (let i = 1; i < order.length; i++)
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    // no menu is left in the options bar
    expect(container.querySelector('[data-pe-options] [data-pe-image-menu]')).toBeNull()
    handle.dispose()

    // without a head of its own (the bare editor) the menus still lead a row of their own
    const { $ } = mountEditor()
    expect($('.pe-menubar [data-pe-edit-menu]')).not.toBeNull()
    expect($('[data-pe-options] [data-pe-edit-menu]')).toBeNull()
  })

  it('the menus are the shared menu bar: plain buttons, panels under them, separators between groups', async () => {
    const { $, root } = mountEditor({ packs: PACKS })
    const bar = $('.gladoffice-menubar')!
    const buttons = [
      ...bar.querySelectorAll<HTMLButtonElement>(':scope > .gladoffice-menubar-item > button'),
    ]
    expect(buttons.map((b) => b.className)).toEqual(
      buttons.map(() => expect.stringContaining('gladoffice-menubar-button')),
    )
    // no chevron, no border box of its own
    for (const button of buttons) {
      expect(button.querySelector('svg')).toBeNull()
      expect(button.classList.contains('pe-text-button')).toBe(false)
    }
    await clickMenu($, 'image')
    const panel = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-menu="image"]')
      expect(found).not.toBeNull()
      return found!
    })
    // hung under its button, in the button's own item, with the shared surface
    expect(panel.classList.contains('gladoffice-menu')).toBe(true)
    expect(panel.parentElement).toBe($('[data-pe-image-menu]')!.parentElement)
    const separators = panel.querySelectorAll(':scope > [role="separator"]')
    expect(separators.length).toBeGreaterThanOrEqual(3)
    // a separator never starts or ends a menu, and never follows another
    const kids = [...panel.children]
    expect(kids[0]!.getAttribute('role')).not.toBe('separator')
    expect(kids.at(-1)!.getAttribute('role')).not.toBe('separator')
    // while one menu is open, pointing at another opens that one
    await fireEvent.pointerEnter($('[data-pe-edit-menu]')!)
    await waitFor(() => expect($('[data-pe-menu="edit"]')).not.toBeNull())
    expect($('[data-pe-menu="image"]')).toBeNull()
    expect(
      $('[data-pe-menu="edit"]')!.querySelectorAll(':scope > [role="separator"]'),
    ).toHaveLength(2)
    // Escape closes it and gives its button the focus back
    await fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect($('[data-pe-menu="edit"]')).toBeNull())
    expect(document.activeElement).toBe($('[data-pe-edit-menu]'))
    // the Select menu's Feather row keeps its field, in a row of the shared menu
    await clickMenu($, 'select')
    const select = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-menu="select"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(select.classList.contains('gladoffice-menu')).toBe(true)
    expect(select.querySelector('.pe-menu-feather input[data-unit="px"]')).not.toBeNull()
    // every row names its command for tests, as image.<menu>.<id> (shell.md, Editor families)
    expect(select.querySelector('[data-command="image.select.feather"]')).not.toBeNull()
    expect(select.querySelector('[data-command="image.select.select-all"]')).not.toBeNull()
    for (const row of select.querySelectorAll('[role="menuitem"]'))
      expect(row.getAttribute('data-command')).toMatch(/^image\.select\./)
    expect(root.querySelector('.pe-popup[data-pe-menu]')).toBeNull()
  })

  it("the rail's tools are the shared toolbar buttons in the kind colour", async () => {
    const { $ } = mountEditor()
    const tools = [...document.querySelectorAll<HTMLButtonElement>('.pe-rail [data-pe-tool]')]
    // Hand and Zoom are in the status bar
    expect(tools.length).toBeGreaterThanOrEqual(10)
    for (const tool of tools) expect(tool.classList.contains('gladoffice-tool-button')).toBe(true)
    expect(tools.filter((t) => t.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
    // 16 px glyphs
    expect(tools[0]!.querySelector('svg')!.getAttribute('width')).toBe('16')
    // the kind colour is the editor's accent (File, the current tool, the menus' checks)
    const { default: editor } = await import('../src/ImageEditor.svelte?raw')
    const root = /\n {2}\.pe-root \{([^}]*)\}/.exec(editor)![1]!
    expect(root).toMatch(/--accent: var\(--kind-image-accent,/)
    // a flyout uses the shared menu surface and marks the current tool with the check
    await fireEvent.contextMenu($('[data-pe-group="healing"]')!)
    const flyout = await waitFor(() => {
      const found = $<HTMLElement>('[data-pe-flyout]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(flyout.classList.contains('gladoffice-menu')).toBe(true)
    expect(flyout.querySelectorAll('.gladoffice-menu-check')).toHaveLength(
      flyout.querySelectorAll('[role="menuitemradio"]').length,
    )
  })
})

describe('drop', () => {
  it('a picture dropped on the canvas becomes a new layer in one undo step', async () => {
    const { edit, doc, $ } = mountEditor()
    const zone = $('[data-file-drop]')!
    expect(zone.contains($('[data-pe-canvas]'))).toBe(true)
    const steps = doc.history.steps.length
    const event = drop($('[data-pe-canvas]')!, [
      new File(['10x6'], 'red.png', { type: 'image/png' }),
    ])
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect(doc.active).toBe(1)
    expect(doc.history.steps).toHaveLength(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('addPicture')
    // centred, at its own size (it fits)
    const p = doc.layers[1]!.pixels
    expect(p.data[(15 * 40 + 20) * 4 + 3]).toBe(255)
    expect(p.data[(15 * 40 + 5) * 4 + 3]).toBe(0)
    // the composite shows it, and Undo takes it away again
    expect(at(doc.flatten(), 20, 15)).not.toEqual([255, 255, 255, 255])
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(1)
    expect(at(doc.flatten(), 20, 15)).toEqual([255, 255, 255, 255])
    await edit(() => doc.redo())
    expect(doc.layers).toHaveLength(2)
  })

  it('a drop of another file is left to the shell', async () => {
    const { doc, $ } = mountEditor()
    const other = drop($('[data-pe-canvas]')!, [
      new File(['x'], 'report.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ])
    expect(other.defaultPrevented).toBe(false)
    const two = drop($('[data-pe-canvas]')!, [
      new File(['4x4'], 'a.png', { type: 'image/png' }),
      new File(['4x4'], 'b.png', { type: 'image/png' }),
    ])
    expect(two.defaultPrevented).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(doc.layers).toHaveLength(1)
  })
})
