// SPDX-License-Identifier: Apache-2.0
// A child of a PowerPoint group is read and saved as it is on the slide, with every property its
// type has (docs/spec/pptx-mapping.md, Groups).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  createChart,
  createDocument,
  createImage,
  createLine,
  createPage,
  createShape,
  createText,
  effectsOf,
  NEUTRAL_FILTERS,
  sampleChart,
  type CanvasElement,
  type ChartElement,
  type ElementBase,
  type ImageElement,
  type LineElement,
  type Page,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { groupElements, openPptx, savePptx } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const file = (path: string) => readFileSync(resolve(import.meta.dirname, '../../..', path))
const PNG = `data:image/png;base64,${file('apps/web/public/icon-192.png').toString('base64')}`
const url = { url: 'https://example.com/a' }
const fade = { effect: 'fade', trigger: 'click', duration: 500, delay: 0, order: 1 } as const
const shadow = { x: 4, y: 4, blur: 8, color: '#00000080' }
const effects = {
  glow: [{ color: '#ff0000', size: 8 }],
  softEdge: [6],
  reflection: [{ size: 0.5, distance: 4, transparency: 0.5 }],
}

/** Where an element is, and what it is, are no property to try; the master draws `master`. */
type Place = 'id' | 'type' | 'x' | 'y' | 'width' | 'height' | 'master'
/** Values to try for each property of an element: a new property has to be added here */
type Cases<T> = { [K in Exclude<keyof T, Place>]-?: NonNullable<T[K]>[] }

const base: Cases<ElementBase> = {
  rotation: [30, -100],
  opacity: [0.5],
  poster: [PNG],
  locked: [true],
  hidden: [true],
  name: ['Mine', '!!morph'],
  link: [url, { page: 'p0' }, { show: 'next' }],
  animation: [fade, { ...fade, effect: 'wipe', params: { from: 'top' }, sound: 'pop' }],
  animations: [[{ ...fade, effect: 'zoom', order: 2 }]],
  depth: [0.5],
  // (a title or body in a group, flattened or not, is no placeholder of its slide)
  role: ['caption'],
  reveal: [true],
  section: ['hero'],
  deco: ['ornament'],
  ornamentKind: ['corner'],
  custom: [['fill']],
  layout: [{ width: 'fill' }],
  time: [{ start: 100 }],
  motionBlur: [false],
  responsive: [{ phone: { hidden: true } }],
  chrome: ['status-bar'],
  clipShape: [{ circle: [50, 50, 50] }],
  blend: ['multiply'],
  extensions: [{ mine: 1 }],
}

const dash = [{ preset: 'dash', values: [4, 3] }]
const drawn = {
  strokeKind: ['hand-drawn' as const, 'chalk' as const],
  strokeParams: [{ wobble: 0.5, pressure: 0.5, grain: 0.5, taper: 0.5, segment: 0 }],
  strokePasses: [2 as const],
}

const shape: Cases<ShapeElement> = {
  ...base,
  ...effects,
  ...drawn,
  shapeId: ['circle', 'star5', 'right-arrow', 'pill'],
  path: ['M0 0 L100 0 L50 100 Z'],
  fillRule: ['evenodd'],
  ink: [true],
  adjust: [{ adj: 20000 }],
  fill: [
    'transparent',
    '#11223380',
    {
      type: 'linear',
      angle: 90,
      stops: [
        { color: '#ff0000', offset: 0 },
        { color: '#0000ff', offset: 1 },
      ],
    },
  ],
  fillImage: [
    { src: PNG, mode: 'fill' },
    { src: PNG, mode: 'stretch', transparency: 0.4 },
    { src: PNG, mode: 'tile', tile: { width: 30, height: 30 } },
  ],
  fillPattern: [{ preset: 'pct50', fg: '#112233', bg: '#ffffff' }],
  fillSketch: [{ style: 'hachure' }],
  bevel: [{ width: 6, height: 6, preset: 'circle' }],
  stroke: ['#112233'],
  strokeWidth: [6],
  strokeStyle: ['dashed'],
  strokeDash: dash,
  strokeGradient: [
    {
      type: 'linear',
      angle: 0,
      stops: [
        { color: '#ff0000', offset: 0 },
        { color: '#0000ff', offset: 1 },
      ],
    },
  ],
  strokeCap: ['round'],
  strokeJoin: ['bevel'],
  strokeCompound: ['dbl'],
  strokeFade: [0.5],
  shadow: [shadow, { ...shadow, inner: true }],
  flipH: [true],
  flipV: [true],
  swatch: [{ fill: 'a' }],
  plateCorners: [{ shapeId: 'pill' }],
}

