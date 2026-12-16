// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  ArtboardDocument,
  CanvasElement,
  DocKind,
  Page,
  TextElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { layoutElements, layoutsOf } from '../../artboard/src/layouts/layouts'
import { mastersOf } from '../../artboard/src/masters/masters'
import { createDocument, createPage } from '@gladoffice/artboard/utils/factory'
import { clonePageWithNewIds } from '@gladoffice/artboard/utils/resize'
import { createRng } from '../src/core/prng'
import { DESIGN_ITEMS } from '../src/engine/design'
import { resolveStyle, restyle } from '../src/engine/resolve'
import { hexToOklch } from '../src/core/color'
import { rolesOf } from '../src/engine/scheme'
import { statesOf } from '../src/engine/states'

const ROOT = join(import.meta.dirname, '..', '..')
const readDoc = (path: string, kind?: DocKind): ArtboardDocument => {
  const t = JSON.parse(readFileSync(join(ROOT, path), 'utf8'))
  return {
    schema: 6,
    id: t.id,
    name: t.name,
    width: t.width,
    height: t.height,
    pages: t.pages,
    ...(kind ? { kind } : {}),
    createdAt: 0,
    updatedAt: 0,
  }
}
const TEMPLATES: [DocKind, string[]][] = [
  [
    'deck',
    ['presentation-abuja-bird-sketch-trip-g8101', 'presentation-accessible-stop-appeal-g8383'],
  ],
  ['site', ['website-after-hours-supper-g6518']],
  ['app', ['mobile-app-after-dark-listening-g6400', 'mobile-app-alley-notebook-walks-g6383']],
  [
    'design',
    [
      'busan-ocean-film-astra150',
      'card-aikawa-indigo-wrap-g5022',
      'resume-aarav-capital-map-g5025',
      'menu-boba-galaxy-arrow-menu-g9018',
      'doc-bandung-location-folio-g4167',
    ],
  ],
]
const FIXTURES = ['drawn-lines', 'drawn-real-lines']

function deckWithMasters(): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Deck' })
  doc.kind = 'deck'
  const layout = layoutsOf(doc).find((l) => l.id === 'title-content')!
  doc.pages = [0, 1].map(() => {
    const page = createPage()
    page.layout = layout.id
    page.elements = layoutElements(layout)
    ;(page.elements[0] as TextElement).text = 'Kept title'
    return page
  })
  doc.masters = mastersOf(doc)
  return doc
}

const STYLES = Object.keys(
  JSON.parse(readFileSync(join(ROOT, 'stylepick/data/defaults.json'), 'utf8')) as Record<
    string,
    unknown
  >,
)
/** Recursively sorted keys: deep equality with key order ignored. */
const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
        )
      : v
const ids = (els: CanvasElement[]): string[] =>
  els.flatMap((e) => [e.id, ...(e.type === 'group' ? ids(e.children) : [])])

const bauhaus = resolveStyle('bauhaus')

