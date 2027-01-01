// SPDX-License-Identifier: Apache-2.0
// A deck as a one-page website (docs/spec/conversions.md, 14): what each slide says, by role,
// in the sections of a responsive page, in the deck's colours and fonts. No AI, no browser.
import type { SectionKind } from '../roles'
import type {
  ArtboardDocument,
  AutoLayout,
  CanvasElement,
  ElementLink,
  GroupElement,
  ImageElement,
  LayoutChild,
  LayoutOverride,
  Page,
  ShapeElement,
  TextElement,
} from '../types'
import { cornerRadiusOf, setCornerRadius } from '../components/responsive/frame'
import { coverCrop } from '../keep/fill'
import { cutChildren, estimateTextHeight, lineWidths, type RNode } from '../layout/cut'
import { documentText, isRtlDocument } from '../layout/direction'
import { relayoutPage } from '../layout/resolve'
import { documentLanguage } from '../template-rules/detect-lang.mjs'
import { scaleRunSizes } from '../text/runs'
import { contrastRatio, firstColour } from '../utils/color'
import { cropGeometry } from '../utils/crop'
import { createDocument, createGroup, createPage, createShape, createText } from '../utils/factory'
import { rectsIntersect } from '../utils/geometry'
import { uid } from '../utils/id'
import { hrefLink } from '../utils/links'
import { scaleInternals, scaleParagraphs } from '../utils/resize'
import { scaleTable } from '../utils/table'
import { readSlide, repeatedTexts, shownPages, words, type Content, type Slide } from './deck-read'
import { neededContrast } from './role-styles'

const WIDTH = 1440
const SIDE = 120
const CONTENT = WIDTH - 2 * SIDE
/** the longest line of running text, px */
const MEASURE = 760
const TALLEST = 600
const CHART_TEXT = 15

/** the type of the site: px on the desktop and on a phone */
const TYPE = {
  hero: [68, 40],
  chapter: [56, 36],
  title: [42, 30],
  quote: [36, 25],
  stat: [56, 44],
  heading: [24, 21],
  subtitle: [22, 19],
  body: [18, 17],
  small: [15, 14],
} as const
type Size = keyof typeof TYPE

const SIZE_OF: Partial<Record<string, Size>> = {
  title: 'heading',
  heading: 'heading',
  name: 'heading',
  price: 'heading',
  quote: 'quote',
  stat: 'stat',
  subtitle: 'body',
  lead: 'body',
  body: 'body',
  list: 'body',
  cta: 'body',
  contact: 'body',
  attribution: 'body',
  eyebrow: 'small',
  caption: 'small',
  'stat-label': 'small',
  'role-title': 'small',
  date: 'small',
  time: 'small',
  tag: 'small',
}

/** what the whole site shares */
interface Look {
  /** a slide's px in the site's */
  scale: number
  /** the deck's usual size of running text */
  text: number
  inks: string[]
  /** the sections by the id of their slide, for the links between slides */
  sections: Map<string, string>
  rtl: boolean
  page: string
}

/** where a text stands: the colour under it, and whether it is centred there */
interface Place {
  ground: string
  centred?: boolean
}

interface NavLink {
  id: string
  title: string
  chapter: boolean
}

/** a frame's height before it is laid out: what lies behind its content is drawn on it */
const HEIGHT = 400
const NONE = { t: 0, r: 0, b: 0, l: 0 }
const sides = (y: number, x: number) => ({ t: y, r: x, b: y, l: x })

function frame(
  children: CanvasElement[],
  layout: Partial<AutoLayout>,
  tablet?: LayoutOverride,
  phone?: LayoutOverride,
): GroupElement {
  return {
    ...createGroup({ children, x: 0, y: 0, width: CONTENT, height: HEIGHT }),
    layout: { width: 'fill', height: 'hug' },
    autoLayout: {
      direction: 'column',
      gap: 24,
      padding: NONE,
      align: 'stretch',
      justify: 'start',
      ...layout,
    },
    ...(tablet || phone
      ? { responsive: { ...(tablet ? { tablet } : {}), ...(phone ? { phone } : {}) } }
      : {}),
  }
}

const STRETCHED: LayoutChild = {
  absolute: true,
  constraints: { h: 'left-right', v: 'top-bottom' },
}

