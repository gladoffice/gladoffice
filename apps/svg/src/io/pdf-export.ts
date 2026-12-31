// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF export of the SVG editor (docs/spec/svg-editor.md, PDF): the drawing at one moment
 * as one vector page the artboard's size in points, with pdf-lib. No DOM: the app's Export
 * dialog and the CLI (`svg export --format pdf`, `convert --to pdf`) run this same code.
 */
import type { PDFDocument, PDFFont, PDFImage, PDFName, PDFOperator, PDFPage } from 'pdf-lib'
import { fromBase64 } from '@gladoffice/platform/base64'
import { displayProjectAt } from '../engine/apply'
import { pathDataToCubicPaths, type CubicPath } from '../engine/path'
import { shapeToPathData } from '../engine/to-path'
import { hasBackground } from '../model/background'
import { clipShapeOf, drawnChildren, maskLayerOf } from '../model/clip'
import { hasEffects } from '../model/effects'
import { matrixForTransform, multiplyMatrices, type Matrix } from '../model/geometry'
import { drawnMarkers } from '../model/markers'
import type { Paint, Project, SceneNode, Stroke, TextNode, Vec2 } from '../model/types'
import type { TranslationMessage } from '../i18n'
import '../i18n/en-late'
import { keepsPreservedPaint, rootSize, type SvgText } from './svg-serialization'
import { fixedLength } from './svg-arc'
import { gradientPattern, rgbaOf, stopsHaveAlpha, type Rgba } from './pdf-paint'

/** points per CSS px: 96 px to the inch */
const PT_PER_PX = 0.75

export interface PdfExportOptions {
  /** the moment drawn, ms (default 0) */
  timeMs?: number
  /** Design mode: bones in the setup pose */
  setupPose?: boolean
  /** text layers as outlines (Convert to outlines); others are written in Helvetica */
  text?: SvgText
  /** the drawing fitted on paper, turned as the drawing is, inside a margin in points; none: a page its size */
  paper?: { size: 'a4' | 'letter'; margin: number }
}

export interface PdfExportResult {
  bytes: Uint8Array
  pagePt: { width: number; height: number }
  /** what was left out or simplified, each kind once */
  notices: TranslationMessage[]
  /** nothing was left out or simplified: the page looks as the drawing does */
  exact: boolean
}

const PAPER = { a4: [595.28, 841.89], letter: [612, 792] } as const

/** what a layer takes from the groups round it and the model keeps as attributes */
const INHERITED = [
  'fill-rule',
  'clip-rule',
  'fill-opacity',
  'stroke-opacity',
  'stroke-miterlimit',
] as const
type Inherited = Partial<Record<(typeof INHERITED)[number], string>>

const inherit = (from: Inherited, attrs: Record<string, string> | undefined): Inherited => {
  const own = INHERITED.filter((name) => attrs?.[name] && attrs[name].trim() !== 'inherit')
  return own.length
    ? { ...from, ...Object.fromEntries(own.map((n) => [n, attrs![n]!.trim()])) }
    : from
}

/** kept attributes that change the look, each with the values that do not */
const PLAIN: Record<string, RegExp> = {
  'alignment-baseline': /^(auto|baseline|alphabetic)$/,
  'baseline-shift': /^(0|baseline)$/,
  'clip-path': /^none$/,
  'dominant-baseline': /^(auto|alphabetic)$/,
  dx: /^0?$/,
  dy: /^0?$/,
  filter: /^none$/,
  'font-style': /^normal$/,
  'font-variant': /^normal$/,
  mask: /^none$/,
  'paint-order': /^(normal|fill( stroke)?( markers)?)$/,
  preserveAspectRatio: /^(none|xMidYMid( meet)?)$/,
  rotate: /^0?$/,
  style:
    /^(?!.*(^|[;\s])(clip|filter|mask|offset|rotate|scale|text-shadow|text-transform|transform|translate|zoom))/s,
  'text-decoration': /^none$/,
  textLength: /^$/,
  'transform-origin': /^0(px)?( 0(px)?)?$/,
  'vector-effect': /^none$/,
  'word-spacing': /^(normal|0(px)?)$/,
  'writing-mode': /^(lr|lr-tb|horizontal-tb)$/,
}