describe('applyStyle', () => {
  const doc = readDoc('templates/templates/presentation-abuja-bird-sketch-trip-g8101.json', 'deck')

  it('never changes its input and gives the same bytes twice', () => {
    const before = JSON.stringify(doc)
    const a = restyle(doc, bauhaus)
    expect(JSON.stringify(doc)).toBe(before)
    expect(JSON.stringify(restyle(doc, bauhaus))).toBe(JSON.stringify(a))
  })

  it('records the style as design items, with photo colour only when on', () => {
    expect(restyle(doc, bauhaus).doc.design).toEqual({
      items: Object.fromEntries(DESIGN_ITEMS.map((item) => [item, bauhaus.items[item]])),
      version: bauhaus.version,
      states: statesOf(bauhaus.items.motion, bauhaus.values.motion, bauhaus.values.shapes),
    })
    expect(restyle(doc, bauhaus, { photoColour: true }).doc.design?.photoColour).toBe(true)
  })

  it('records on each page it styles the texture and ornaments it wrote, and on no other', () => {
    const deck = deckWithMasters()
    const marble = resolveStyle('marble-gold')
    const first = restyle(deck, marble).doc
    for (const page of first.pages)
      expect(page.decor).toEqual({
        texture: marble.items.texture,
        ornaments: marble.items.ornaments,
      })
    expect(first.masters!.every((m) => m.page.decor === undefined)).toBe(true)
    // only page 0 in Bauhaus: page 1 keeps the earlier style's record
    const out = restyle(first, bauhaus, { pages: [0] }).doc
    expect(out.pages[0]!.decor).toEqual({
      texture: bauhaus.items.texture,
      ornaments: bauhaus.items.ornaments,
    })
    expect(out.pages[1]!.decor).toEqual(first.pages[1]!.decor)
    // a texture the user set is not the style's: only the ornaments are recorded
    const own = structuredClone(first)
    const texture = own.pages[0]!.elements.find((el) => el.deco === 'texture')!
    texture.custom = ['fill']
    expect(restyle(own, bauhaus, { pages: [0] }).doc.pages[0]!.decor).toEqual({
      ornaments: bauhaus.items.ornaments,
    })
  })

  it('writes the deck theme from the set most pages use', () => {
    const out = restyle(doc, bauhaus).doc
    const t = out.theme!
    const set = t.colors.lt1 === rolesOf(bauhaus.values.colour, 'light').ground ? 'light' : 'dark'
    const r = rolesOf(bauhaus.values.colour, set)
    expect(t.name).toBe(bauhaus.name.en)
    expect(t.fonts).toEqual({
      major: bauhaus.values.fonts.heading.family,
      minor: bauhaus.values.fonts.body.family,
    })
    expect([t.colors.dk1, t.colors.lt1, t.colors.dk2, t.colors.lt2]).toEqual([
      r.text,
      r.ground,
      r.muted,
      r.surface,
    ])
    expect([
      t.colors.accent1,
      t.colors.accent2,
      t.colors.accent3,
      t.colors.hlink,
      t.colors.folHlink,
    ]).toEqual([r.primary, r.accent, r.accent2, r.primary, r.accent])
    const [l4] = hexToOklch(t.colors.accent4)
    const [lp] = hexToOklch(r.primary)
    const [lg] = hexToOklch(r.ground)
    expect(l4).toBeCloseTo(lp + (lg - lp) * 0.4, 2)
    expect(restyle({ ...doc, kind: 'design' }, bauhaus).doc.theme).toEqual(doc.theme)
  })

  it('the deck theme takes the dark set when most pages are dark, and light on a tie', () => {
    const deckOf = (grounds: string[]) => {
      const d = createDocument({ width: 1920, height: 1080, name: 'Deck' })
      d.kind = 'deck'
      d.pages = grounds.map((g) => createPage(g))
      return d
    }
    const light = rolesOf(bauhaus.values.colour, 'light')
    const dark = rolesOf(bauhaus.values.colour, 'dark')
    // the two sets must differ, or the case proves nothing
    expect(light.ground).not.toBe(dark.ground)
    const themed = (grounds: string[]) => {
      const out = restyle(deckOf(grounds), bauhaus).doc
      return [out.theme!.colors.lt1, out.theme!.colors.dk1, out.colorScheme!.shown]
    }
    expect(themed(['#101010', '#0a0a0a', '#ffffff'])).toEqual([dark.ground, dark.text, 'dark'])
    expect(themed(['#101010', '#ffffff'])).toEqual([light.ground, light.text, undefined])
    expect(themed(['#ffffff', '#fafafa', '#101010'])).toEqual([light.ground, light.text, undefined])
  })

  it('styles only the listed pages, not masters, and still records the style', () => {
    const deck = deckWithMasters()
    const out = restyle(deck, bauhaus, { pages: [1, 7] }).doc
    expect(out.pages[0]).toEqual(deck.pages[0])
    expect(out.pages[1]).not.toEqual(deck.pages[1])
    expect(out.masters).toEqual(deck.masters)
    expect(out.design?.items.colour).toBe(bauhaus.items.colour)
    expect(out.theme).toBeDefined()
  })

  it('styles masters like slides, without texture', () => {
    const deck = deckWithMasters()
    const textured = resolveStyle('bauhaus', { texture: 'paper' })
    const out = restyle(deck, textured).doc
    expect(out.masters).not.toEqual(deck.masters)
    for (const m of out.masters!)
      expect(m.page.elements.some((e) => e.deco === 'texture')).toBe(false)
    for (const p of out.pages) expect(p.elements.some((e) => e.deco === 'texture')).toBe(true)
  })

  it('lists refits and reicons in paint order', () => {
    const { doc: out, refit } = restyle(doc, bauhaus)
    expect(refit.length).toBeGreaterThan(0)
    const chosen = new Set(refit)
    expect(refit).toEqual(ids(out.pages.flatMap((p) => p.elements)).filter((id) => chosen.has(id)))
  })

  it('leaves elements with neither role nor deco', () => {
    const loose = {
      id: 'loose',
      type: 'shape',
      shapeId: 'rect',
      x: 1,
      y: 1,
      width: 5,
      height: 5,
      rotation: 0,
      opacity: 1,
      fill: '#123456',
      strokeWidth: 0,
    } as CanvasElement
    const d = {
      ...doc,
      pages: [{ ...doc.pages[0]!, elements: [...doc.pages[0]!.elements, loose] }],
    }
    const out = restyle(d, bauhaus).doc
    expect(out.pages[0]!.elements.find((e) => e.id === 'loose')).toEqual(loose)
  })

  it('keeps a dark from-style light set light through restyles', () => {
    const ascii = resolveStyle('ascii')
    const once = restyle(doc, ascii).doc
    const twice = restyle(once, ascii).doc
    expect(twice.pages.map((p) => p.background)).toEqual(once.pages.map((p) => p.background))
  })

  it('gives a duplicated page no shared element id after a restyle', () => {
    const d = structuredClone(doc)
    d.pages = d.pages.map(clonePageWithNewIds)
    d.pages.splice(1, 0, clonePageWithNewIds(d.pages[0]!))
    const out = restyle(d, resolveStyle('bauhaus', { texture: 'paper' })).doc
    const all = out.pages.flatMap((p: Page) => ids(p.elements))
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('round trip: ten styles then B equals B directly', () => {
  const docs: [string, ArtboardDocument][] = [
    ...FIXTURES.map((f): [string, ArtboardDocument] => [
      f,
      readDoc(`artboard/src/utils/fixtures/${f}.json`),
    ]),
    ['masters deck', deckWithMasters()],
    ...TEMPLATES.flatMap(([kind, names]) =>
      names.map((n): [string, ArtboardDocument] => [
        n,
        readDoc(`templates/templates/${n}.json`, kind),
      ]),
    ),
  ]
  const rng = createRng(20261020)
  const chain = Array.from({ length: 10 }, () => rng.pick(STYLES))
  const B = resolveStyle(rng.pick(STYLES))

  it.each(docs)('%s', (_, d) => {
    let cur = d
    for (const id of chain) cur = restyle(cur, resolveStyle(id), { photoColour: true }).doc
    const via = restyle(cur, B, { photoColour: true })
    const direct = restyle(d, B, { photoColour: true })
    expect(canon(via.doc.pages)).toEqual(canon(direct.doc.pages))
    expect(canon(via.doc.masters)).toEqual(canon(direct.doc.masters))
    expect(via.doc.theme).toEqual(direct.doc.theme)
  })

  it('keeps run overrides by presence', () => {
    const text = (id: string): TextElement =>
      ({
        id,
        type: 'text',
        role: 'heading',
        x: 0,
        y: 0,
        width: 400,
        height: 60,
        rotation: 0,
        opacity: 1,
        text: 'Bold word here',
        fontFamily: 'A',
        fontSize: 30,
        fontWeight: 400,
        italic: false,
        underline: false,
        strike: false,
        align: 'left',
        lineHeight: 1.2,
        letterSpacing: 0,
        color: '#222222',
        paragraphs: [
          { runs: [{ text: 'Bold', color: '#ff0000', fontWeight: 800 }, { text: ' word here' }] },
        ],
      }) as TextElement
    const d = {
      schema: 6,
      id: 'd',
      name: 'd',
      width: 1000,
      height: 600,
      pages: [{ id: 'p', background: '#ffffff', elements: [text('t')] }],
      createdAt: 0,
      updatedAt: 0,
    } as ArtboardDocument
    let cur = d
    for (const id of chain) cur = restyle(cur, resolveStyle(id)).doc
    const runs = (x: ArtboardDocument) =>
      (x.pages[0]!.elements.find((e) => e.id === 't') as TextElement).paragraphs
    expect(runs(restyle(cur, B).doc)).toEqual(runs(restyle(d, B).doc))
    expect(Object.keys(runs(restyle(cur, B).doc)![0]!.runs[0]!).sort()).toEqual([
      'color',
      'fontWeight',
      'text',
    ])
  })
})
