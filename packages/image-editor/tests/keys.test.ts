// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The key table and what its keys do (docs/spec/image-editor.md, Keyboard).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { shownKeys } from '../src/key-sections'
import { eventKey, formatCombo, keyTable } from '../src/keys'
import { BUILTIN, railGroups } from '../src/tools/registry'
import { pickColor, railWells } from './color-field'
import { at, boxMask, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const value = (el: Element | null) => Number((el as HTMLInputElement).value)

describe('keys', () => {
  it('a letter is the layout’s own, by its place only on a layout without Latin letters', () => {
    const key = (k: string, code: string) =>
      eventKey(new KeyboardEvent('keydown', { key: k, code }))
    expect(key('a', 'KeyQ')).toBe('A')
    expect(key('и', 'KeyB')).toBe('B')
    // AZERTY's comma is on the M key: the previous brush preset, not the marquee
    expect(key(',', 'KeyM')).toBe(',')
    expect(key('&', 'Digit1')).toBe('1')
  })

  it('brackets change the brush size and number keys the opacity', async () => {
    const { doc, $, component } = mountEditor()
    // the slider fields load right after the first paint (Budgets)
    await waitFor(() => expect($('[data-pe-opacity]')).not.toBeNull())
    expect(value($('[data-pe-size]'))).toBe(16)
    await press(']')
    expect(value($('[data-pe-size]'))).toBe(21)
    await press('[')
    await press('[')
    expect(value($('[data-pe-size]'))).toBe(11)
    // with Shift, the hardness by 25 (the key is where [ and ] are); Hardness is in Brush settings
    await press('}', { shiftKey: true, code: 'BracketRight' })
    expect(component.context().brush.hardness).toBe(95)
    await press('{', { shiftKey: true, code: 'BracketLeft' })
    await press('{', { shiftKey: true, code: 'BracketLeft' })
    expect(component.context().brush.hardness).toBe(45)
    // 1 … 9 are 10 % … 90 %, 0 is 100 %: the brush's opacity
    await press('3')
    expect(value($('[data-pe-opacity]'))).toBe(30)
    await press('0')
    expect(value($('[data-pe-opacity]'))).toBe(100)
    // a tool without one: the active layer's, as an undo step
    await press('h')
    await press('4')
    expect(doc.layer.opacity).toBe(0.4)
    expect(doc.history.steps.at(-1)!.label).toBe('stepLayerOpacity')
  })

  it('Alt+Backspace fills the selection with the foreground and Ctrl+Backspace with the background', async () => {
    const doc = new PictureDoc(4, 2, solid(4, 2, [0, 0, 255, 255]))
    const { edit, $ } = mountEditor({ doc })
    await edit(() => (doc.selection = boxMask(4, 2, [0, 0, 2, 2])))
    await pickColor((await railWells($)).fg, '#ff0000')
    await press('Backspace', { altKey: true })
    expect(at(doc.layer.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 3, 0)).toEqual([0, 0, 255, 255])
    await edit(() => (doc.selection = boxMask(4, 2, [2, 0, 4, 1])))
    await press('Backspace', { ctrlKey: true })
    expect(at(doc.layer.pixels, 3, 0)).toEqual([255, 255, 255, 255])
    expect(at(doc.layer.pixels, 3, 1)).toEqual([0, 0, 255, 255])
    expect(at(doc.layer.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    // each is one undo step
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 3, 0)).toEqual([0, 0, 255, 255])
  })

  it('arrow keys move the selection by 1 px and by 10 px with Shift', async () => {
    const { edit, doc } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [5, 5, 6, 6])))
    await press('ArrowRight')
    expect(doc.selection![5 * 40 + 6]).toBe(255)
    expect(doc.selection![5 * 40 + 5]).toBe(0)
    await press('ArrowDown', { shiftKey: true })
    expect(doc.selection![15 * 40 + 6]).toBe(255)
    await press('ArrowLeft', { shiftKey: true })
    await press('ArrowUp')
    expect(doc.selection![14 * 40 + 0]).toBe(0)
    expect(doc.selection!.reduce((sum, v) => sum + v, 0)).toBe(0)
    // the pixels stay where they were: the run of outline moves is one step, Nudge outline
    expect(doc.history.steps.map((s) => s.label)).toEqual(['nudgeOutline'])
  })

  it('Ctrl+J makes a layer from the selection and Ctrl+E merges it down', async () => {
    const doc = new PictureDoc(4, 2, solid(4, 2, [200, 0, 0, 255]))
    doc.selection = boxMask(4, 2, [0, 0, 2, 2])
    const { edit } = mountEditor({ doc })
    const look = doc.flatten()
    await press('j', { ctrlKey: true })
    expect(doc.layers.length).toBe(2)
    expect(doc.active).toBe(1)
    expect(at(doc.layer.pixels, 0, 0)).toEqual([200, 0, 0, 255])
    expect(at(doc.layer.pixels, 3, 0)[3]).toBe(0)
    await press('e', { ctrlKey: true })
    expect(doc.layers.length).toBe(1)
    expect(doc.flatten().data).toEqual(look.data)
    // without a selection, the whole layer
    await edit(() => (doc.selection = null))
    await press('j', { metaKey: true })
    expect(at(doc.layer.pixels, 3, 1)).toEqual([200, 0, 0, 255])
    expect(doc.history.steps.map((s) => s.label)).toEqual([
      'layerViaCopy',
      'mergeDown',
      'layerViaCopy',
    ])
  })

  it('Reselect brings back the dropped selection', async () => {
    const { doc } = mountEditor()
    await press('a', { ctrlKey: true })
    expect(doc.selection?.every((v) => v === 255)).toBe(true)
    await press('d', { ctrlKey: true })
    expect(doc.selection).toBeNull()
    await press('d', { ctrlKey: true, shiftKey: true })
    expect(doc.selection?.every((v) => v === 255)).toBe(true)
    // Invert then acts on the selection brought back
    await press('i', { ctrlKey: true, shiftKey: true })
    expect(doc.selection?.every((v) => v === 0)).toBe(true)
  })

  it('keys do nothing in a hidden editor or while a text field has the focus', async () => {
    const hidden = document.createElement('div')
    hidden.hidden = true
    document.body.append(hidden)
    const back = mountEditor({ target: hidden })
    await press('e')
    await press('Delete')
    expect(back.$('[data-pe-group="eraser"]')!.getAttribute('aria-pressed')).toBe('false')
    expect(back.doc.history.steps.length).toBe(0)
    back.unmount()
    // in view: a text field keeps its keys
    const { doc, $ } = mountEditor()
    await waitFor(() => expect($('[data-pe-size]')).not.toBeNull())
    const size = $('[data-pe-size]')!
    size.focus()
    await press('e', {}, size)
    await press('Delete', {}, size)
    await press('a', { ctrlKey: true }, size)
    expect($('[data-pe-group="eraser"]')!.getAttribute('aria-pressed')).toBe('false')
    expect(doc.history.steps.length).toBe(0)
    expect(doc.selection).toBeNull()
    // and elsewhere the keys work
    await press('e')
    expect($('[data-pe-group="eraser"]')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('the shortcuts list shows every key of the key table', async () => {
    const { $ } = mountEditor({ packs: [] })
    await press('?', { shiftKey: true })
    const list = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]')
      expect(found).not.toBeNull()
      return found!
    })
    const rows = keyTable(railGroups(BUILTIN), [])
    expect(rows.length).toBeGreaterThan(40)
    for (const row of rows) {
      const shown = list.querySelector(`[data-shortcut-row="${row.id}"]`)
      expect(shown, row.id).not.toBeNull()
      // shown in words
      if (row.showText) continue
      expect([...shown!.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(
        shownKeys(row, false),
      )
    }
    // the next tool of a group: one plain sentence, not eighteen letters
    expect(
      [...list.querySelectorAll('[data-shortcut-row="toolNext"] kbd')].map((k) => k.textContent),
    ).toEqual(["Shift and the tool's letter"])
    // the brush drag is a pointer gesture, in words too
    expect(list.querySelector('[data-shortcut-row="brushDrag"]')!.textContent).toContain(
      'Alt+right-drag',
    )
    expect(list.querySelector('[data-shortcut-row="tool:blur"] dt')!.textContent).toBe('Smudge')
    expect(list.textContent).toContain('Ctrl+Alt+Shift+N')
    // Escape closes it; the status bar's keyboard button opens it
    await press('Escape')
    expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull()
    await fireEvent.click($('[data-shortcuts-button]')!)
    await waitFor(() => expect(document.querySelector('[data-shortcuts-dialog]')).not.toBeNull())
    // macOS writes ⌘ for Ctrl and ⌥ for Alt
    expect(formatCombo('Mod+Shift+D', true)).toBe('⇧⌘D')
    expect(formatCombo('Alt+Backspace', true)).toBe('⌥Backspace')
    expect(formatCombo('Mod+Alt+0', false)).toBe('Ctrl+Alt+0')
    expect(formatCombo('Mod++', false)).toBe('Ctrl++')
  })
})

