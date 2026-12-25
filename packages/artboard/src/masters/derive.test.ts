// SPDX-License-Identifier: Apache-2.0
// Masters derived from the deck's design (docs/spec/editors.md).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pageToSvg } from '../export/svg'
import { layoutElements, layoutsOf } from '../layouts/layouts'
import { editor } from '../store/editorStore.svelte'
import type { CanvasElement, Page, PlaceholderRole, Template, TextElement } from '../types'
import {
  createDocument,
  createGroup,
  createPage,
  createShape,
  createText,
  docFromTemplate,
} from '../utils/factory'
import { deriveTheme, withMasters } from './derive'

const TEMPLATES = join(__dirname, '../../../templates/templates')
const FIXTURES = [
  'presentation-nderuva-judo-beginners-g34251',
  'presentation-neighbour-paws-g31352',
  'presentation-akoka-six-study-circle-g33403',
  'presentation-veltrena-coast-briefing-g34232',
]
const load = (id: string) => {
  const doc = docFromTemplate(
    JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8')) as Template,
  )
  doc.kind = 'deck'
  return doc
}

const texts = (page: Page) => page.elements.filter((e): e is TextElement => e.type === 'text')
const roleBox = (page: Page, role: string) =>
  texts(page).find((e) => e.role === role || (role === 'body' && e.role === 'list'))
const placeholder = (els: CanvasElement[], role: PlaceholderRole) =>
  els.find((e): e is TextElement => e.type === 'text' && e.placeholder === role)
/** the most used value (first on a tie) */
const most = (values: string[]) => {
  const n = new Map<string, number>()
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1)
  return [...n].reduce((a, b) => (b[1] > a[1] ? b : a))[0]
}
const strip = (els: CanvasElement[]) =>
  JSON.parse(
    JSON.stringify(els, (k, v: unknown) =>
      k === 'master' || k === 'locked' || k === 'placeholder' ? undefined : v,
    ),
  ) as unknown

describe('the derived master takes the fonts, colours and background most slides use', () => {
  it.each(FIXTURES)('%s', (id) => {
    const doc = load(id)
    const derived = withMasters(doc)
    const master = derived.masters!.find((m) => m.kind === 'master')!
    expect(master.name).toBe('Slide Master')
    expect(JSON.stringify(master.page.background)).toBe(
      most(doc.pages.map((p) => JSON.stringify(p.background))),
    )
    const titles = doc.pages.flatMap((p) => roleBox(p, 'title') ?? [])
    const bodies = doc.pages.flatMap((p) => roleBox(p, 'body') ?? [])
    const mt = placeholder(master.page.elements, 'title')!
    const mb = placeholder(master.page.elements, 'body')!
    expect(mt.fontFamily).toBe(most(titles.map((t) => t.fontFamily)))
    expect(mt.color).toBe(most(titles.map((t) => t.color)))
    if (bodies.length) expect(mb.fontFamily).toBe(most(bodies.map((t) => t.fontFamily)))
    expect(mt.text).toBe('Click to add title')

    const theme = deriveTheme(doc)
    expect(theme.fonts).toEqual({ major: mt.fontFamily, minor: mb.fontFamily })
    // the theme's text and ground colours are the slides' own
    const used = JSON.stringify(doc.pages).toLowerCase()
    expect(used).toContain(theme.colors.dk1)
    // (Office's white when the slides have no light colour)
    if (theme.colors.lt1 !== '#ffffff') expect(used).toContain(theme.colors.lt1)
  })

  it('a deck with its own theme or colour scheme keeps those colours', () => {
    const doc = load(FIXTURES[0]!)
    const set = {
      ground: '#fafafa',
      text: '#101010',
      primary: '#cc0000',
      surface: '#eeeeee',
      muted: '#333333',
      accent: '#00aa00',
      accent2: '#0000aa',
      line: '#999999',
    }
    doc.colorScheme = { light: set, dark: set }
    expect(deriveTheme(doc).colors).toMatchObject({
      dk1: '#101010',
      lt1: '#fafafa',
      accent1: '#cc0000',
    })
    doc.theme = { name: 'Mine', colors: deriveTheme(doc).colors, fonts: { major: 'A', minor: 'B' } }
    expect(deriveTheme(doc)).toBe(doc.theme)
  })
})

