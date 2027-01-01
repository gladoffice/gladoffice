// SPDX-License-Identifier: Apache-2.0
// PPTX import: render-tree nodes as artboard elements (shapes, lines, pictures, groups, tables, charts) (import.ts).
import {
  createImage,
  createLine,
  ADJUSTABLE,
  absoluteCommands,
  MASKS,
  maskOutline,
  shapeForPreset,
  shapeTextBox,
  textInShape,
  thereAndBack,
  connectionSites,
  connectorBox,
  connectorEnds,
  createShape,
  createText,
  textParagraphs,
  linkHref,
  safeLinkUrl,
  uid,
  type CanvasElement,
  type GroupElement,
  type ShapeElement,
  type TextElement,
  type ImageElement,
  type ImageZoom,
  type LineElement,
} from '@gladoffice/artboard/model'
import { textRectOf } from '@gladoffice/artboard/data/shape-preset'
import {
  decodeNumericCharRefs,
  elementSpid,
  shapeAlt,
  type PictureElement as PptxPicture,
  type SlideElement,
  type TableElement as PptxTable,
  type TextElement as PptxText,
  type TextRun as PptxRun,
} from '@gladoffice/pptx-engine'
import {
  imageSizeFromBytes,
  type GroupRenderNode,
  type PictureRenderNode,
  type RenderFill,
  type RenderNode,
  type RenderStroke,
  type ShapeRenderNode,
  type TableRenderNode,
} from '@gladoffice/pptx-render'
import { chartSvg } from './chart-svg'
import { chartData, chartRepresentable, fileChartMark, fileObjectMark } from './chart'
import { chartExSvg, parseChartEx } from './chartex'
import { mediaFromPart } from './media'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { tableFrom, type ImportedCell } from './table'
import { keepTableStyle, styledTable } from './table-styles'
import { polygonPath, roundRectPath, viewBoxPath } from './svg-path'
import { stepOfAction } from './show-links'
import { EMU_PER_PX } from './units'
import { pictureRecolor } from './recolor'
import { frameFields } from './frame'
import {
  ARROW_CAPS,
  MIME,
  RASTERIZE,
  RASTER_URL,
  type SlideContext,
  css,
  extOf,
  note,
  placed,
  round,
} from './import-context'
import {
  effects,
  fill,
  filledPicture,
  fxOf,
  pictureFill,
  shadow,
  strokeLook,
  strokeStyle,
} from './import-fill'
import { runStyle, textElement, hasWords } from './import-text'
import { diagramFromData } from '@gladoffice/diagram-core/ooxml'
import { readOutline, restoreOutline } from './diagram-outline'
import { hiddenIds } from './hidden'

function inTextRect(shape: ShapeElement, text: TextElement) {
  for (const [side, px] of Object.entries(shapeTextBox(shape, text)))
    text[side as 'x' | 'y' | 'width' | 'height'] = round(px)
}