const SLIDE_ONLY = [
  'animation',
  'animations',
  'time',
  'depth',
  'layout',
  'responsive',
  'custom',
  'master',
  'link',
] as const

/** a link to a slide goes to its section; a step of the show leads nowhere */
function linkOf(link: ElementLink, look: Look): ElementLink | undefined {
  if ('url' in link) return link
  const element = 'page' in link && look.sections.get(link.page)
  return element ? { page: look.page, element } : undefined
}

/** an element without its place, motion and old layout */
function bare<T extends CanvasElement>(el: T, look: Look): T {
  const out = structuredClone(el)
  const strip = (part: CanvasElement) => {
    const link = part.link && linkOf(part.link, look)
    for (const key of SLIDE_ONLY) delete part[key]
    if (link) part.link = link
    if (part.type === 'group') part.children.forEach(strip)
  }
  strip(out)
  return Object.assign(out, { id: uid(), x: 0, y: 0 })
}

/** a picture as wide as its column and no taller than `TALLEST`, uncropped */
function picture(el: ImageElement, look: Look): ImageElement {
  const k = look.scale
  const out = bare(el, look)
  // a slight tilt is a slide's charm; in a column it runs into its neighbours
  if (Math.cos((el.rotation * Math.PI) / 180) > Math.SQRT1_2) out.rotation = 0
  if (out.stretch) {
    // a flow keeps a picture's cover crop, not PowerPoint's
    const { imgW, imgH, left, top } = cropGeometry(el)
    const focus = { x: (el.width / 2 - left) / imgW, y: (el.height / 2 - top) / imgH }
    const zoom = Math.max(1, Math.min(imgW / el.width, imgH / el.height))
    delete out.stretch
    Object.assign(out, coverCrop(el, imgW / imgH, focus, zoom), { cropScale: zoom })
  }
  scaleInternals(out, k)
  out.width = el.width * k
  out.height = el.height * k
  out.layout =
    out.width < 160 && out.height < 160
      ? { height: 'ratio' }
      : {
          width: 'fill',
          height: 'ratio',
          maxWidth: Math.round(
            Math.min((TALLEST * el.width) / Math.max(1, el.height), out.width * 1.3),
          ),
        }
  return out
}

const BOX_ONLY = [
  'insets',
  'autofit',
  'fontScale',
  'lnSpcReduction',
  'warp',
  'vertical',
  'wrap',
  'verticalAlign',
  'columns',
  'columnGap',
  'placeholder',
  'backgroundColor',
] as const

/** a deck's text in the site's type, readable where it stands */
function text(el: TextElement, size: Size, at: Place, look: Look): TextElement {
  const [desktop, phone] = TYPE[size]
  const display = desktop > 30
  const out = bare(el, look)
  for (const key of BOX_ONLY) delete out[key]
  scaleParagraphs(out, desktop / el.fontSize)
  scaleRunSizes(out, 1, 12)
  // words lead to a page only, not to a section: the whole text does, when they name one slide
  const inside = (out.paragraphs?.flatMap((p) => p.runs) ?? []).filter(
    (run) => run.href && !('url' in (hrefLink(run.href) ?? {})),
  )
  const [target, ...others] = new Set(inside.map((run) => run.href))
  const to = others.length || out.link ? undefined : hrefLink(target)
  const link = to && linkOf(to, look)
  if (link) out.link = link
  for (const run of inside) {
    delete run.href
    // what leads nowhere does not look like a link
    if (!link) for (const key of ['color', 'underline'] as const) delete run[key]
  }
  // the lines of a list stand by the box: a paragraph's own side was the slide's
  for (const p of out.paragraphs ?? []) {
    delete p.inherited
    delete p.align
    if (p.rtl) p.align = 'right'
    if (p.spaceBefore) p.spaceBefore = Math.min(p.spaceBefore, desktop / 2)
    if (p.spaceAfter) p.spaceAfter = Math.min(p.spaceAfter, desktop / 2)
  }
  Object.assign(out, {
    fontSize: desktop,
    rotation: 0,
    opacity: 1,
    autoHeight: true,
    align: at.centred ? 'center' : look.rtl ? 'right' : 'left',
    lineHeight: display ? Math.min(1.2, Math.max(1, el.lineHeight)) : 1.5,
    width: display ? 1000 : MEASURE,
    // a line limit would hold a centred text at the left
    layout: {
      width: 'fill',
      height: 'hug',
      ...(at.centred ? {} : { maxWidth: display ? 1000 : MEASURE }),
    },
    ...(phone === desktop ? {} : { responsive: { phone: { fontSize: phone } } }),
  })
  const ink = (color: string) =>
    contrastRatio(color, at.ground) >= neededContrast(out)
      ? color
      : look.inks.reduce((a, b) =>
          contrastRatio(b, at.ground) > contrastRatio(a, at.ground) ? b : a,
        )
  out.color = ink(el.color)
  for (const p of out.paragraphs ?? [])
    for (const run of [...p.runs, p.marker])
      // a highlight is its own ground
      if (run?.color && !run.highlight) run.color = ink(run.color)
  return out
}

