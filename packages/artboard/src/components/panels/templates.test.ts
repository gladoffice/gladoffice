// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Templates inside the editor (docs/spec/editors.md, Design: Templates).
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, Template } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { finishDialog, overlays, pickInDialog } from '../overlays.svelte'
import { chooseAndApply, previewPage, type TemplateLanguages } from './templates'
import { parseGladOfficeFile, serializeDoc } from '../../export/gladoffice-file'
import { clearToast, lastToast } from '../../../dev/src/toasts'

afterEach(() => {
  clearToast()
})

const template = (category: string): Template => ({
  id: category,
  name: category,
  category,
  tags: [],
  width: 1080,
  height: 1080,
  palette: [],
  pages: [createPage()],
})

it('replacing the whole design keeps a deck in Slides and a design out of it', async () => {
  // an empty deck takes the template as a whole
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
  await chooseAndApply(template('instagram-post'))
  expect(editor.doc.kind).toBe('deck')
  expect(editor.doc.width).toBe(1080)

  editor.loadDoc({ ...createDocument({ width: 1080, height: 1080 }), kind: 'design' })
  await chooseAndApply(template('presentation'))
  expect(editor.doc.kind).toBe('design')
  // within Design, a website template makes a website
  await chooseAndApply(template('website'))
  expect(editor.doc.kind).toBe('site')
})

it('templates in master view preserve slide dimensions and the previous undo step', async () => {
  for (const mode of ['design', 'add', 'page']) {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages[0]!.elements = [createShape({ id: 'slide-shape', x: 1700 })]
    // on a built-in layout: the view shows the blank master's layouts, with placeholders
    doc.pages[0]!.layout = 'title-content'
    editor.loadDoc(doc)
    editor.enterMasterView()
    const element = editor.page.elements[0]!
    const x = element.x
    editor.updateElements([element.id], { x: x + 123 })
    const before = editor.doc
    const applying = chooseAndApply(template('instagram-post'))
    finishDialog(mode)
    await applying
    const saved = parseGladOfficeFile(serializeDoc(editor.documentNow))
    expect(saved.width).toBe(1920)
    expect(saved.pages[0]!.elements[0]!.x).toBe(1700)
    expect(editor.doc).toBe(before)
    expect(lastToast()).toBeNull()
    editor.undo()
    expect(editor.page.elements[0]!.x).toBe(x)
    editor.closeMasterView()
  }
})

// Keeping content (docs/spec/template-semantics.md)
const presentation = (): Template => ({
  ...template('presentation'),
  width: 1920,
  height: 1080,
  pages: [
    {
      ...createPage('#0b3d2e'),
      elements: [
        createText({ role: 'title', text: 'Sample title', x: 100, y: 100, fontSize: 80 }),
        createText({ role: 'body', text: 'Sample body', x: 100, y: 300, fontSize: 40 }),
      ],
    },
  ],
})

function deckWithContent() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [
    createText({ text: 'My title', placeholder: 'title', fontSize: 88 }),
    createText({ text: 'My point', placeholder: 'body', y: 400 }),
    createText({ text: 'A third text', y: 800 }),
  ]
  doc.pages.push({
    ...createPage(),
    elements: [createText({ text: 'Second slide', fontSize: 88 })],
  })
  editor.loadDoc(doc)
  return doc
}

it('a deck with content is asked whether to keep it', async () => {
  deckWithContent()
  const applying = chooseAndApply(presentation())
  expect(overlays.dialog?.choices.map((c) => c.id)).toEqual(['keep', 'keep-page', 'add', 'design'])
  expect(overlays.dialog?.choices[0]).toMatchObject({
    label: 'Apply to every slide',
    primary: true,
  })
  finishDialog('design')
  await applying
  // the template's sample content, as before
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Sample title',
    'Sample body',
  ])
})

it('replacing the whole design keeps the name', async () => {
  // docs/spec/shell.md, Names never come from a template (owner decision, 2026-11-25)
  for (const choice of ['keep', 'keep-page', 'design'] as const) {
    const doc = deckWithContent()
    editor.mapDocument((d) => void (d.name = 'Board meeting'), { noHistory: true })
    const applying = chooseAndApply({ ...presentation(), name: 'Pitch template' })
    finishDialog(choice)
    await applying
    expect(editor.doc.name).toBe('Board meeting')
    expect(editor.doc).not.toBe(doc)
  }
  // an empty untitled deck takes the template whole without asking, and its name stays
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080, name: 'Unbenannte Präsentation' }),
    kind: 'deck',
  })
  editor.untitledName = 'Unbenannte Präsentation'
  await chooseAndApply({ ...presentation(), name: 'Pitch template' })
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Sample title',
    'Sample body',
  ])
  expect(editor.doc.name).toBe('Unbenannte Präsentation')
  editor.untitledName = 'Untitled design'
})