function shapeNode(node: ShapeRenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId) as PptxText | undefined
  const name = src?.name
  const { x, y, w, h } = node.box
  if (node.line) {
    effects(node, ctx)
    return lineNode(node, ctx)
  }
  // a straight-on top bevel draws as a lighting gradient; other 3-D draws flat
  const scene = src?.scene3d
  const bevel = scene?.bevelTop
  const flatBevel =
    !!bevel && !scene!.extrusionEmu && !scene!.cameraRot && /Front$/.test(scene!.cameraPreset)
  if (bevel) note(ctx, 'shape.bevel', 'approx')
  if (node.extrusion && !flatBevel) note(ctx, 'shape.3d', 'approx')
  if (node.fillOverlay) note(ctx, 'fill.overlay', 'approx')
  const body = src?.text
  const local = { x: 0, y: 0, w, h }
  const unseen = node.fill.kind === 'none' && !(node.stroke && node.stroke.widthPx > 0)
  const linked = ctx.links.has(node.sourceId)
  // the box's glow falls on its glyphs (design-styles.md, Text glow)
  if (unseen && (body || linked)) effects({ ...node, glow: undefined }, ctx)
  // a no-fill box's shadow and glow fall on the glyphs
  const onGlyphs = (text: TextElement) => {
    const sh = shadow(node.shadow)
    if (sh) text.shadow = sh
    const glow = fxOf(node).glow
    if (glow && !text.glow) text.glow = glow
  }
  const prst = src?.presetGeometry ?? (src?.customGeometry ? undefined : 'rect')
  // the text of an unseen shape is alone, unless its preset has a place for it in the shape; a
  // pair has no effects by paragraph
  const parts = !!src && !!ctx.byParagraph?.has(elementSpid(src) ?? -1)
  const ofDiagram = !!ctx.nodes?.has(node.sourceId)
  const ruled =
    ofDiagram ||
    (!!body && hasWords(body) && !node.placeholder && !parts && !!prst && !!textRectOf(prst, w, h))
  if (unseen && !ruled) {
    if (!body && !linked) return null
    // an empty placeholder comes as an empty box; one without a role goes (markPlaceholders)
    const text =
      body && textElement(body, node.text, { x, y, w, h }, ctx, name, !!node.placeholder, linked)
    if (text) {
      onGlyphs(text)
      if (node.placeholder && text.text) note(ctx, 'placeholder.flattened', 'info')
      return placed(text, node)
    }
    // nothing to see, but an area of the slide to click
    if (!linked) return null
  }

  const pill = prst === 'roundRect' && (node.cornerRadiusPx ?? 0) >= Math.min(w, h) / 2 - 0.5
  // a preset the library draws (all of PowerPoint's) keeps its adjustments and draws from
  // them; a freeform comes as its path
  const library = !pill && prst ? shapeForPreset(prst) : undefined
  const adjustable = library ? ADJUSTABLE[library] : undefined
  const exact = pill || !!library
  const shapeId = pill ? 'pill' : (library ?? 'rect')
  const path = exact ? undefined : outline(node, w, h)
  if (!exact && !path) note(ctx, 'shape.preset', 'approx')
  if (
    !exact &&
    node.fill.kind !== 'none' &&
    (node.fillPathData || (node.strokePathData && !node.pathData))
  )
    note(ctx, 'shape.open-path', 'approx')
  // a picture or texture fill (docs/spec/editors.md, Picture and texture fill)
  const filled = node.fill.kind === 'image' ? pictureFill(node.fill, ctx, 'fill') : undefined
  const xml = src?.anchor.originalXml
  // a SmartArt shape laid out from its data has no XML, and not the box its picture was cropped
  // for: cropped to the box it has, the picture is not stretched
  const cut = node.fill.kind === 'image' ? node.fill : undefined
  const cropped =
    !xml && (cut?.srcRect || Object.values(cut?.fillRect ?? {}).some((inset) => inset < 0))
  const picture =
    filled &&
    (cropped && filled.mode === 'stretch'
      ? { ...filled, mode: 'fill' as const }
      : filledPicture(filled, xml ?? '', w, h))
  // a pattern fill: PowerPoint's preset in its two colours
  const pattern =
    node.fill.kind === 'pattern'
      ? { preset: node.fill.preset, fg: css(node.fill.fg), bg: css(node.fill.bg) }
      : undefined
  const stroke = node.stroke && node.stroke.widthPx > 0 ? node.stroke : undefined
  const shape = createShape({
    shapeId,
    ...(path ? { path } : {}),
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    fill: picture ? 'transparent' : pattern ? pattern.fg : fill(node.fill, ctx),
    ...(picture ? { fillImage: picture } : {}),
    ...(pattern ? { fillPattern: pattern } : {}),
    ...(bevel
      ? {
          bevel: {
            width: round(bevel.wEmu / EMU_PER_PX),
            height: round(bevel.hEmu / EMU_PER_PX),
            preset: bevel.preset,
          },
        }
      : {}),
    strokeWidth: stroke ? round(stroke.widthPx) : 0,
    ...(stroke
      ? { stroke: css(stroke.color), strokeStyle: strokeStyle(stroke), ...strokeLook(stroke) }
      : {}),
    ...(node.box.flipH ? { flipH: true } : {}),
    ...(node.box.flipV ? { flipV: true } : {}),
    ...(name ? { name } : {}),
    ...(adjustable
      ? { adjust: { ...adjustable.defaults, ...pick(src?.adjust, adjustable.defaults) } }
      : {}),
  })
  if (picture && !picture.src) {
    const url = (node.fill as Extract<RenderFill, { kind: 'image' }>).dataUrl!
    ctx.pictures.push({
      bytes: () => fromBase64(url.slice(url.indexOf(',') + 1)),
      ext: RASTER_URL.exec(url)![1]!,
      target: shape,
      context: ctx,
    })
  }
  const sh = shadow(node.shadow)
  if (!unseen || !ruled) {
    if (sh) shape.shadow = sh
    Object.assign(shape, fxOf(node))
  }
  // ink drawn here (or PowerPoint's ink converted to shapes): a freeform with no fill named
  // as ink is ink again, which the eraser removes
  if (
    path &&
    /^(none|transparent)$/.test(shape.fill as string) &&
    /^(Ink|Highlighter)\b/.test(name ?? '')
  ) {
    shape.ink = true
    // a highlighter's translucency came as its stroke's alpha
    const stroke = shape.stroke ?? ''
    if (/^#[0-9a-f]{8}$/.test(stroke)) {
      shape.opacity = round(parseInt(stroke.slice(7), 16) / 255)
      shape.stroke = stroke.slice(0, 7)
    }
  }
  const text = body ? textElement(body, node.text, local, ctx, name, ofDiagram) : null
  if (node.placeholder && text) note(ctx, 'placeholder.flattened', 'info')
  if (!text) return placed(shape, node)
  // a shape with text is the shape and its text, grouped (Decisions 6)
  shape.x = 0
  shape.y = 0
  if (unseen) onGlyphs(text)
  inTextRect(shape, text)
  const group: GroupElement = {
    id: uid(),
    type: 'group',
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    rotation: round(node.box.rotationDeg),
    opacity: 1,
    children: [shape, text],
    ...(name ? { name } : {}),
  }
  return group
}