/** the site's size of a slide's text: its role's, else by how it stands against running text */
function sizeOf(el: TextElement, look: Look): Size {
  const own = el.role && SIZE_OF[el.role]
  const ratio = el.fontSize / look.text
  const length = words(el.text).length
  if (ratio >= 1.7 && length <= 12 && (own === 'stat' || /\d/.test(el.text))) return 'stat'
  if (own) return own === 'stat' ? 'heading' : own
  if (length <= 60 && (ratio >= 1.2 || el.fontWeight >= 600)) return 'heading'
  return ratio < 0.75 ? 'small' : 'body'
}

type Part = Content & Pick<Slide, 'items'>

const lineWidth = (el: TextElement) => Math.max(0, ...lineWidths(el, el.fontSize))

function laid(part: Part, at: Place, look: Look): CanvasElement[] {
  // a picture without a role would be decoration to the cut, and one its caption touches left out;
  // one over a card's edge counts as inside the card it covers most, else that were decoration
  const shown = part.body.map((el) => {
    if (el.type !== 'image') return el
    const [inside] = part.panels
      .filter((card) => rectsIntersect(card, el))
      .map((card) => {
        const [x, y] = [Math.max(el.x, card.x), Math.max(el.y, card.y)]
        const width = Math.min(el.x + el.width, card.x + card.width) - x
        return { x, y, width, height: Math.min(el.y + el.height, card.y + card.height) - y }
      })
      .sort((a, b) => b.width * b.height - a.width * a.height)
    return { ...el, role: el.role ?? 'picture', ...inside }
  })
  const all = [...part.panels, ...shown]
  // a note right across the slide's foot belongs to all of its columns
  const last = part.body.reduce<CanvasElement | null>((a, b) => (a && a.y > b.y ? a : b), null)
  const rest = all.filter((el) => el !== last)
  const wide = Math.max(...all.map((el) => el.x + el.width)) - Math.min(...all.map((el) => el.x))
  const foot =
    last?.type === 'text' &&
    rest.length > 1 &&
    last.width > wide * 0.6 &&
    rest.every((el) => (el.type === 'text' ? el.y < last.y - 4 : el.y + el.height <= last.y + 4))
  if (!foot) return build(cutChildren(all).node, part, at, look)
  return [...build(cutChildren(rest).node, part, at, look), ...leaf(last, at, look)]
}

/** the content of a slide as it is laid out there: columns, cards and stacks */
function build(node: RNode, slide: Part, at: Place, look: Look): CanvasElement[] {
  const find = (id: string) => [...slide.body, ...slide.panels].find((el) => el.id === id)
  const leafOf = (el: CanvasElement | undefined): CanvasElement[] => {
    const item = el && slide.items.get(el.id)
    return item
      ? [frame(laid({ ...item, items: slide.items }, at, look), { gap: 12 })]
      : leaf(el, at, look)
  }
  switch (node.kind) {
    case 'leaf':
    case 'group':
      return leafOf(find(node.id))
    case 'canvas':
      // boxes over one another: each on its own, in reading order
      return node.ids
        .flatMap((id) => find(id) ?? [])
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .flatMap(leafOf)
    case 'rows':
      return columnsOf(node.children, slide).flatMap((child) => build(child, slide, at, look))
    case 'cols': {
      const flat = node.children.flatMap((c) => (c.kind === 'cols' ? c.children : [c]))
      const rows = rowsOf(flat, slide)
      if (rows) return build(rows, slide, at, look)
      return columns(node.children, slide, at, look)
    }
    case 'box': {
      const panel = find(node.id)
      return panel?.type === 'shape'
        ? [card(panel, node.inner, slide, at, look)]
        : [...leafOf(panel), ...build(node.inner, slide, at, look)]
    }
  }
}