const text: Cases<TextElement> = {
  ...base,
  glow: effects.glow,
  animation: [...base.animation, { ...fade, byParagraph: true }],
  text: ['', 'One\nTwo'],
  paragraphs: [
    [{ runs: [{ text: 'Go ' }, { text: 'there', href: url.url, highlight: '#ffff00' }] }],
    [{ runs: [{ text: 'All', href: url.url }] }],
    [{ runs: [{ text: 'A' }], align: 'right', spaceBefore: 8, level: 1, rtl: true }],
  ],
  calc: [{ formula: '1+1', decimals: 0, prefix: '', suffix: '' }],
  fontFamily: ['Georgia'],
  fontSize: [40],
  fontWeight: [700],
  fontStretch: [75],
  fontVariation: [{ wght: 500 }],
  italic: [true],
  underline: [true],
  strike: [true],
  baseline: ['super'],
  align: ['center'],
  lineHeight: [2],
  letterSpacing: [3],
  color: ['#ff000080'],
  textTransform: ['uppercase'],
  listStyle: ['bullet', 'number'],
  shadow: [shadow],
  backgroundColor: ['#eeeeee'],
  strokeColor: ['#112233'],
  strokeWidth: [2],
  autoHeight: [false],
  autofit: ['shrink'],
  fontScale: [0.8],
  lnSpcReduction: [0.1],
  warp: [{ preset: 'textWave1' }],
  insets: [{ l: 10, t: 10, r: 10, b: 10 }],
  wrap: [false],
  verticalAlign: ['middle'],
  bulletChar: ['–'],
  bulletColor: ['#ff0000'],
  bulletSize: [1.5],
  numberStyle: ['romanLcPeriod'],
  numberStart: [3],
  vertical: ['vert', 'stacked'],
  columns: [2],
  columnGap: [20],
  field: ['slide-number', 'date'],
  fieldType: ['datetime1'],
  // (only a box of the slide itself is a Header and Footer box)
  footer: [],
  // (PowerPoint groups no placeholder)
  placeholder: [],
  navState: [{ style: 'pill' }],
}

const image: Cases<ImageElement> = {
  ...base,
  ...effects,
  src: ['', `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`],
  picture: ['library-1'],
  pictureOrigin: ['mine'],
  alt: ['', 'An icon'],
  zoom: [{ kind: 'slide' }, { kind: 'section', return: true }],
  equation: ['x^2'],
  naturalAspect: [1],
  cropX: [0.2],
  cropY: [0.8],
  cropScale: [2],
  stretch: [{ l: 0.1, t: 0, r: 0.2, b: 0 }],
  radius: [20, 'circle'],
  mask: ['star5', 'blob-1'],
  flipH: [true],
  flipV: [true],
  filters: [{ ...NEUTRAL_FILTERS, grayscale: 100 }],
  recolor: [
    { kind: 'grayscale' },
    { kind: 'duotone', colors: ['#000000', '#ff0000'] },
    { kind: 'biLevel', threshold: 0.5 },
    { kind: 'clrChange', from: '#ffffff', to: '#ff0000', useA: true },
  ],
  shadow: [shadow],
  borderColor: ['#112233'],
  borderWidth: [4],
  generated: [{ kind: 'qr', text: 'a', color: '#000000', background: '#ffffff' }],
  slot: ['picture'],
  living: [],
  pixelated: [true],
  grain: [{ kind: 'film', amount: 0.5, size: 1.5 }],
  assetId: ['a'],
  assetPack: ['a'],
  assetIds: [['a']],
}