it('applying a template is one undo step', async () => {
  const doc = deckWithContent()
  const before = editor.doc
  const applying = chooseAndApply(presentation())
  finishDialog('keep')
  await applying
  const [first, second] = editor.doc.pages
  expect(first!.background).toBe('#0b3d2e')
  expect(first!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'My title',
    'My point',
  ])
  expect(first!.notes).toBe('A third text')
  expect(second!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual(['Second slide'])
  expect(editor.doc.pages.map((p) => p.id)).toEqual(doc.pages.map((p) => p.id))
  expect(lastToast()?.text).toBe('Template applied. Moved to the notes: 1.')
  editor.undo()
  expect(editor.doc).toBe(before)

  // this slide only
  editor.setPageIndex(1)
  const one = chooseAndApply(presentation())
  finishDialog('keep-page')
  await one
  expect(editor.doc.pages[0]).toBe(before.pages[0])
  expect(editor.doc.pages[1]!.background).toBe('#0b3d2e')
  editor.undo()
  expect(editor.doc).toBe(before)
})

const oldStyle = () => ({
  design: { items: { colour: 'ocean' }, version: 1 },
  theme: {
    colors: Object.fromEntries(
      [
        'dk1',
        'lt1',
        'dk2',
        'lt2',
        'accent1',
        'accent2',
        'accent3',
        'accent4',
        'accent5',
        'accent6',
        'hlink',
        'folHlink',
      ].map((slot) => [slot, '#123456']),
    ) as NonNullable<ArtboardDocument['theme']>['colors'],
    fonts: { major: 'Inter', minor: 'Inter' },
  },
})

it("applying to every slide keeping content takes the template's style, not the old design items", async () => {
  // docs/spec/template-semantics.md, The template's style (owner decision, 2026-10-25):
  // the same as the AI's apply_template keeping content
  const doc = { ...deckWithContent(), ...oldStyle() }
  editor.loadDoc(doc)
  const before = editor.doc
  const applying = chooseAndApply(presentation())
  finishDialog('keep')
  await applying
  expect(editor.doc.template).toBe('presentation')
  expect(editor.doc.design).toBeUndefined()
  expect(editor.doc.theme).toBeUndefined()
  // the template's fills and text style, the user's words
  const title = editor.doc.pages[0]!.elements[0]!
  expect(editor.doc.pages[0]!.background).toBe('#0b3d2e')
  expect(title).toMatchObject({ text: 'My title', fontSize: 80 })
  editor.undo()
  expect(editor.doc).toBe(before)
})

it('applying to this slide keeping content keeps the design items', async () => {
  const doc = { ...deckWithContent(), ...oldStyle() }
  editor.loadDoc(doc)
  const applying = chooseAndApply(presentation())
  finishDialog('keep-page')
  await applying
  expect(editor.doc.pages[0]!.background).toBe('#0b3d2e')
  expect(editor.doc.design).toEqual(doc.design)
  expect(editor.doc.theme).toEqual(doc.theme)
})

it('a deck with only empty placeholders takes the template whole', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [
    createText({ text: '', placeholder: 'title' }),
    createText({ text: '', placeholder: 'subtitle' }),
  ]
  editor.loadDoc(doc)
  await chooseAndApply(presentation())
  expect(overlays.dialog).toBeNull()
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Sample title',
    'Sample body',
  ])
})

// Keeping content in Design and Website & App
const posterTemplate = (): Template => ({
  ...template('poster'),
  width: 1080,
  height: 1350,
  pages: [
    {
      ...createPage('#fdf6e3'),
      elements: [
        createText({ role: 'title', text: 'Sample title', x: 80, y: 100, fontSize: 80 }),
        createText({ role: 'body', text: 'Sample body', x: 80, y: 400, fontSize: 32 }),
      ],
    },
  ],
})

function designWithContent(pages = 1) {
  const doc = { ...createDocument({ width: 1080, height: 1350 }), kind: 'design' as const }
  doc.pages[0]!.elements = [
    createText({ text: 'Jazz night', fontSize: 90 }),
    createText({ text: 'Doors at seven', y: 400 }),
    createText({ text: 'Bring a friend', y: 800 }),
  ]
  for (let i = 1; i < pages; i++)
    doc.pages.push({ ...createPage(), elements: [createText({ text: `Page ${i + 1}` })] })
  editor.loadDoc(doc)
  return doc
}

