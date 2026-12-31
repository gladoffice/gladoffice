// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Filter › Looks… (docs/spec/image-editor.md, Looks › The dialog; Acceptance).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import lookFilter from '../src/filters/look'
import { lookById, LOOKS } from '../src/looks/looks'
import { myLooks } from '../src/looks/mine'
import { renderThumbs, smallCopy } from '../src/looks/open'
import { renderLook } from '../src/looks/render'
import { MAX_OWN } from '../src/own-presets'
import { filters } from '../src/packs/filters'
import type { Pixels } from '../src/pixels'
import { boxMask, clickMenu, mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  localStorage.clear()
})

/** a picture with colour and tone in it, so every look changes something */
function photo(width: number, height: number): Pixels {
  const p = solid(width, height, [0, 0, 0, 255])
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      p.data.set([(x * 255) / width, (y * 255) / height, 120, 255], (y * width + x) * 4)
  return p
}

async function openLooks($: (selector: string) => Element | null) {
  await clickMenu($, 'filter')
  await fireEvent.click($('[data-pe-command-looks]')!)
  await waitFor(() => expect($('[data-pe-dialog] [data-pe-looks]')).not.toBeNull())
  return $('[data-pe-looks]') as HTMLElement
}

const options = ($: (selector: string) => Element | null) => [
  ...$('[data-pe-looks]')!.querySelectorAll<HTMLElement>('[role="option"]'),
]