const line: Cases<LineElement> = {
  ...base,
  ...drawn,
  glow: effects.glow,
  connector: [
    { kind: 'straight' },
    { kind: 'elbow' },
    { kind: 'curved', vertical: true, flipV: true },
    { kind: 'elbow', end: { id: 'other', site: 1 } },
  ],
  stroke: ['#ff000080'],
  strokeWidth: [8],
  strokeStyle: ['dotted'],
  strokeDash: dash,
  strokeCompound: ['tri'],
  startCap: ['circle'],
  endCap: ['arrow', 'stealth'],
  startCapSize: [{ length: 5, width: 5 }],
  endCapSize: [{ length: 5, width: 5 }],
}

const chart: Cases<ChartElement> = {
  ...base,
  alt: ['', 'Sales by quarter'],
  chart: [
    ...(['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'] as const).map((t) =>
      sampleChart(t),
    ),
    { ...sampleChart('column'), grouping: 'stacked', dataLabels: true, title: 'T', legend: 'top' },
    { ...sampleChart('column'), threeD: true, background: '#eeeeee', color: '#112233' },
    { ...sampleChart('column'), axisTitles: { category: 'C', value: 'V' }, barRadius: 0.2 },
    { ...sampleChart('line'), marker: 'square', lineWidth: 5, gridColor: '#ff0000', fontSize: 20 },
  ],
}

const box = { x: 140, y: 130, width: 200, height: 100 }
const LEAVES: Record<string, [CanvasElement, Record<string, unknown[]>]> = {
  shape: [createShape({ ...box, stroke: '#000000', strokeWidth: 2 }), shape],
  text: [createText({ ...box, text: 'Hello' }), text],
  image: [createImage({ ...box, src: PNG }), image],
  // it ends on the left side of the rectangle beside it
  line: [createLine({ x: 300, y: 130, width: 200, height: 20 }), line],
  chart: [{ ...createChart({ type: 'column' }), ...box }, chart],
}

/** what a property needs beside it to show */
const WITH: Record<string, object> = {
  ink: { path: 'M0 0 L100 100', fill: 'transparent', name: 'Ink 1' },
  zoom: { link: { page: 'p0' } },
  cropX: { cropScale: 2 },
  cropY: { cropScale: 2 },
  borderColor: { borderWidth: 4 },
  borderWidth: { borderColor: '#112233' },
  strokeColor: { strokeWidth: 2 },
  bulletChar: { listStyle: 'bullet' },
  bulletColor: { listStyle: 'bullet' },
  bulletSize: { listStyle: 'bullet' },
  numberStyle: { listStyle: 'number' },
  numberStart: { listStyle: 'number' },
  columnGap: { columns: 2 },
  fontScale: { autofit: 'shrink' },
  startCapSize: { startCap: 'arrow' },
  endCapSize: { endCap: 'arrow' },
}