function card(panel: ShapeElement, inner: RNode, slide: Part, at: Place, look: Look): GroupElement {
  const fill = firstColour(panel.fill)
  const clear = !fill || fill === 'transparent' || panel.opacity < 0.5
  const under = bare(panel, look)
  scaleInternals(under, look.scale)
  Object.assign(under, {
    width: CONTENT,
    height: HEIGHT,
    rotation: 0,
    layout: STRETCHED,
  })
  delete under.path
  setCornerRadius(under, Math.min(24, (cornerRadiusOf(panel) ?? 0) * look.scale))
  const out = frame(
    [under, ...build(inner, slide, clear ? at : { ...at, ground: fill }, look)],
    { gap: 12, padding: sides(28, 28) },
    undefined,
    { autoLayout: { padding: sides(22, 20) } },
  )
  // a card is about as wide as it was; in a row of cards it takes its share (`columns`)
  out.layout = {
    ...out.layout,
    maxWidth: Math.max(360, Math.round(panel.width * look.scale * 1.2)),
  }
  return out
}

const GAP = 28

/** side by side on a wide screen, under each other on a phone */
const row = (children: CanvasElement[], layout: Partial<AutoLayout>) =>
  frame(children, { direction: 'row', ...layout }, undefined, STACKED)

const STACKED: LayoutOverride = {
  autoLayout: { direction: 'column', gap: 24, wrap: false, align: 'stretch' },
}

/** what a part is, to tell a list's entries from the parts of one entry */
function makeOf(node: RNode, slide: Part): string {
  const el =
    'id' in node ? [...slide.body, ...slide.panels].find((o) => o.id === node.id) : undefined
  if (el?.type === 'text')
    return `text${Math.round(el.fontSize)}${el.fontWeight >= 600 ? 'bold' : ''}${el.listStyle ? 'list' : ''}`
  if (el) return el.type
  return 'children' in node ? node.children.map((c) => makeOf(c, slide)).join() : node.kind
}

const joined = (kind: 'rows' | 'cols', children: RNode[]): RNode => ({
  kind,
  box: children[0]!.box,
  children,
})

/** the same thing several times below one another, read by columns: its rows instead */
function rowsOf(parts: RNode[], slide: Part): RNode | undefined {
  const list = parts.map((part) => (part.kind === 'rows' ? part.children : [part]))
  const gaps: { y: number; gap: number }[] = []
  let end = Infinity
  for (const { box } of list.flat().sort((a, b) => a.box.y - b.box.y)) {
    if (box.y > end - 4) gaps.push({ y: end, gap: box.y - end })
    end = Math.max(end === Infinity ? 0 : end, box.y + box.h)
  }
  gaps.sort((a, b) => b.gap - a.gap)
  for (let n = 1; n <= gaps.length; n++) {
    const cuts = gaps
      .slice(0, n)
      .map(({ y }) => y)
      .sort((a, b) => a - b)
    const bandOf = ({ box }: RNode) => cuts.filter((y) => box.y + box.h > y + 1).length
    const bands = [0, ...cuts].map((_, i) => list.map((col) => col.filter((c) => bandOf(c) === i)))
    const made = bands.map((band) =>
      band.map((col) => col.map((c) => makeOf(c, slide)).join()).join('|'),
    )
    if (made.every((m) => m === made[0]) && bands[0]!.every((col) => col.length))
      return joined(
        'rows',
        bands.map((band) =>
          joined(
            'cols',
            band.map((children, i) => ({ kind: 'rows', box: parts[i]!.box, children })),
          ),
        ),
      )
  }
  return undefined
}

