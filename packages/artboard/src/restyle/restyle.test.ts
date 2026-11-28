// SPDX-License-Identifier: Apache-2.0
// Changing design items in the editor (docs/spec/editors.md, Changing design items), with a
// stand-in engine (test-engine.ts): one undo step, only the chosen item recorded, fonts
// before measuring, refit from nominal sizes, icons made again, the pages option, Reset
// design.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { refitText, shrinkStep } from '../keep/fit'
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  ImageElement,
  TextElement,
} from '../types'
import { createDocument, createGroup, createPage, createText } from '../utils/factory'
import { createIconImage } from '../utils/generated'
import type { StylePickerService } from '../stylepicker/types'
import { createTable } from '../utils/table'
import { finishRestyle, redesignDocument, type RestyleDeps } from './restyle'
import { fakeDesignService, fontWidthMeasurer, type FakeCall } from './test-engine'

const STAR = { markup: '<path d="star"/>', viewBox: '0 0 24 24' }

function deps() {
  return {
    loadFonts: vi.fn(async (_texts: TextElement[]) => {}),
    measurer: vi.fn(async () => fontWidthMeasurer),
    loadIcon: vi.fn(async (_library: string, name: string) => (name === 'star' ? STAR : null)),
  } satisfies RestyleDeps
}

const icon = (id: string, name: string, custom?: string[]) =>
  createIconImage(
    { name, markup: '<path d="old"/>', color: '#000000', strokeWidth: 2 },
    { id, ...(custom ? { custom } : {}) },
  )

function sample(): ArtboardDocument {
  const doc = createDocument({ width: 1000, height: 800 })
  const grow = createText({
    id: 'grow',
    text: 'A heading that wraps',
    width: 400,
    height: 50,
    fontSize: 40,
    fontFamily: 'Orig',
  })
  const shrink = createText({
    id: 'shrink',
    text: 'Body text in a fixed box that shrinks',
    width: 300,
    height: 60,
    fontSize: 20,
    fontFamily: 'Orig',
    autoHeight: false,
    autofit: 'shrink',
  })
  doc.pages[0]!.elements = [grow, shrink, icon('star', 'star'), icon('nope', 'nope')]
  const second = createPage()
  second.elements = [createText({ id: 'p2', text: 'Second page', fontFamily: 'Orig' })]
  doc.pages.push(second)
  return doc
}