it('a design with content is asked whether to keep it', async () => {
  designWithContent()
  let applying = chooseAndApply(posterTemplate())
  expect(overlays.dialog?.choices.map((c) => c.id)).toEqual(['keep-page', 'page', 'add', 'design'])
  expect(overlays.dialog?.choices[0]).toMatchObject({
    label: 'Apply to this page',
    hint: 'Keeps your content',
    primary: true,
  })
  finishDialog(null)
  await applying

  designWithContent(2)
  applying = chooseAndApply(posterTemplate())
  expect(overlays.dialog?.choices.map((c) => c.id)).toEqual([
    'keep',
    'keep-page',
    'page',
    'add',
    'design',
  ])
  expect(overlays.dialog?.choices[0]).toMatchObject({ label: 'Apply to every page', primary: true })
  finishDialog(null)
  await applying

  // a template of another kind: the three choices as before
  applying = chooseAndApply({ ...posterTemplate(), category: 'website' })
  expect(overlays.dialog?.choices.map((c) => c.id)).toEqual(['page', 'add', 'design'])
  finishDialog(null)
  await applying
})

it('applying a template to one page of a design is one undo step', async () => {
  const doc = designWithContent(2)
  // 300 characters or more with no slot get a page of their own; less stays in the notes
  // (docs/spec/template-semantics.md, Nothing is lost)
  const long = `Bring a friend. ${'Tickets at the door. '.repeat(15)}`.trim()
  const third = doc.pages[0]!.elements[2]!
  if (third.type === 'text') third.text = long
  editor.loadDoc(doc)
  const before = editor.doc
  editor.setPageIndex(0)
  const applying = chooseAndApply(posterTemplate())
  finishDialog('keep-page')
  await applying
  const texts = (i: number) =>
    editor.doc.pages[i]!.elements.map((e) => (e.type === 'text' ? e.text : ''))
  // the page in the template's design, its text with no slot on a new page after it
  expect(editor.doc.pages).toHaveLength(3)
  expect(editor.doc.pages[0]!.id).toBe(doc.pages[0]!.id)
  expect(editor.doc.pages[0]!.background).toBe('#fdf6e3')
  expect(texts(0)).toEqual(['Jazz night', 'Doors at seven'])
  expect(texts(1)).toEqual([long])
  expect(editor.doc.pages[2]).toBe(before.pages[1])
  expect(lastToast()?.text).toBe('Template applied. Text with no place in it is on new pages: 1.')
  editor.undo()
  expect(editor.doc).toBe(before)
})

it("a tile draws the template with the page's own content", async () => {
  const doc = designWithContent(2)
  const page = await previewPage(editor.doc, 0, posterTemplate())
  expect(page!.background).toBe('#fdf6e3')
  expect(page!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Jazz night',
    'Doors at seven',
  ])
  // the document is not touched
  expect(editor.doc.pages[0]).toBe(doc.pages[0])
  // a template of another kind, or a page with nothing on it: the template's own page
  expect(await previewPage(editor.doc, 0, { ...posterTemplate(), category: 'website' })).toBeNull()
  editor.mapDocument((d) => {
    d.pages[1]!.elements = []
  })
  expect(await previewPage(editor.doc, 1, posterTemplate())).toBeNull()
  // in Slides too
  deckWithContent()
  const slide = await previewPage(editor.doc, 0, presentation())
  expect(slide!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'My title',
    'My point',
  ])
})

// The template's language (docs/spec/template-semantics.md)
const frenchPoster = (): Template => ({
  ...posterTemplate(),
  lang: 'fr',
  pages: [{ ...createPage('#fdf6e3'), elements: [createText({ text: 'Soirée jazz' })] }],
})

/** an English template translated into French and German; `loads` records each load */
const translated = (
  loads: string[],
  meta: TemplateLanguages['meta'] = { lang: 'en', tr: ['fr', 'de'] },
): TemplateLanguages => ({
  meta,
  load: async (code) => {
    loads.push(code)
    return code === 'fr' ? frenchPoster() : posterTemplate()
  },
})

it("the Use this template dialog offers the template's languages above the choices that bring its text in", async () => {
  designWithContent(2)
  let applying = chooseAndApply(posterTemplate(), translated([]))
  const picker = overlays.dialog?.picker
  // right above Replace the current page: nothing over the choices keeping the content
  expect(picker?.before).toBe('page')
  expect(picker?.label).toBe('Language')
  expect(picker?.value).toBe('en')
  expect(picker?.options[0]).toEqual({ value: 'en', label: 'English (original)' })
  expect(picker?.options.map((o) => o.value).sort()).toEqual(['de', 'en', 'fr'])
  expect(picker?.options.find((o) => o.value === 'fr')?.label).toBe('French')
  finishDialog(null)
  await applying

  // a Chinese template: both scripts are originals
  applying = chooseAndApply(posterTemplate(), translated([], { lang: 'zh', tr: ['zh-TW', 'en'] }))
  expect(overlays.dialog?.picker?.options.map((o) => o.label)).toEqual([
    'Simplified Chinese (original)',
    'Traditional Chinese (original)',
    'English',
  ])
  // the interface language when the template has it
  expect(overlays.dialog?.picker?.value).toBe('en')
  finishDialog(null)
  await applying

  // a deck: above Add as new pages
  deckWithContent()
  applying = chooseAndApply(presentation(), translated([]))
  expect(overlays.dialog?.picker?.before).toBe('add')
  finishDialog(null)
  await applying
})