/** a shape's outline from the render tree, as a path in the 0 0 100 100 viewBox */
function outline(node: ShapeRenderNode, w: number, h: number): string | undefined {
  if (w <= 0 || h <= 0) return undefined
  const areas = [node.pathData, node.fillPathData].filter(Boolean).join(' ')
  const lines = node.strokePathData ?? ''
  // PowerPoint never fills these lines, whatever fill the shape has or is given; dashes would
  // fall between each other on the way back, so a dashed shape without a fill has them once
  const once = !areas || !lines || (node.fill.kind === 'none' && node.stroke?.dash)
  const d = `${areas} ${once ? lines : thereAndBack(lines)}`.trim()
  if (d) return viewBoxPath(d, w, h)
  if (node.polygonPoints?.length) return polygonPath(node.polygonPoints, w, h)
  if (node.cornerRadiusPx) return roundRectPath(node.cornerRadiusPx, w, h)
  return undefined
}

function lineNode(node: ShapeRenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId) as PptxText | undefined
  const pts = node.line!.points
  if (pts.length < 4 || !node.stroke) return null
  const { x, y, w, h, rotationDeg } = node.box
  const cx = x + w / 2
  const cy = y + h / 2
  const rad = (rotationDeg * Math.PI) / 180
  const at = (px: number, py: number) => {
    const dx = x + px - cx
    const dy = y + py - cy
    return [
      cx + dx * Math.cos(rad) - dy * Math.sin(rad),
      cy + dx * Math.sin(rad) + dy * Math.cos(rad),
    ]
  }
  const [x1, y1] = at(pts[0]!, pts[1]!)
  const [x2, y2] = at(pts[pts.length - 2]!, pts[pts.length - 1]!)
  const length = Math.hypot(x2! - x1!, y2! - y1!)
  const width = round(node.stroke.widthPx)
  const height = Math.max(24, width * 4)
  const head = node.line!.headEnd
  const tail = node.line!.tailEnd
  // PowerPoint's connectors: elbows and curves keep their kind, a glued line its glue
  const preset = src?.presetGeometry ?? ''
  const kind = /^bentConnector/.test(preset)
    ? 'elbow'
    : /^curvedConnector/.test(preset)
      ? 'curved'
      : src?.connection
        ? 'straight'
        : null
  if (kind) {
    // three-segment elbows and curves are drawn exactly; the others approximately
    if (kind !== 'straight' && !preset.endsWith('3')) note(ctx, 'line.connector-shape', 'approx')
    const box = connectorBox({ x: x1!, y: y1! }, { x: x2!, y: y2! })
    const adj = preset === 'bentConnector3' ? src?.adjust?.adj1 : undefined
    const bend = adj === undefined || adj === 50000 ? undefined : adj / 100000
    const quarter = Math.round((((rotationDeg % 360) + 360) % 360) / 90) % 2 === 1
    const line = createLine({
      x: round(box.x),
      y: round(box.y),
      width: round(box.width),
      height: round(box.height),
      stroke: css(node.stroke.color),
      strokeWidth: width,
      strokeStyle: strokeStyle(node.stroke),
      ...lineCompound(node.stroke),
      startCap: head ? ARROW_CAPS[head.type] : 'none',
      endCap: tail ? ARROW_CAPS[tail.type] : 'none',
      ...(head
        ? { startCapSize: { length: head.lengthPx / width, width: head.widthPx / width } }
        : {}),
      ...(tail
        ? { endCapSize: { length: tail.lengthPx / width, width: tail.widthPx / width } }
        : {}),
      connector: {
        kind,
        ...(quarter && kind !== 'straight' ? { vertical: true } : {}),
        ...(bend !== undefined ? { bend } : {}),
        ...(box.flipH ? { flipH: true } : {}),
        ...(box.flipV ? { flipV: true } : {}),
      },
      ...(src?.name ? { name: src.name } : {}),
    })
    if (src?.connection) (ctx.glue ??= []).push({ line, connection: src.connection })
    return line
  }
  if (pts.length > 4 || node.line!.bezier) note(ctx, 'line.connector-shape', 'approx')
  let rotation = (Math.atan2(y2! - y1!, x2! - x1!) * 180) / Math.PI
  rotation = round(((rotation % 360) + 360) % 360)
  const line = createLine({
    x: round((x1! + x2!) / 2 - length / 2),
    y: round((y1! + y2!) / 2 - height / 2),
    width: round(length),
    height,
    rotation: rotation > 180 ? round(rotation - 360) : rotation,
    stroke: css(node.stroke.color),
    strokeWidth: width,
    strokeStyle: strokeStyle(node.stroke),
    ...lineCompound(node.stroke),
    startCap: head ? ARROW_CAPS[head.type] : 'none',
    endCap: tail ? ARROW_CAPS[tail.type] : 'none',
    ...(head
      ? { startCapSize: { length: head.lengthPx / width, width: head.widthPx / width } }
      : {}),
    ...(tail ? { endCapSize: { length: tail.lengthPx / width, width: tail.widthPx / width } } : {}),
    ...(src?.name ? { name: src.name } : {}),
  })
  return line
}

