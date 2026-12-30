// SPDX-License-Identifier: Apache-2.0
// A group made in the editor is a PowerPoint group in the file (docs/spec/pptx-mapping.md, Groups).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createChart,
  createDocument,
  createImage,
  createLine,
  createShape,
  createTable,
  createText,
  effectsOf,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
  type TableElement,
  type LineElement,
} from '@gladoffice/artboard/model'
import { ungroupElements } from '@gladoffice/artboard/utils/arrange'
import {
  elementSpid,
  getSlideAnimations,
  getSlideLinks,
  openPptx,
  type GroupElement as PptxGroup,
} from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const icon = readFileSync(resolve(import.meta.dirname, '../../../apps/web/public/icon-192.png'))
const PNG = `data:image/png;base64,${icon.toString('base64')}`
const fade = { effect: 'fade' as const, trigger: 'click' as const, duration: 500, delay: 0 }
const link = (at: string) => ({ link: { url: `https://example.com/${at}` } })

/** a rectangle, known in a file by its colour, which says its one-letter name */
const rect = (id: string, x: number, y = 0, more: object = {}) =>
  createShape({
    ...{ id, shapeId: 'rect', x, y, width: 100, height: 60 },
    fill: `#0000${id.charCodeAt(0).toString(16)}`,
    ...more,
  })
const letter = (e: CanvasElement) =>
  e.type === 'shape' && !e.fillImage
    ? String.fromCharCode(parseInt((e.fill as string).slice(5), 16))
    : e.type

const group = (id: string, children: CanvasElement[], more: object = {}): GroupElement => ({
  ...{ id, type: 'group', x: 300, y: 200, width: 400, height: 200, rotation: 0, opacity: 1 },
  children,
  ...more,
})

function deck(...elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = structuredClone(elements)
  return doc
}

const slide = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)

async function valid(bytes: Uint8Array) {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}

async function reopen(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, base, els: doc.pages[0]!.elements }
}

/** a deck of one rectangle, opened, with `made` added */
async function opened(...made: CanvasElement[]) {
  const deckOpened = await reopen((await exportPptx(deck(rect('z', 1500, 900)))).bytes)
  deckOpened.els.push(...structuredClone(made))
  return deckOpened
}

const size = ({ width, height }: CanvasElement) => ({ width, height })
const tree = (els: CanvasElement[]): unknown[] =>
  els.map((e) => (e.type === 'group' ? tree(e.children) : letter(e)))

/** What a page looks like: every leaf with its centre and turn, what it takes from its groups on it */
function drawn(els: CanvasElement[]) {
  type Place = (x: number, y: number) => [number, number]
  type Over = Partial<GroupElement> & { effects: string[] }
  const walk = (list: CanvasElement[], place: Place, over: Over): unknown[] =>
    list.flatMap((e) => {
      const [cx, cy] = [e.x + e.width / 2, e.y + e.height / 2]
      const a = (e.rotation * Math.PI) / 180
      const own = {
        hidden: !!(e.hidden || over.hidden),
        link: e.link ?? over.link,
        opacity: e.opacity * over.opacity!,
        rotation: e.rotation + over.rotation!,
        effects: [...effectsOf(e).map((f) => f.effect), ...over.effects],
      }
      if (e.type === 'group')
        return walk(
          e.children,
          (x, y) => {
            const [dx, dy] = [x - e.width / 2, y - e.height / 2]
            return place(
              cx + dx * Math.cos(a) - dy * Math.sin(a),
              cy + dx * Math.sin(a) + dy * Math.cos(a),
            )
          },
          own,
        )
      const [x, y] = place(cx, cy)
      const turn = Math.round((((own.rotation % 360) + 360) % 360) * 10) / 10
      const size = [x, y, e.width, e.height].map(Math.round)
      const opacity = Math.round(own.opacity * 100)
      return [{ is: letter(e), ...own, opacity, rotation: turn % 360, size }]
    })
  return walk(els, (x, y) => [x, y], { opacity: 1, rotation: 0, effects: [] })
}