/** columns whose numbers, headings and texts each make a row, read by rows: its columns instead */
function columnsOf(rows: RNode[], slide: Part): RNode[] {
  const out: RNode[] = []
  for (let i = 0; i < rows.length;) {
    const first = rows[i]!
    const run = first.kind === 'cols' ? [first] : []
    for (
      let next = rows[i + run.length];
      run.length && next?.kind === 'cols';
      next = rows[i + run.length]
    ) {
      const aligned =
        next.children.length === run[0]!.children.length &&
        next.children.every((c, k) => Math.abs(c.box.x - run[0]!.children[k]!.box.x) < 60)
      if (!aligned) break
      run.push(next)
    }
    const makes = run.map((row) => new Set(row.children.map((c) => makeOf(c, slide))))
    const parts =
      run.length > 1 &&
      makes.every((make) => make.size === 1) &&
      new Set(makes.map((make) => [...make][0])).size === run.length
    if (parts)
      out.push(
        joined(
          'cols',
          run[0]!.children.map((_, k) =>
            joined(
              'rows',
              run.map((r) => r.children[k]!),
            ),
          ),
        ),
      )
    else out.push(...rows.slice(i, i + Math.max(1, run.length)))
    i += Math.max(1, run.length)
  }
  return out
}

function columns(parts: RNode[], slide: Part, at: Place, look: Look): CanvasElement[] {
  const cells = parts
    .map((part) => ({ box: part.box, els: build(part, slide, at, look) }))
    .filter(({ els }) => els.length)
  if (cells.length < 2) return cells.flatMap(({ els }) => els)
  const n = cells.length
  const widest = Math.max(...cells.map(({ box }) => box.w))
  // a number or an icon before its text stays beside it on a phone
  const lead = n === 2 && cells[0]!.box.w < widest * 0.2
  const even = !lead && cells.every(({ box }) => box.w > widest * 0.6)
  const perLine = n <= 4 ? n : n <= 6 ? 3 : 4
  const children = cells.map(({ box, els }, i): CanvasElement => {
    const cell = els.length === 1 ? els[0]! : frame(els, { gap: 12 })
    if (lead && !i) {
      if (cell.type === 'text') cell.width = lineWidth(cell) * 1.2 + 8
      else if (cell.type === 'group') cell.width = box.w * look.scale
      cell.layout = { ...cell.layout, width: cell.type === 'text' ? 'hug' : 'fixed' }
      return cell
    }
    if (cell.type === 'group' && cell.autoLayout && !cell.autoLayout.swipe)
      delete cell.layout?.maxWidth
    cell.layout = { ...cell.layout, width: 'fill', grow: even ? 1 : Math.round(box.w) }
    if (even && n > 2) {
      if (n > 4) cell.layout.minWidth = Math.floor(CONTENT / perLine) - 60
      const { tablet, phone } = cell.responsive ?? {}
      cell.responsive = {
        tablet: { ...tablet, layout: { minWidth: 300 } },
        phone: { ...phone, layout: { minWidth: 0 } },
      }
    }
    return cell
  })
  const boxed = children.every((c) => c.type === 'group')
  return [
    frame(
      children,
      {
        direction: 'row',
        gap: lead ? 20 : GAP,
        align: boxed ? 'stretch' : 'start',
        ...(n > 4 ? { wrap: true } : {}),
      },
      even && n > 2 ? { autoLayout: { wrap: true } } : undefined,
      lead ? undefined : STACKED,
    ),
  ]
}

