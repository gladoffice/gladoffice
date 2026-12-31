// SPDX-License-Identifier: Apache-2.0
// A copied slide made to fit the deck it is pasted into (docs/spec/ai.md, Slides from another
// deck): scaled as one piece and centred, as PowerPoint's Ensure Fit.
import { Buffer } from 'buffer'
import type { SlideBundle } from '../slide-transfer'
import { patchPictureSrcRect } from '../generate'
import { groupChildSlices } from '../index'
import { coverCrop } from './cover-crop'
import { defaultStyleXml } from './presentation-order'
import { scaleTableGrid } from './table-scale'

type Size = { cx: number; cy: number }
interface Fit {
  from: Size
  to: Size
  s: number
  dx: number
  dy: number
}

/** The lengths and type sizes an element says itself, by DrawingML tag. */
const SIZES: Record<string, string> = {
  rPr: 'sz|spc',
  endParaRPr: 'sz|spc',
  defRPr: 'sz|spc',
  bodyPr: 'lIns|tIns|rIns|bIns|spcCol',
  pPr: 'marL|marR|indent|defTabSz',
  tab: 'pos',
  spcPts: 'val',
  buSzPts: 'val',
  ln: 'w',
  tcPr: 'marL|marR|marT|marB',
  outerShdw: 'blurRad|dist',
  innerShdw: 'blurRad|dist',
  reflection: 'blurRad|dist',
  glow: 'rad',
  softEdge: 'rad',
  blur: 'rad',
  bevelT: 'w|h',
  bevelB: 'w|h',
}

const numbers = (tag: string, names: string, change: (v: number, name: string) => number) =>
  tag.replace(
    new RegExp(`(\\s(${names})=["'])(-?\\d+)(?=["'])`, 'g'),
    (_m, head: string, name: string, v: string) => head + Math.round(change(Number(v), name)),
  )

const sized = (xml: string, s: number) =>
  xml.replace(/<a:(\w+)\s[^>]*>/g, (tag, name: string) => {
    const kind = name.replace(/^lvl\dpPr$/, 'pPr').replace(/^ln(?:[LRTB]|TlToBr|BlToTr)$/, 'ln')
    return Object.hasOwn(SIZES, kind) ? numbers(tag, SIZES[kind]!, (v) => v * s) : tag
  })

const framed = (xfrm: string, off: (v: number, name: string) => number, ext: typeof off) =>
  xfrm
    .replace(/<a:off\b[^>]*>/, (tag) => numbers(tag, 'x|y', off))
    .replace(/<a:ext\b[^>]*>/, (tag) => numbers(tag, 'cx|cy', ext))

/** An element in its new place; what is in a group follows through the group's child space. */
function placed(xml: string, { s, dx, dy }: Fit): string {
  let depth = 0
  return xml.replace(
    /<p:grpSp>|<\/p:grpSp>|<(\w+):(xfrm|spPr|grpSpPr)(?:\s(?:[^>]*[^/>])?)?>[\s\S]*?<\/\1:\2>/g,
    (part, ns: string | undefined, name: string) => {
      if (!ns) {
        depth += part.startsWith('</') ? -1 : 1
        return part
      }
      if (depth !== (name === 'grpSpPr' ? 1 : 0)) return part
      const frame = /<(\w+):xfrm\b[^>]*>[\s\S]*?<\/\1:xfrm>/
      // a 3D model's or zoom's inner frame has its corner in the outer one
      const inner = name === 'spPr' && ns !== 'p'
      return part.replace(frame, (xfrm) =>
        framed(
          xfrm,
          (v, axis) => (inner ? v * s : v * s + (axis === 'x' ? dx : dy)),
          (v) => v * s,
        ),
      )
    },
  )
}

const drawing = (xml: string, s: number) =>
  sized(
    xml.replace(/<(a:xfrm|dsp:txXfrm)\b[^>]*>[\s\S]*?<\/\1>/g, (xfrm) =>
      framed(
        xfrm,
        (v) => v * s,
        (v) => v * s,
      ),
    ),
    s,
  )