describe('keys after the usability review', () => {
  it('Enter applies a pending flip while the Flip button has the focus', async () => {
    const picture = solid(40, 30, [255, 255, 255, 255])
    picture.data.set([255, 0, 0, 255], 0)
    const { doc, $ } = mountEditor({ doc: new PictureDoc(40, 30, picture) })
    await press('v')
    const flip = await found($, '[data-pe-flip-h]')
    await fireEvent.click(flip)
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    flip.focus()
    await press('Enter', {}, flip)
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(doc.history.steps.length).toBe(1)
    // flipped once, not twice
    expect(at(doc.layer.pixels, 39, 0)).toEqual([255, 0, 0, 255])
  })

  it("an open colour palette keeps its arrows and Escape, as the colour input's dialog did", async () => {
    const { doc, $ } = mountEditor()
    await press('v')
    const well = (await railWells($)).fg
    await fireEvent.click(well)
    const swatch = await waitFor(
      () => {
        const cell = $('.gcp-palette [role="gridcell"]')
        if (!cell) throw new Error('no palette yet')
        return cell as HTMLElement
      },
      { timeout: 10_000 },
    )
    swatch.focus()
    await press('ArrowRight', {}, swatch)
    await press('Escape', {}, swatch)
    expect(doc.history.steps.length).toBe(0)
    expect($('.gcp-palette')).toBeNull()
    expect(well.getAttribute('aria-expanded')).toBe('false')
  })

  it('arrow-key nudges with the Move tool within a second are one undo step', async () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const picture = solid(40, 30, [0, 0, 0, 0])
    picture.data.set([255, 0, 0, 255], (10 * 40 + 10) * 4)
    const { edit, doc } = mountEditor({ doc: new PictureDoc(40, 30, picture) })
    await press('v')
    await press('ArrowRight')
    now += 400
    await press('ArrowRight')
    now += 400
    await press('ArrowDown')
    // the nudge is a long action, loaded on its first use
    await vi.waitFor(() => expect(at(doc.layer.pixels, 12, 11)).toEqual([255, 0, 0, 255]), 10_000)
    expect(doc.history.steps.length).toBe(1)
    // a second later a nudge is a step of its own
    now += 1500
    await press('ArrowRight')
    await vi.waitFor(() => expect(doc.history.steps.length).toBe(2))
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 12, 11)).toEqual([255, 0, 0, 255])
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 10, 10)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 12, 11)).toEqual([0, 0, 0, 0])
    await edit(() => doc.redo())
    expect(at(doc.layer.pixels, 12, 11)).toEqual([255, 0, 0, 255])
  })
})

it('Typing leaves layer opacity unchanged', async () => {
  const { doc, $ } = mountEditor()
  await waitFor(() => expect($('[data-pe-opacity]')).not.toBeNull())
  await press('h')
  await press('[', { code: 'Digit8', modifierAltGraph: true })
  expect.soft(doc.layer.opacity).toBe(1)
  await press('Process', { code: 'Digit4', isComposing: true })
  expect(doc.layer.opacity).toBe(1)
})