/** a line's compound type (`a:ln cmpd`): a double or triple rule, as on shapes */
const lineCompound = (s: RenderStroke): Partial<LineElement> => ({
  ...(s.compound && s.compound !== 'sng' ? { strokeCompound: s.compound } : {}),
  ...(s.dash && s.dashPreset
    ? { strokeDash: { preset: s.dashPreset, values: s.dash.map((v) => v / s.widthPx) } }
    : {}),
})

/** the adjustments a preset names, from the file's values */
function pick(
  values: Record<string, number> | undefined,
  names: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const name of Object.keys(names)) if (values?.[name] !== undefined) out[name] = values[name]!
  return out
}

/**
 * Glues imported connectors to the elements they name. An end is glued
 * only where our connection site is where PowerPoint drew it, so a later edit never jumps
 * the line (PowerPoint's sites differ from ours on some shapes).
 */
export function glueConnectors(ctx: SlideContext): void {
  for (const { line, connection } of ctx.glue ?? []) {
    const ends = connectorEnds(line)
    for (const which of ['start', 'end'] as const) {
      const ref = connection[which]
      const target = ref ? ctx.bySpid.get(ref.id) : undefined
      if (!ref || !target) continue
      const sites = connectionSites(target)
      const site = ref.idx % sites.length
      const at = sites[site]!
      if (Math.hypot(at.x - ends[which].x, at.y - ends[which].y) <= 2)
        line.connector![which] = { id: target.id, site }
      else note(ctx, 'line.connection', 'info')
    }
  }
  ctx.glue = []
}

/** presets that look the same flipped (PowerPoint mirrors a flipped picture's geometry) */
const SYMMETRIC = new Set(['rect', 'ellipse', 'roundRect', 'diamond'])

/**
 * A picture's geometry as its radius, circle or mask (docs/spec/editors.md, Pictures cut
 * to a shape): `roundRect` its radius (a pill at adj ≥ 50000), `ellipse` the circle,
 * another preset the library shape that draws it, a freeform the menu's mask it outlines.
 */
function pictureOutline(
  el: ImageElement,
  node: PictureRenderNode,
  src: PptxPicture | undefined,
  ctx: SlideContext,
): void {
  const { w, h, flipH, flipV } = node.box
  const prst = src?.presetGeometry
  const corner = node.clip?.cornerRadiusPx
  if (prst === 'roundRect' && (corner ?? 0) >= Math.min(w, h) / 2 - 0.5) el.mask = 'pill'
  else if (corner) el.radius = round(corner)
  else if (prst === 'ellipse') el.radius = 'circle'
  else if (prst && prst !== 'rect') {
    const mask = shapeForPreset(prst)
    if (mask) el.mask = mask
    // its yellow handles, and a flip of a shape that is not symmetric, are not kept
    if (
      !mask ||
      (src?.adjust && Object.keys(src.adjust).length) ||
      ((flipH || flipV) && !SYMMETRIC.has(prst))
    )
      note(ctx, 'picture.clip', 'approx')
  } else if (src?.customGeometry && node.clip?.pathData) {
    const mask = maskOfPath(node.clip.pathData, w, h, flipH, flipV)
    if (mask) el.mask = mask
    else note(ctx, 'picture.clip', 'approx')
  } else if (node.clip?.polygonPoints || node.clip?.pathData) note(ctx, 'picture.clip', 'approx')
}