const attrsHaveMore = (attrs: Record<string, string> = {}): boolean =>
  Object.entries(attrs).some(
    ([name, value]) =>
      // clip paths, masks and filters stay in the SVG only
      (name !== 'fill' && name !== 'stroke' && value.includes('url(')) ||
      (Object.hasOwn(PLAIN, name) && !PLAIN[name]!.test(value.trim())),
  )

/** whether a layer has an effect or a kept attribute the page cannot show */
const hasMore = (node: SceneNode): boolean =>
  hasEffects(node) ||
  !!node.blend ||
  Object.keys(drawnMarkers(node)).length > 0 ||
  (!!node.attrs?.pathLength && !!node.stroke?.dash.length) ||
  attrsHaveMore(node.attrs)

/** the same for the root: its opacity, clip path and style, and how it fits a viewport of another shape */
const rootHasMore = (attrs: Record<string, string>, sameShape: boolean): boolean => {
  const { preserveAspectRatio: fit = '', opacity, ...rest } = attrs
  return (
    fraction(opacity) < 1 ||
    (!sameShape && !/^(xMidYMid( meet)?)?$/.test(fit.trim())) ||
    attrsHaveMore(rest)
  )
}

/** where a layer is drawn: its px on the drawing, its opacity, and what it inherits */
interface Place {
  world: Matrix
  opacity: number
  kept: Inherited
}

type Lib = typeof import('pdf-lib')

interface DrawnImage {
  image: PDFImage
  /** the turn its Exif orientation gives it: PDF viewers ignore Exif */
  turn?: { rotDeg: number; flipH: boolean; flipV: boolean } | undefined
}