const el = <T extends CanvasElement>(id: string, doc = editor.doc): T => {
  for (const page of doc.pages) {
    const hit = findElement(page, id)
    if (hit) return hit as T
  }
  throw new Error(`no element ${id}`)
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

describe('refit from nominal sizes', () => {
  const box = (partial: Partial<TextElement>) =>
    createText({
      text: 'Body text in a fixed box that shrinks',
      width: 300,
      height: 60,
      fontSize: 20,
      autoHeight: false,
      autofit: 'shrink',
      ...partial,
    })

  it('refitting from nominal sizes clears the cached scale when the text fits', () => {
    const fits = box({ fontFamily: 'Narrow Sans', fontScale: 0.4, lnSpcReduction: 0.2 })
    refitText(fits, fontWidthMeasurer)
    expect(fits.fontScale).toBeUndefined()
    expect(fits.lnSpcReduction).toBeUndefined()
    // a box that still overflows takes the step its nominal text needs, whatever it had
    const cached = box({ fontFamily: 'Wide Sans', fontScale: 0.4, lnSpcReduction: 0.2 })
    const fresh = box({ fontFamily: 'Wide Sans' })
    refitText(cached, fontWidthMeasurer)
    expect(cached.fontScale).toBe(shrinkStep(fresh, 60, fontWidthMeasurer)!.fontScale)
    expect(cached.fontScale).toBeGreaterThan(0.4)
    expect(cached.height).toBe(60)
  })

  it('a growing box takes its measured height and a fixed box keeps its own', () => {
    const grow = createText({
      text: 'A heading that wraps',
      width: 400,
      height: 50,
      fontSize: 40,
      fontFamily: 'Wide Sans',
    })
    refitText(grow, fontWidthMeasurer)
    expect(grow.height).toBe(100)
    grow.fontFamily = 'Narrow Sans'
    refitText(grow, fontWidthMeasurer)
    expect(grow.height).toBe(50)
    const fixed = box({ fontFamily: 'Wide Sans', autofit: undefined })
    refitText(fixed, fontWidthMeasurer)
    expect(fixed.height).toBe(60)
    expect(fixed.fontScale).toBeUndefined()
  })

  it('ten font pairings and back fit text as one does', async () => {
    const service = fakeDesignService()
    const options = deps()
    const base = sample()
    const input = JSON.stringify(base)
    const once = await redesignDocument(base, service, { fonts: 'wide' }, {}, options)
    let doc = base
    for (const fonts of ['narrow', 'plain', 'wide', 'narrow', 'wide', 'plain', 'narrow', 'plain']) {
      doc = (await redesignDocument(doc, service, { fonts }, {}, options)).doc
    }
    doc = (await redesignDocument(doc, service, { fonts: 'narrow' }, {}, options)).doc
    doc = (await redesignDocument(doc, service, { fonts: 'wide' }, {}, options)).doc
    expect(doc.pages).toEqual(once.doc.pages)
    expect(JSON.stringify(base)).toBe(input)
    expect(el<TextElement>('shrink', once.doc).fontScale).toBeLessThan(1)
    expect(el<TextElement>('grow', once.doc).height).toBe(100)
  })
})

describe('the refit list', () => {
  it('restyles text and icons inside a master page group', async () => {
    const doc = sample()
    const page = createPage()
    const caption = createText({ text: 'Master caption', fontScale: 0.5 })
    const star = icon('master-star', 'star')
    page.elements = [createGroup({ children: [caption, star] })]
    doc.masters = [{ id: 'm', name: 'Master', kind: 'master', page }]

    const options = { ...deps(), measurer: async () => undefined }
    const done = await finishRestyle({ doc, refit: [caption.id], reicon: [star.id] }, options)
    const master = done.doc.masters![0]!.page
    expect(options.loadFonts).toHaveBeenCalledWith([caption])
    expect(findElement(master, caption.id)).not.toHaveProperty('fontScale')
    expect(findElement(master, star.id)).toMatchObject({ generated: { markup: STAR.markup } })
  })

  it('refit skips table ids and fits text copies like other texts', async () => {
    // the engine's refit list may name tables (their cells' fonts changed) and text copies
    const doc = createDocument({ width: 1000, height: 800 })
    const original = createText({ id: 'o', text: 'Shadowed title', fontFamily: 'Wide Sans' })
    const copy = createText({
      ...original,
      id: 'copy',
      fontScale: 0.5,
      lnSpcReduction: 0.1,
      autoHeight: false,
      autofit: 'shrink',
    })
    const table = { ...createTable({ rows: 1, cols: 1 }), id: 'tbl' }
    doc.pages[0]!.elements = [original, copy, table]
    const options = deps()
    const done = await finishRestyle({ doc, refit: ['tbl', 'copy', 'gone'], reicon: [] }, options)
    expect(options.loadFonts).toHaveBeenCalledWith([expect.objectContaining({ id: 'copy' })])
    // fitted again from its nominal size, as any refit text
    const fresh = { ...copy, fontScale: undefined, lnSpcReduction: undefined }
    const step = shrinkStep(fresh, copy.height, fontWidthMeasurer)
    expect(el<TextElement>('copy', done.doc).fontScale).toBe(step?.fontScale)
    expect(el<TextElement>('copy', done.doc).fontScale).not.toBe(0.5)
    expect(el('tbl', done.doc)).toBe(table)
    expect(done.refit).toEqual(['tbl', 'copy', 'gone'])
  })
})

describe('changing design items in the editor', () => {
  let calls: FakeCall[]
  let options: ReturnType<typeof deps>

  beforeEach(() => {
    calls = []
    options = deps()
    editor.loadDoc(sample())
    editor.setDesignService(fakeDesignService(calls), options)
  })

  it('changing an item is one undo step with its refit and icons', async () => {
    const before = editor.doc
    const steps = editor.past.length
    expect(await editor.applyDesign({ fonts: 'wide' })).toBe(true)
    expect(await editor.applyDesign({ colour: 'red' })).toBe(true)
    expect(editor.past.length).toBe(steps + 2)
    const changed = editor.doc
    expect(el<TextElement>('grow').height).toBe(100)
    expect(el<TextElement>('shrink').fontScale).toBeLessThan(1)
    expect(el<ImageElement>('star').generated).toMatchObject({ markup: STAR.markup })
    expect(decodeURIComponent(el<ImageElement>('star').src)).toContain('#aa0000')
    // geometry not found: the markup stays, the picture still takes the new colour
    expect(el<ImageElement>('nope').generated).toMatchObject({ markup: '<path d="old"/>' })
    expect(decodeURIComponent(el<ImageElement>('nope').src)).toContain('#aa0000')
    editor.undo()
    expect(el<TextElement>('grow').fontFamily).toBe('Wide Sans')
    expect(editor.doc.design?.items).toEqual({ fonts: 'wide' })
    editor.undo()
    expect(editor.doc).toBe(before)
    editor.redo()
    editor.redo()
    expect(editor.doc).toBe(changed)
  })

  it('only the chosen item is recorded and the rest of the record stays', async () => {
    await editor.applyDesign({ fonts: 'wide' })
    await editor.applyDesign({ colour: 'blue' })
    expect(calls.map((c) => c.items)).toEqual([{ fonts: 'wide' }, { colour: 'blue' }])
    expect(editor.doc.design?.items).toEqual({ fonts: 'wide', colour: 'blue' })
    // the colour change left the fonts alone
    expect(el<TextElement>('grow').fontFamily).toBe('Wide Sans')
    expect('style' in editor.doc).toBe(false)
  })

  it('choosing a photo treatment turns photo colour on', async () => {
    await editor.applyDesign({ photos: 'warm' })
    expect(calls[0]!.options).toEqual({ photoColour: true })
    expect(editor.doc.design).toMatchObject({ items: { photos: 'warm' }, photoColour: true })
    await editor.applyDesign({ fonts: 'wide' })
    expect(calls[1]!.options).toEqual({})
    expect(editor.doc.design?.photoColour).toBe(true)
  })

  it('refit and reicon ids reach the fit and the icon regeneration', async () => {
    editor.mapDocument((d) => {
      d.pages[0]!.elements.push(icon('mine', 'heart', ['generated']))
    })
    await editor.applyDesign({ fonts: 'wide', colour: 'red' })
    const texts = options.loadFonts.mock.calls[0]![0].map((t) => t.id)
    expect(texts.sort()).toEqual(['grow', 'p2', 'shrink'])
    const names = options.loadIcon.mock.calls.map((c) => c[1])
    expect(names.sort()).toEqual(['nope', 'star'])
    expect(el<ImageElement>('mine').generated).toMatchObject({ color: '#000000' })
  })

  it('fonts of the refit texts load before the text is measured', async () => {
    const fonts = deferred()
    options.loadFonts.mockImplementationOnce(() => fonts.promise)
    const steps = editor.past.length
    const applying = editor.applyDesign({ fonts: 'wide' })
    await new Promise((r) => setTimeout(r, 0))
    expect(options.loadFonts).toHaveBeenCalledTimes(1)
    expect(options.measurer).not.toHaveBeenCalled()
    expect(editor.past.length).toBe(steps)
    fonts.resolve()
    expect(await applying).toBe(true)
    expect(options.measurer).toHaveBeenCalledTimes(1)
    expect(editor.past.length).toBe(steps + 1)
  })

  it("the pages option reaches the engine and keeps the document's record", async () => {
    await editor.applyDesign({ fonts: 'plain' })
    const record = editor.doc.design
    await editor.applyDesign({ fonts: 'wide' }, { pages: [1] })
    expect(calls[1]).toEqual({ items: { fonts: 'wide' }, options: { pages: [1] } })
    expect(el<TextElement>('grow').fontFamily).toBe('Plain Sans')
    expect(el<TextElement>('p2').fontFamily).toBe('Wide Sans')
    expect(editor.doc.design).toBe(record)
  })

  it('a change that changes nothing makes no undo step', async () => {
    await editor.applyDesign({ fonts: 'wide' })
    const changed = editor.doc
    const steps = editor.past.length
    expect(await editor.applyDesign({ fonts: 'wide' })).toBe(false)
    expect(editor.doc).toBe(changed)
    expect(editor.past.length).toBe(steps)
  })

  it('a change keeps the objects of what it did not change', async () => {
    editor.mapDocument((d) => {
      d.pages[1]!.elements[0]!.custom = ['fontFamily']
    })
    const second = editor.doc.pages[1]
    await editor.applyDesign({ fonts: 'wide' })
    expect(editor.doc.pages[1]).toBe(second)
  })

  it('an edit during a change is kept and the item applied to it', async () => {
    const fonts = deferred()
    options.loadFonts.mockImplementationOnce(() => fonts.promise)
    const steps = editor.past.length
    const applying = editor.applyDesign({ fonts: 'wide' })
    await new Promise((r) => setTimeout(r, 0))
    editor.updateElements(['grow'], { x: 7 })
    fonts.resolve()
    expect(await applying).toBe(true)
    expect(el<TextElement>('grow')).toMatchObject({ x: 7, fontFamily: 'Wide Sans' })
    expect(editor.past.length).toBe(steps + 2)
    expect(calls).toHaveLength(2)
  })

  it('Slide Master view refuses a change', async () => {
    editor.mapDocument((d) => {
      d.kind = 'deck'
    })
    editor.enterMasterView()
    expect(await editor.applyDesign({ fonts: 'wide' })).toBe(false)
    expect(calls).toHaveLength(0)
    editor.closeMasterView()
  })

  it('an unknown option changes nothing and rejects', async () => {
    const before = editor.doc
    await expect(editor.applyDesign({ fonts: 'nope' })).rejects.toThrow('unknown fonts option')
    expect(editor.doc).toBe(before)
  })

  it('without a design service nothing is applied', async () => {
    editor.setDesignService(null)
    expect(await editor.applyDesign({ fonts: 'wide' })).toBe(false)
  })
})

describe('Reset design', () => {
  function designedDoc(): ArtboardDocument {
    const doc = createDocument({ width: 1000, height: 800 })
    const hand = (id: string, custom: string[]) =>
      createText({ id, text: id, fontFamily: 'Hand', custom })
    const group: GroupElement = {
      ...createText(),
      id: 'g',
      type: 'group',
      children: [hand('c', ['fontFamily'])],
    } as unknown as GroupElement
    doc.pages[0]!.elements = [
      hand('a', ['fontFamily', 'color']),
      hand('b', ['fontFamily']),
      group,
      createText({ id: 'd', text: 'drifted', fontFamily: 'Orig' }),
    ]
    doc.design = { items: { fonts: 'wide', colour: 'red' }, version: 1 }
    return doc
  }

  let calls: FakeCall[]
  beforeEach(() => {
    calls = []
    editor.loadDoc(designedDoc())
    editor.setDesignService(fakeDesignService(calls), deps())
  })

  it('reset design clears custom only for the selection and re-applies the recorded items to it', async () => {
    const before = editor.doc
    const record = before.design
    editor.select(['a', 'g'])
    expect(editor.canResetDesign).toBe(true)
    const steps = editor.past.length
    expect(await editor.resetDesign()).toBe(true)
    expect(calls).toEqual([{ items: { fonts: 'wide', colour: 'red' }, options: { pages: [0] } }])
    expect(el<TextElement>('a')).toMatchObject({ fontFamily: 'Wide Sans' })
    expect(el<TextElement>('a').custom).toBeUndefined()
    expect(el<TextElement>('c')).toMatchObject({ fontFamily: 'Wide Sans' })
    expect(el<TextElement>('c').custom).toBeUndefined()
    expect(el<TextElement>('b')).toMatchObject({ fontFamily: 'Hand', custom: ['fontFamily'] })
    // not selected: the page-wide application does not reach it
    expect(el<TextElement>('d').fontFamily).toBe('Orig')
    expect(el('d')).toBe(findElement(before.pages[0]!, 'd'))
    expect(editor.doc.design).toBe(record)
    expect(editor.past.length).toBe(steps + 1)
    expect(editor.selection).toEqual(['a', 'g'])
    editor.undo()
    expect(editor.doc).toBe(before)
  })

  it('reset design is unavailable without recorded items', async () => {
    editor.mapDocument((d) => {
      d.design = { items: {}, version: 1 }
    })
    editor.select(['a'])
    expect(editor.canResetDesign).toBe(false)
    expect(await editor.resetDesign()).toBe(false)
    expect(calls).toHaveLength(0)
    editor.setDesignService(null)
    editor.undo()
    expect(editor.doc.design?.items.fonts).toBe('wide')
    expect(editor.canResetDesign).toBe(false)
  })

  it('the menu offers reset design without the Design panel only on a document with recorded items', () => {
    editor.setStylePicker(null)
    expect(editor.offersResetDesign).toBe(true)
    editor.mapDocument((d) => {
      delete d.design
    })
    // no panel and no items: nothing in the editor could enable the item
    expect(editor.offersResetDesign).toBe(false)
    editor.setStylePicker({ pictureUrl: () => '' } as unknown as StylePickerService)
    // with the panel the item greys instead (canResetDesign)
    expect(editor.offersResetDesign).toBe(true)
    editor.setStylePicker(null)
    editor.setDesignService(null)
    editor.undo()
    expect(editor.offersResetDesign).toBe(false)
  })

  it('reset design skips locked elements', async () => {
    editor.updateElements(['a'], { locked: true })
    editor.select(['a'])
    expect(editor.canResetDesign).toBe(false)
    expect(await editor.resetDesign()).toBe(false)
    expect(el<TextElement>('a').fontFamily).toBe('Hand')
  })
})