/**
 * The Crop to shape menu's mask whose outline a freeform picture has at its size (px),
 * mirrored back when the picture is flipped (how export writes it); none: undefined.
 */
function maskOfPath(
  d: string,
  w: number,
  h: number,
  flipH: boolean,
  flipV: boolean,
): string | undefined {
  const points = (path: string) => absoluteCommands(path).flatMap((c) => c.pts)
  const got = points(d).map((v, i) => (i % 2 ? (flipV ? h - v : v) : flipH ? w - v : v))
  const tolerance = Math.max(0.5, Math.max(w, h) / 500)
  return MASKS.find((id) => {
    const want = points(maskOutline({ mask: id, width: w, height: h })!.d)
    return want.length === got.length && want.every((v, i) => Math.abs(v - got[i]!) <= tolerance)
  })
}

function pictureNode(node: PictureRenderNode, ctx: SlideContext): CanvasElement | null {
  const found = ctx.byId.get(node.sourceId)
  // an OLE object shows the preview picture PowerPoint stored with it
  const ole = found?.type === 'passthrough' ? found : undefined
  const src = (ole ? ole.previewPicture : found) as PptxPicture | undefined
  const name = found?.name
  if (ole) note(ctx, 'object.ole', 'approx')
  // a 3D model becomes the 3D model element over its picture (scene3d-embed.md, Files)
  const model3d = found ? ctx.model3d?.(found) : null
  if (model3d) {
    const { x, y, w, h } = node.box
    const poster =
      node.dataUrl && /^data:image\/(png|jpeg|webp);/.test(node.dataUrl) ? node.dataUrl : undefined
    return placed(
      model3d({ x: round(x), y: round(y), width: round(w), height: round(h) }, poster),
      node,
    )
  }
  // an embedded clip the browser plays becomes a media element over its poster
  const clip = src?.media
  if (clip && !clip.external && clip.target) {
    const bytes = ctx.media.get(clip.target)
    const { x, y, w, h } = node.box
    const el = bytes
      ? mediaFromPart(
          clip.target,
          bytes,
          clip.kind,
          { x: round(x), y: round(y), width: round(w), height: round(h) },
          node.dataUrl && /^data:image\/(png|jpeg|gif|webp);/.test(node.dataUrl)
            ? node.dataUrl
            : undefined,
          name,
        )
      : null
    if (el) return el
  }
  if (node.media) note(ctx, 'picture.media', 'lost')
  const recolor = pictureRecolor(src)
  // the effects it maps draw on the page; one it cannot map is drawn without
  if (node.lum || (!recolor && (node.duotone || node.clrChange || node.biLevel != null)))
    note(ctx, 'picture.recolor', 'approx')
  const { x, y, w, h } = node.box
  const bytes = src?.mediaRef ? ctx.media.get(src.mediaRef) : undefined
  const size = bytes ? imageSizeFromBytes(bytes) : undefined
  const naturalAspect = size && size.h > 0 ? size.w / size.h : 0
  const el = createImage({
    src:
      node.dataUrl && !/^data:image\/(x-)?(emf|wmf|emz|wmz|tiff?)[;,]/.test(node.dataUrl)
        ? node.dataUrl
        : '',
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    naturalAspect: round(naturalAspect * 10000) / 10000,
    flipH: node.box.flipH,
    flipV: node.box.flipV,
    opacity: node.opacity ?? 1,
    ...(recolor ? { recolor } : {}),
    ...(ole ? { extensions: fileObjectMark() } : {}),
    ...(name ? { name } : {}),
  })
  const mediaRef = src?.mediaRef
  if (!el.src && mediaRef && RASTERIZE.has(extOf(mediaRef)))
    ctx.pictures.push({
      bytes: () => ctx.media.get(mediaRef),
      ext: extOf(mediaRef),
      target: el,
      context: ctx,
    })
  // PowerPoint stretches the visible part over the box. When that part already has the
  // box's shape, the editable cover-fit crop draws the same; otherwise it is a stretch
  // crop (schema 3). Negative fractions (a letterbox) are stretch crops too.
  const r = node.srcRect ?? { l: 0, t: 0, r: 0, b: 0 }
  const visW = 1 - r.l - r.r
  const visH = 1 - r.t - r.b
  const fits =
    !!naturalAspect &&
    Math.min(r.l, r.t, r.r, r.b) >= 0 &&
    Math.abs((naturalAspect * visW) / visH / (w / h) - 1) <= 0.01
  if (fits) {
    el.cropScale = round((naturalAspect > w / h ? 1 / visH : 1 / visW) * 10000) / 10000
    el.cropX = r.l + r.r > 0 ? round((r.l / (r.l + r.r)) * 10000) / 10000 : 0.5
    el.cropY = r.t + r.b > 0 ? round((r.t / (r.t + r.b)) * 10000) / 10000 : 0.5
  } else if (node.srcRect || naturalAspect) {
    const f = (v: number) => round(v * 10000) / 10000
    el.stretch = { l: f(r.l), t: f(r.t), r: f(r.r), b: f(r.b) }
  }
  pictureOutline(el, node, src, ctx)
  if (node.stroke && node.stroke.widthPx > 0) {
    el.borderColor = css(node.stroke.color)
    el.borderWidth = round(node.stroke.widthPx)
  }
  const sh = shadow(node.shadow)
  if (sh) el.shadow = sh
  Object.assign(el, fxOf(node))
  return placed(el, node)
}