describe('Looks dialog', () => {
  it('the Filter menu starts with Looks… and opens the looks in their groups', async () => {
    const { $ } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    await clickMenu($, 'filter')
    const rows = [...$('[data-pe-menu="filter"]')!.children]
    expect(rows[0]!.hasAttribute('data-pe-command-looks')).toBe(true)
    expect(rows[0]!.getAttribute('data-command')).toBe('image.filter.looks')
    expect(rows[0]!.textContent).toContain('Looks…')
    expect(rows[1]!.getAttribute('role')).toBe('separator')
    await fireEvent.click(rows[0]!)
    await waitFor(() => expect($('[data-pe-dialog] [data-pe-looks]')).not.toBeNull())
    const list = $('[data-pe-looks]')!
    expect(list.getAttribute('role')).toBe('listbox')
    // Film, Colour, Black & white, Mood, each look once, named
    const order = ['film', 'colour', 'mono', 'mood']
    const shown = options($).map((o) => LOOKS.find((l) => l.id === o.dataset.peLook)!)
    expect(shown.length).toBe(LOOKS.length)
    expect(shown.map((l) => order.indexOf(l.group))).toEqual(
      shown.map((l) => order.indexOf(l.group)).sort((a, b) => a - b),
    )
    for (const option of options($)) expect(option.textContent!.trim()).not.toBe('')
    expect(list.querySelectorAll('[role="group"]').length).toBe(
      new Set(LOOKS.map((l) => l.group)).size,
    )
  })

  it('a chosen look previews, OK applies it as one undo step and Cancel leaves the layer', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
    const { $, doc, edit } = mountEditor({
      doc: new PictureDoc(40, 30, photo(40, 30)),
      packs: [filters],
    })
    const before = [...doc.layer.pixels.data]
    await openLooks($)
    await fireEvent.click(options($)[0]!)
    expect(options($)[0]!.getAttribute('aria-selected')).toBe('true')
    // the preview reaches the canvas only
    expect([...doc.layer.pixels.data]).toEqual(before)
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect($('[data-pe-dialog]')).toBeNull()
    await waitFor(() => expect(doc.history.steps.length).toBe(1))
    expect(doc.history.steps[0]!.label).toBe('looks')
    expect([...doc.layer.pixels.data]).not.toEqual(before)
    await edit(() => doc.undo())
    expect([...doc.layer.pixels.data]).toEqual(before)

    const steps = doc.history.steps.length
    await openLooks($)
    await fireEvent.click(options($)[1]!)
    await fireEvent.click($('[data-pe-dialog] [data-pe-dialog-close]')!)
    expect($('[data-pe-dialog]')).toBeNull()
    expect(doc.history.steps.length).toBe(steps)
    expect([...doc.layer.pixels.data]).toEqual(before)
  })

  it('Amount 0 keeps the original pixels with no step, and a look stays inside the selection', async () => {
    const doc = new PictureDoc(40, 30, photo(40, 30))
    doc.selection = boxMask(40, 30, [0, 0, 20, 30])
    const { $ } = mountEditor({ doc, packs: [filters] })
    const before = [...doc.layer.pixels.data]
    await openLooks($)
    await fireEvent.click(options($)[0]!)
    const amount = $('[data-pe-look-amount]') as HTMLInputElement
    await fireEvent.input(amount, { target: { value: '0' } })
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    // the layer as it was, and no empty step
    expect($('[data-pe-dialog]')).toBeNull()
    expect(doc.history.steps.length).toBe(0)
    expect([...doc.layer.pixels.data]).toEqual(before)

    await openLooks($)
    await fireEvent.click(options($)[0]!)
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect([...doc.layer.pixels.data]).not.toEqual(before))
    // the right half, outside the selection, is as it was
    for (let y = 0; y < 30; y++)
      for (let x = 20; x < 40; x++) {
        const i = (y * 40 + x) * 4
        expect([...doc.layer.pixels.data.slice(i, i + 4)]).toEqual(before.slice(i, i + 4))
      }
  })

  it('the arrows move through the looks and preview each, Enter applies and Escape cancels', async () => {
    const { $, doc } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    const before = [...doc.layer.pixels.data]
    const list = await openLooks($)
    await fireEvent.click(options($)[0]!)
    await fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(options($)[1]!.getAttribute('aria-selected')).toBe('true')
    expect(options($)[0]!.getAttribute('aria-selected')).toBe('false')
    await fireEvent.keyDown(list, { key: 'End' })
    expect(options($).at(-1)!.getAttribute('aria-selected')).toBe('true')
    await fireEvent.keyDown(list, { key: 'Escape' })
    expect($('[data-pe-dialog]')).toBeNull()
    expect(doc.history.steps.length).toBe(0)
    expect([...doc.layer.pixels.data]).toEqual(before)

    const again = await openLooks($)
    await fireEvent.click(options($)[0]!)
    await fireEvent.keyDown(again, { key: 'Enter' })
    expect($('[data-pe-dialog]')).toBeNull()
    await waitFor(() => expect(doc.history.steps.length).toBe(1))
  })

  it('a look saved under a name comes first, brings its Amount and paints the same', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
    const { $, doc } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    await openLooks($)
    const save = $('[data-pe-look-save]') as HTMLButtonElement
    // nothing chosen, nothing to save
    expect(save.disabled).toBe(true)
    await fireEvent.click($('[data-pe-look="sepia"]')!)
    await fireEvent.input($('[data-pe-look-amount]')!, { target: { value: '60' } })
    await fireEvent.click(save)
    const name = $('[data-pe-look-name]') as HTMLInputElement
    expect(document.activeElement).toBe(name)
    await fireEvent.input(name, { target: { value: ' Old postcard ' } })
    // Enter names the look; it is not the dialog's OK
    await fireEvent.keyDown(name, { key: 'Enter' })
    expect($('[data-pe-dialog]')).not.toBeNull()
    expect(myLooks.all()).toMatchObject([{ name: 'Old postcard', look: 'sepia', amount: 60 }])
    const mine = options($)[0]!
    expect(mine.textContent).toContain('Old postcard')
    expect(mine.closest('[role="group"]')!.textContent).toContain('My looks')
    expect(mine.getAttribute('aria-selected')).toBe('true')
    expect(options($)).toHaveLength(LOOKS.length + 1)
    // a built-in look after it starts at 100, and mine brings 60 back
    await fireEvent.click($('[data-pe-look="warm"]')!)
    expect(($('[data-pe-look-amount]') as HTMLInputElement).value).toBe('100')
    await fireEvent.click(options($)[0]!)
    expect(($('[data-pe-look-amount]') as HTMLInputElement).value).toBe('60')
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    await waitFor(() => expect(doc.history.steps.length).toBe(1))
    const want = renderLook(photo(40, 30), lookById('sepia')!, 60)
    expect(doc.layer.pixels.data).toEqual(want.data)
  })

  it('a look of mine is renamed and deleted, and Undo brings it back', async () => {
    myLooks.add('Second', { look: 'cool', amount: 40 })
    myLooks.add('First', { look: 'warm', amount: 80 })
    const { $ } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    await openLooks($)
    // built-in looks have neither
    await fireEvent.click($('[data-pe-look="warm"]')!)
    expect($('[data-pe-look-rename]')).toBeNull()
    await fireEvent.click(options($)[1]!)
    await fireEvent.click($('[data-pe-look-rename]')!)
    const name = $('[data-pe-look-name]') as HTMLInputElement
    expect(name.value).toBe('Second')
    await fireEvent.input(name, { target: { value: 'Snow' } })
    await fireEvent.keyDown(name, { key: 'Enter' })
    expect(myLooks.all().map((l) => l.name)).toEqual(['First', 'Snow'])
    // Escape leaves the name and the dialog
    await fireEvent.click($('[data-pe-look-rename]')!)
    await fireEvent.keyDown($('[data-pe-look-name]')!, { key: 'Escape' })
    expect($('[data-pe-look-name]')).toBeNull()
    expect($('[data-pe-dialog]')).not.toBeNull()

    await fireEvent.click($('[data-pe-look-delete]')!)
    expect(myLooks.all().map((l) => l.name)).toEqual(['First'])
    // the canvas keeps what it showed: the look it was made of
    expect($('[data-pe-look="cool"]')!.getAttribute('aria-selected')).toBe('true')
    const undo = $('[data-pe-look-undo-delete]') as HTMLButtonElement
    expect(document.activeElement).toBe(undo)
    await fireEvent.click(undo)
    expect(myLooks.all().map((l) => l.name)).toEqual(['First', 'Snow'])
    expect(options($)[1]!.getAttribute('aria-selected')).toBe('true')
  })

  it('My looks: a name typed for one look never goes to another, or to one deleted elsewhere', async () => {
    myLooks.add('Second', { look: 'cool', amount: 40 })
    myLooks.add('First', { look: 'warm', amount: 80 })
    const [first, second] = myLooks.all()
    const { $ } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    await openLooks($)
    await fireEvent.click($(`[data-pe-look="${first!.id}"]`)!)
    await fireEvent.click($('[data-pe-look-rename]')!)
    await fireEvent.click($(`[data-pe-look="${second!.id}"]`)!)
    expect($('[data-pe-look-name]')).toBeNull()

    await fireEvent.click($('[data-pe-look-rename]')!)
    myLooks.remove(second!.id)
    await fireEvent.input($('[data-pe-look-name]')!, { target: { value: 'New' } })
    await fireEvent.keyDown($('[data-pe-look-name]')!, { key: 'Enter' })
    await waitFor(() => expect($('[data-pe-look-name]')).toBeNull())
    expect(myLooks.all().map((l) => l.name)).toEqual(['First'])
    expect($(`[data-pe-look="${second!.id}"]`)).toBeNull()
    expect(($('[data-pe-look-layers]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('My looks: Undo of a delete drops no other look when another tab filled the list', () => {
    for (let i = 0; i < MAX_OWN; i++) myLooks.add(`look ${i}`, { look: 'warm', amount: 50 })
    const [newest] = myLooks.all()
    const at = myLooks.remove(newest!.id)
    vi.spyOn(Date, 'now').mockReturnValueOnce(1)
    myLooks.add('from the other tab', { look: 'cool', amount: 50 })
    myLooks.restore(newest!, at)
    const names = myLooks.all().map((l) => l.name)
    expect(names).toHaveLength(MAX_OWN + 1)
    expect(names).toContain('look 0')
    expect(myLooks.add('one more', { look: 'cool', amount: 50 })).toBeNull()
  })

  it('Add as adjustment layers leaves the pixels and closes; a look with a filter says why not', async () => {
    const { $, doc } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    const before = [...doc.layer.pixels.data]
    await openLooks($)
    const button = $('[data-pe-look-layers]') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    await fireEvent.click($('[data-pe-look="lofi"]')!)
    expect(button.disabled).toBe(true)
    expect(button.title).toContain('grain')
    await fireEvent.click($('[data-pe-look="sepia"]')!)
    await fireEvent.input($('[data-pe-look-amount]')!, { target: { value: '70' } })
    await fireEvent.click(button)
    expect($('[data-pe-dialog]')).toBeNull()
    await waitFor(() => expect(doc.layers).toHaveLength(4))
    expect(doc.layers.map((l) => l.name).slice(1)).toEqual(['Black and white', 'Curves', 'Sepia'])
    expect(doc.layers[3]).toMatchObject({ kind: 'group', opacity: 0.7 })
    expect([...doc.layers[0]!.pixels.data]).toEqual(before)
    expect(doc.history.steps).toHaveLength(1)
  })

  it('My looks holds at most 50, and a damaged store or an unknown look reads as none', async () => {
    for (let i = 0; i < MAX_OWN; i++) myLooks.add(`look ${i}`, { look: 'warm', amount: 50 })
    const { $ } = mountEditor({ doc: new PictureDoc(8, 8, photo(8, 8)), packs: [filters] })
    await openLooks($)
    await fireEvent.click($('[data-pe-look="sepia"]')!)
    await fireEvent.click($('[data-pe-look-save]')!)
    await fireEvent.input($('[data-pe-look-name]')!, { target: { value: 'One more' } })
    await fireEvent.keyDown($('[data-pe-look-name]')!, { key: 'Enter' })
    expect($('[role="alert"]')!.textContent).toContain('50')
    expect(myLooks.all()).toHaveLength(MAX_OWN)

    const key = 'gladoffice.image.looks'
    localStorage.setItem(key, '{')
    expect(myLooks.all()).toEqual([])
    const looks = [
      { id: 'a', name: 'gone', look: 'noSuchLook', amount: 50 },
      { id: 'b', name: 'loud', look: 'warm', amount: 900 },
      null,
      { id: 'c', name: 'fine', look: 'warm', amount: 50 },
    ]
    localStorage.setItem(key, JSON.stringify({ version: 1, looks }))
    expect(myLooks.all()).toEqual([looks[3]])
  })

  it('a layer locked while the dialog is open keeps its pixels and loses the preview on OK', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
    const { $, doc, edit } = mountEditor({
      doc: new PictureDoc(40, 30, photo(40, 30)),
      packs: [filters],
    })
    const before = [...doc.layer.pixels.data]
    await openLooks($)
    await fireEvent.click(options($)[0]!)
    await edit(() => (doc.layer.locked = true))
    await fireEvent.click($('[data-pe-dialog] [data-pe-adjust-ok]')!)
    expect($('[data-pe-dialog]')).toBeNull()
    await new Promise((done) => setTimeout(done, 50))
    expect(doc.history.steps.length).toBe(0)
    expect([...doc.layer.pixels.data]).toEqual(before)
  })

  it('the first look has the focus when the dialog opens, and the arrows choose at once', async () => {
    const { $ } = mountEditor({ doc: new PictureDoc(40, 30, photo(40, 30)), packs: [filters] })
    const list = await openLooks($)
    await waitFor(() => expect(document.activeElement).toBe(options($)[0]))
    expect(options($).some((o) => o.getAttribute('aria-selected') === 'true')).toBe(false)
    await fireEvent.keyDown(list, { key: 'ArrowRight' })
    expect(options($)[1]!.getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(options($)[1]))
  })

  it('the thumbnails are each look on one small copy, made one after another and stopped on close', async () => {
    const big = photo(400, 200)
    const small = await smallCopy(big, [0, 0, 400, 200], 96)
    expect([small.pixels.width, small.pixels.height]).toEqual([96, 48])
    expect(small.scale).toBeCloseTo(0.24)
    // the selection's box only
    const part = await smallCopy(big, [200, 0, 400, 100], 96)
    expect([part.pixels.width, part.pixels.height]).toEqual([96, 48])
    expect(part.pixels.data[0]).toBeGreaterThan(120)

    const seen: string[] = []
    await renderThumbs(lookFilter, small, LOOKS, new AbortController().signal, (look, pixels) => {
      seen.push(look.id)
      expect([pixels.width, pixels.height]).toEqual([96, 48])
    })
    expect(seen).toEqual(LOOKS.map((l) => l.id))

    const stop = new AbortController()
    const some: string[] = []
    await renderThumbs(lookFilter, small, LOOKS, stop.signal, (look) => {
      some.push(look.id)
      stop.abort()
    })
    expect(some.length).toBe(1)
  })
})
