// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Preset shape geometry for docs: gallery previews and textbox shape
 * backgrounds share the geometry the saved OOXML prstGeom describes.
 * The shape visual is a data-URI SVG background so the box DOM stays a plain
 * div (textbox sub-editors replaceChildren() the box on mount).
 */
import type { TextboxDisplay } from '@gladoffice/docx-engine'
import {
  connectorPoints,
  isPillPreset,
  presetPath,
  presetPolygon,
} from '@gladoffice/pptx-render/preset-geometry'
import { arrowHeadD, polygonPathD, round2, roundRectPathD } from '@gladoffice/ui/shape-paths'
import { hexAlphaCss } from './text-color'

interface ShapePaths {
  /** fill + stroke */
  main?: string
  /** fill only */
  fillOnly?: string
  /** stroke only (braces, arcs) */
  strokeOnly?: string
  /** arrowheads, in the stroke's colour */
  tips?: string
}

/** Straight line kinds: saved with cy=0 (Word's horizontal line), drawn level. */
export function isStraightLineKind(prst: string | undefined): boolean {
  return prst === 'line' || prst === 'lineArrow' || prst === 'lineArrowDouble'
}

/** Diagonal / flip state of a straight connector with a real vertical extent. */
export interface LineRenderOpts {
  diag?: boolean
  vert?: boolean
  flipH?: boolean
  flipV?: boolean
  /** a:ln w in CSS px; absent keeps the default stroke */
  widthPx?: number
  /** a:prstDash val (lgDash, sysDot…) */
  dash?: string
  /** the arrowheads are two strokes (type="arrow") instead of filled */
  openArrow?: boolean
  /** a shape with an area is drawn mirrored left to right */
  mirror?: boolean
  /** how clear the fill is, 0 to 1, and its gradient */
  fillAlpha?: number
  gradient?: TextboxDisplay['gradient']
}