function groupNode(node: GroupRenderNode, ctx: SlideContext): CanvasElement | null {
  // a SmartArt diagram is the drawing PowerPoint stored with it: its shapes, as a group
  const source = ctx.byId.get(node.sourceId)
  if (source?.type === 'passthrough' && source.kind === 'smartart')
    note(ctx, 'object.smartart', 'approx')
  // a mind map or flowchart of ours; a master's is its shapes, as on the slides that show it
  const kept =
    source?.type === 'group' && ctx.tagPart && !node.decoration
      ? readOutline(source.anchor.originalXml, ctx.tagPart)
      : undefined
  const engine = node.children.flatMap((c) => ctx.byId.get(c.sourceId) ?? [])
  if (kept)
    for (const c of engine)
      if (kept.children.get(Number(c.nvId))?.kind === 'node') (ctx.nodes ??= new Set()).add(c.id)
  const children: CanvasElement[] = []
  for (const c of node.children) {
    const el = nodeElement(c, ctx)
    if (!el) continue
    children.push(el)
    // a child's own shape id in the group, so a save can keep it (Saving onto the original)
    const nvId = Number(ctx.byId.get(c.sourceId)?.nvId)
    if (source?.type === 'group' && Number.isInteger(nvId)) ctx.childSpids?.set(el.id, nvId)
  }
  if (!children.length) return null
  const { w, h } = node.box
  if (node.box.flipH || node.box.flipV) {
    // the artboard group has no flip: mirror the children instead
    const mirror = (c: CanvasElement, w: number, h: number) => {
      if (node.box.flipH) c.x = round(w - c.x - c.width)
      if (node.box.flipV) c.y = round(h - c.y - c.height)
      if (c.type === 'shape' || c.type === 'image') {
        if (node.box.flipH) c.flipH = !c.flipH
        if (node.box.flipV) c.flipV = !c.flipV
      }
      if (node.box.flipH !== node.box.flipV) c.rotation = -c.rotation
      if (c.type !== 'group') return
      const inShape = textInShape(c)
      c.children.forEach((child) => mirror(child, c.width, c.height))
      // the words keep their alignment, and a line that does not wrap its edge
      if (inShape) inTextRect(c.children[0] as ShapeElement, c.children[1] as TextElement)
    }
    children.forEach((c) => mirror(c, w, h))
  }
  const src = ctx.byId.get(node.sourceId)
  // its outline too when we lay its layout out ourselves: PowerPoint's drawing shows until
  // the first node edit (docs/spec/smartart.md, PowerPoint files)
  const data = src?.type === 'passthrough' ? src.diagramData : undefined
  const diagram =
    data &&
    diagramFromData(data.xml, data.layoutId, (rel) => {
      const path = data.media?.[rel]
      const bytes = path ? ctx.media.get(path) : undefined
      const mime = path ? MIME[extOf(path)] : undefined
      return bytes && mime ? `data:${mime};base64,${toBase64(bytes)}` : undefined
    })
  const group: GroupElement = {
    id: uid(),
    type: 'group',
    x: round(node.box.x),
    y: round(node.box.y),
    width: round(w),
    height: round(h),
    rotation: round(node.box.rotationDeg),
    opacity: 1,
    children,
    ...(src?.name ? { name: src.name } : {}),
    ...(diagram ? { diagram } : {}),
  }
  if (kept && !node.box.flipH && !node.box.flipV)
    restoreOutline(group, kept, ctx, hiddenIds({ elements: engine }))
  return group
}