/** what the effects and connectors of a page name */
function bound(els: CanvasElement[]) {
  const all = (list: CanvasElement[]): CanvasElement[] =>
    list.flatMap((e) => [e, ...(e.type === 'group' ? all(e.children) : [])])
  const page = all(els)
  const named = (id: string | undefined) => {
    const e = page.find((x) => x.id === id)
    return e && (e.type === 'group' ? tree([e]) : letter(e))
  }
  return page.flatMap((e) => [
    ...effectsOf(e).map((f) => [named(e.id), f.effect, named(f.clickOn)]),
    ...(e.type === 'line' ? [[named(e.connector?.start?.id), named(e.connector?.end?.id)]] : []),
  ])
}

const SLIDE = 'ppt/slides/slide1.xml'
/** how the pictures of a page are cut to their boxes, those that fill a shape too */
const cuts = (bytes: Uint8Array) =>
  strFromU8(unzipSync(bytes)[SLIDE]!).match(/<a:srcRect[^>]*>/g) ?? []
/** the sizes of the pictures and charts stored in a file */
const media = (bytes: Uint8Array) =>
  Object.entries(unzipSync(bytes))
    .filter(([path]) => /^ppt\/(media|charts|embeddings)\/[^/]+$/.test(path))
    .map(
      ([path, data]) => `${path.replace(/\d+/, '')} ${path.includes('media') ? data.length : ''}`,
    )
    .sort()

/** the same numbers on every run */
function random(seed: number) {
  let s = seed
  return (from: number, to: number) => {
    s = (s * 1103515245 + 12345) % 2147483648
    return Math.round(from + (s / 2147483648) * (to - from))
  }
}

function randomGroup(r: ReturnType<typeof random>, depth: number): GroupElement {
  const children = Array.from({ length: r(2, 4) }, () => {
    const id = String.fromCharCode(r(65, 90))
    return depth && r(0, 10) < 6
      ? randomGroup(r, depth - 1)
      : rect(id, r(-50, 400), r(-50, 300), {
          ...{ id: crypto.randomUUID(), rotation: r(-180, 360) },
          ...{ width: 2 * r(10, 100), height: 2 * r(10, 100) },
        })
  })
  return group(crypto.randomUUID(), children, {
    ...{ x: r(-50, 600), y: r(-50, 400), width: r(100, 700), height: r(100, 500) },
    rotation: r(-180, 360),
  })
}

/** each number of `now` within a pixel or a tenth of a degree of `was`'s */
function expectNear(now: unknown, was: unknown) {
  const numbers: [string, number][] = []
  const rest = (v: unknown) =>
    JSON.stringify(v, (k, x) => (typeof x === 'number' ? (numbers.push([k, x]), 0) : x))
  expect(rest(now)).toBe(rest(was))
  const half = numbers.length / 2
  numbers.slice(0, half).forEach(([key, n], i) => {
    const off = Math.abs(n - numbers[half + i]![1])
    expect(key === 'rotation' ? Math.min(off, 360 - off) : off).toBeLessThanOrEqual(1.001)
  })
}

/** a group resized as the canvas does it, a turned child by its own sides too */
function resize(g: GroupElement, sx: number, sy: number) {
  Object.assign(g, { width: g.width * sx, height: g.height * sy })
  for (const c of g.children) {
    Object.assign(c, { x: c.x * sx, y: c.y * sy })
    if (c.type === 'group') resize(c, sx, sy)
    else Object.assign(c, { width: c.width * sx, height: c.height * sy })
  }
}