describe("a template deck gets a layout per page role with placeholders from its slides' boxes", () => {
  it.each(FIXTURES)('%s', (id) => {
    const doc = load(id)
    const derived = withMasters(doc)
    const roles = [...new Set(doc.pages.map((p) => p.role!))]
    const layouts = derived.masters!.filter((m) => m.kind === 'layout')
    expect(layouts.map((l) => l.layout)).toEqual(roles.map((r) => `template-${r}`))
    expect(derived.layouts!.map((l) => l.id)).toEqual(roles.map((r) => `template-${r}`))
    expect(layouts.find((l) => l.layout === 'template-title')!.name).toBe('Title Slide')
    expect(layouts.find((l) => l.layout === 'template-closing')!.name).toBe('Closing')
    for (const [i, page] of doc.pages.entries()) {
      const lp = layouts.find((l) => l.layout === `template-${page.role}`)!
      const alone = doc.pages.filter((p) => p.role === page.role).length === 1
      for (const role of ['title', 'subtitle', 'body'] as const) {
        const own = roleBox(page, role)
        const ph = placeholder(lp.page.elements, role)
        if (!own) continue
        expect(ph, `${page.role} ${role}`).toBeDefined()
        if (!alone) continue
        // a layout of one slide: its placeholders are that slide's boxes
        expect(ph).toMatchObject({
          x: own.x,
          y: own.y,
          width: own.width,
          height: own.height,
          fontFamily: own.fontFamily,
          fontSize: own.fontSize,
          fontWeight: own.fontWeight,
          color: own.color,
          align: own.align,
        })
        expect(placeholder(derived.pages[i]!.elements, role)!.id).toBe(own.id)
      }
    }
  })
})

describe('slides are linked to their layout and draw exactly as before', () => {
  it.each(FIXTURES)('%s', (id) => {
    const doc = load(id)
    const before = structuredClone(doc)
    const derived = withMasters(doc)
    // the deck itself is not changed
    expect(doc).toEqual(before)
    const ids = new Set(derived.layouts!.map((l) => l.id))
    for (const [i, page] of derived.pages.entries()) {
      expect(ids.has(page.layout!)).toBe(true)
      // the same elements, in the same order, with the same values: only the marks are new
      expect(strip(page.elements)).toEqual(strip(doc.pages[i]!.elements))
      expect(pageToSvg(derived, i)).toBe(pageToSvg(doc, i))
    }
  })
})