function tableNode(node: TableRenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId) as PptxTable | undefined
  if (!src) return null
  const styled = styledTable(src, ctx.tableStyles)
  const cells: ImportedCell[] = node.cells.map((cell) => {
    const style = styled.cells.get(`${cell.row}:${cell.col}`)
    const model = src.rows[cell.row]?.[cell.col]
    const body = style?.body ?? model?.text
    let text = body ? textElement(body, cell.text, { x: 0, y: 0, w: cell.w, h: cell.h }, ctx) : null
    // An empty styled cell still needs its text defaults when the user starts typing.
    if (!text && style) {
      const first = body?.paragraphs.flatMap((p) => p.runs)[0]
      const defaults: PptxRun = {
        text: '',
        color: style.look.color,
        bold: style.look.bold,
        italic: style.look.italic,
        fontFamily: style.look.fontFamily,
        ...first,
      }
      text = createText({
        text: '',
        ...runStyle(defaults, 'Calibri', ctx.pageIds),
      })
    }
    // Cells have no element-level link slot; put a whole-cell link back on its runs.
    if (text?.link) {
      const href = linkHref(text.link)
      if (href)
        text.paragraphs = textParagraphs(text).map((p) => ({
          ...p,
          runs: p.runs.map((r) => ({ ...r, href })),
        }))
      delete text.link
    }
    const f = fill(cell.fill, ctx)
    const solid =
      style?.look.fill ??
      (styled.definitionXml ? undefined : typeof f === 'string' ? f : f.stops[0]?.color)
    const side = (s: RenderStroke | undefined) =>
      s
        ? {
            color: css(s.color),
            width: round(s.widthPx),
            ...(s.dash ? { strokeDash: strokeLook(s).strokeDash } : {}),
          }
        : undefined
    const b = cell.borders ?? {}
    const insets = cell.text?.insets
    return {
      // the model's column index counts tc elements, which is the grid column
      row: cell.row,
      col: cell.col,
      colSpan: cell.gridSpan ?? 1,
      rowSpan: cell.rowSpan ?? 1,
      text,
      verticalAlign: cell.text?.anchor ?? 'top',
      ...(typeof f !== 'string'
        ? { fill: f }
        : solid && solid !== 'transparent'
          ? { fill: solid }
          : {}),
      borders:
        style && styled.definitionXml
          ? style.look.borders
          : Object.fromEntries(
              (
                [
                  ['top', side(b.t)],
                  ['right', side(b.r)],
                  ['bottom', side(b.b)],
                  ['left', side(b.l)],
                ] as const
              ).filter(([, v]) => v),
            ),
      padding: insets ? round((insets.l + insets.r + insets.t + insets.b) / 4) : 10,
    }
  })
  const steps = (grid: number[]) => grid.slice(1).map((g, i) => round(g - grid[i]!))
  const table = tableFrom(node.box, steps(node.gridX), steps(node.gridY), cells)
  keepTableStyle(table, styled, ctx.tableStyles)
  table.rotation = round(node.box.rotationDeg)
  if (src.rtl) table.rtl = true
  if (src.name) table.name = src.name
  return table
}

export function nodeElement(node: RenderNode, ctx: SlideContext): CanvasElement | null {
  const src = ctx.byId.get(node.sourceId)
  // a chartex frame (or the fallback shape PowerPoint stores beside it) drawn here
  const el =
    (src?.anchor?.originalXml.includes('<cx:chart') ? chartExElement(node, src, ctx) : null) ??
    nodeElementInner(node, ctx)
  const spid = el && src ? elementSpid(src) : null
  if (spid != null) ctx.bySpid.set(spid, el!)
  const link = ctx.links.get(node.sourceId)
  if (el && link) {
    if (link.kind === 'action') {
      const step = stepOfAction(link.action)
      if (step) el.link = { show: step }
    } else if (link.kind === 'slide') {
      const page = ctx.pageIds[link.slideIndex]
      if (page) el.link = { page }
    } else {
      const url = safeLinkUrl(link.url)
      if (url) el.link = { url }
    }
  }
  if (el?.type === 'image' && el.link && 'page' in el.link && src) {
    const zoom = zoomOf(src)
    if (zoom) el.zoom = zoom
  }
  // an equation GladOffice saved: a picture named Equation, its LaTeX the alternative text
  if (el?.type === 'image' && src?.type === 'picture' && /^Equation\b/.test(src.name ?? '')) {
    if (src.descr) el.equation = decodeNumericCharRefs(src.descr)
  } else if ((el?.type === 'image' && !!el.src) || el?.type === 'chart' || el?.type === 'group') {
    const alt = shapeAlt(src?.anchor?.originalXml ?? '')
    if (alt !== undefined) el.alt = alt
  }
  return el
}

