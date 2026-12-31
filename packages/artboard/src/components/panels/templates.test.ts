// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Using a template in the editor: the preview page's choices and its pages' buttons
// (docs/spec/template-semantics.md, Keeping content, One template page).
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, Page, Template } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { addPageFrom, layoutFrom, previewPage, useTemplate } from './templates'
import { parseGladOfficeFile, serializeDoc } from '../../export/gladoffice-file'
import { clearToast, lastToast } from '../../../dev/src/toasts'

// the music library's renderer stands in for a real one: it needs the score engine and sounds
const rendered = vi.hoisted(() => vi.fn())
vi.mock('../../agent/video-audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../agent/video-audio')>()),
  templatePieceAudio: () => rendered,
}))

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

const texts = (i = 0) => editor.doc.pages[i]!.elements.map((e) => (e.type === 'text' ? e.text : ''))

it('replacing the whole design keeps a deck in Slides and a design out of it', async () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
  await useTemplate(template('instagram-post'), 'design')
  expect(editor.doc.kind).toBe('deck')
  expect(editor.doc.width).toBe(1080)

  editor.loadDoc({ ...createDocument({ width: 1080, height: 1080 }), kind: 'design' })
  await useTemplate(template('presentation'), 'design')
  expect(editor.doc.kind).toBe('design')
  // within Design, a website template makes a website
  await useTemplate(template('website'), 'design')
  expect(editor.doc.kind).toBe('site')
})

it('templates in master view preserve slide dimensions and the previous undo step', async () => {
  for (const mode of ['design', 'add', 'page', 'keep'] as const) {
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
    expect(await useTemplate(template('instagram-post'), mode)).toBe(false)
    expect(await addPageFrom(template('instagram-post'), 0)).toBe(false)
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
/** a presentation template of two pages, for the one-page buttons */
const twoPages = (): Template => {
  const tpl = presentation()
  tpl.pages.push({
    ...createPage('#ffeedd'),
    elements: [createText({ role: 'title', text: 'Second sample', x: 100, y: 500 })],
  })
  return tpl
}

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

it("Use the template's sample content replaces every slide", async () => {
  deckWithContent()
  await useTemplate(presentation(), 'design')
  expect(texts()).toEqual(['Sample title', 'Sample body'])
})

it('replacing the whole design keeps the name', async () => {
  // docs/spec/shell.md, Names never come from a template (owner decision, 2026-11-25)
  for (const choice of ['keep', 'keep-page', 'design'] as const) {
    const doc = deckWithContent()
    editor.mapDocument((d) => void (d.name = 'Board meeting'), { noHistory: true })
    await useTemplate({ ...presentation(), name: 'Pitch template' }, choice)
    expect(editor.doc.name).toBe('Board meeting')
    expect(editor.doc).not.toBe(doc)
  }
  // an empty untitled deck takes the template whole (its one Use this template), its name stays
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080, name: 'Unbenannte Präsentation' }),
    kind: 'deck',
  })
  editor.untitledName = 'Unbenannte Präsentation'
  await useTemplate({ ...presentation(), name: 'Pitch template' }, 'design')
  expect(texts()).toEqual(['Sample title', 'Sample body'])
  expect(editor.doc.name).toBe('Unbenannte Präsentation')
  editor.untitledName = 'Untitled design'
})