/** What is done to the group after it was saved: `g` is the group, `els` its page */
const EDITS: Record<string, (g: GroupElement, els: CanvasElement[]) => void> = {
  'is moved': (g) => Object.assign(g, { x: 500, y: 70 }),
  'is turned': (g) => (g.rotation = 40),
  'is widened': (g) => resize(g, 2, 1),
  'is made higher and turned': (g) => {
    resize(g, 1, 1.5)
    g.rotation = 90
  },
  'has a wider group in it': (g) =>
    resize(
      g.children.find((c): c is GroupElement => c.type === 'group')!,
      2,
      1,
    ),
  'has a wider picture': (g) =>
    Object.assign(
      g.children.find((c) => c.type === 'image')!,
      { width: 160 },
    ),
  'is renamed': (g) => (g.name = 'Mine too'),
  'plays another effect': (g) => (g.animation = { ...fade, order: 5 }),
  fades: (g) => (g.opacity = 0.5),
  'is linked': (g) => (g.link = link('g').link),
  'is hidden': (g) => (g.hidden = true),
  'has a child hidden': (g) => (g.children[0]!.hidden = true),
  'has a child animated': (g) => (g.children[0]!.animation = { ...fade, order: 1 }),
  'has a child linked': (g) => (g.children[1]!.link = link('b').link),
  'has a child coloured and turned': (g) =>
    Object.assign(g.children[0]!, { fill: '#000071', rotation: 20 }),
  'has the group in it linked and coloured': (g) => {
    const inner = g.children.find((c): c is GroupElement => c.type === 'group')!
    inner.link = link('inner').link
    Object.assign(inner.children[0]!, { fill: '#000071' })
  },
  'has its order changed': (g) => g.children.push(g.children.shift()!),
  'has a child less': (g) => g.children.shift(),
  'has a child more': (g) => g.children.push(rect('n', 200, 100)),
  'has a table more': (g) => g.children.push(createTable({ x: 0, y: 100 })),
  'has a group more': (g) =>
    g.children.push(group('h', [rect('n', 0), rect('o', 120)], { x: 10, y: 90, rotation: 30 })),
  'has a faded group more': (g) =>
    g.children.push(group('h', [rect('n', 0), rect('o', 120)], { x: 10, y: 90, opacity: 0.5 })),
  'is grouped again': (g, els) => {
    const outer = { x: 0, y: 0, width: 1900, height: 1000, rotation: 10 }
    els.splice(els.indexOf(g), 1, group('h', [g, rect('n', 0)], outer))
  },
  'is ungrouped': (g, els) => {
    const page = { ...deck().pages[0]!, elements: els }
    ungroupElements(deck(), page, [g.id])
    els.splice(0, els.length, ...page.elements)
  },
  'is brought to the front': (g, els) => {
    els.splice(els.indexOf(g), 1)
    els.push(g)
  },
}

/** the edits a new file writes as loose shapes; without its first child, a connector is glued to
 * nothing beside it */
const LOOSE = new Set([
  ...['fades', 'is linked', 'has a child animated', 'has a child less', 'has a table more'],
  'has a faded group more',
  'has the group in it linked and coloured',
])