/**
 * A linked picture that is a zoom: PowerPoint's slide or section zoom (whose fallback
 * picture this is), or a picture named as GladOffice names the zooms it saves.
 */
function zoomOf(src: SlideElement): ImageZoom | undefined {
  const xml = src.anchor?.originalXml ?? ''
  const back = /\breturnToParent="(\d)"/.exec(xml)?.[1]
  if (/<pslz:sldZm\b/.test(xml)) return { kind: 'slide', ...(back === '1' ? { return: true } : {}) }
  if (/<psez:sectionZm\b|<psuz:summaryZm\b/.test(xml))
    return { kind: 'section', ...(back !== '0' ? { return: true } : {}) }
  if (/^Slide Zoom\b/.test(src.name ?? '')) return { kind: 'slide' }
  if (/^Section Zoom\b/.test(src.name ?? '')) return { kind: 'section', return: true }
  return undefined
}

export function forEachImage(els: CanvasElement[], fn: (el: ImageElement) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    if (el.type === 'group') forEachImage(el.children, fn)
  }
}

/** a shape marked as an empty picture frame: the frame again, in the shape's box */
function frameNode(node: ShapeRenderNode, marker: string): CanvasElement {
  const { x, y, w, h, flipH, flipV } = node.box
  const el = createImage({
    ...frameFields(marker),
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    flipH,
    flipV,
  })
  const sh = shadow(node.shadow)
  if (sh) el.shadow = sh
  Object.assign(el, fxOf(node))
  return placed(el, node)
}

function nodeElementInner(node: RenderNode, ctx: SlideContext): CanvasElement | null {
  switch (node.type) {
    case 'shape':
    case 'text': {
      const marker = ctx.frames?.get(node.sourceId)
      if (marker) return frameNode(node as ShapeRenderNode, marker)
      return shapeNode(node as ShapeRenderNode, ctx)
    }
    case 'picture':
      return pictureNode(node as PictureRenderNode, ctx)
    case 'group':
      return groupNode(node as GroupRenderNode, ctx)
    case 'table':
      return tableNode(node as TableRenderNode, ctx)
    // the renderer has no chart node for a chart without a value
    case 'placeholder-chip':
    case 'chart': {
      const src = ctx.byId.get(node.sourceId)
      const name = src?.name
      if (src?.type === 'chart' && chartRepresentable(src.chart)) {
        // an editable chart, redrawn from its data (number formats, axis scales and text
        // sizes are PowerPoint's defaults until edited)
        note(ctx, 'chart.redrawn', 'approx')
        const { x, y, w, h } = node.box
        return {
          id: uid(),
          type: 'chart',
          x: round(x),
          y: round(y),
          width: round(w),
          height: round(h),
          rotation: round(node.box.rotationDeg),
          opacity: 1,
          chart: chartData(src.chart),
          extensions: fileChartMark(),
          ...(name ? { name } : {}),
        }
      }
      if (node.type !== 'chart') {
        note(ctx, 'object.unsupported', 'lost')
        return null
      }
      // otherwise drawn as a picture; the chart part is saved as it was
      note(ctx, 'object.chart', 'approx')
      const { x, y, w, h } = node.box
      return createImage({
        src: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(chartSvg(node)))}`,
        x: round(x),
        y: round(y),
        width: round(w),
        height: round(h),
        naturalAspect: h > 0 ? round((w / h) * 10000) / 10000 : 0,
        extensions: fileObjectMark(),
        ...(name ? { name } : {}),
      })
    }
    default:
      note(ctx, 'object.unsupported', 'lost')
      return null
  }
}

/** waterfall, histogram, Pareto, box and whisker and treemap charts, as a picture */
function chartExElement(
  node: RenderNode,
  src: SlideElement,
  ctx: SlideContext,
): CanvasElement | null {
  const xml = ctx.chartExXml?.(src)
  const chart = xml ? parseChartEx(xml, ctx.palette) : null
  if (!chart) return null
  note(ctx, 'object.chart', 'approx')
  const { x, y, w, h } = node.box
  return createImage({
    src: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(chartExSvg(chart, w, h)))}`,
    x: round(x),
    y: round(y),
    width: round(w),
    height: round(h),
    naturalAspect: h > 0 ? round((w / h) * 10000) / 10000 : 0,
    extensions: fileObjectMark(),
    ...(src.name ? { name: src.name } : {}),
  })
}