it('applying a template is one undo step', async () => {
  const doc = deckWithContent()
  const before = editor.doc
  await useTemplate(presentation(), 'keep')
  const [first, second] = editor.doc.pages
  expect(first!.background).toBe('#0b3d2e')
  expect(texts()).toEqual(['My title', 'My point', 'A third text'])
  expect(first!.notes).toBeUndefined()
  expect(second!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual(['Second slide'])
  expect(editor.doc.pages.map((p) => p.id)).toEqual(doc.pages.map((p) => p.id))
  expect(lastToast()?.text).toBe('Template applied')
  editor.undo()
  expect(editor.doc).toBe(before)

  // this slide only
  editor.setPageIndex(1)
  await useTemplate(presentation(), 'keep-page')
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
  await useTemplate(presentation(), 'keep')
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
  await useTemplate(presentation(), 'keep-page')
  expect(editor.doc.pages[0]!.background).toBe('#0b3d2e')
  expect(editor.doc.design).toEqual(doc.design)
  expect(editor.doc.theme).toEqual(doc.theme)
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

it('applying a template to one page of a design is one undo step', async () => {
  const doc = designWithContent(2)
  // more than the page has room for (docs/spec/template-semantics.md, Nothing is lost)
  const long = `Bring a friend. ${'Tickets at the door. '.repeat(60)}`.trim()
  const third = doc.pages[0]!.elements[2]!
  if (third.type === 'text') third.text = long
  editor.loadDoc(doc)
  const before = editor.doc
  editor.setPageIndex(0)
  await useTemplate(posterTemplate(), 'keep-page')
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

it("the preview page draws a template page with the page's own content", async () => {
  const doc = designWithContent(2)
  const page = await previewPage(editor.doc, 0, posterTemplate(), 0)
  expect(page!.background).toBe('#fdf6e3')
  expect(page!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Jazz night',
    'Doors at seven',
    'Bring a friend',
  ])
  // the document is not touched
  expect(editor.doc.pages[0]).toBe(doc.pages[0])
  // and the change itself gives the same page
  await layoutFrom(posterTemplate(), 0)
  const look = (p: Page) => p.elements.map(({ id: _, ...el }) => el)
  expect(look(editor.doc.pages[0]!)).toEqual(look(page!))
  editor.undo()
  // a template of another kind, or a page with nothing on it: the template's own page
  expect(
    await previewPage(editor.doc, 0, { ...posterTemplate(), category: 'website' }, 0),
  ).toBeNull()
  editor.mapDocument((d) => {
    d.pages[1]!.elements = []
  })
  expect(await previewPage(editor.doc, 1, posterTemplate(), 0)).toBeNull()
  // in Slides too, in the template page shown
  deckWithContent()
  const slide = await previewPage(editor.doc, 0, twoPages(), 1)
  expect(slide!.background).toBe('#ffeedd')
  expect(slide!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toContain('My title')
})

it('a template replacing a video puts the playhead back at the start', async () => {
  const { timeline } = await import('../video/state.svelte')
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  timeline.length = 10_000
  timeline.seek(4_000)
  await useTemplate(template('video'), 'design')
  await vi.waitFor(() => expect(timeline.playhead).toBe(0))
  expect(timeline.previewing).toBe(false)
})

it('a presentation in a video turns each slide into a scene, whole, one page or as a new file', async () => {
  const slide = (text: string): Page => ({
    ...createPage(),
    elements: [
      createText({
        text,
        animation: { effect: 'fade', trigger: 'click', duration: 400, delay: 0, order: 0 },
      }),
    ],
  })
  const deck = { ...template('presentation'), pages: [slide('One'), slide('Two')] }
  const scene = { advanceAfter: 5000, elements: [{ animation: { trigger: 'auto', at: 1000 } }] }
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  const past = editor.past.length
  await useTemplate(deck, 'design')
  expect(editor.doc.kind).toBe('video')
  expect(editor.doc.pages).toMatchObject([scene, scene])
  expect(editor.past.length).toBe(past + 1)

  await addPageFrom(deck, 1)
  expect(editor.doc.pages).toHaveLength(3)
  expect(editor.doc.pages[1]).toMatchObject(scene)
  expect(texts(1)).toEqual(['Two'])

  const opened: ArtboardDocument[] = []
  await useTemplate(deck, 'new', (doc) => void opened.push(doc))
  expect(opened).toMatchObject([{ kind: 'video', pages: [scene, scene] }])
})

it('New file opens the template as a new document and leaves this one unchanged', async () => {
  designWithContent()
  const before = editor.doc
  const opened: ArtboardDocument[] = []
  const options: unknown[] = []
  await useTemplate(posterTemplate(), 'new', (doc, open) => {
    opened.push(doc)
    options.push(open)
  })
  expect(editor.doc).toBe(before)
  expect(opened).toHaveLength(1)
  expect(opened[0]!.template).toBe(posterTemplate().id)
  expect(opened[0]!.pages[0]!.background).toBe('#fdf6e3')
  // "Untitled …", never the template's name (docs/spec/shell.md, Names never come from a template)
  expect(opened[0]!.name).toBe(editor.untitledName)
  expect(options).toEqual([{ untitled: true }])
  // without a host, nothing
  expect(await useTemplate(posterTemplate(), 'new')).toBe(false)
})

it("New file renders a video template's library music into the new file first", async () => {
  designWithContent()
  const before = editor.doc
  const reel = {
    ...template('mobile-video'),
    width: 1080,
    height: 1920,
    audio: [
      {
        id: 'm1',
        track: 'music',
        src: '',
        piece: 'jingle',
        name: 'Jingle',
        start: 0,
        duration: 4000,
      },
      {
        id: 'm2',
        track: 'music',
        src: '',
        piece: 'lost',
        name: 'Lost',
        start: 4000,
        duration: 4000,
      },
    ],
  } as Template
  rendered.mockImplementation(async (piece: string) => {
    if (piece === 'lost') throw new Error('no such piece')
    return { src: `data:audio/mpeg;base64,${btoa(piece)}`, name: piece, duration: 4000, bpm: 96 }
  })
  const opened: ArtboardDocument[] = []
  // what the new tab gets at the moment it opens, not what is added after
  await useTemplate(reel, 'new', (doc) => void opened.push(structuredClone(doc)))
  expect(editor.doc).toBe(before)
  expect(opened).toHaveLength(1)
  expect(opened[0]!.kind).toBe('video')
  const music = (opened[0]!.audio ?? []).filter((c) => c.track === 'music')
  expect(music.map((c) => [c.piece, c.src, c.bpm])).toEqual([
    ['jingle', `data:audio/mpeg;base64,${btoa('jingle')}`, 96],
  ])
  // a fresh id, so two files made from one template never share a clip id
  expect(music[0]!.id).not.toBe('m1')
  expect(lastToast()?.text).toBe('The music could not be added.')
})

// One template page (docs/spec/template-semantics.md)
it('each template page offers Add this page and Use this layout, one undo step each', async () => {
  const doc = deckWithContent()
  const before = editor.doc
  editor.setPageIndex(0)
  // Add this page: after the current slide, with its sample content
  expect(await addPageFrom(twoPages(), 1)).toBe(true)
  expect(editor.doc.pages).toHaveLength(3)
  expect(editor.pageIndex).toBe(1)
  expect(texts(1)).toEqual(['Second sample'])
  expect(lastToast()?.text).toBe('Page added')
  editor.undo()
  expect(editor.doc).toBe(before)

  // Use this layout on the current page: that template page's design, the slide's own words
  editor.setPageIndex(1)
  expect(await layoutFrom(twoPages(), 0)).toBe(true)
  expect(editor.doc.pages[0]).toBe(before.pages[0])
  expect(editor.doc.pages[1]!.background).toBe('#0b3d2e')
  expect(editor.doc.pages[1]!.id).toBe(doc.pages[1]!.id)
  expect(texts(1)).toEqual(['Second slide'])
  editor.undo()
  expect(editor.doc).toBe(before)

  // an empty slide is replaced, not followed (the New slide menu always adds)
  const empty = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  empty.pages[0]!.elements = [createText({ text: '', placeholder: 'title' })]
  editor.loadDoc(empty)
  await addPageFrom(twoPages(), 0)
  expect(editor.doc.pages).toHaveLength(1)
  expect(texts()).toEqual(['Sample title', 'Sample body'])
  await addPageFrom(twoPages(), 1, false)
  expect(editor.doc.pages).toHaveLength(2)
})

it("Add this page fetches only that page's pictures and goes after the page it was asked on", async () => {
  deckWithContent()
  editor.setPageIndex(0)
  const tpl = twoPages()
  tpl.pages[0]!.elements.push(createImage({ src: '/t/cover.webp' }))
  tpl.pages[1]!.elements.push(createImage({ src: '/t/inner.webp' }))
  const fetched: string[] = []
  let release = () => {}
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    await new Promise<void>((resolve) => (release = resolve))
    // bytes, not a jsdom Blob: Node 22's Response cannot read one (object.stream)
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } })
  })
  try {
    const done = addPageFrom(tpl, 1, false)
    await vi.waitFor(() => expect(fetched).toHaveLength(1))
    // another slide chosen while the picture loads: the page still goes after the first
    editor.setPageIndex(1)
    release()
    expect(await done).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
  expect(fetched).toEqual(['/t/inner.webp'])
  expect(editor.doc.pages).toHaveLength(3)
  expect(texts(1)).toContain('Second sample')
  const picture = editor.doc.pages[1]!.elements.find((e) => e.type === 'image')
  expect(picture?.type === 'image' ? picture.src : '').toMatch(/^data:/)
})

it("the editor's Use this layout refuses a generated page, as the agent's call does", async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'site' as const }
  doc.pages[0]!.elements = [createText({ text: 'Home', role: 'title' })]
  doc.pages.push({
    ...createPage(),
    id: 'standard-404',
    generated: '404',
    elements: [createText({ text: 'Not found', role: 'title' })],
  } as ArtboardDocument['pages'][number])
  editor.loadDoc(doc)
  editor.setPageIndex(1)
  const before = editor.doc
  expect(await layoutFrom(twoPages(), 0)).toBe(false)
  expect(editor.doc).toBe(before)
})

it("a crop left open never swallows the template page's undo step", async () => {
  deckWithContent()
  const photo = createImage({ src: 'data:image/png;base64,iVBORw0KGgo=' })
  editor.mapDocument((d) => void d.pages[0]!.elements.push(photo), { noHistory: true })
  editor.setPageIndex(0)
  editor.startCrop(photo.id)
  const before = editor.doc.pages.length
  expect(await addPageFrom(twoPages(), 1)).toBe(true)
  expect(editor.croppingId).toBeNull()
  expect(editor.doc.pages).toHaveLength(before + 1)
  editor.undo()
  expect(editor.doc.pages).toHaveLength(before)
})
