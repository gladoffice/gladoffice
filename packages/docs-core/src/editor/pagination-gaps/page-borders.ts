// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.

export type PageBorderSideName = 'top' | 'right' | 'bottom' | 'left'

export interface PageBorderSide {
  /** CSS border shorthand for this side (absent for tiled art patterns) */
  css?: string
  /** tiled art-border approximation: background of a strip along this side */
  art?: PageBorderArtStrip
  /** border inset from the paper edge (CSS px, unzoomed) */
  insetPx: number
}

export interface PageBorderArtStrip {
  /** pattern height (CSS px, unzoomed) = the strip's thickness */
  sizePx: number
  backgroundImage: string
  backgroundSize: string
  backgroundRepeat: string
}

export interface PageBorderStyle {
  /** pages the border applies to (w:pgBorders w:display); undefined = all pages */
  display?: 'firstPage' | 'notFirstPage'
  /** w:zOrder="back": paint behind the page text */
  zOrder?: 'back'
  sides: Partial<Record<PageBorderSideName, PageBorderSide>>
}

/** Two/three-line OOXML border styles: CSS `double` is the closest match. */
const DOUBLE_BORDER_VALS = new Set([
  'double',
  'triple',
  'doubleWave',
  'thinThickSmallGap',
  'thickThinSmallGap',
  'thinThickThinSmallGap',
  'thinThickMediumGap',
  'thickThinMediumGap',
  'thinThickThinMediumGap',
  'thinThickLargeGap',
  'thickThinLargeGap',
  'thinThickThinLargeGap',
])

const DASHED_BORDER_VALS = new Set(['dashed', 'dashSmallGap', 'dotDash', 'dotDotDash'])

/** OOXML page-border line → CSS border shorthand. */
function pageBorderLineCss(val: string, widthPt: number, color: string): string {
  const px = Math.max(1, Math.round((widthPt * 96) / 72))
  if (DASHED_BORDER_VALS.has(val)) return `${px}px dashed ${color}`
  if (val === 'dotted' || val === 'dotDashSlanted') return `${px}px dotted ${color}`
  // w:sz is the individual line width; CSS double splits the total, so widen it
  if (DOUBLE_BORDER_VALS.has(val)) return `${Math.max(3, px * 2)}px double ${color}`
  return `${px}px solid ${color}`
}

/**
 * Word's art borders are bitmaps shipped with Office, tiled along the side at
 * w:sz points of height. Approximation by pattern family: stitches/teeth → a
 * zigzag line, pictogram rows (flowers, gems, people, food, …) → a dot row in
 * the bitmap's main colour, dash/block rows → CSS dashed, line-work → CSS
 * double, and single-rule bitmaps → a solid rule.
 */
type ArtFamily = 'zigzag' | 'dots' | 'dashes' | 'double' | 'solid'

const ART_ZIGZAG = new Set([
  'zigZag',
  'zigZagStitch',
  'crossStitch',
  'sawtooth',
  'sawtoothGray',
  'sharksTeeth',
  'waveline',
  'classicalWave',
  'lightning1',
  'lightning2',
  'triangles',
  'triangle1',
  'triangle2',
  'triangleParty',
  'zanyTriangles',
  'pyramids',
  'pyramidsAbove',
  'heebieJeebies',
  'marqueeToothed',
])

const ART_DASHES = new Set([
  'basicBlackDashes',
  'basicWhiteDashes',
  'basicBlackSquares',
  'basicWhiteSquares',
  'couponCutoutDashes',
  'checkedBarBlack',
  'checkedBarColor',
  'checkered',
  'film',
  'decoBlocks',
  'mosaic',
  'quadrants',
  'shadowedSquares',
  'eclipsingSquares1',
  'eclipsingSquares2',
  'circlesRectangles',
  'postageStamp',
  'marquee',
])

const ART_DOUBLE = new Set([
  'handmade1',
  'handmade2',
  'twistedLines1',
  'twistedLines2',
  'basicThinLines',
  'basicWideInline',
  'basicWideMidline',
  'basicWideOutline',
  'weavingAngles',
  'weavingBraid',
  'weavingRibbon',
  'weavingStrips',
  'chainLink',
  'doubleD',
  'papyrus',
  'tornPaper',
  'tornPaperBlack',
  'woodwork',
  'xIllusions',
  'hypnotic',
  'crazyMaze',
  'celticKnotwork',
  'vine',
  'gradient',
  'decoArch',
  'decoArchColor',
  'fans',
  'northwest',
  'southwest',
  'seattle',
  'safari',
  'swirligig',
  'cornerTriangles',
  'certificateBanner',
])