function leaf(el: CanvasElement | undefined, at: Place, look: Look): CanvasElement[] {
  if (!el || el.type === 'shape') return []
  if (el.type === 'text') {
    // an agenda: each line leads to its own section
    const lines = el.paragraphs ?? []
    if (lines.length > 1 && lines.every((p) => p.runs.some((run) => run.href?.startsWith('page:'))))
      return [
        frame(
          lines.map((p) => {
            const line = { ...el, text: p.runs.map((run) => run.text).join(''), paragraphs: [p] }
            return text(line, sizeOf(line, look), at, look)
          }),
          { gap: 8 },
        ),
      ]
    return [text(el, sizeOf(el, look), at, look)]
  }
  if (el.type === 'image') return [picture(el, look)]
  const out = bare(el, look)
  // a table's text at the size of the site's
  const k = el.type === 'table' ? Math.min(1.2, TYPE.body[0] / el.fontSize) : look.scale
  scaleInternals(out, k)
  // a chart is drawn again at every width: its text must suit a phone's
  if (out.type === 'chart')
    out.chart.fontSize = Math.min(CHART_TEXT, out.chart.fontSize ?? CHART_TEXT)
  out.width = el.width * k
  out.height = el.height * k
  if (out.type === 'table') {
    // a table alone on its slide takes the width of the content
    if (el.width * look.scale > CONTENT * 0.6) out.width = CONTENT
    scaleTable(out, out.width, out.height)
  }
  const size = { x: 0, y: 0, width: out.width, height: out.height }
  const whole = out.type === 'table' ? createGroup({ children: [out], ...size }) : out
  if (whole.type === 'group' && !whole.honeycomb) whole.scaleContent = true
  whole.layout = {
    width: 'fill',
    height: 'ratio',
    maxWidth: Math.round(whole.type === 'group' ? out.width : CONTENT),
  }
  // a drawing too small to read at a phone's width scrolls sideways there
  const least = Math.round(out.width * 0.6)
  if (whole.type !== 'group' || least < 360) return [whole]
  whole.responsive = { phone: { layout: { minWidth: least } } }
  return [frame([whole], { direction: 'row' }, undefined, { autoLayout: { swipe: true } })]
}

/** a title on one line, short enough for a link */
function label(title: string): string {
  // a sign of Chinese or Japanese is as wide as two letters
  const line = words(title)
  const most = /[\u2e80-\u9fff\uac00-\ud7af]/.test(line) ? 16 : 32
  return line.length <= most ? line : `${line.slice(0, most - 1).replace(/\s+\S*$/, '')}…`
}

/** "(2)", "(1/3)" or "(cont.)" after the title of a slide that goes on */
const CONTINUED = /\s*\((?:cont[^)]*|\d+(?:\/\d+)?)\)$/i

/** The one-page site of a deck, a section a slide; `notes` puts each slide's notes under it. */
export function deckSite(deck: ArtboardDocument, notes = false): ArtboardDocument {
  const shown = shownPages(deck, notes)
  const size = { width: deck.width, height: deck.height }
  const repeated = repeatedTexts(shown, deck.height)
  const slides = shown.map((page, i) => readSlide(page, size, i, shown.length, repeated))
  const page = createPage(slides[1]?.background ?? slides[0]?.background)
  const look = lookOf(slides, WIDTH / deck.width, page.id, isRtlDocument(deck))
  const links: NavLink[] = []
  const bands: GroupElement[] = []
  let last = ''
  slides.forEach((slide, i) => {
    const title = words(slide.head.title?.text ?? '').replace(CONTINUED, '')
    const goesOn = !!title && title === last
    if (goesOn) delete slide.head.title
    const band = section(slide, i, look)
    if (!band) return
    band.id = look.sections.get(slide.page.id)!
    if (title && !goesOn && i)
      links.push({ id: band.id, title: label(title), chapter: slide.role === 'section' })
    if (title) last = title
    bands.push(band)
  })
  const first = slides[0]?.head.title
  const name = label(first?.text ?? deck.name)
  if (links.length && bands.length) bands.unshift(header(name, links, page, bands[0]!, first, look))
  Object.assign(page, {
    elements: bands,
    name,
    role: 'home',
    autoLayout: { direction: 'column', gap: 0, padding: NONE, align: 'stretch', justify: 'start' },
  } satisfies Partial<Page>)
  return {
    ...createDocument({ name: deck.name, width: WIDTH, height: 900 }),
    kind: 'site',
    ...(deck.theme ? { theme: deck.theme } : {}),
    ...(deck.info ? { info: deck.info } : {}),
    ...(deck.fonts ? { fonts: deck.fonts } : {}),
    site: { lang: documentLanguage(documentText(deck), 'en').lang },
    pages: [
      relayoutPage(page, WIDTH, roomyHeight, {
        designWidth: WIDTH,
        rtl: look.rtl,
      }),
    ],
  }
}

/** bold letters are about an eighth wider than the estimate's: a title is never cut short of a line */
const roomyHeight: typeof estimateTextHeight = (el, width, size) =>
  estimateTextHeight(el, el.fontWeight >= 600 ? width / 1.12 : width, size)