/** a gradient in a w×h box, from the one end of its line to the other; the line is as long as in CSS */
function gradientLine(g: NonNullable<TextboxDisplay['gradient']>, w: number, h: number) {
  const turn = (g.angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const a = g.scaled ? Math.atan2(h * sin, w * cos) : turn
  const half = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2
  return { a, dx: half * Math.cos(a), dy: half * Math.sin(a) }
}

/** a shadow as a declaration, of the box or of what it draws; it falls the same way beside a turned
 *  shape */
export function shadowCss(
  shadow: NonNullable<TextboxDisplay['shadow']>,
  turnDeg: number,
  of: 'box-shadow' | 'drop-shadow',
): string {
  const turn = (-turnDeg * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const { xPx: x, yPx: y, blurPx, hex, alpha, glow } = shadow
  const blur = glow ? blurPx / 2 : blurPx
  const px = [x * cos - y * sin, x * sin + y * cos, blur].map((v) => `${round2(v)}px`)
  const color = hexAlphaCss(hex, alpha)
  if (of === 'box-shadow') return [...px, ...(glow ? [px[2]] : []), color].join(' ')
  // drop-shadow() has no spread: a shadow of the shadow reaches as far
  const drop = `drop-shadow(${px.join(' ')} ${color})`
  return glow ? `${drop} ${drop}` : drop
}

/** the fill of a box without an outline of its own */
export function boxFillCss(box: TextboxDisplay, w: number, h: number): string {
  const g = box.gradient
  if (!box.fill) return ''
  if (g?.of !== box.fill) return `background-color:${hexAlphaCss(box.fill, box.fillAlpha)}`
  const stops = g.stops.map((s) => `${hexAlphaCss(s.hex, s.alpha)} ${round2(s.at * 100)}%`)
  const deg = (gradientLine(g, w, h).a * 180) / Math.PI + 90
  return `background-image:linear-gradient(${round2(deg)}deg,${stops.join(',')})`
}

/** a:prstDash patterns in line widths (ECMA-376 20.1.10.48) */
const PRST_DASH: Record<string, number[]> = {
  dash: [4, 3],
  dashDot: [4, 3, 1, 3],
  dot: [1, 3],
  lgDash: [8, 3],
  lgDashDot: [8, 3, 1, 3],
  lgDashDotDot: [8, 3, 1, 3, 1, 3],
  sysDash: [3, 1],
  sysDashDot: [3, 1, 1, 1],
  sysDashDotDot: [3, 1, 1, 1, 1, 1],
  sysDot: [1, 1],
}

/** SVG stroke attributes of a line's own width and dash; '' keeps the defaults */
function lineStrokeAttrs(line: LineRenderOpts | undefined, base: number): string {
  const w = line?.widthPx && line.widthPx > 0 ? line.widthPx : undefined
  const dash = line?.dash ? PRST_DASH[line.dash] : undefined
  if (!w && !dash) return ''
  const width = w ?? base
  return (
    ` stroke-width="${round2(width)}"` +
    (dash ? ` stroke-dasharray="${dash.map((d) => round2(d * width)).join(' ')}"` : '')
  )
}

/** Word's medium arrowhead is three line widths long; a thin line's is no smaller than this */
const arrowLength = (stroke: number) => 4 + 3 * stroke

/** an arrowhead at (x2, y2), and where the line under it ends: a wide stroke going on to the tip
 *  of a filled one would show beside it */
function arrowTip(x1: number, y1: number, x2: number, y2: number, stroke: number, open?: boolean) {
  const len = arrowLength(stroke)
  const d = arrowHeadD(x1, y1, x2, y2, len)
  const under = open || stroke < 2 ? 0 : (len * 0.8) / (Math.hypot(x2 - x1, y2 - y1) || 1)
  const back = Math.min(1, under)
  const end: [number, number] = [x2 - (x2 - x1) * back, y2 - (y2 - y1) * back]
  return open ? { strokeOnly: d, end } : { tips: `${d} Z`, end }
}

/**
 * Straight connector inside its box: level at the vertical center by default;
 * corner-to-corner when the shape has a real vertical extent (flips pick the
 * diagonal — flipV runs bottom-left → top-right). flipH also reverses level
 * lines so a head-only arrow (drawn at the path end) points the right way.
 */
function straightLinePaths(prst: string, w: number, h: number, line?: LineRenderOpts): ShapePaths {
  const x1 = line?.vert ? w / 2 : line?.flipH ? w : 0
  const x2 = w - x1
  let y1 = h / 2
  let y2 = y1
  if (line?.diag || line?.vert) {
    y1 = line.flipV ? h : 0
    y2 = h - y1
  }
  const stroke = line?.widthPx || 1
  const tail = prst === 'line' ? null : arrowTip(x1, y1, x2, y2, stroke, line?.openArrow)
  const head = prst === 'lineArrowDouble' ? arrowTip(x2, y2, x1, y1, stroke, line?.openArrow) : null
  const [from, to] = [head?.end ?? [x1, y1], tail?.end ?? [x2, y2]]
  return {
    strokeOnly: [
      `M ${from.map(round2).join(' ')} L ${to.map(round2).join(' ')}`,
      tail?.strokeOnly,
      head?.strokeOnly,
    ]
      .filter(Boolean)
      .join(' '),
    tips: [tail?.tips, head?.tips].filter(Boolean).join(' '),
  }
}

/** Stroke-only line/connector kinds (gallery preview traces the diagonal). */
function linePaths(prst: string, w: number, h: number): ShapePaths | null {
  if (isStraightLineKind(prst)) {
    const parts = [`M 0 0 L ${round2(w)} ${round2(h)}`]
    const len = Math.min(16, Math.max(7, Math.hypot(w, h) * 0.09))
    if (prst !== 'line') parts.push(arrowHeadD(0, 0, w, h, len))
    if (prst === 'lineArrowDouble') parts.push(arrowHeadD(w, h, 0, 0, len))
    return { strokeOnly: parts.join(' ') }
  }
  if (prst === 'lineBent')
    return {
      strokeOnly: `M 0 0 L ${round2(w / 2)} 0 L ${round2(w / 2)} ${round2(h)} L ${round2(w)} ${round2(h)}`,
    }
  if (prst === 'lineCurved')
    return {
      strokeOnly: `M 0 0 C ${round2(w * 0.6)} 0 ${round2(w * 0.4)} ${round2(h)} ${round2(w)} ${round2(h)}`,
    }
  return null
}

/** Preset → path channels in a w×h box; null when the geometry is unknown. */
export function shapePaths(
  prst: string,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): ShapePaths | null {
  const line = linePaths(prst, w, h)
  if (line) return line
  const poly = presetPolygon(prst, w, h, adjust)
  if (poly) return { main: polygonPathD(poly) }
  const path = presetPath(prst, w, h, adjust)
  if (path) return { main: path.path, fillOnly: path.fillPath, strokeOnly: path.strokePath }
  // Alternate Process is a rounded rectangle, not a pill like Terminator
  if (prst === 'roundRect' || prst === 'flowChartAlternateProcess') {
    const part = Math.min(50000, Math.max(0, adjust?.adj ?? 16667)) / 100000
    return { main: roundRectPathD(w, h, Math.min(w, h) * part) }
  }
  if (isPillPreset(prst)) return { main: roundRectPathD(w, h, Math.min(w, h) / 2) }
  if (prst === 'ellipse') {
    const rx = w / 2
    const ry = h / 2
    return {
      main: `M 0 ${round2(ry)} A ${round2(rx)} ${round2(ry)} 0 1 1 ${round2(w)} ${round2(ry)} A ${round2(rx)} ${round2(ry)} 0 1 1 0 ${round2(ry)} Z`,
    }
  }
  if (prst === 'rect' || prst === 'flowChartProcess')
    return { main: `M 0 0 L ${round2(w)} 0 L ${round2(w)} ${round2(h)} L 0 ${round2(h)} Z` }
  return null
}

/** Stroke-only outline for gallery preview cells. */
export function shapePreviewPathD(prst: string, w: number, h: number): string | null {
  const paths = shapePaths(prst, w, h)
  if (!paths) return null
  return [paths.main, paths.fillOnly, paths.strokeOnly].filter(Boolean).join(' ')
}

/**
 * Shape visual as a CSS background-image url() (data-URI SVG at the box's
 * pixel size, insets included so the stroke isn't clipped at the edges).
 */
export function shapeBackgroundImage(
  prst: string,
  w: number,
  h: number,
  fillHex?: string,
  borderHex?: string,
  line?: LineRenderOpts,
  adjust?: Record<string, number>,
): string | null {
  const paths = isStraightLineKind(prst)
    ? straightLinePaths(prst, Math.max(8, w - 2), Math.max(8, h - 2), line)
    : shapePaths(prst, Math.max(8, w - 2), Math.max(8, h - 2), adjust)
  if (!paths) return null
  return pathsBackgroundImage(paths, w, h, fillHex, borderHex, -1, -1, line)
}

function pathsBackgroundImage(
  paths: ShapePaths,
  w: number,
  h: number,
  fillHex?: string,
  borderHex?: string,
  x = -1,
  y = -1,
  line?: LineRenderOpts,
): string {
  const fill = fillHex ? `#${fillHex}` : 'none'
  const stroke = borderHex ? `#${borderHex}` : 'none'
  const parts: string[] = []
  const g = fillHex && line?.gradient?.of === fillHex ? line.gradient : undefined
  if (g) {
    const { dx, dy } = gradientLine(g, w, h)
    const [cx, cy] = [x + w / 2, y + h / 2]
    const ends = [cx - dx, cy - dy, cx + dx, cy + dy].map(round2)
    const stops = g.stops.map(
      (s) =>
        `<stop offset="${round2(s.at * 100)}%" stop-color="#${s.hex}"` +
        `${s.alpha === undefined ? '' : ` stop-opacity="${s.alpha}"`}/>`,
    )
    parts.push(
      `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${ends[0]}" y1="${ends[1]}"` +
        ` x2="${ends[2]}" y2="${ends[3]}">${stops.join('')}</linearGradient>`,
    )
  }
  const alpha = !g && line?.fillAlpha !== undefined ? ` fill-opacity="${line.fillAlpha}"` : ''
  const area = (g ? 'fill="url(#g)"' : `fill="${fill}"`) + alpha
  if (paths.main)
    parts.push(
      `<path d="${paths.main}" ${area} stroke="${stroke}"` +
        `${lineStrokeAttrs(line, 2) || ' stroke-width="2"'}/>`,
    )
  if (paths.fillOnly) parts.push(`<path d="${paths.fillOnly}" ${area} stroke="none"/>`)
  if (paths.strokeOnly)
    parts.push(
      `<path d="${paths.strokeOnly}" fill="none" ` +
        `stroke="${stroke === 'none' ? fill : stroke}"` +
        `${lineStrokeAttrs(line, 2.5) || ' stroke-width="2.5"'}/>`,
    )
  if (paths.tips) parts.push(`<path d="${paths.tips}" fill="${stroke}" stroke="none"/>`)
  const drawn = parts.join('')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">` +
    (line?.mirror ? `<g transform="matrix(-1 0 0 1 ${round2(2 * x + w)} 0)">${drawn}</g>` : drawn) +
    '</svg>'
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/** Normalized a:custGeom path channels (TextboxDisplay.pathData, coords 0..1). */
export interface CustGeomPathData {
  path?: string
  fillPath?: string
  strokePath?: string
}

/** Scale a normalized path string ("M x y L x y … Z") into a w×h pixel box. */
function scaleNormPathD(d: string, w: number, h: number): string {
  let axis = 0
  return d
    .split(' ')
    .map((tok) => {
      const n = Number(tok)
      if (!Number.isFinite(n)) {
        axis = 0
        return tok
      }
      return String(round2(n * (axis++ % 2 === 0 ? w : h)))
    })
    .join(' ')
}

/** custGeom visual as full CSS background properties (same pipeline as presets). */
export function custGeomBackgroundCss(
  geom: CustGeomPathData,
  w: number,
  h: number,
  fillHex?: string,
  borderHex?: string,
  line?: LineRenderOpts,
): string {
  const sw = Math.max(8, w - 2)
  const sh = Math.max(8, h - 2)
  const paths: ShapePaths = {
    main: geom.path ? scaleNormPathD(geom.path, sw, sh) : undefined,
    fillOnly: geom.fillPath ? scaleNormPathD(geom.fillPath, sw, sh) : undefined,
    strokeOnly: geom.strokePath ? scaleNormPathD(geom.strokePath, sw, sh) : undefined,
  }
  const image = pathsBackgroundImage(paths, w, h, fillHex, borderHex, -1, -1, line)
  return `background-image:${image};background-size:100% 100%;background-repeat:no-repeat`
}

/** An image over l,t..r,b of a w×h box. Border images paint outside the box without relaxing its
 *  text clipping. */
function outsetImageCss(
  image: string,
  w: number,
  h: number,
  l: number,
  t: number,
  r: number,
  b: number,
): string {
  return (
    `border-image-source:${image};border-image-slice:0 fill;border-image-width:0;` +
    `border-image-outset:${round2(-t)}px ${round2(r - w)}px ${round2(b - h)}px ${round2(-l)}px`
  )
}

/** A bent or curved connector with its own bends, which may lie outside its box. */
export function connectorCss(
  connector: NonNullable<TextboxDisplay['connector']>,
  w: number,
  h: number,
  color: string,
  line: LineRenderOpts,
): string {
  const { prst, adjust, head, tail } = connector
  const p = connectorPoints(prst, w, h, !!line.flipH, !!line.flipV, adjust)
  const at = (i: number): [number, number] => [p[2 * i]!, p[2 * i + 1]!]
  const mid = (i: number, j: number): [number, number] => {
    const [a, b] = [at(i), at(j)]
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  const d = (...points: [number, number][]) => points.map((q) => q.map(round2).join(' ')).join(' ')
  const last = p.length / 2 - 1
  const stroke = line.widthPx || 1
  const arrow = arrowLength(stroke)
  const tip = (i: number, j: number) => arrowTip(...at(i), ...at(j), stroke, line.openArrow)
  const [tailTip, headTip] = [tail && tip(last - 1, last), head && tip(1, 0)]
  const start = headTip ? headTip.end : at(0)
  const end = tailTip ? tailTip.end : at(last)
  const parts = [`M ${d(start)}`]
  if (!prst.startsWith('curved'))
    for (let i = 1; i <= last; i++) parts.push(`L ${d(i === last ? end : at(i))}`)
  else {
    // ECMA-376 curvedConnector*: one curve a corner, from the middle of a leg to that of the next
    let from = start
    for (let i = 1; i < last; i++) {
      const to = i === last - 1 ? end : mid(i, i + 1)
      const [cx, cy] = at(i)
      parts.push(
        `C ${d([(from[0] + cx) / 2, (from[1] + cy) / 2], [(cx + to[0]) / 2, (cy + to[1]) / 2], to)}`,
      )
      from = to
    }
  }
  const tips = [tailTip, headTip].filter((t) => !!t)
  parts.push(...tips.flatMap((t) => t.strokeOnly ?? []))
  const xs = p.filter((_, i) => i % 2 === 0)
  const ys = p.filter((_, i) => i % 2 === 1)
  const [l, t] = [Math.min(0, ...xs) - arrow, Math.min(0, ...ys) - arrow]
  const [r, b] = [Math.max(w, ...xs) + arrow, Math.max(h, ...ys) + arrow]
  const image = pathsBackgroundImage(
    { strokeOnly: parts.join(' '), tips: tips.flatMap((t) => t.tips ?? []).join(' ') },
    r - l,
    b - t,
    undefined,
    color,
    l,
    t,
    { ...line, widthPx: stroke },
  )
  return outsetImageCss(image, w, h, l, t, r, b)
}

/** Same visual as full CSS background properties (for style strings). */
export function shapeBackgroundCss(
  prst: string,
  w: number,
  h: number,
  fillHex?: string,
  borderHex?: string,
  line?: LineRenderOpts,
  adjust?: Record<string, number>,
): string | null {
  if (prst === 'wedgeRoundRectCallout') {
    const paths = presetPath(prst, w, h, adjust)!
    const tipX = w / 2 + (w * (adjust?.adj1 ?? -20833)) / 100000
    const tipY = h / 2 + (h * (adjust?.adj2 ?? 62500)) / 100000
    const l = Math.min(0, tipX) - 1
    const t = Math.min(0, tipY) - 1
    const r = Math.max(w, tipX) + 1
    const b = Math.max(h, tipY) + 1
    const image = pathsBackgroundImage(
      { main: paths.path },
      r - l,
      b - t,
      fillHex,
      borderHex,
      l,
      t,
      line,
    )
    return line?.mirror
      ? outsetImageCss(image, w, h, w - r, t, w - l, b)
      : outsetImageCss(image, w, h, l, t, r, b)
  }
  const image = shapeBackgroundImage(prst, w, h, fillHex, borderHex, line, adjust)
  if (!image) return null
  return `background-image:${image};background-size:100% 100%;background-repeat:no-repeat`
}

/** Geometry text-rect insets (px) inside a w×h preset shape; Word keeps the
 *  text inside this rect, bodyPr insets apply within it. Approximates the
 *  OOXML presetShapeDefinitions text rectangles; extend per preset as needed.
 *  Document geometry, not chrome — never themed. */
export function shapeTextInsetsPx(
  prst: string,
  w: number,
  h: number,
): { l: number; t: number; r: number; b: number } | null {
  // inscribed rect of the ellipse: (1 - 1/√2) / 2 per side
  const k = (1 - Math.SQRT1_2) / 2
  switch (prst) {
    case 'ellipse':
      return { l: w * k, t: h * k, r: w * k, b: h * k }
    case 'triangle':
      return { l: w / 4, t: h / 2, r: w / 4, b: 0 }
    case 'diamond':
      return { l: w / 4, t: h / 4, r: w / 4, b: h / 4 }
    case 'rightArrow':
      return { l: 0, t: h / 4, r: Math.min(w, h) / 2, b: h / 4 }
    case 'leftArrow':
      return { l: Math.min(w, h) / 2, t: h / 4, r: 0, b: h / 4 }
    case 'star5':
      return { l: w * 0.19, t: h * 0.31, r: w * 0.19, b: h * 0.29 }
    default:
      return null
  }
}