interface Writer {
  lib: Lib
  pdf: PDFDocument
  page: PDFPage
  ops: PDFOperator[]
  text?: SvgText
  /** the default page space from the drawing's px: patterns are placed in it */
  pageMatrix: Matrix
  alphaStates: Map<string, PDFName>
  fonts: Map<string, PDFFont>
  images: Map<string, DrawnImage | null>
  notes: Set<string>
  textFamilies: Set<string>
  leftOut: Set<string>
  patternCount: number
  /** a group's opacity went to each layer in it, so they show through one another */
  groupOpacity: boolean
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

/** The drawing at `timeMs` as a one-page vector PDF. */
export async function exportPdf(
  project: Project,
  options: PdfExportOptions = {},
): Promise<PdfExportResult> {
  const lib = await import('pdf-lib')
  const posed = displayProjectAt(project, options.timeMs ?? 0, undefined, {
    setupPose: options.setupPose,
  })
  const pdf = await lib.PDFDocument.create({ updateMetadata: false })
  pdf.setTitle(project.name || 'Untitled SVG')
  pdf.setCreator('GladOffice')
  pdf.setProducer('GladOffice')
  const size = rootSize(posed, posed.preserved?.rootAttributes)
  let width = (fixedLength(size.width) || posed.width) * PT_PER_PX
  let height = (fixedLength(size.height) || posed.height) * PT_PER_PX
  const sameShape = Math.abs(width / height / (posed.width / posed.height) - 1) < 0.001
  const { paper } = options
  if (paper) {
    const [short, long] = PAPER[paper.size]
    ;[width, height] = width > height ? [long, short] : [short, long]
  }
  const page = pdf.addPage([width, height])
  const edge = 2 * (paper?.margin ?? 0)
  const scale = Math.min((width - edge) / posed.width, (height - edge) / posed.height)
  const pageMatrix: Matrix = {
    a: scale,
    b: 0,
    c: 0,
    d: -scale,
    e: (width - posed.width * scale) / 2,
    f: (height + posed.height * scale) / 2,
  }
  const w: Writer = {
    lib,
    pdf,
    page,
    ops: [],
    ...(options.text ? { text: options.text } : {}),
    pageMatrix,
    alphaStates: new Map(),
    fonts: new Map(),
    images: new Map(),
    notes: new Set(),
    textFamilies: new Set(),
    leftOut: new Set(),
    patternCount: 0,
    groupOpacity: false,
  }
  const { a, b, c, d, e, f } = pageMatrix
  w.ops.push(lib.pushGraphicsState(), lib.concatTransformationMatrix(a, b, c, d, e, f))
  // a page the drawing's size cuts what lies off the artboard by itself
  if (paper)
    w.ops.push(
      lib.rectangle(0, 0, posed.width, posed.height),
      lib.PDFOperator.of(lib.PDFOperatorNames.ClipNonZero),
      lib.endPath(),
    )
  if (hasBackground(posed.background)) {
    const ground = rgbaOf(posed.background)
    if (ground) {
      w.ops.push(lib.pushGraphicsState())
      setAlpha(w, ground.a, 1)
      w.ops.push(
        lib.setFillingRgbColor(ground.r, ground.g, ground.b),
        lib.rectangle(0, 0, posed.width, posed.height),
        lib.fill(),
        lib.popGraphicsState(),
      )
    }
  }
  if (posed.preserved?.head.some((entry) => /<style[\s>]/i.test(entry))) w.notes.add('keptMarkup')
  if (rootHasMore(posed.preserved?.rootAttributes ?? {}, sameShape)) w.notes.add('keptMarkup')
  const seen = new Set<string>()
  const root: Place = {
    world: IDENTITY,
    opacity: 1,
    kept: inherit({}, posed.preserved?.rootAttributes),
  }
  for (const id of posed.rootIds) await drawNode(w, posed, id, root, seen)
  w.ops.push(lib.popGraphicsState())
  // one by one: a plot's hundred thousand points are too many arguments for one call
  for (const op of w.ops) page.pushOperators(op)
  const notices: TranslationMessage[] = []
  for (const note of ['keptMarkup', 'textFont', 'pictures', 'stopOpacity'])
    if (w.notes.has(note))
      notices.push(
        note === 'textFont'
          ? { key: 'export.pdf.textFont', vars: { fonts: [...w.textFamilies].sort().join(', ') } }
          : { key: `export.pdf.${note}` },
      )
  if (w.leftOut.size) {
    const characters = [...w.leftOut]
    if (characters.length > 5) characters.splice(5, Infinity, '…')
    notices.push({ key: 'export.pdf.leftOut', vars: { characters: characters.join(' ') } })
  }
  const exact = !notices.length && !w.groupOpacity
  return { bytes: await pdf.save(), notices, exact, pagePt: { width, height } }
}

async function drawNode(
  w: Writer,
  project: Project,
  id: string,
  parent: Place,
  seen: Set<string>,
): Promise<void> {
  const node = project.nodes[id]
  if (!node || seen.has(id) || !node.visible) return
  if (node.attrs?.display === 'none' || node.attrs?.visibility === 'hidden') return
  seen.add(id)
  if (node.type === 'foreign') {
    w.notes.add('keptMarkup')
    return
  }
  if (hasMore(node)) w.notes.add('keptMarkup')
  const local = matrixForTransform(node.transform)
  const at: Place = {
    world: multiplyMatrices(parent.world, local),
    opacity: parent.opacity * clamp(node.opacity),
    kept: inherit(parent.kept, node.attrs),
  }
  const { lib } = w
  w.ops.push(
    lib.pushGraphicsState(),
    lib.concatTransformationMatrix(local.a, local.b, local.c, local.d, local.e, local.f),
  )
  if (node.type === 'group') {
    const shape = clipShapeOf(project, node)
    if (shape) clipTo(w, shape, inherit(at.kept, shape.attrs))
    if (maskLayerOf(project, node)) w.notes.add('keptMarkup')
    const children = drawnChildren(project, node)
    if (
      clamp(node.opacity) < 1 &&
      (children.length > 1 || project.nodes[children[0]!]?.type === 'group')
    )
      w.groupOpacity = true
    for (const child of children) await drawNode(w, project, child, at, seen)
  } else if (node.type === 'image') {
    await drawImage(w, node.href, node.width, node.height, node.attrs, at.opacity)
  } else if (node.type === 'text' && w.text?.outlines?.get(node.id) === undefined) {
    await drawText(w, node, at)
  } else {
    drawShape(w, node, outlineOf(w, node)!, at)
  }
  w.ops.push(lib.popGraphicsState())
}

/** The outline of a shape, a path or a text with outlines, in its own space. */
function outlineOf(
  w: Writer,
  node: Exclude<SceneNode, { type: 'group' | 'image' | 'foreign' }>,
): string | undefined {
  if (node.type === 'path') return node.d
  return node.type === 'text' ? w.text?.outlines?.get(node.id) : shapeToPathData(node)
}

/** Clips what the group draws to its clipping shape, until the group's state is restored. */
function clipTo(
  w: Writer,
  shape: NonNullable<ReturnType<typeof clipShapeOf>>,
  kept: Inherited,
): void {
  const d = outlineOf(w, shape)
  if (d === undefined) return void w.notes.add('keptMarkup')
  tracePaths(w, pathDataToCubicPaths(d) ?? [], matrixForTransform(shape.transform))
  const N = w.lib.PDFOperatorNames
  const evenOdd = kept['clip-rule'] === 'evenodd'
  w.ops.push(w.lib.PDFOperator.of(evenOdd ? N.ClipEvenOdd : N.ClipNonZero), w.lib.endPath())
}

function applyPaint(w: Writer, node: SceneNode, { world, opacity, kept }: Place) {
  const fill = keepsPreservedPaint(node, 'fill') ? keptPaint(w) : node.fill
  const strokePaint = keepsPreservedPaint(node, 'stroke') ? keptPaint(w) : node.stroke?.paint
  const stroke = node.stroke && strokePaint && strokePaint.kind !== 'none' ? node.stroke : null
  const filled = fill.kind !== 'none'
  if (!filled && !stroke) return
  // SVG defaults: the fill's own alpha and the stroke's apart
  const fillAlpha = filled ? setPaint(w, fill, false, world) : 1
  const strokeAlpha = stroke ? setPaint(w, strokePaint!, true, world) : 1
  setAlpha(
    w,
    opacity * fillAlpha * fraction(kept['fill-opacity']),
    opacity * strokeAlpha * fraction(kept['stroke-opacity']),
  )
  if (stroke) setStroke(w, stroke, Number.parseFloat(kept['stroke-miterlimit'] ?? '') || 4)
  return { filled, stroke }
}

/** The path's fill and stroke, in the node's own space. */
function drawShape(w: Writer, node: SceneNode, d: string, at: Place): void {
  const paths = pathDataToCubicPaths(d)
  if (!paths?.length) return
  const paint = applyPaint(w, node, at)
  if (!paint) return
  const { filled, stroke } = paint
  const { lib } = w
  tracePaths(w, paths)
  const evenOdd = at.kept['fill-rule'] === 'evenodd'
  const N = lib.PDFOperatorNames
  const name = filled
    ? stroke
      ? evenOdd
        ? N.FillEvenOddAndStroke
        : N.FillNonZeroAndStroke
      : evenOdd
        ? N.FillEvenOdd
        : N.FillNonZero
    : N.StrokePath
  w.ops.push(lib.PDFOperator.of(name))
}

/** The paths as the current path of the page, through `m`. */
function tracePaths(w: Writer, paths: CubicPath[], m: Matrix = IDENTITY): void {
  const { lib } = w
  const at = ({ x, y }: Vec2, by: Vec2 = { x: 0, y: 0 }): [number, number] => {
    const [px, py] = [x + by.x, y + by.y]
    return [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f]
  }
  for (const { vertices: v, inTangents: tin, outTangents: tout, closed } of paths) {
    w.ops.push(lib.moveTo(...at(v[0]!)))
    const segment = (from: number, to: number) =>
      w.ops.push(
        lib.appendBezierCurve(...at(v[from]!, tout[from]!), ...at(v[to]!, tin[to]!), ...at(v[to]!)),
      )
    for (let i = 1; i < v.length; i++) segment(i - 1, i)
    if (closed) {
      if (v.length > 1) segment(v.length - 1, 0)
      w.ops.push(lib.closePath())
    }
  }
}

/** A paint the editor keeps verbatim (a pattern, an unmapped gradient): left out, said once. */
function keptPaint(w: Writer): Paint {
  w.notes.add('keptMarkup')
  return { kind: 'none' }
}

/** Sets the fill or stroke colour; the alpha the paint itself carries. */
function setPaint(w: Writer, paint: Paint, stroking: boolean, world: Matrix): number {
  const { lib } = w
  if (paint.kind === 'solid') {
    const color = rgbaOf(paint.color) ?? { r: 0, g: 0, b: 0, a: 1 }
    w.ops.push(
      stroking
        ? lib.setStrokingRgbColor(color.r, color.g, color.b)
        : lib.setFillingRgbColor(color.r, color.g, color.b),
    )
    return color.a
  }
  if (paint.kind === 'none') return 1
  if (stopsHaveAlpha(paint.stops)) w.notes.add('stopOpacity')
  const matrix = multiplyMatrices(w.pageMatrix, world)
  const name = gradientPattern(w.lib, w.pdf, w.page, paint, matrix, `GoP${w.patternCount++}`)
  const { PDFName, PDFOperator, PDFOperatorNames: N } = lib
  w.ops.push(
    PDFOperator.of(stroking ? N.StrokingColorspace : N.NonStrokingColorspace, [
      PDFName.of('Pattern'),
    ]),
    PDFOperator.of(stroking ? N.StrokingColorN : N.NonStrokingColorN, [name]),
  )
  return 1
}

function setStroke(w: Writer, stroke: Stroke, miterLimit: number): void {
  const { lib } = w
  const caps = { butt: 0, round: 1, square: 2 } as const
  const joins = { miter: 0, round: 1, bevel: 2 } as const
  w.ops.push(
    lib.setLineWidth(Math.max(0, stroke.width)),
    lib.setLineCap(caps[stroke.cap] as never),
    lib.setLineJoin(joins[stroke.join] as never),
    lib.PDFOperator.of(lib.PDFOperatorNames.SetLineMiterLimit, [lib.PDFNumber.of(miterLimit)]),
  )
  const dash = stroke.dash.filter((n) => Number.isFinite(n) && n >= 0)
  if (dash.length && dash.some((n) => n > 0))
    w.ops.push(lib.setDashPattern(dash.length % 2 ? [...dash, ...dash] : dash, stroke.dashOffset))
}

/** One graphics state per fill and stroke alpha pair, made once. */
function setAlpha(w: Writer, fill: number, stroke: number): void {
  const ca = round(clamp(fill))
  const CA = round(clamp(stroke))
  if (ca === 1 && CA === 1) return
  const key = `${ca}/${CA}`
  let name = w.alphaStates.get(key)
  if (!name) {
    const state = w.pdf.context.obj({ Type: 'ExtGState', ca, CA })
    name = w.page.node.newExtGState('GoA', state)
    w.alphaStates.set(key, name)
  }
  w.ops.push(w.lib.setGraphicsState(name))
}

/** Text no carried font outlines: Helvetica (bold from 600); said once. */
async function drawText(w: Writer, node: TextNode, at: Place): Promise<void> {
  const { lib } = w
  if (!node.text.trim()) return
  const family = node.fontFamily
    .split(',')[0]!
    .trim()
    .replace(/^["']|["']$/g, '')
  if (family.toLowerCase() !== 'helvetica') {
    w.notes.add('textFont')
    w.textFamilies.add(family)
  }
  const bold = node.fontWeight >= 600
  const key = bold ? lib.StandardFonts.HelveticaBold : lib.StandardFonts.Helvetica
  let font = w.fonts.get(key)
  if (!font) {
    font = await w.pdf.embedFont(key)
    w.fonts.set(key, font)
  }
  // characters WinAnsi cannot write are left out, those that show named
  const drawn = new Set(font.getCharacterSet())
  let text = ''
  for (const char of node.text)
    if (drawn.has(char.codePointAt(0)!)) text += char
    else if (/[^\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(char)) w.leftOut.add(char)
  if (!text) return
  const paint = applyPaint(w, node, at)
  if (!paint) return
  const width = font.widthOfTextAtSize(text, node.fontSize)
  const x = node.textAnchor === 'middle' ? -width / 2 : node.textAnchor === 'end' ? -width : 0
  const mode = lib.TextRenderingMode
  w.ops.push(
    lib.beginText(),
    lib.setFontAndSize(w.page.node.newFontDictionary(font.name, font.ref), node.fontSize),
    lib.setTextRenderingMode(
      paint.stroke ? (paint.filled ? mode.FillAndOutline : mode.Outline) : mode.Fill,
    ),
    lib.setTextMatrix(1, 0, 0, -1, x, 0),
    lib.showText(font.encodeText(text)),
    lib.endText(),
  )
}

/** A PNG or JPEG data URL fitted as `xMidYMid meet`; any other picture is left out. */
async function drawImage(
  w: Writer,
  href: string,
  width: number,
  height: number,
  attrs: Record<string, string> | undefined,
  opacity: number,
): Promise<void> {
  if (!href || width <= 0 || height <= 0) return
  let drawn = w.images.get(href)
  if (drawn === undefined) {
    const match = /^data:image\/(png|jpe?g);base64,(.*)$/is.exec(href.trim())
    drawn = null
    if (match)
      try {
        const bytes = fromBase64(match[2]!.replace(/\s+/g, ''))
        const { exifTurn, jpegUpright, stripJpegMetadata } =
          await import('@gladoffice/ooxml-repair/jpeg')
        if (match[1]!.toLowerCase() === 'png') {
          const { pngOrientation } = await import('@gladoffice/ooxml-repair/png')
          drawn = { image: await w.pdf.embedPng(bytes), turn: exifTurn(pngOrientation(bytes)) }
        } else {
          const jpeg = stripJpegMetadata(bytes)
          const turn = jpegUpright(jpeg) ?? undefined
          drawn = { image: await w.pdf.embedJpg(turn?.bytes ?? jpeg), turn }
        }
      } catch {
        drawn = null
      }
    w.images.set(href, drawn)
  }
  if (!drawn) {
    w.notes.add('pictures')
    return
  }
  const { lib } = w
  const { image, turn } = drawn
  const sideways = !!turn && turn.rotDeg % 180 !== 0
  let [x, y, iw, ih] = [0, 0, width, height]
  if ((attrs?.preserveAspectRatio ?? '').trim() !== 'none') {
    const [seenWidth, seenHeight] = sideways
      ? [image.height, image.width]
      : [image.width, image.height]
    const k = Math.min(width / seenWidth, height / seenHeight)
    iw = seenWidth * k
    ih = seenHeight * k
    x = (width - iw) / 2
    y = (height - ih) / 2
  }
  const name = w.page.node.newXObject('GoI', image.ref)
  w.ops.push(lib.pushGraphicsState())
  setAlpha(w, opacity, opacity)
  if (turn) {
    // about the middle of the box, the flip before the turn: the last matrix applies first
    const [cos, sin] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ][turn.rotDeg / 90]!
    w.ops.push(
      lib.concatTransformationMatrix(cos!, sin!, -sin!, cos!, x + iw / 2, y + ih / 2),
      lib.concatTransformationMatrix(turn.flipH ? -1 : 1, 0, 0, turn.flipV ? -1 : 1, 0, 0),
    )
    if (sideways) [iw, ih] = [ih, iw]
    ;[x, y] = [-iw / 2, -ih / 2]
  }
  w.ops.push(
    // a picture's rows run top-down in this y-down space
    lib.concatTransformationMatrix(iw, 0, 0, -ih, x, y + ih),
    lib.drawObject(name),
    lib.popGraphicsState(),
  )
}

const clamp = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1)
/** an opacity as CSS writes it: a number or a percentage; 1 for anything else */
const fraction = (text = '1') => clamp(Number.parseFloat(text) / (text.endsWith('%') ? 100 : 1))
const round = (value: number) => Math.round(value * 1000) / 1000

export type { Rgba }
