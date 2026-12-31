// SPDX-License-Identifier: Apache-2.0
// A copied slide made to fit the deck it is pasted into (docs/spec/ai.md, Slides from another
// deck): scaled as one piece and centred, as PowerPoint's Ensure Fit.
import { Buffer } from 'buffer'
import type { SlideBundle } from '../slide-transfer'
import { patchPictureSrcRect } from '../generate'
import { groupChildSlices } from '../index'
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
  const xfrm = /<a:xfrm\b(?![^>]*\srot=)[^>]*>[\s\S]*?<\/a:xfrm>/.exec(xml)?.[0]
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
  return picture ? cutToShape(filled, (to.cx / to.cy) * (from.cy / from.cx)) : filled
}

/** A picture's crop, cut evenly at two more sides for a frame `k` times as wide for its height. */
function cutToShape(xml: string, k: number): string {
  const cut = { l: 0, t: 0, r: 0, b: 0 }
  numbers(/<a:srcRect\b[^>]*>/.exec(xml)?.[0] ?? '', 'l|t|r|b', (v, name) => {
    cut[name as keyof typeof cut] = v / 100000
    return v
  })
  const [a, b, share] = k < 1 ? (['l', 'r', 1 - k] as const) : (['t', 'b', 1 - 1 / k] as const)
  const more = ((1 - cut[a] - cut[b]) * share) / 2
  cut[a] += more
  cut[b] += more
  return patchPictureSrcRect(xml, cut)
}

/** Text of no size of its own, outside a placeholder, says the default it is drawn with. */
function withDefaultSize(xml: string, sz: number): string {
  const table = xml.startsWith('<p:graphicFrame')
  if ((!table && xml.includes('<p:ph')) || /<a:defRPr\s[^>]*\bsz=/.test(xml)) return xml
  return xml
    .replace(/<a:r>(?!\s*<a:rPr\b)/g, '<a:r><a:rPr/>')
    .replace(/<a:(?:rPr|endParaRPr)\b(?![^>]*\ssz=)/g, (open) => `${open} sz="${sz}"`)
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

function fitted(xml: string, fit: Fit, defaultSize?: number): string {
  let out = ''
  let end = 0
  // a table in a group is scaled with it
  const [one, scaled] = [
    { cx: 1, cy: 1 },
    { cx: fit.s, cy: fit.s },
  ]
  for (const member of groupChildSlices(xml)) {
    const own = defaultSize ? withDefaultSize(member.xml, defaultSize) : member.xml
    const made = pageFilling(own, fit) ?? placed(own, fit)
    // what lies between the members may be ink or another object this model does not read
    out +=
      placed(xml.slice(end, member.start), fit) +
      (own.startsWith('<p:graphicFrame') ? scaleTableGrid(made, one, scaled) : made)
    end = member.end
  }
  return motions(sized(out + placed(xml.slice(end), fit), fit.s), fit)
}

/**
 * The bundle for a deck with slides of size `to`. Its own master and layouts, which come
 * along with its source formatting, are fitted the same way each time, so a second slide finds them.
 */
export function fitBundle(bundle: SlideBundle, to: Size, presentationXml: string): SlideBundle {
  const from = bundle.slideSize
  if (!from || (from.cx === to.cx && from.cy === to.cy)) return bundle
  const s = Math.min(to.cx / from.cx, to.cy / from.cy)
  const fit = { from, to, s, dx: (to.cx - from.cx * s) / 2, dy: (to.cy - from.cy * s) / 2 }
  const defaults = /<p:defaultTextStyle>[\s\S]*?<a:lvl1pPr\b[\s\S]*?<a:defRPr\s[^>]*\bsz="(\d+)"/
  const defaultSize = Number(defaults.exec(presentationXml)?.[1] ?? 1800)
  const { chain } = bundle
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
    slideXml: fitted(bundle.slideXml, fit, s === 1 ? undefined : defaultSize),
    // SmartArt is drawn from its picture of shapes, in lengths of the slide; a chart says its type sizes
    parts: within(bundle.parts, /^ppt\/(?:diagrams\/drawing|charts\/chart)[^/]*\.xml$/, (xml) =>
      drawing(xml, s),
    ),
    ...(chain && {
      chain: {
        ...chain,
        parts: within(chain.parts, /^ppt\/slide(?:Layout|Master)s\/[^/]+\.xml$/, (xml) =>
          fitted(xml, fit),
        ),
      },
    }),
  }
}