function lookOf(slides: Slide[], scale: number, page: string, rtl: boolean): Look {
  const inks = new Set<string>()
  const lengths = new Map<number, number>()
  for (const slide of slides) {
    for (const el of Object.values(slide.head)) inks.add(el.color)
    for (const el of [slide, ...slide.items.values()].flatMap((part) => part.body))
      if (el.type === 'text') {
        inks.add(el.color)
        lengths.set(el.fontSize, (lengths.get(el.fontSize) ?? 0) + el.text.length)
      }
  }
  const [usual] = [...lengths].sort((a, b) => b[1] - a[1])
  return {
    scale,
    text: usual?.[0] ?? 28 / scale,
    inks: [...inks, '#ffffff', '#111111'],
    sections: new Map(slides.map((slide) => [slide.page.id, uid()])),
    page,
    rtl,
  }
}

const KIND_OF: Partial<Record<string, SectionKind>> = { quote: 'testimonial', team: 'team' }

/** One slide as a section: its heading, then its content; a cover and a chapter larger. */
function section(slide: Slide, index: number, look: Look): GroupElement | null {
  const { title, eyebrow, subtitle } = slide.head
  const hero = index === 0
  const chapter = !hero && !slide.body.length && !!title
  const lead = title ?? slide.body.find((el): el is TextElement => el.type === 'text')
  // on a picture the words stand on a veil, dark under light words and light under dark ones
  const veil = lead && contrastRatio(lead.color, '#000000') < 6 ? '#ffffff' : '#101010'
  const at: Place = {
    ground: slide.picture ? veil : firstColour(slide.background),
    centred:
      (hero || chapter || slide.role === 'quote') &&
      lead?.align === 'center' &&
      slide.body.every((el) => el.type !== 'text' || (!el.listStyle && el.text.length < 200)) &&
      !slide.panels.length,
  }
  const head: CanvasElement[] = []
  if (eyebrow) head.push(text(eyebrow, 'small', at, look))
  if (title) head.push(text(title, hero ? 'hero' : chapter ? 'chapter' : 'title', at, look))
  if (subtitle) head.push(text(subtitle, 'subtitle', at, look))
  const align = at.centred ? 'center' : 'start'
  const flow: CanvasElement[] = head.length ? [frame(head, { gap: 16, align })] : []
  const beside = title && besideTitle(title, slide, hero)
  if (beside) {
    const { el, right, main, side, below } = beside
    const put = (part: Content) =>
      part.body.length ? laid({ ...part, items: slide.items }, at, look) : []
    const words = frame([...flow, ...put(main)], { gap: 28 })
    const [picture] = leaf(el, at, look)
    const art = side.body.length ? frame([picture!, ...put(side)], { gap: 12 }) : picture!
    const pair = right ? [words, art] : [art, words]
    for (const one of pair)
      one.layout = { ...one.layout, width: 'fill', grow: one === words ? 55 : 45 }
    flow.splice(0, 1, row(pair, { gap: 56, align: 'center' }), ...put(below))
  } else if (slide.body.length) flow.push(...laid(slide, at, look))
  const said = slide.page.notes?.trim()
  if (said) {
    const { fontFamily = 'Inter', color = look.inks[0]! } = lead ?? {}
    flow.push(text(createText({ text: said, fontFamily, color }), 'small', at, look))
  }
  if (!flow.length && !slide.picture) return null
  const y = hero ? 120 : chapter ? 110 : 84
  const band = frame(
    [...backdrop(slide, veil, flow.length > 0, look), ...flow],
    { gap: 40, padding: sides(y, SIDE), align: at.centred ? 'center' : 'stretch' },
    { autoLayout: { padding: sides(64, 40) } },
    { autoLayout: { padding: sides(hero ? 64 : 48, 20), gap: 28 } },
  )
  const kind = hero ? 'hero' : KIND_OF[slide.role ?? '']
  return Object.assign(band, { width: WIDTH, role: 'section' }, kind ? { section: kind } : {})
}