/** A picture or box over the whole page, give or take 1 %, over the whole of the new one. */
function pageFilling(xml: string, { from, to }: Fit): string | null {
  const picture = xml.startsWith('<p:pic')
  if (!picture && !(xml.startsWith('<p:sp') && /<a:prstGeom\s[^>]*prst="rect"/.test(xml)))
    return null
  const xfrm = /<a:xfrm\b(?![^>]*\srot=["'](?!0["']))[^>]*>[\s\S]*?<\/a:xfrm>/.exec(xml)?.[0]
  if (!xfrm) return null
  const at: Record<string, number> = {}
  framed(
    xfrm,
    (v, name) => (at[name] = v),
    (v, name) => (at[name] = v),
  )
  const { x = NaN, y = NaN, cx = NaN, cy = NaN } = at
  const near = (start: number, size: number, page: number) =>
    start <= page / 100 && start + size >= page * 0.99
  if (!near(x, cx, from.cx) || !near(y, cy, from.cy)) return null
  const filled = xml.replace(xfrm, () =>
    framed(
      xfrm,
      () => 0,
      (_v, name) => to[name as keyof Size],
    ),
  )
  return picture ? cutToCover(filled, { w: cx, h: cy }, to) : filled
}

/** A picture drawn in a frame of size `was`, cut further to cover one of size `to`. */
function cutToCover(xml: string, was: { w: number; h: number }, to: Size): string {
  const cut = { l: 0, t: 0, r: 0, b: 0 }
  numbers(/<a:srcRect\b[^>]*>/.exec(xml)?.[0] ?? '', 'l|t|r|b', (v, name) => {
    cut[name as keyof typeof cut] = v / 100000
    return v
  })
  const [across, down] = [1 - cut.l - cut.r, 1 - cut.t - cut.b]
  const { l = 0, t = 0, r = 0, b = 0 } = coverCrop(was, to.cx, to.cy)
  return patchPictureSrcRect(xml, {
    l: cut.l + (across * l) / 100000,
    r: cut.r + (across * r) / 100000,
    t: cut.t + (down * t) / 100000,
    b: cut.b + (down * b) / 100000,
  })
}

const defaultSize = (props = '') => /<a:defRPr\s(?:[^>]*\s)?sz=["'](\d+)/.exec(props)?.[1]
const levelSize = (style: string, level: number) =>
  defaultSize(new RegExp(`<a:lvl${level}pPr\\b[\\s\\S]*?</a:lvl${level}pPr>`).exec(style)?.[0])

/**
 * Text outside a placeholder whose size neither it, its paragraph nor its box says is drawn at
 * the deck's default, which nothing scales: it says that size itself.
 */
function withDefaultSizes(xml: string, deckStyle: string): string {
  if (!xml.startsWith('<p:graphicFrame') && xml.includes('<p:ph')) return xml
  return xml.replace(/<(p|a):txBody>[\s\S]*?<\/\1:txBody>/g, (body) => {
    const boxStyle = /<a:lstStyle>[\s\S]*?<\/a:lstStyle>/.exec(body)?.[0] ?? ''
    return body.replace(/<a:p>[\s\S]*?<\/a:p>/g, (paragraph) => {
      const props = /<a:pPr\b(?:[^>]*\/>|[\s\S]*?<\/a:pPr>)/.exec(paragraph)?.[0] ?? ''
      const level = Number(/^<a:pPr\s[^>]*?\blvl=["'](\d)/.exec(props)?.[1] ?? 0) + 1
      if (defaultSize(props) ?? levelSize(boxStyle, level)) return paragraph
      const sz = levelSize(deckStyle, level) ?? 1800
      return paragraph
        .replace(/<a:(?:r|fld\s[^>]*)>(?!\s*<a:rPr\b)/g, '$&<a:rPr/>')
        .replace(/<a:(?:rPr|endParaRPr)\b(?![^>]*\ssz=)/g, (open) => `${open} sz="${sz}"`)
    })
  })
}

/** Motion paths are written in parts of the page. */
function motions(xml: string, { from, to, s }: Fit): string {
  const [fx, fy] = [(s * from.cx) / to.cx, (s * from.cy) / to.cy]
  return xml
    .replace(/(<p:animMotion\b[^>]*\spath=")([^"]*)/g, (_m, head: string, path: string) => {
      let i = 0
      const scaled = path.replace(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g, (v) =>
        String(Number((Number(v) * (i++ % 2 ? fy : fx)).toFixed(6))),
      )
      return head + scaled
    })
    .replace(/<p:rCtr\b[^>]*>/g, (tag) =>
      numbers(tag, 'x|y', (v, name) => v * (name === 'x' ? fx : fy)),
    )
}

/** `deckStyle`: the text defaults for what says no size; absent where they stay the same */
function fitted(xml: string, fit: Fit, deckStyle?: string): string {
  let out = ''
  let end = 0
  // a table in a group is scaled with it
  const [one, scaled] = [
    { cx: 1, cy: 1 },
    { cx: fit.s, cy: fit.s },
  ]
  for (const member of groupChildSlices(xml)) {
    const own = deckStyle === undefined ? member.xml : withDefaultSizes(member.xml, deckStyle)
    const made = pageFilling(own, fit) ?? placed(own, fit)
    // what lies between the members may be ink or another object this model does not read
    out +=
      placed(xml.slice(end, member.start), fit) +
      (own.startsWith('<p:graphicFrame') ? scaleTableGrid(made, one, scaled) : made)
    end = member.end
  }
  return motions(sized(out + placed(xml.slice(end), fit), fit.s), fit)
}

/** `textDefaults`: the source deck's `p:defaultTextStyle`, which text outside a placeholder inherits */
export type CopiedSlide = SlideBundle & { readonly textDefaults?: string }

/**
 * The bundle for a deck with slides of size `to`. Its own master and layouts, which come
 * along with its source formatting (`keepSource`), are fitted the same way each time, so a second
 * slide finds them.
 */
export function fitBundle(
  bundle: CopiedSlide,
  to: Size,
  presentationXml: string,
  keepSource?: boolean,
): SlideBundle {
  const from = bundle.slideSize
  if (!from || (from.cx === to.cx && from.cy === to.cy)) return bundle
  const s = Math.min(to.cx / from.cx, to.cy / from.cy)
  const fit = { from, to, s, dx: (to.cx - from.cx * s) / 2, dy: (to.cy - from.cy * s) / 2 }
  const { chain } = bundle
  const deckStyle =
    keepSource && chain
      ? (bundle.textDefaults ?? '')
      : s === 1
        ? undefined
        : (defaultStyleXml(presentationXml) ?? '')
  const within = (parts: SlideBundle['parts'], of: RegExp, change: (xml: string) => string) =>
    Object.fromEntries(
      Object.entries(parts).map(([path, data]) => [
        path,
        of.test(path)
          ? Buffer.from(change(Buffer.from(data, 'base64').toString('utf8'))).toString('base64')
          : data,
      ]),
    )
  return {
    ...bundle,
    slideXml: fitted(bundle.slideXml, fit, deckStyle),
    // SmartArt is drawn from its picture of shapes, in lengths of the slide; a chart says its type sizes
    parts: within(bundle.parts, /^ppt\/(?:diagrams\/drawing|charts\/chart)[^/]*\.xml$/, (xml) =>
      drawing(xml, s),
    ),
    ...(chain && {
      chain: {
        ...chain,
        parts: within(chain.parts, /^ppt\/slide(?:Layout|Master)s\/[^/]+\.xml$/, (xml) =>
          fitted(xml, fit, deckStyle),
        ),
      },
    }),
  }
}