it('a template in one language names it without a list', async () => {
  designWithContent()
  let applying = chooseAndApply(posterTemplate(), translated([], { lang: 'de' }))
  expect(overlays.dialog?.picker?.options).toEqual([{ value: 'de', label: 'German' }])
  finishDialog(null)
  await applying
  // an unknown language and nothing else: no language at all
  applying = chooseAndApply(posterTemplate(), translated([], {}))
  expect(overlays.dialog?.picker).toBeUndefined()
  finishDialog(null)
  await applying
})

it('applies the template in the chosen language', async () => {
  designWithContent()
  const loads: string[] = []
  let applying = chooseAndApply(posterTemplate(), translated(loads))
  pickInDialog('fr')
  finishDialog('design')
  await applying
  expect(loads).toEqual(['fr'])
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Soirée jazz',
  ])

  // keeping the content takes only the design: nothing is loaded
  designWithContent()
  applying = chooseAndApply(posterTemplate(), translated(loads))
  pickInDialog('fr')
  finishDialog('keep-page')
  await applying
  expect(loads).toEqual(['fr'])
  expect(
    editor.doc.pages[0]!.elements.some((e) => e.type === 'text' && e.text === 'Jazz night'),
  ).toBe(true)

  // the language the tile loaded needs no second load
  designWithContent()
  applying = chooseAndApply(posterTemplate(), translated(loads))
  finishDialog('add')
  await applying
  expect(loads).toEqual(['fr'])
})

it('a template replacing a video puts the playhead back at the start', async () => {
  const { timeline } = await import('../video/state.svelte')
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  timeline.length = 10_000
  timeline.seek(4_000)
  await chooseAndApply(template('video'))
  await vi.waitFor(() => expect(timeline.playhead).toBe(0))
  expect(timeline.previewing).toBe(false)
})

it('New file opens the template as a new document and leaves this one unchanged', async () => {
  designWithContent()
  const before = editor.doc
  const opened: ArtboardDocument[] = []
  const options: unknown[] = []
  const applying = chooseAndApply(posterTemplate(), undefined, (doc, open) => {
    opened.push(doc)
    options.push(open)
  })
  const ids = overlays.dialog?.choices.map((c) => c.id) ?? []
  // right below the choice that replaces the whole design
  expect(ids.slice(-2)).toEqual(['design', 'new'])
  expect(overlays.dialog?.choices.at(-1)).toMatchObject({ label: 'New file' })
  finishDialog('new')
  await applying
  expect(editor.doc).toBe(before)
  expect(opened).toHaveLength(1)
  expect(opened[0]!.template).toBe(posterTemplate().id)
  expect(opened[0]!.pages[0]!.background).toBe('#fdf6e3')
  // "Untitled …", never the template's name (docs/spec/shell.md, Names never come from a template)
  expect(opened[0]!.name).toBe(editor.untitledName)
  expect(options).toEqual([{ untitled: true }])

  // in a deck, below the deck's whole-replace choice; without a host, no New file
  const deck = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  deck.pages[0]!.elements = [createText({ text: 'Quarterly results' })]
  editor.loadDoc(deck)
  let asked = chooseAndApply(presentation(), undefined, () => {})
  expect(overlays.dialog?.choices.map((c) => c.id).slice(-2)).toEqual(['design', 'new'])
  finishDialog(null)
  await asked
  asked = chooseAndApply(presentation())
  expect(overlays.dialog?.choices.map((c) => c.id)).not.toContain('new')
  finishDialog(null)
  await asked
})

it("a video's Use this template dialog offers only Replace the whole design and New file", async () => {
  const video = { ...createDocument({ width: 1080, height: 1080 }), kind: 'video' as const }
  video.pages[0]!.elements = [createText({ text: 'My reel' })]
  editor.loadDoc(video)
  const applying = chooseAndApply(template('video'), undefined, () => {})
  expect(overlays.dialog?.choices.map((c) => c.id)).toEqual(['design', 'new'])
  // the replace choice is destructive, so it is not the default (OverlayHost.test.ts)
  expect(overlays.dialog?.choices[0]).toMatchObject({ danger: true })
  expect(overlays.dialog?.choices[0]?.primary).toBeFalsy()
  expect(overlays.dialog?.stacked).toBe(true)
  finishDialog(null)
  await applying
  // nothing of the video is kept, so no tile draws its content
  expect(await previewPage(editor.doc, 0, template('video'))).toBeNull()
})