const ART_SOLID = new Set(['whiteFlowers'])

/** Main colour (and outline ink) of the coloured bitmaps; monochrome ones take w:color / black. */
const ART_COLORS: Record<string, { fill: string; ink?: string }> = {
  zigZagStitch: { fill: '#E2E2E2' },
  gems: { fill: '#BFBFBF', ink: '#000000' },
  cakeSlice: { fill: '#FEEDC9', ink: '#000000' },
  peopleHats: { fill: '#FEFE7F', ink: '#BFBFBF' },
}

function artFamilyOf(val: string): ArtFamily {
  if (ART_ZIGZAG.has(val)) return 'zigzag'
  if (ART_DASHES.has(val)) return 'dashes'
  if (ART_DOUBLE.has(val)) return 'double'
  if (ART_SOLID.has(val)) return 'solid'
  return 'dots'
}

function svgTile(size: number, body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/** Art side → CSS: a strip pattern for zigzag/dot rows, a border shorthand otherwise. */
function pageBorderArtCss(
  side: PageBorderSideName,
  val: string,
  heightPt: number,
  color: string | undefined,
): Pick<PageBorderSide, 'css' | 'art'> {
  const size = Math.max(2, Math.round((heightPt * 96) / 72))
  const known = ART_COLORS[val]
  const fill = color ?? known?.fill ?? (/Gray/.test(val) ? '#BFBFBF' : '#000000')
  const ink = color ? undefined : known?.ink
  const family = artFamilyOf(val)
  const horizontal = side === 'top' || side === 'bottom'
  if (family === 'dashes') return { css: `${size}px dashed ${fill}` }
  if (family === 'double') return { css: `${Math.max(3, Math.round(size / 2))}px double ${fill}` }
  if (family === 'solid') return { css: `${Math.max(1, Math.round(size / 8))}px solid ${fill}` }
  let body: string
  if (family === 'zigzag') {
    const lo = (size * 0.15).toFixed(2)
    const hi = (size * 0.85).toFixed(2)
    const mid = (size / 2).toFixed(2)
    const points = horizontal
      ? `0,${hi} ${mid},${lo} ${size},${hi}`
      : `${hi},0 ${lo},${mid} ${hi},${size}`
    body = `<polyline points="${points}" fill="none" stroke="${fill}" stroke-width="1.5"/>`
  } else {
    const r = (size * 0.32).toFixed(2)
    const stroke = ink ? ` stroke="${ink}" stroke-width="1"` : ''
    body = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="${fill}"${stroke}/>`
  }
  return {
    art: {
      sizePx: size,
      backgroundImage: svgTile(size, body),
      backgroundSize: `${size}px ${size}px`,
      backgroundRepeat: horizontal ? 'repeat-x' : 'repeat-y',
    },
  }
}

/** Inline style of the art strip hugging `side` inside the page-border box. */
export function pageBorderArtStripStyle(
  side: PageBorderSideName,
  art: PageBorderArtStrip,
): Record<string, string> {
  const thickness = `${art.sizePx}px`
  const place: Record<string, string> =
    side === 'top' || side === 'bottom'
      ? { left: '0', right: '0', height: thickness, [side]: '0' }
      : { top: '0', bottom: '0', width: thickness, [side]: '0' }
  return {
    ...place,
    backgroundImage: art.backgroundImage,
    backgroundSize: art.backgroundSize,
    backgroundRepeat: art.backgroundRepeat,
  }
}

interface PageBorderSection {
  pageBorder: boolean
  pageBorderProps?: {
    display?: 'firstPage' | 'notFirstPage'
    offsetFrom?: 'page' | 'text'
    zOrder?: 'back'
    spacePt: number
    widthPt: number
    color?: string
    sides?: Partial<
      Record<
        PageBorderSideName,
        { val: string; widthPt: number; spacePt: number; color?: string; art?: true }
      >
    >
  }
  marginTop: number
  marginRight: number
  marginBottom: number
  marginLeft: number
}

/**
 * Per-side page border box (w:pgBorders) for one section, in unzoomed CSS px.
 * offsetFrom='page': w:space measures from the paper edge; 'text': from the
 * text area's edge to the border's inner edge.
 */
export function pageBorderStyleOf(section: PageBorderSection): PageBorderStyle | null {
  if (!section.pageBorder) return null
  const p = section.pageBorderProps
  const inset = (marginTwips: number, spacePt: number, widthPx: number) => {
    if (!p || p.offsetFrom === 'page') return (spacePt * 96) / 72
    const spacePx = (Math.min(spacePt, 31) * 96) / 72
    return Math.max(0, (marginTwips / 1440) * 96 - spacePx - widthPx)
  }
  const margins = {
    top: section.marginTop,
    right: section.marginRight,
    bottom: section.marginBottom,
    left: section.marginLeft,
  }
  const sides: PageBorderStyle['sides'] = {}
  // legacy single-box fallback: pageBorder set without parse-side details
  const fallback: { val: string; widthPt: number; spacePt: number; color?: string; art?: true } = {
    val: 'single',
    widthPt: p?.widthPt ?? 0.75,
    spacePt: p?.spacePt ?? 24,
    ...(p?.color ? { color: p.color } : {}),
  }
  const declared = p?.sides && Object.keys(p.sides).length > 0 ? p.sides : null
  for (const name of ['top', 'right', 'bottom', 'left'] as const) {
    const line = declared ? declared[name] : fallback
    if (!line) continue
    if (line.art) {
      const color = line.color ? `#${line.color}` : undefined
      const art = pageBorderArtCss(name, line.val, line.widthPt, color)
      const widthPx = art.art?.sizePx ?? Number.parseFloat(art.css!)
      sides[name] = { ...art, insetPx: inset(margins[name], line.spacePt, widthPx) }
      continue
    }
    // w:color absent/auto on a parsed side = automatic (black), never a sibling side's color
    const color = `#${line.color ?? '000000'}`
    const css = pageBorderLineCss(line.val, line.widthPt, color)
    sides[name] = { css, insetPx: inset(margins[name], line.spacePt, Number.parseFloat(css)) }
  }
  return {
    ...(p?.display ? { display: p.display } : {}),
    ...(p?.zOrder ? { zOrder: p.zOrder } : {}),
    sides,
  }
}