/** a picture that stands beside the title, with what is under it: the words then share its row */
function besideTitle(title: TextElement, slide: Slide, hero: boolean) {
  const end = title.x + Math.min(title.width, lineWidth(title))
  const pictures = slide.body.filter((el): el is ImageElement => el.type === 'image')
  const [el] = pictures
  if (!el || pictures.length > 1 || el.width * el.height < 4 * title.fontSize ** 2) return undefined
  const right = el.x > title.x
  const level = hero || (el.y < title.y + title.height && el.y + el.height > title.y)
  if (!level || !(right ? end <= el.x + el.width * 0.1 : el.x + el.width <= title.x + 20))
    return undefined
  const none: Content = { body: [], panels: [] }
  const others = [...slide.body, ...slide.panels].filter((o) => o !== el)
  const parted = (apart: (o: CanvasElement) => boolean): [Content, Content] => {
    const of = (yes: boolean) => ({
      body: slide.body.filter((o) => o !== el && apart(o) === yes),
      panels: slide.panels.filter((o) => apart(o) === yes),
    })
    return [of(false), of(true)]
  }
  const inPictures = (o: CanvasElement) => {
    const middle = o.x + (o.type === 'text' ? Math.min(o.width, lineWidth(o)) : o.width) / 2
    return right ? middle >= el.x : middle <= el.x + el.width
  }
  // what is all under the picture and as wide as the slide goes below both
  if (
    others.every((o) => o.y >= el.y + el.height - 20) &&
    others.some(inPictures) &&
    !others.every(inPictures)
  )
    return {
      el,
      right,
      main: none,
      side: none,
      below: { body: slide.body.filter((o) => o !== el), panels: slide.panels },
    }
  const [main, side] = parted(inPictures)
  const clear = side.body.every(
    (o) => o.type === 'text' && o.y >= el.y + el.height - 20 && o.width < el.width * 1.3,
  )
  return clear && !side.panels.length ? { el, right, main, side, below: none } : undefined
}

/** a section's own colour, or the slide's full picture, veiled under words */
function backdrop(slide: Slide, veil: string, worded: boolean, look: Look): CanvasElement[] {
  const place = { x: 0, y: 0, width: WIDTH, height: HEIGHT, layout: STRETCHED }
  if (!slide.picture) return [createShape({ ...place, fill: slide.background })]
  return [
    { ...bare(slide.picture, look), ...place },
    ...(worded ? [createShape({ ...place, fill: veil, opacity: 0.6 })] : []),
  ]
}

/** the name and the sections' links; those with no room are in the menu of a narrow screen */
function header(
  name: string,
  links: NavLink[],
  page: Page,
  first: GroupElement,
  face: TextElement | undefined,
  look: Look,
): GroupElement {
  const under = first.children[0]!
  const fill = under.type === 'shape' ? under.fill : page.background
  const at = { ground: firstColour(fill) }
  const { fontFamily = 'Inter', color = '#111111' } = face ?? {}
  const word = (value: string, size: Size, extra: Partial<TextElement>) => {
    const el = text(createText({ text: value, fontFamily, color, ...extra }), size, at, look)
    el.width = lineWidth(el) * 1.15 + 8
    el.layout = { width: 'hug', height: 'hug' }
    return el
  }
  const brand = word(name, 'body', { role: 'brand', fontWeight: 700 })
  const chapters = links.filter((link) => link.chapter)
  const top = chapters.length > 1 ? chapters : links
  let room = CONTENT - brand.width - 60
  const items = links.map((link) => {
    const el = word(link.title, 'small', { role: 'nav' })
    el.link = { page: page.id, element: link.id }
    if (top.includes(link)) room -= el.width + GAP
    if (!top.includes(link) || room < 0) {
      el.hidden = true
      el.responsive = { ...el.responsive, tablet: { hidden: false } }
    }
    return el
  })
  const nav = frame(items, { direction: 'row', gap: GAP, align: 'center' }, { collapse: true })
  nav.layout = { width: 'hug', height: 'hug' }
  const bar = frame(
    [
      createShape({ x: 0, y: 0, width: WIDTH, height: HEIGHT, fill: at.ground, layout: STRETCHED }),
      brand,
      nav,
    ],
    {
      direction: 'row',
      gap: 40,
      align: 'center',
      justify: 'space-between',
      padding: sides(20, SIDE),
    },
    { autoLayout: { padding: sides(14, 40) } },
    { autoLayout: { padding: sides(12, 20) } },
  )
  bar.layout = { ...bar.layout, pin: 'top' }
  return Object.assign(bar, { width: WIDTH, role: 'section', section: 'nav' } as const)
}