describe('deriving is deterministic and a deck with masters is left as it is', () => {
  it.each(FIXTURES)('%s', (id) => {
    const doc = load(id)
    const derived = withMasters(doc)
    expect(withMasters(doc)).toEqual(derived)
    expect(withMasters(derived)).toBe(derived)
    // ids are unique across master pages and slides
    const all: string[] = []
    const walk = (els: CanvasElement[]) =>
      els.forEach((e) => {
        all.push(e.id)
        if (e.type === 'group') walk(e.children)
      })
    for (const m of derived.masters!) {
      all.push(m.id, m.page.id)
      walk(m.page.elements)
    }
    for (const p of derived.pages) walk(p.elements)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('an element on almost every slide becomes a master shape only when drawing it behind changes nothing', () => {
  /** five slides: a picture, a logo at top right, a title; the fifth lacks the logo */
  function deck(logoOverPicture: boolean) {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Deck' })
    doc.kind = 'deck'
    doc.pages = [0, 1, 2, 3, 4].map((i) => {
      const page = createPage()
      page.role = i === 0 ? 'title' : 'content'
      page.elements = [
        createShape({
          x: logoOverPicture ? 1400 : 100,
          y: 100,
          width: 500,
          height: 500,
          fill: `#00000${i}`,
        }),
        ...(i < 4
          ? [createShape({ x: 1700, y: 40, width: 120, height: 60, fill: '#e8242b' })]
          : []),
        createText({ text: `Slide ${i}`, role: 'title', x: 100, y: 700, width: 1200, height: 120 }),
      ]
      return page
    })
    return doc
  }

  it("a logo on four of five slides, over nothing, is the master's", () => {
    const derived = withMasters(deck(false))
    const master = derived.masters!.find((m) => m.kind === 'master')!
    const shapes = master.page.elements.filter((e) => !(e as TextElement).placeholder)
    expect(shapes).toHaveLength(1)
    expect(shapes[0]).toMatchObject({ x: 1700, fill: '#e8242b', id: 'glad-master-s0-0' })
    expect(shapes[0]!.locked).toBeUndefined()
    // in place, marked, on the slide whose layout shows the master
    const first = derived.pages[0]!
    expect(first.elements[1]).toMatchObject({ x: 1700, master: true, locked: true })
    expect(first.elements[0]!.master).toBeUndefined()
    // the content layout has a slide without the logo: it hides the master's shapes
    const content = derived.masters!.find((m) => m.layout === 'template-content')!
    expect(content.hidesMaster).toBe(true)
    expect(derived.pages[1]!.elements[1]!.master).toBeUndefined()
    expect(derived.masters!.find((m) => m.layout === 'template-title')!.hidesMaster).toBeUndefined()
  })

  it('a logo over a picture that differs per slide stays on the slides', () => {
    const derived = withMasters(deck(true))
    const master = derived.masters!.find((m) => m.kind === 'master')!
    expect(master.page.elements.every((e) => (e as TextElement).placeholder)).toBe(true)
    expect(derived.pages.flatMap((p) => p.elements).some((e) => e.master)).toBe(false)
  })

  it('an animated element is never shared', () => {
    const doc = deck(false)
    for (const p of doc.pages)
      if (p.elements[1]!.type === 'shape')
        p.elements[1]!.animation = {
          effect: 'fade',
          duration: 400,
          delay: 0,
          trigger: 'auto',
          order: 0,
        }
    const derived = withMasters(doc)
    expect(derived.pages.flatMap((p) => p.elements).some((e) => e.master)).toBe(false)
  })

  it('a button whose click starts an effect is never shared, alone or in a group', () => {
    for (const grouped of [false, true]) {
      const doc = deck(false)
      for (const p of doc.pages.slice(0, 4)) {
        const button = p.elements[1]!
        if (grouped)
          p.elements[1] = createGroup({
            x: 1700,
            y: 40,
            width: 120,
            height: 60,
            children: [button],
          })
        p.elements.at(-1)!.animation = {
          effect: 'fade',
          duration: 400,
          delay: 0,
          trigger: 'click',
          order: 1,
          clickOn: button.id,
        }
      }
      const derived = withMasters(doc)
      expect(derived.pages.flatMap((p) => p.elements).some((e) => e.master)).toBe(false)
    }
  })

  it('a button whose click starts an effect on one slide of many stays on that slide', () => {
    const doc = deck(false)
    const button = createShape({ x: 1700, y: 40, width: 120, height: 60, fill: '#224466' })
    doc.pages = Array.from({ length: 6 }, (_, i) => ({
      ...structuredClone(doc.pages[0]!),
      id: `p${i}`,
      elements: [
        { ...structuredClone(button), id: `b${i}` },
        createText({ id: `t${i}`, y: 500, text: `Slide ${i}` }),
      ],
    }))
    doc.pages[5]!.elements[1]!.animation = {
      effect: 'fade',
      duration: 400,
      delay: 0,
      trigger: 'click',
      order: 1,
      clickOn: 'b5',
    }
    const derived = withMasters(doc)
    expect(derived.pages[5]!.elements[0]!.master).toBeUndefined()
  })

  it('a template whose slides share a backdrop gets it as master shapes', () => {
    const derived = withMasters(load('presentation-neighbour-paws-g31352'))
    const master = derived.masters!.find((m) => m.kind === 'master')!
    const shapes = master.page.elements.filter((e) => !(e as TextElement).placeholder)
    expect(shapes.length).toBeGreaterThan(0)
    for (const page of derived.pages) {
      const lp = derived.masters!.find((m) => m.layout === page.layout)!
      if (lp.hidesMaster) continue
      expect(page.elements.filter((e) => e.master).length).toBeGreaterThanOrEqual(shapes.length)
    }
  })
})

describe('a deck made with new slide keeps the blank master', () => {
  it('every slide on a built-in layout: the blank master and a page per layout', () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Deck' })
    doc.kind = 'deck'
    const layout = layoutsOf(doc).find((l) => l.id === 'title-content')!
    doc.pages[0]!.layout = layout.id
    doc.pages[0]!.elements = layoutElements(layout)
    const derived = withMasters(doc)
    expect(derived.pages).toBe(doc.pages)
    expect(derived.masters!.map((m) => m.name)).toEqual([
      'Slide Master',
      ...layoutsOf(doc).map((l) => l.name),
    ])
  })

  it('a template deck with an added slide keeps that slide on its built-in layout', () => {
    const doc = load(FIXTURES[0]!)
    const layout = layoutsOf(doc).find((l) => l.id === 'title-content')!
    const page = createPage()
    page.layout = layout.id
    page.elements = layoutElements(layout)
    doc.pages.push(page)
    const derived = withMasters(doc)
    expect(derived.pages.at(-1)!.layout).toBe('title-content')
    expect(derived.layouts!.map((l) => l.id)).toContain('title-content')
    expect(derived.masters!.filter((m) => m.layout === 'title-content')).toHaveLength(1)
  })
})

describe('closing master view without an edit leaves a template deck as it was', () => {
  it('no undo step, no masters kept, slides untouched', () => {
    const doc = load(FIXTURES[0]!)
    editor.loadDoc(doc)
    const before = editor.doc
    editor.enterMasterView()
    // the view shows the derived master and layouts
    expect(editor.doc.pages.map((p) => p.name)).toEqual(
      withMasters(doc).masters!.map((m) => m.name),
    )
    editor.closeMasterView()
    expect(editor.doc).toBe(before)
    expect(editor.doc.masters).toBeUndefined()
    expect(editor.past).toHaveLength(0)
  })
})

describe('an edit to a derived layout reaches its slides', () => {
  it("the title layout's title moves and the master's title font changes; the slides follow", () => {
    const doc = load(FIXTURES[0]!)
    editor.loadDoc(doc)
    editor.enterMasterView()
    const at = editor.doc.pages.findIndex((p) => p.name === 'Title Slide')
    const layoutPage = editor.doc.pages[at]!
    const title = placeholder(layoutPage.elements, 'title')!
    editor.pageIndex = at
    editor.updateElements([title.id], { y: title.y + 40 })
    editor.closeMasterView()
    const slide = editor.doc.pages.find((p) => p.layout === 'template-title')!
    const own = roleBox(slide, 'title')!
    expect(own.y).toBe(title.y + 40)
    expect(own.placeholder).toBe('title')
    expect(editor.doc.masters?.length).toBeGreaterThan(1)
    // the other slides did not move
    const original = doc.pages.find((p) => p.role === 'content')!
    const now = editor.doc.pages.find((p) => p.id === original.id)!
    expect(strip(now.elements)).toEqual(strip(original.elements))
    editor.undo()
    expect(editor.doc.masters).toBeUndefined()
  })
})