export interface PageFrame {
  top: number
  bottom: number
  /** horizontal extent on the page wrap (differing-width documents center narrower pages) */
  left: number
  width: number
}

/**
 * Page frames on the canvas: vertical bounds span between gap decorations (gap =
 * prev bottom margin + band + next top margin; zero-height cut markers are
 * boundaries too). The first page takes `first`, every later page the geometry
 * its gap carries (--gap-page-x/w) or, for markers without one, its predecessor's.
 */
export function pageFramesFromGaps(
  wrap: HTMLElement,
  zoomFactor: number,
  first?: { left: number; width: number },
): PageFrame[] {
  const wr = wrap.getBoundingClientRect()
  const paper = wrap.querySelector<HTMLElement>('.doc-page')
  const paperRect = paper?.getBoundingClientRect()
  const paperX = paperRect ? (paperRect.left - wr.left) / zoomFactor : 0
  first ??= { left: 0, width: (paperRect?.width ?? wr.width) / zoomFactor }
  // the carry spacer of a split floating table displaces the flow like a gap
  // but is no page turn (the table's own in-table gap at the same Y is)
  const gaps = Array.from(
    wrap.querySelectorAll<HTMLElement>('.page-gap:not(.page-gap-carry), .page-gap-cut'),
  )
    .map((g) => {
      const r = g.getBoundingClientRect()
      const cs = getComputedStyle(g)
      const mb = parseFloat(cs.getPropertyValue('--gap-mb')) || 0
      const mt = parseFloat(cs.getPropertyValue('--gap-mt')) || 0
      const x = parseFloat(g.style.getPropertyValue('--gap-page-x'))
      const w = parseFloat(g.style.getPropertyValue('--gap-page-w'))
      return {
        top: (r.top - wr.top) / zoomFactor,
        height: r.height / zoomFactor,
        mb,
        mt,
        page: Number.isFinite(x) && Number.isFinite(w) ? { left: x, width: w } : null,
      }
    })
    .sort((a, b) => a.top - b.top)
  const frames: PageFrame[] = []
  let geom = first
  let top = 0
  for (const g of gaps) {
    frames.push({ top, bottom: g.top + g.mb, left: paperX + geom.left, width: geom.width })
    geom = g.page ?? geom
    top = g.top + g.height - g.mt
  }
  frames.push({ top, bottom: wr.height / zoomFactor, left: paperX + geom.left, width: geom.width })
  return frames
}