describe('a new group', () => {
  it('turned and nested groups come back as they were, every leaf where it was', async () => {
    for (let seed = 1; seed <= 10; seed++) {
      const made = randomGroup(random(seed), seed % 4)
      const { doc, base, els } = await opened(made)
      const was = structuredClone(els)
      for (const { bytes } of [await exportPptx(deck(...els)), await savePptxOnto(doc, base)]) {
        await valid(bytes)
        const back = (await reopen(bytes)).els
        expect(tree(back)).toEqual(tree(was))
        expectNear(drawn(back), drawn(was))
      }
    }
  }, 90_000)

  it('an untouched second save changes no byte', async () => {
    const { doc, base } = await opened(group('g', [rect('b', 0), rect('c', 200)]))
    const first = await savePptxOnto(doc, base)
    const again = await savePptxOnto(doc, { ...first, snapshot: structuredClone(doc) })
    expect(again.bytes).toEqual(first.bytes)
    const now = await reopen(first.bytes)
    expect((await savePptxOnto(now.doc, now.base)).bytes).toEqual(first.bytes)
    const grp = (bytes: Uint8Array) => /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(slide(bytes))![0]
    now.els[0]!.x += 40
    expect(grp((await savePptxOnto(now.doc, now.base)).bytes)).toBe(grp(first.bytes))
  })

  it.each(Object.entries(EDITS))(
    'one that %s after a save, is then ungrouped or has it undone, is saved as a new file has it',
    async (name, edit) => {
      const made = group(
        'g',
        [
          rect('a', 0, 0, link('a')),
          rect('b', 250),
          createLine({
            ...{ id: 'line', x: 100, y: 30, width: 150, height: 1 },
            connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
          }),
          createText({ text: 'Text', x: 0, y: 80, width: 200, height: 40, autoHeight: false }),
          createImage({ src: PNG, x: 300, y: 80, width: 80, height: 80, alt: '' }),
          rect('p', 0, 130, { width: 100, fillImage: { src: PNG, mode: 'fill' } }),
          createChart({ type: 'column', x: 200, y: 180, width: 200, height: 100 }),
          group('inner', [rect('c', 0, 0, { rotation: 90 }), rect('d', 90)], { x: 20, y: 200 }),
        ],
        { name: 'Mine', animation: { ...fade, effect: 'zoom', order: 5 } },
      )
      const first = await opened(
        made,
        rect('y', 1700, 0, { animation: { ...fade, order: 6, clickOn: 'a' } }),
        rect('x', 1700, 200, { animation: { ...fade, order: 7, clickOn: 'g' } }),
      )
      const saved = await savePptxOnto(first.doc, first.base)
      const session = { doc: first.doc, base: { ...saved, snapshot: structuredClone(first.doc) } }
      for (const start of [session, await reopen(saved.bytes)]) {
        /** `page` saved onto `base` is as in a new file; returns the base of the next save */
        const save = async (page: CanvasElement[], base: PptxBase) => {
          const doc = structuredClone(start.doc)
          doc.pages[0]!.elements = structuredClone(page)
          const next = await savePptxOnto(doc, base)
          await valid(next.bytes)
          expect(next.notice).toEqual([])
          const { bytes } = await exportPptx(deck(...page))
          const [back, fresh] = [await reopen(next.bytes), await reopen(bytes)]
          expect(cuts(next.bytes)).toEqual(cuts(bytes))
          // a new file has loose shapes for a group PowerPoint would not make; a saved one stays
          const groups = (els: CanvasElement[]) => (LOOSE.has(name) ? tree(els).flat(9) : tree(els))
          expect(groups(back.els)).toEqual(groups(fresh.els))
          expectNear(drawn(back.els), drawn(fresh.els))
          if (!LOOSE.has(name)) expect(bound(back.els)).toEqual(bound(fresh.els))
          expect(media(next.bytes)).toEqual(media(saved.bytes))
          return { ...next, snapshot: doc }
        }
        const was = start.doc.pages[0]!.elements
        const now = structuredClone(was)
        const g = now.find((e): e is GroupElement => e.type === 'group')!
        edit(g, now)
        const base = await save(now, start.base)
        await save(was, base)
        const page = { ...deck().pages[0]!, elements: structuredClone(now) }
        ungroupElements(
          deck(),
          page,
          page.elements.flatMap((e) => (e.type === 'group' ? [e.id] : [])),
        )
        // Export has no turned charts
        for (const e of page.elements) if (e.type === 'chart') e.rotation = 0
        await save(page.elements, base)
        // in the save of the edit itself
        await save(page.elements, start.base)
      }
    },
    60_000,
  )

  it.each([
    'is turned',
    'is widened',
    'has a wider group in it',
    'is renamed',
    'fades',
    'has a child coloured and turned',
    'has the group in it linked and coloured',
    'has its order changed',
    'has a child more',
  ])('one that %s keeps what PowerPoint added to it since', async (name) => {
    const inner = group('inner', [rect('c', 0, 0, { rotation: 90 }), rect('d', 90)], { y: 100 })
    const picture = createImage({ src: PNG, x: 250, y: 0, width: 80, height: 80, alt: '' })
    const filled = rect('p', 0, 200, { fillImage: { src: PNG, mode: 'fill' } })
    const first = await opened(group('g', [rect('a', 0), rect('b', 120), picture, filled, inner]))
    const zip = unzipSync((await savePptxOnto(first.doc, first.base)).bytes)
    const NAMED = /(<p:cNvPr id="(\d+)") name="[^"]*"(?: descr="[^"]*")?/g
    zip[SLIDE] = strToU8(
      strFromU8(zip[SLIDE]!)
        .replace(NAMED, '$1 name="Region $2" descr="Text $2" title="Title $2"')
        // text a shape has no other place for
        .replaceAll('<p:nvPr/>', '<p:nvPr userDrawn="1"/>')
        // a recoloured picture
        .replace(/(<a:blipFill[^>]*>\s*<a:blip [^>]*?)\/>/, '$1><a:grayscl/></a:blip>'),
    )
    const now = await reopen(zipSync(zip))
    EDITS[name]!(now.els[1] as GroupElement, now.els)
    const { bytes, notice } = await savePptxOnto(now.doc, now.base)
    await valid(bytes)
    expect(notice).toEqual([])
    const kept = (xml: string) =>
      [...xml.matchAll(/name="Region (\d+)" descr="Text \1" title="Title \1"/g)]
        .map((m) => m[1])
        .sort()
    // the group's own name is what the edit changed
    const was = strFromU8(zip[SLIDE]!)
    expect(kept(slide(bytes))).toHaveLength(kept(was).length - (name === 'is renamed' ? 1 : 0))
    expect(slide(bytes)).toContain('<a:grayscl/>')
    const drawnOn = (xml: string) => xml.match(/userDrawn="1"/g)!.length
    expect(drawnOn(slide(bytes))).toBe(drawnOn(was))
  })

  it('a loose picture made wider, higher or fainter after a save is written where it is', async () => {
    const at = { x: 100, y: 100, width: 200, height: 100 }
    const made = [
      createImage({ ...at, src: PNG, naturalAspect: 1 }),
      createImage({ ...at, src: PNG, naturalAspect: 1, radius: 30 }),
      createImage({ ...at, src: PNG, naturalAspect: 1, mask: 'heart', flipH: true }),
    ]
    const { doc, base, els } = await opened(...made)
    const first = await savePptxOnto(doc, base)
    const snapshot = structuredClone(doc)
    for (const e of els.slice(1)) Object.assign(e, { width: 300, height: 120, opacity: 0.4 })
    const { bytes, notice } = await savePptxOnto(doc, { ...first, snapshot })
    expect(notice).toEqual([])
    await valid(bytes)
    const fresh = (await exportPptx(deck(...els))).bytes
    expect(cuts(bytes)).toEqual(cuts(fresh))
    const looks = (b: Uint8Array) =>
      slide(b).match(/<a:alphaModFix[^>]*>|<a:(prst|cust)Geom[\s\S]*?<\/a:\1Geom>/g)
    expect(looks(bytes)).toEqual(looks(fresh))
  })

  it('a group in a resized group, or resized in one, keeps its turned shapes as drawn', async () => {
    const inner = group('h', [rect('a', 0, 0, { rotation: 90 }), rect('b', 150)])
    const { doc, base } = await opened(group('g', [inner, rect('c', 0, 100)]))
    const { bytes: made } = await savePptxOnto(doc, base)
    for (const which of ['inner', 'outer']) {
      const now = await reopen(made)
      const g = now.els[1] as GroupElement
      resize(which === 'inner' ? (g.children[0] as GroupElement) : g, 2, 1)
      const { bytes } = await savePptxOnto(now.doc, now.base)
      await valid(bytes)
      const back = (await reopen(bytes)).els
      expect(tree(back)).toEqual(tree(now.els))
      expectNear(drawn(back), drawn(now.els))
    }
  })

  it('a connector glued to a group stays glued when the group is resized', async () => {
    const { doc, base, els } = await opened(group('g', [rect('a', 0), rect('b', 300, 140)]))
    const first = await savePptxOnto(doc, base)
    const snapshot = structuredClone(doc)
    els.push(
      createLine({
        ...{ x: 700, y: 300, width: 800, height: 630 },
        connector: { kind: 'elbow', start: { id: 'g', site: 3 }, end: { id: els[0]!.id, site: 1 } },
      }),
    )
    const glued = await savePptxOnto(doc, { ...first, snapshot })
    const now = await reopen(glued.bytes)
    const g = now.els[1] as GroupElement
    resize(g, 1.5, 1)
    const { start } = (now.els[2] as LineElement).connector!
    if (start) Object.assign(now.els[2]!, { x: 900, width: 600 })
    const back = (await reopen((await savePptxOnto(now.doc, now.base)).bytes)).els
    expect(bound(back)).toEqual(bound(now.els))
    expect((back[2] as LineElement).connector!.start?.id).toBe(start && back[1]!.id)
  })

  it('a connector and the group it is glued to stay glued when they are grouped', async () => {
    const { doc, base, els } = await opened(group('g', [rect('a', 0), rect('b', 300, 140)]))
    els.push(
      createLine({
        ...{ id: 'l', x: 700, y: 300, width: 800, height: 630 },
        connector: { kind: 'elbow', start: { id: 'g', site: 3 }, end: { id: els[0]!.id, site: 1 } },
      }),
    )
    const first = await savePptxOnto(doc, base)
    const now = await reopen(first.bytes)
    const was = bound(now.els)
    expect(was.flat()).not.toContain(undefined)
    const page = { x: 0, y: 0, width: 1920, height: 1080 }
    now.els.splice(0, now.els.length, group('all', [...now.els], page))
    for (const { bytes } of [await exportPptx(now.doc), await savePptxOnto(now.doc, now.base)])
      expect(bound((await reopen(bytes)).els)).toEqual(was)
  })

  it('an effect on a linked group in a group plays on all its shapes, again after the next save', async () => {
    const inner = group('inner', [rect('c', 0), rect('d', 120)], { y: 100 })
    const { doc, base, els } = await opened(group('g', [rect('a', 0), inner]))
    const saved = async (from: PptxBase) => {
      const next = await savePptxOnto(doc, from)
      const effects = getSlideAnimations((await openPptx(next.bytes)).deck.slides[0]!)
      return { base: { ...next, snapshot: structuredClone(doc) }, effects: effects.length }
    }
    const first = await saved(base)
    const nested = (els[1] as GroupElement).children[1] as GroupElement
    Object.assign(nested, { ...link('inner'), animation: { ...fade, order: 1 }, opacity: 0.5 })
    const second = await saved(first.base)
    nested.children[0]!.x += 40
    expect((await saved(second.base)).effects).toBe(second.effects)
  })

  it('a table put in a group that was resized keeps its size', async () => {
    const first = await opened(group('g', [rect('a', 0), rect('b', 300, 140)]))
    const now = await reopen((await savePptxOnto(first.doc, first.base)).bytes)
    const g = now.els[1] as GroupElement
    resize(g, 2, 1.5)
    const { bytes, source } = await savePptxOnto(now.doc, now.base)
    const snapshot = structuredClone(now.doc)
    g.children.push(createTable({ x: 0, y: 100, width: 300, height: 400 }))
    const last = await savePptxOnto(now.doc, { bytes, source, snapshot })
    const back = (await reopen(last.bytes)).els[1] as GroupElement
    expectNear(size(back.children[2]!), size(g.children[2]!))
    // and its columns are what they are changed to in the next save
    const kept = structuredClone(now.doc)
    const table = g.children[2] as TableElement
    table.columns = [130, 70, 100]
    const again = await savePptxOnto(now.doc, { ...last, snapshot: kept })
    const t = ((await reopen(again.bytes)).els[1] as GroupElement).children[2] as TableElement
    expect(t.columns.map(Math.round)).toEqual([130, 70, 100])
  })

  it('an animation on a new group plays on the group', async () => {
    const animation = { ...fade, effect: 'wipe' as const, params: { from: 'left' }, order: 1 }
    const { doc, base, els } = await opened(
      group('g', [rect('a', 0), rect('b', 150)], { animation }),
    )
    const saved = await savePptxOnto(doc, base)
    for (const { bytes, notice } of [await exportPptx(deck(...els)), saved]) {
      expect(notice).toEqual([])
      const live = (await openPptx(bytes)).deck.slides[0]!
      expect(getSlideAnimations(live).map((a) => [a.effect, a.spid])).toEqual([
        ['wipe', elementSpid(live.elements[1]!)],
      ])
    }
    const snapshot = structuredClone(doc)
    els[0]!.animation = { ...fade, order: 0 }
    const next = await savePptxOnto(doc, { ...saved, snapshot })
    const effects = getSlideAnimations((await openPptx(next.bytes)).deck.slides[0]!)
    expect(effects.map((a) => a.effect)).toEqual(['fade', 'wipe'])
  })

  it('an animated child that starts another keeps both when its group is grouped again', async () => {
    const a = rect('a', 0, 0, { animation: { ...fade, order: 1 } })
    const y = rect('y', 1500, 0, { animation: { ...fade, effect: 'zoom', order: 2, clickOn: 'a' } })
    const outer = group('outer', [group('pair', [a, rect('b', 150)]), rect('c', 0, 100)])
    const { doc, base, els } = await opened(outer, y)
    const first = await savePptxOnto(doc, base)
    const snapshot = structuredClone(doc)
    ;((els[1] as GroupElement).children[0] as GroupElement).children.reverse()
    const second = await savePptxOnto(doc, { ...first, snapshot })
    for (const { bytes, notice } of [first, second]) {
      await valid(bytes)
      expect(notice).toEqual([])
      const back = (await reopen(bytes)).els
      const [backA, backY] = ['a', 'y'].map((k) => back.find((e) => letter(e) === k)!)
      expect(effectsOf(backA!).map((x) => x.effect)).toEqual(['fade'])
      expect(effectsOf(backY!)).toMatchObject([{ effect: 'zoom', clickOn: backA!.id }])
    }
  })

  it('a nested PowerPoint group whose children change order keeps their animations', async () => {
    const { doc, base } = await opened(
      group('g', [group('h', [rect('a', 0), rect('b', 150)]), rect('c', 0, 100)]),
    )
    const now = await reopen((await savePptxOnto(doc, base)).bytes)
    const inner = (now.els[1] as GroupElement).children[0] as GroupElement
    inner.children[0]!.animation = { ...fade, order: 1 }
    inner.children.reverse()
    const { bytes } = await savePptxOnto(now.doc, now.base)
    await valid(bytes)
    const back = (await reopen(bytes)).els[1] as GroupElement
    expect(tree(back.children)).toEqual([['b', 'a'], 'c'])
    const children = (back.children[0] as GroupElement).children
    expect(children.map((e) => effectsOf(e).map((f) => f.effect))).toEqual([[], ['fade']])
  })

  it('a connector stays glued to the shapes in its group, and loose to one outside it', async () => {
    const elbow = (id: string, start: string, end: string, at: object) =>
      createLine({
        ...{ id, width: 200, height: 100, ...at },
        connector: { kind: 'elbow', start: { id: start, site: 3 }, end: { id: end, site: 1 } },
      })
    const out = [rect('b', 0), elbow('out', 'b', 'c', { x: 100, y: 30, width: 600, height: 400 })]
    const { doc, base, els } = await opened(
      group('g', [rect('a', 0), rect('d', 300, 100), elbow('in', 'a', 'd', { x: 100, y: 30 })]),
      group('h', out, { x: 200, y: 0 }),
      rect('c', 900, 400),
    )
    const glued = (page: CanvasElement[]) => {
      const all = page.flatMap((e) => (e.type === 'group' ? e.children : [e]))
      return all.flatMap((e) => {
        const c = e.type === 'line' ? e.connector : undefined
        return c
          ? [[c.start, c.end].map((end) => end && letter(all.find((x) => x.id === end.id)!))]
          : []
      })
    }
    const want = glued(els)
    expect(want).toEqual([
      ['a', 'd'],
      ['b', 'c'],
    ])
    for (const { bytes } of [await exportPptx(deck(...els)), await savePptxOnto(doc, base)]) {
      const now = await reopen(bytes)
      expect(glued(now.els)).toEqual(want)
      ;((now.els[1] as GroupElement).children[0] as { fill: unknown }).fill = '#000061'
      const { children } = now.els[1] as GroupElement
      children.push(children.shift()!)
      const next = await reopen((await savePptxOnto(now.doc, now.base)).bytes)
      expect(glued(next.els)).toEqual(want)
    }
  })

  it('a hidden linked text and a visible one each keep their link', async () => {
    const made = group('g', [
      createText({ text: 'Hidden', hidden: true, ...link('hidden') }),
      createText({ text: 'Shown', ...link('shown') }),
      rect('c', 300),
    ])
    // as the CLI reads a slide, without what is hidden
    const file = await openPptx((await exportPptx(deck(made))).bytes)
    const [shown] = (file.deck.slides[0]!.elements[0] as PptxGroup).children
    expect(getSlideLinks(file, 0)).toEqual([
      { elementId: shown!.id, target: { kind: 'url', url: 'https://example.com/shown' } },
    ])
  })

  it('text, a line, a picture and a chart are written in a group', async () => {
    const made = group(
      'g',
      [
        createText({ text: 'Hello', x: 10, y: 10, width: 200, height: 60 }),
        createLine({ x: 0, y: 90, width: 200 }),
        createImage({ src: PNG, x: 220, y: 0, width: 80, height: 80 }),
        createChart({ type: 'column', x: 0, y: 100, width: 300, height: 100 }),
      ],
      { rotation: 15 },
    )
    const { doc, base, els } = await opened(made)
    for (const { bytes, notice } of [
      await exportPptx(deck(...els)),
      await savePptxOnto(doc, base),
    ]) {
      await valid(bytes)
      expect(notice).toEqual([])
      const back = (await reopen(bytes)).els
      expect(tree(back)).toEqual(['z', ['text', 'line', 'image', 'chart']])
      expect(back[1]!.rotation).toBe(15)
    }
  })

  it('a new group on a new slide is kept by the next save', async () => {
    const { doc, base } = await opened()
    const page = structuredClone(doc.pages[0]!)
    doc.pages.push({ ...page, id: 'new', elements: [group('g', [rect('b', 0), rect('c', 200)])] })
    const first = await savePptxOnto(doc, base)
    const snapshot = structuredClone(doc)
    ;(doc.pages[1]!.elements[0] as GroupElement).children[0]!.x += 30
    const second = await savePptxOnto(doc, { ...first, snapshot })
    const back = (await reopen(second.bytes)).doc.pages[1]!.elements
    expect(tree(back)).toEqual([['b', 'c']])
    expectNear(drawn(back), drawn(doc.pages[1]!.elements))
  })

  it('a group with what PowerPoint groups cannot hold is written as loose shapes', async () => {
    const pair = [rect('a', 0), rect('b', 150)]
    for (const made of [
      group('g', pair, { opacity: 0.5 }),
      group('g', pair, link('g')),
      group('g', [...pair, createTable({ x: 0, y: 0 })]),
      group('g', [...pair, rect('c', 300, 0, { name: '!!c' })]),
      group('g', [...pair, group('h', [rect('c', 300, 0, { animation: { ...fade, order: 1 } })])]),
    ])
      expect(slide((await exportPptx(deck(made))).bytes)).not.toContain('<p:grpSp>')
  })
})