/** A page for each leaf, with it and a rectangle, and a shape whose effect a click on it starts */
async function deckOf(leaves: CanvasElement[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages = leaves.map((leaf, i) => ({
    ...createPage(),
    id: `p${i}`,
    // no two pages alike: what slides share goes to a master
    elements: [
      createShape({ x: 1500, y: i, animation: { ...fade, order: 9, clickOn: 'leaf' } }),
      createShape({ id: 'corner', x: 0, y: 0, width: 100, height: 100 + i }),
      { ...structuredClone(leaf), id: 'leaf', y: leaf.y + i },
      createShape({ id: 'other', x: 500, y: 100 + i, width: 100, height: 100 }),
    ],
  }))
  return (await exportPptx(doc)).bytes
}

/** The shapes of each slide after the first in a PowerPoint group whose space is the slide's */
async function grouped(bytes: Uint8Array) {
  const opened = await openPptx(bytes, undefined, true)
  for (const [i, slide] of opened.deck.slides.entries())
    groupElements(
      opened,
      i,
      slide.elements.slice(1).map((e) => e.id),
    )
  return savePptx(opened)
}

const membersOf = ({ elements }: Page) => {
  const [, second] = elements
  return elements.length === 2 && second?.type === 'group' ? second.children : elements.slice(1)
}

/** What a file says of each leaf, whether or not it is in a group */
async function read(bytes: Uint8Array) {
  const { doc } = await importPptx(bytes)
  return doc.pages.map((page) => {
    const members = membersOf(page)
    const names = new Map(members.map((m, i) => [m.id, `member ${i}`]))
    const leaf = structuredClone(members.slice(1, -1))
    // a chart's name in its document is a new one each time
    for (const el of leaf) if (el.type === 'chart') delete el.extensions
    return JSON.parse(
      JSON.stringify({ leaf, starts: effectsOf(page.elements[0]!)[0]?.clickOn }, (k, v) =>
        typeof v === 'number'
          ? Math.round(v * 100) / 100
          : k === 'page'
            ? doc.pages.findIndex((p) => p.id === v)
            : k === 'name'
              ? v.replace(/ \d+\b/, '')
              : (names.get(v) ?? (k === 'id' ? undefined : v)),
      ),
    ) as unknown
  })
}

/** The file saved after `edit` of each page's leaf */
async function saved(bytes: Uint8Array, edit: (leaf: CanvasElement, page: number) => object) {
  const opened = await importPptx(bytes)
  // the same id each time, as a drawn line is drawn from it
  const leaves = opened.doc.pages.map((page) => membersOf(page)[1]!.id)
  const { doc, source } = JSON.parse(
    JSON.stringify(opened).replace(
      new RegExp(leaves.join('|'), 'g'),
      (id) => `leaf${leaves.indexOf(id)}`,
    ),
  ) as typeof opened
  const snapshot = structuredClone(doc)
  doc.pages.forEach((page, i) => {
    const members = membersOf(page)
    const names = new Map([
      ['other', members.at(-1)!.id],
      ...doc.pages.map((p, n) => [`p${n}`, p.id] as const),
    ])
    Object.assign(
      members[1]!,
      JSON.parse(JSON.stringify(edit(members[1]!, i)), (_k, v) => names.get(v) ?? v),
    )
  })
  return (await savePptxOnto(doc, { bytes, source, snapshot })).bytes
}

describe.each(Object.entries(LEAVES))('a %s in a PowerPoint group', (_type, [plain, cases]) => {
  const tried = Object.entries(cases).flatMap(([key, values]) =>
    values.map((v) => ({ key, set: { ...WITH[key], [key]: v } })),
  )
  const same = async (inGroup: Uint8Array, alone: Uint8Array) => {
    const [a, b] = [await read(inGroup), await read(alone)]
    const differ = tried.flatMap(({ set }, i) =>
      JSON.stringify(a[i]) === JSON.stringify(b[i]) ? [] : [{ set, inGroup: a[i], alone: b[i] }],
    )
    expect(differ).toEqual([])
  }

  it('is read as on the slide, whatever it has, and keeps it through a later edit', async () => {
    const alone = await deckOf(tried.map((t) => ({ ...plain, ...t.set }) as CanvasElement))
    const inGroup = await grouped(alone)
    await same(inGroup, alone)
    const moved = (el: CanvasElement) => ({ x: el.x + 20, opacity: 0.8 })
    await same(await saved(inGroup, moved), await saved(alone, moved))
  }, 90_000)

  it('is saved as on the slide, whatever it is given', async () => {
    const alone = await deckOf(tried.map(() => plain))
    const given = (_el: CanvasElement, i: number) => tried[i]!.set
    await same(await saved(await grouped(alone), given), await saved(alone, given))
  }, 90_000)
})