/** whether a page has a header and a footer */
interface PageStrips {
  header?: boolean
  footer?: boolean
}
interface StripDistances {
  headerDist?: number
  footerDist?: number
}

/** a border measured from the text goes around the page's header and footer too */
export function aroundStrips<S extends PageBorderSection & StripDistances>(
  section: S,
  { header, footer }: PageStrips,
): S {
  const { marginTop, marginBottom, headerDist = 720, footerDist = 720 } = section
  return {
    ...section,
    marginTop: header ? Math.min(marginTop, headerDist) : marginTop,
    marginBottom: footer ? Math.min(marginBottom, footerDist) : marginBottom,
  }
}

/** each page's border: that of its section, where w:display counts the section's own pages */
export function pageBorderStyles(
  pages: readonly ({ section: number } & PageStrips)[],
  settingsAt: (section: number) => (PageBorderSection & StripDistances) | undefined,
): (PageBorderStyle | null)[] {
  const styles = new Map<string, PageBorderStyle | null>()
  return pages.map(({ section, header, footer }, i) => {
    const key = `${section}${!!header}${!!footer}`
    if (!styles.has(key)) {
      const settings = settingsAt(section)
      styles.set(
        key,
        settings ? pageBorderStyleOf(aroundStrips(settings, { header, footer })) : null,
      )
    }
    const style = styles.get(key) ?? null
    const leads = i === 0 || pages[i - 1]!.section !== section
    return style?.display && (style.display === 'firstPage') !== leads ? null : style
  })
}

/**
 * Page borders (w:pgBorders) as absolute per-page overlays on the page wrap.
 * The continuous canvas can't carry a real border per page; page rects come
 * from the gap widgets, like the per-page screenshot slicing does.
 */
export function syncPageBorders(
  wrap: HTMLElement,
  pages: readonly (PageBorderStyle | null)[],
  zoomFactor: number,
  first?: { left: number; width: number },
): void {
  let layer = wrap.querySelector(':scope > .page-border-overlays') as HTMLElement | null
  if (!pages.some(Boolean)) {
    layer?.remove()
    return
  }
  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'page-border-overlays'
    wrap.appendChild(layer)
  }
  // zOrder=back: the paper (.doc-page) is the editor root and owns its DOM, so
  // the layer stays a sibling and blends under the text instead (CSS)
  layer.classList.toggle(
    'page-border-overlays-back',
    pages.some((style) => style?.zOrder === 'back'),
  )
  layer.textContent = ''
  let page = 0
  for (const f of pageFramesFromGaps(wrap, zoomFactor, first)) {
    if (f.bottom - f.top <= 10) continue
    const sides = pages[page++]?.sides
    if (!sides) continue
    const el = document.createElement('div')
    el.className = 'page-border-overlay'
    const insetTop = sides.top?.insetPx ?? 0
    const insetBottom = sides.bottom?.insetPx ?? 0
    const insetLeft = sides.left?.insetPx ?? 0
    const insetRight = sides.right?.insetPx ?? 0
    el.style.top = `${f.top + insetTop}px`
    el.style.left = `${f.left + insetLeft}px`
    el.style.width = `${f.width - insetLeft - insetRight}px`
    el.style.height = `${f.bottom - f.top - insetTop - insetBottom}px`
    for (const name of ['top', 'right', 'bottom', 'left'] as const) {
      const side = sides[name]
      if (!side) continue
      if (side.css)
        el.style[`border${name[0].toUpperCase()}${name.slice(1)}` as 'borderTop'] = side.css
      if (side.art) {
        const strip = document.createElement('div')
        strip.className = 'page-border-art'
        Object.assign(strip.style, pageBorderArtStripStyle(name, side.art))
        el.appendChild(strip)
      }
    }
    layer.appendChild(el)
  }
}
