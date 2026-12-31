// SPDX-License-Identifier: Apache-2.0
// PPTX export: shapes, their geometry and effects, lines, freeforms and connectors (export.ts).
import {
  cropGeometry,
  ADJUSTABLE,
  adjustmentsOf,
  connectorEnds,
  drawnToneColor,
  effectsOf,
  setEffects,
  type Effects,
  type CanvasElement,
  type ImageElement,
  type LineCap,
  type LineElement,
  type PatternFill,
  type Shadow,
  type ShapeElement,
  imageMask,
  shapeById,
  shapeGeometry,
} from '@gladoffice/artboard/model'
import {
  addElement,
  buildGrpSpXml,
  calcBoundingBox,
  escapeXmlAttr,
  materializeSlide,
  patchedElementXml,
  setElementFill,
  setShapeCustomGeometry,
  type EmuRect,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { custGeomXml, type CustGeomPath } from '@gladoffice/pptx-engine/custgeom'
import { pathToCustGeom } from './svg-path'
import { drawnLineFreeform, freeformXml, type Freeform } from './drawn'
import { emu, hexColor } from './units'
import { type LoadImage, gradient, offset, rotate, shapePicture, withOpacity } from './export-paint'

const DASH = { solid: undefined, dashed: 'dash', dotted: 'sysDot', 'dash-dot': 'dashDot' } as const

/** Only shapes that look the same at any aspect map to presets; the rest are freeforms. */
const PRESETS: Record<
  string,
  {
    kind: string
    adjustments?: Record<string, number>
  }
> = {
  rect: { kind: 'rect' },
  circle: { kind: 'ellipse' },
  triangle: { kind: 'triangle' },
  'right-triangle': { kind: 'rtTriangle' },
  diamond: { kind: 'diamond' },
  pill: { kind: 'roundRect', adjustments: { adj: 50000 } },
}

/** a PowerPoint preset the library draws from its definition saves as that preset */
const presetOf = (shapeId: string) => {
  const kind = shapeById(shapeId).preset
  return kind ? { kind } : undefined
}

/** The preset a library shape writes, with its yellow-handle values; none: a freeform. */
export function presetFor(
  shapeId: string,
  adjust?: Record<string, number>,
): { kind: string; adjustments?: Record<string, number> } | undefined {
  // a plain rounded rectangle saves as the corners it draws (adjust.ts, `plain`)
  const adjustable = ADJUSTABLE[shapeId]
  return adjustable && (adjust || adjustable.plain)
    ? { kind: adjustable.preset, adjustments: adjustmentsOf(shapeId, adjust)! }
    : (PRESETS[shapeId] ?? presetOf(shapeId))
}

/** `<a:prstGeom>` with its adjustments */
function prstGeomXml(kind: string, adjustments?: Record<string, number>): string {
  const gds = Object.entries(adjustments ?? {})
    .map(([name, v]) => `<a:gd name="${escapeXmlAttr(name)}" fmla="val ${Math.round(v)}"/>`)
    .join('')
  return `<a:prstGeom prst="${escapeXmlAttr(kind)}"><a:avLst>${gds}</a:avLst></a:prstGeom>`
}

/** presets that look the same flipped: a flipped picture keeps them as presets */
const SYMMETRIC = new Set(['rect', 'ellipse', 'roundRect', 'diamond'])

/** a freeform mirrored in its own box, as PowerPoint's flips mirror it back */
function mirrored(geom: CustGeomPath, flipH: boolean, flipV: boolean): CustGeomPath {
  return {
    ...geom,
    cmds: geom.cmds.map((c) => ({
      op: c.op,
      pts: c.pts.map((v, i) => (i % 2 ? (flipV ? geom.h - v : v) : flipH ? geom.w - v : v)),
    })),
  }
}

/**
 * A picture's outline as PowerPoint geometry (docs/spec/editors.md, Pictures cut to a
 * shape): its mask as a shape with that id writes it, else `ellipse` for the circle and
 * `roundRect` for a radius; null for a rectangle. The box is the picture's in EMU.
 */
export function pictureGeometryXml(el: ImageElement, cx: number, cy: number): string | null {
  const mask = imageMask(el)
  if (mask) {
    const flipped = el.flipH || el.flipV
    const preset = presetFor(mask)
    if (preset && (!flipped || SYMMETRIC.has(preset.kind)))
      return prstGeomXml(preset.kind, preset.adjustments)
    // PowerPoint mirrors a flipped picture's geometry: write it mirrored, so it shows as drawn
    const geom = pathToCustGeom(
      shapeGeometry({ shapeId: mask, width: el.width, height: el.height }).d,
      cx,
      cy,
    )
    return custGeomXml(flipped ? mirrored(geom, el.flipH, el.flipV) : geom)
  }
  if (el.radius === 'circle') return prstGeomXml('ellipse')
  if (el.radius > 0) {
    const adj = Math.min(50000, (el.radius / Math.max(1e-6, Math.min(el.width, el.height))) * 1e5)
    return prstGeomXml('roundRect', { adj })
  }
  return null
}

/** the artboard's crop as the fraction cut from each edge; a stretch letterbox is negative */
export function pictureCrop(el: ImageElement) {
  const { imgW, imgH, left, top } = cropGeometry(el)
  const share = (v: number) => Math.round(v * 1e5) / 1e5
  const crop = {
    l: share(-left / imgW),
    t: share(-top / imgH),
    r: share(1 - (el.width - left) / imgW),
    b: share(1 - (el.height - top) / imgH),
  }
  return Object.values(crop).some((v) => Math.abs(v) > 1e-4) ? crop : null
}

/** a colour as `<a:srgbClr>`, its alpha as `<a:alpha>` */
export function colorXml(css: string): string | null {
  const c = hexColor(css)
  if (!c) return null
  const alpha = c.length === 9 ? Math.round((parseInt(c.slice(7), 16) / 255) * 100000) : 100000
  return `<a:srgbClr val="${c.slice(1, 7)}">${alpha < 100000 ? `<a:alpha val="${alpha}"/>` : ''}</a:srgbClr>`
}

/** PowerPoint's outer, inner or perspective shadow (CT_OuterShadowEffect attribute order) */
function shadowXml(s: Shadow): string | null {
  const color = colorXml(s.color)
  if (!color) return null
  const dist = emu(Math.hypot(s.x, s.y))
  const deg = dist ? ((((Math.atan2(s.y, s.x) * 180) / Math.PI) % 360) + 360) % 360 : 0
  const base = `blurRad="${emu(s.blur)}" dist="${dist}" dir="${Math.round(deg * 60000) % 21600000}"`
  if (s.inner) return `<a:innerShdw ${base}>${color}</a:innerShdw>`
  const k = (deg: number | undefined) => Math.round((deg ?? 0) * 60000)
  const persp = [
    s.sx !== undefined && s.sx !== 1 ? ` sx="${Math.round(s.sx * 100000)}"` : '',
    s.sy !== undefined && s.sy !== 1 ? ` sy="${Math.round(s.sy * 100000)}"` : '',
    s.kx ? ` kx="${k(s.kx)}"` : '',
    s.ky ? ` ky="${k(s.ky)}"` : '',
    s.align && s.align !== 'b' ? ` algn="${s.align}"` : '',
  ].join('')
  return `<a:outerShdw ${base}${persp} rotWithShape="0">${color}</a:outerShdw>`
}

/** PowerPoint's glow, shadow, reflection and soft edges as `<a:effectLst>` children, in schema order */
export function effectXml(el: Effects & { shadow?: Shadow }): string {
  const parts: string[] = []
  if (el.glow) {
    const color = colorXml(el.glow.color)
    if (color) parts.push(`<a:glow rad="${emu(el.glow.size)}">${color}</a:glow>`)
  }
  const shadow = el.shadow && shadowXml(el.shadow)
  if (shadow) parts.push(shadow)
  if (el.reflection) {
    const r = el.reflection
    parts.push(
      `<a:reflection blurRad="6350" stA="${Math.round((1 - r.transparency) * 100000)}" endA="300" endPos="${Math.round(r.size * 100000)}" dist="${emu(r.distance)}" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/>`,
    )
  }
  if (el.softEdge) parts.push(`<a:softEdge rad="${emu(el.softEdge)}"/>`)
  return parts.join('')
}

/** PowerPoint's glow, shadow, reflection and soft edges for a written element, in schema order */
export function addEffects(slide: Slide, id: string, el: Effects & { shadow?: Shadow }): void {
  const effects = effectXml(el)
  if (!effects) return
  const live = slide.elements.find((e) => e.id === id)
  if (!live) return
  const xml = live.anchor.originalXml
  live.anchor.originalXml = /<a:effectLst\/>/.test(xml)
    ? xml.replace(/<a:effectLst\/>/, `<a:effectLst>${effects}</a:effectLst>`)
    : xml.includes('<a:effectLst>')
      ? xml.replace('</a:effectLst>', `${effects}</a:effectLst>`)
      : xml.replace('</p:spPr>', `<a:effectLst>${effects}</a:effectLst></p:spPr>`)
}

export async function shape(
  opened: OpenedPptx,
  slide: Slide,
  el: ShapeElement,
  load: LoadImage,
): Promise<boolean> {
  // a shape with its own path is always a freeform; one with yellow-handle values is
  // PowerPoint's preset with them
  const preset = el.path ? undefined : presetFor(el.shapeId, el.adjust)
  // a hand-drawn fill is a freeform of its own (export.ts): the shape is written unfilled
  const sketched = !!el.fillSketch && !el.fillImage && !el.fillPattern
  const solid = typeof el.fill === 'string' && !sketched ? withOpacity(el.fill, el.opacity) : null
  // a drawn outline is a freeform of its own, grouped with the shape (writeElements)
  // ink: a highlighter's translucency is its stroke's alpha
  const stroke =
    el.stroke && el.strokeWidth > 0 && !el.strokeKind ? withOpacity(el.stroke, el.opacity) : null
  const box = offset(el)
  const added = addElement(slide, {
    kind: preset?.kind ?? 'rect',
    offset: box,
    ...(preset?.adjustments ? { adjustments: preset.adjustments } : {}),
    ...(solid ? { fillColor: solid } : {}),
    ...(stroke ? { stroke: { color: stroke, widthEmu: emu(el.strokeWidth) } } : {}),
    ...(el.flipH ? { flipH: true } : {}),
    ...(el.flipV ? { flipV: true } : {}),
  })
  // ink keeps its name, which marks it as ink when the deck comes back (import.ts)
  if (el.ink)
    added.anchor.originalXml = added.anchor.originalXml.replace(
      /(<p:cNvPr id="\d+" name=")Shape /,
      `$1${el.name === 'Highlighter' ? 'Highlighter' : 'Ink'} `,
    )
  // freeforms first: replacing the geometry resets pending patches
  if (!preset) {
    setShapeCustomGeometry(slide, added.id, pathToCustGeom(shapeGeometry(el).d, box.cx, box.cy))
  }
  // dashes, a gradient line, caps, joins and compound lines go through the engine's stroke
  const lineGradient = stroke && el.strokeGradient ? gradient(el.strokeGradient, el.opacity) : null
  const dash = el.strokeDash?.preset ?? (el.strokeStyle ? DASH[el.strokeStyle] : undefined)
  if (stroke && (dash || lineGradient || el.strokeCap || el.strokeJoin || el.strokeCompound)) {
    added.stroke = {
      fill: lineGradient
        ? {
            type: 'gradient',
            stops: lineGradient.stops,
            angle: lineGradient.angle ?? 0,
          }
        : { type: 'solid', color: stroke },
      width: emu(el.strokeWidth),
      ...(dash ? { dash } : {}),
      ...(el.strokeCap ? { cap: el.strokeCap } : {}),
      ...(el.strokeJoin ? { join: el.strokeJoin } : {}),
      ...(el.strokeCompound ? { compound: el.strokeCompound } : {}),
    }
    added.dirtyStroke = true
  }
  rotate(added, el.rotation)
  addEffects(slide, added.id, el)
  if (el.fillPattern) patternFill(slide, added.id, el.fillPattern, el.opacity)
  if (el.bevel) addBevel(slide, added.id, el.bevel)
  if (typeof el.fill !== 'string' && !sketched) {
    const patch = gradient(el.fill, el.opacity)
    if (patch) setElementFill(opened, slide, added.id, patch)
  }
  // a picture or texture fill replaces the colour (the notice names a missing picture)
  if (el.fillImage) return shapePicture(opened, slide, added.id, el.fillImage, load, el.opacity, el)
  return true
}

/** a pattern fill as `<a:pattFill>` in place of the shape's solid fill */
function patternFill(slide: Slide, id: string, pattern: PatternFill, opacity: number): void {
  const live = slide.elements.find((e) => e.id === id)
  const fg = colorXml(withOpacity(pattern.fg, opacity) ?? '#000000')
  const bg = colorXml(withOpacity(pattern.bg, opacity) ?? '#ffffff')
  if (!live || !fg || !bg) return
  const xml = `<a:pattFill prst="${pattern.preset}"><a:fgClr>${fg}</a:fgClr><a:bgClr>${bg}</a:bgClr></a:pattFill>`
  live.anchor.originalXml = live.anchor.originalXml.replace(
    /(<\/a:prstGeom>|<\/a:custGeom>)(<a:solidFill>(?:(?!<\/a:solidFill>)[\s\S])*<\/a:solidFill>|<a:noFill\/>)?/,
    `$1${xml}`,
  )
}

/** PowerPoint's top bevel: a straight-on scene and the shape's `<a:sp3d><a:bevelT>` */
function addBevel(slide: Slide, id: string, bevel: NonNullable<ShapeElement['bevel']>): void {
  const live = slide.elements.find((e) => e.id === id)
  if (!live) return
  const xml =
    '<a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d>' +
    `<a:sp3d><a:bevelT w="${emu(bevel.width)}" h="${emu(bevel.height)}" prst="${bevel.preset}"/></a:sp3d>`
  live.anchor.originalXml = live.anchor.originalXml.replace('</p:spPr>', `${xml}</p:spPr>`)
}

/** Arrowheads PowerPoint can draw; square and bar caps have no equivalent. */
const ENDS: Partial<Record<LineCap, 'arrow' | 'triangle' | 'stealth' | 'diamond' | 'oval'>> = {
  arrow: 'arrow',
  triangle: 'triangle',
  circle: 'oval',
  stealth: 'stealth',
  diamond: 'diamond',
}

export function line(opened: OpenedPptx, index: number, slide: Slide, el: LineElement): void {
  const color = withOpacity(el.stroke, el.opacity) ?? '#000000'
  if (el.connector) return connector(slide, el, color)
  const drawn = drawnLineFreeform(el)
  if (drawn) {
    const parts = freeform(slide, drawn, el.stroke, el.opacity, el.rotation)
    // a realistic kind: its layers grouped
    if (parts.length > 1)
      groupWritten(
        opened,
        index,
        parts.map((p) => p.id),
      )
    return
  }
  const added = addElement(slide, {
    kind: 'line',
    // the segment runs through the middle of the element's box
    offset: { x: emu(el.x), y: emu(el.y + el.height / 2), cx: Math.max(1, emu(el.width)), cy: 0 },
    stroke: { color, widthEmu: emu(el.strokeWidth) },
  })
  lineStroke(added, el)
  rotate(added, el.rotation)
}

/** `xml` with its first shape named `name` */
export const renamed = (xml: string, name = ''): string =>
  xml.replace(
    /(<p:cNvPr\b[^>]*?\sname=)("[^"]*"|'[^']*')/,
    (_all, head: string) => `${head}"${escapeXmlAttr(name)}"`,
  )

/** the id prefix of a group `groupWritten` made, until `reparseGrouped` parses it */
const GROUPED = 'gladgroup_'

/**
 * Elements just written to slide `index` (a drawn line's layers; a shape with its fill's
 * and outline's freeforms) grouped where the first of them was, as raw XML. The engine's
 * groupElements reparses the whole slide each time, so a slide of many such shapes took
 * time growing with their square; `reparseGrouped` parses the slide once at the end.
 * `box`: the frame of a group of the document (else what the members cover).
 */
export function groupWritten(
  opened: OpenedPptx,
  index: number,
  ids: string[],
  box?: EmuRect,
): SlideElement | undefined {
  const slide = opened.deck.slides[index]
  if (!slide) return
  const members = ids.flatMap((id) => slide.elements.filter((e) => e.id === id))
  if (members.length < (box ? 1 : 2)) return
  const xml = buildGrpSpXml(
    slide,
    box ?? calcBoundingBox(members),
    members.map((e) => patchedElementXml(e)).join(''),
  )
  const at = slide.elements.indexOf(members[0]!)
  const grouped = new Set(members)
  const rest = slide.elements.filter((e) => !grouped.has(e))
  const made: SlideElement = {
    id: `${GROUPED}${at}`,
    type: 'passthrough',
    kind: 'unknown',
    anchor: { spIndex: at, originalXml: xml, range: [0, 0] },
    transform: { offset: { x: 0, y: 0, cx: 0, cy: 0 }, rot: 0, flipH: false, flipV: false },
  }
  rest.splice(at, 0, made)
  slide.elements = rest
  slide.structureDirty = true
  return made
}

/** slide `index` parsed again when `groupWritten` left raw groups on it */
export function reparseGrouped(opened: OpenedPptx, index: number): void {
  if (opened.deck.slides[index]?.elements.some((e) => e.id.startsWith(GROUPED)))
    materializeSlide(opened, index)
}

/**
 * A drawn line or outline (drawn.ts) as freeforms filled with the stroke colour, no
 * outline, turned and flipped as its element: one for a plain kind, one per layer in the
 * layer's colour and alpha for a realistic kind.
 */
export function freeform(
  slide: Slide,
  f: Freeform,
  color: string,
  opacity: number,
  rotation: number,
  flips: { flipH?: boolean; flipV?: boolean } = {},
): SlideElement[] {
  const plain = f.layers.length === 1 && f.layers[0]!.tone === 'body' && f.layers[0]!.alpha >= 1
  return f.layers.map((layer) =>
    freeformLayer(
      slide,
      f,
      layer,
      plain ? color : drawnToneColor(color, layer.tone),
      opacity * layer.alpha,
      rotation,
      flips,
    ),
  )
}

function freeformLayer(
  slide: Slide,
  f: Freeform,
  layer: Freeform['layers'][number],
  color: string,
  opacity: number,
  rotation: number,
  flips: { flipH?: boolean; flipV?: boolean },
): SlideElement {
  const cx = Math.max(1, emu(f.width))
  const cy = Math.max(1, emu(f.height))
  const added = addElement(slide, {
    kind: 'rect',
    offset: { x: emu(f.x), y: emu(f.y), cx, cy },
    fillColor: withOpacity(color, opacity * f.opacity) ?? '#000000',
    ...(flips.flipH ? { flipH: true } : {}),
    ...(flips.flipV ? { flipV: true } : {}),
  })
  setShapeCustomGeometry(slide, added.id, {
    w: cx,
    h: cy,
    cmds: [
      { op: 'M', pts: [0, 0] },
      { op: 'L', pts: [cx, cy] },
      { op: 'Z', pts: [] },
    ],
  })
  // one a:path per piece (the engine writes one)
  added.anchor.originalXml = added.anchor.originalXml
    .replace(/<a:custGeom>[\s\S]*?<\/a:custGeom>/, () => freeformXml(f, layer))
    .replace('</p:spPr>', '<a:ln><a:noFill/></a:ln></p:spPr>')
  rotate(added, rotation)
  return added
}

/** a line's dash and compound type (a double or triple rule) through the engine's stroke */
function lineStroke(added: ReturnType<typeof addElement>, el: LineElement): void {
  const size = (px: number) => (px < 2.5 ? 'sm' : px > 4 ? 'lg' : 'med')
  const ends = (
    [
      ['headEnd', el.startCap, el.startCapSize],
      ['tailEnd', el.endCap, el.endCapSize],
    ] as const
  )
    .map(([tag, kind, dimensions]) =>
      ENDS[kind]
        ? `<a:${tag} type="${ENDS[kind]}" w="${dimensions ? size(dimensions.width) : 'med'}" len="${dimensions ? size(dimensions.length) : 'med'}"/>`
        : '',
    )
    .join('')
  if (ends) added.anchor.originalXml = added.anchor.originalXml.replace('</a:ln>', `${ends}</a:ln>`)
  const dash = el.strokeDash?.preset ?? DASH[el.strokeStyle]
  added.stroke = {
    ...added.stroke!,
    ...(dash ? { dash } : {}),
    ...(el.strokeCompound ? { compound: el.strokeCompound } : {}),
  }
  added.dirtyStroke = true
}

/**
 * A connector as PowerPoint's `p:cxnSp`: its box and flips, `bentConnector3` or
 * `curvedConnector3`. A vertical one is PowerPoint's connector turned 90°, its box the
 * page box turned back about the center.
 */
function connector(slide: Slide, el: LineElement, color: string): void {
  const { kind, bend } = el.connector!
  const box = connectorFrame(el)
  const added = addElement(slide, {
    kind: kind === 'elbow' ? 'lineBent' : kind === 'curved' ? 'lineCurved' : 'line',
    offset: { ...offset({ ...el, ...box }), cy: emu(box.height) },
    stroke: { color, widthEmu: emu(el.strokeWidth) },
    ...(kind === 'elbow' && bend !== undefined
      ? { adjustments: { adj1: Math.round(bend * 100000) } }
      : {}),
    ...(box.flipH ? { flipH: true } : {}),
    ...(box.flipV ? { flipV: true } : {}),
  })
  lineStroke(added, el)
  rotate(added, box.rotation)
}

/** The box (px), quarter turn and flips a connector's `a:xfrm` says. */
export function connectorFrame(el: LineElement) {
  const c = el.connector!
  const vertical = !!c.vertical && c.kind !== 'straight'
  const { start, end } = connectorEnds(el)
  const width = vertical ? el.height : el.width
  const height = vertical ? el.width : el.height
  return {
    x: el.x + (el.width - width) / 2,
    y: el.y + (el.height - height) / 2,
    width,
    height,
    rotation: vertical ? 90 : 0,
    flipH: vertical ? start.y > end.y : !!c.flipH,
    flipV: vertical ? start.x < end.x : !!c.flipV,
  }
}

/** A group's children in page coordinates: its offset and rotation folded in. */
export function flatten(group: Extract<CanvasElement, { type: 'group' }>): CanvasElement[] {
  const cx = group.x + group.width / 2
  const cy = group.y + group.height / 2
  const angle = (group.rotation * Math.PI) / 180
  return group.children.flatMap((child) => {
    const ox = group.x + child.x + child.width / 2 - cx
    const oy = group.y + child.y + child.height / 2 - cy
    const px = cx + ox * Math.cos(angle) - oy * Math.sin(angle)
    const py = cy + ox * Math.sin(angle) + oy * Math.cos(angle)
    const placed = {
      ...child,
      x: px - child.width / 2,
      y: py - child.height / 2,
      rotation: child.rotation + group.rotation,
      opacity: child.opacity * group.opacity,
      // a hidden group hides its children, which carry no hidden flag of their own
      ...(group.hidden ? { hidden: true } : {}),
      // the group's link applies to each of its children, and its effects after their own
      // (an exit leaves every child, one with an entrance of its own too)
      ...(child.link || !group.link ? {} : { link: group.link }),
    } as CanvasElement
    setEffects(placed, [...effectsOf(child), ...effectsOf(group)])
    return placed.type === 'group' ? flatten(placed) : [placed]
  })
}
