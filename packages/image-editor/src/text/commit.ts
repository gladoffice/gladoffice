// SPDX-License-Identifier: Apache-2.0
// The Text tool's commit (docs/spec/image-editor.md, Tools → Text; Full image editor →
// Text): the text box drawn into a new layer named after its text. Loaded when a text is first
// committed. The editor's Text tool gives the box's place, text, font, size, bold and colour;
// `box` carries what a pack's Text options add (vertical text, stroke, shadow) and the CSS the
// live text box gets for it.
import { fontExtents } from '@gladoffice/ui/css-baseline'
import { same } from '../formats/psd-effects'
import { weightOf, type Step, type TileEdit } from '../history'
import { blank, type Layer, type Pixels } from '../pixels'
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import {
  contentBounds,
  keptBox,
  quadBounds,
  splitWhole,
  withOutside,
  type Outside,
} from '../outside'
import { contentBox } from '../transform'
import type { ToolContext } from '../tools/context'
import type { PenPath } from '../tools/pen/path'
import { affineOf, applied, compose, isMove, translate, type Affine } from './affine'
import { drawText } from './draw'
import { hasEffects, textExtra, type TextExtra } from './extra'
import { movedPath } from './on-path'
import { psdOnly } from './psd-only'
import { sameWarp, warpInto, type TextWarp } from './warp'
import { aboveBaseline, canvasMeasure, cssFont, drawnLines, LINE, underline } from './layout'
import { baseStyle, largest, runsOf, type Run } from './runs'

// the editor's Text tool reads a text layer's runs through the commit's module
export { baseStyle, fromRuns, runsOf } from './runs'

type Box = [number, number, number, number]
/** a text's lettering: the canvas part, and what reaches past the canvas */
type Drawn = { pixels: Pixels; outside?: Outside | undefined }

/** what a text layer keeps beside its pixels (docs/spec/image-editor.md, Text stays editable) */
export interface TextSource {
  spec: TextSpec
  /** the box its lettering covered when it was last drawn (transformed), in picture pixels */
  box: Box
  /**
   * the map of the text as laid out from its place onto the picture when it was last drawn
   * (a free transform's scale, turn or flip); absent: none (Text stays editable)
   */
  transform?: Affine
  /**
   * a Photoshop warp we do not draw (Custom, Cylinder), as read from a PSD: written back while
   * the text is not redrawn, so a plain round trip keeps it (a redraw makes a new source)
   */
  psdWarp?: unknown
}

/** the Text tool's extra settings, set by a pack's Text options (`OptionsDef` for 'text') */
export interface TextBox {
  /** settings the commit reads (e.g. orientation, stroke, shadow) */
  extra: Record<string, unknown>
  /** CSS added to the live text box's style (e.g. `writing-mode: vertical-rl`) */
  css: string
}

export interface TextSpec {
  /** the box's top-left corner, in picture pixels */
  x: number
  y: number
  value: string
  font: string
  /** px */
  size: number
  bold: boolean
  /** `#rrggbb` */
  color: string
  italic?: boolean
  underline?: boolean
  /**
   * the text's runs, each with its own style (Tools › Text: styles on selected characters);
   * absent: one run of the whole `value` in the base style above (font … underline)
   */
  runs?: Run[]
  box: TextBox
  /** a text on a path: one line laid along a copy of the path from `offset` px (Tools › Text: type on a path) */
  path?: OnPath
  /** a paragraph text's frame from (x, y), px: lines wrap at its width and stop at its height (Tools › Text: Paragraph text) */
  frame?: { width: number; height: number }
  /** Warp Text: the lettering drawn through a warp style's envelope (Tools › Text: Warp Text) */
  warp?: TextWarp
}

export interface OnPath {
  path: PenPath
  offset: number
}

/**
 * How far below its line box's top CSS sets a line's baseline: half the leading plus the
 * font's ascent (`c`'s font, `size` px), so the drawn text sits where the text box showed it
 * (docs/spec/image-editor.md, Tools › Text: the box and the drawn text line up).
 */
export function cssBaseline(c: CanvasRenderingContext2D, size: number): number {
  const { ascent, descent } = fontExtents(c, size)
  return aboveBaseline(size, ascent, descent)
}

/** the name a text gives its layer: its first line */
const nameOf = (value: string): string => value.trim().split('\n')[0]!.slice(0, 32)

/** the text drawn on a transparent picture of the document's size */
async function render(doc: PictureDoc, style: TextSpec | (() => TextSpec), transform?: Affine) {
  const first = typeof style === 'function' ? style() : style
  await loadFonts(runsOf(first))
  const spec = typeof style === 'function' ? style() : style
  return { spec, drawn: draw(doc, spec, transform) }
}

/** where the lettering may reach as laid out, before its transform and effects: its path, its columns or its lines */
function laidBox(spec: TextSpec, runs: readonly Run[], vertical: boolean): Box {
  const { x, y, frame, path } = spec
  if (path) {
    const points = path.path.anchors.flatMap((a) => [[a.x, a.y], a.in ?? [], a.out ?? []])
    const xs = points.flatMap((p) => p[0] ?? [])
    const ys = points.flatMap((p) => p[1] ?? [])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  if (vertical) {
    if (frame) return [x - frame.width, y, x, y + frame.height]
    // an upright character is its size long, one on its side no longer
    const size = largest(runs, spec.size)
    const lines = spec.value.split('\n').map((l) => [...l].length)
    return [x - lines.length * size * LINE, y, x, y + Math.max(...lines) * size]
  }
  const measure = canvasMeasure(document.createElement('canvas').getContext('2d')!)
  const lines = drawnLines(runs, x, y, measure, baseStyle(spec), frame)
  return [
    x,
    y,
    Math.max(x, ...lines.flatMap((l) => l.pieces.map((p) => p.x + p.width))),
    Math.max(y, ...lines.map((l) => l.bottom)),
  ]
}

const boundsThrough = ([x0, y0, x1, y1]: Box, m: Affine): Box =>
  quadBounds([applied(m, x0, y0), applied(m, x1, y0), applied(m, x1, y1), applied(m, x0, y1)])

/** where the lettering and its effects may reach, through `m`, on whole pixels */
function reach(spec: TextSpec, runs: readonly Run[], extra: TextExtra, m: Affine): Box {
  const [x0, y0, x1, y1] = laidBox(spec, runs, extra.vertical)
  // letters lean and hang past their line, the stroke and the shadow past the letters
  const pad =
    largest(runs, spec.size) +
    extra.strokeWidth +
    (extra.shadow
      ? Math.max(Math.abs(extra.shadowX), Math.abs(extra.shadowY)) + extra.shadowBlur
      : 0)
  return boundsThrough([x0 - pad, y0 - pad, x1 + pad, y1 + pad], m)
}

/** the most pixels the lettering is drawn at before its warp */
const WARP_AREA = 16_000_000

/** a text's lettering before its warp, along its own axes: the box it covers in `pixels`, and the map of those pixels onto the picture */
export interface Unwarped {
  pixels: Pixels
  box: Box | null
  to: Affine
}

/**
 * The lettering drawn whole, off the canvas too, and not turned: the warp bends it along its
 * own axes and the transform comes after, as in Photoshop. It is drawn at the transform's
 * scale, so an enlarged text stays sharp.
 */
function beforeWarp(spec: TextSpec, transform = translate(0, 0)): Unwarped {
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  const [a, b, c, d] = transform
  let scale: Affine = [Math.hypot(a, b) || 1, 0, 0, Math.hypot(c, d) || 1, 0, 0]
  let at = reach(spec, runs, extra, scale)
  const less = Math.sqrt(WARP_AREA / ((at[2] - at[0]) * (at[3] - at[1])))
  if (less < 1) {
    scale = [scale[0] * less, 0, 0, scale[3] * less, 0, 0]
    at = reach(spec, runs, extra, scale)
  }
  const pixels = lettering(spec, runs, extra, at, scale)
  const [sx, , , sy] = scale
  return {
    pixels,
    box: contentBox(pixels),
    to: compose(transform, [1 / sx, 0, 0, 1 / sy, at[0] / sx, at[1] / sy]),
  }
}

/** a text layer's lettering as it stands, before its warp (Warp Text's preview) */
export async function unwarped(layer: Layer): Promise<Unwarped> {
  const spec = textAt(layer)
  await loadFonts(runsOf(spec))
  return beforeWarp(spec, transformOf(layer))
}

function drawWarped(doc: PictureDoc, spec: TextSpec, transform?: Affine): Drawn {
  const { pixels, box, to } = beforeWarp(spec, transform)
  if (!box) return { pixels: blank(doc.width, doc.height) }
  // a warp bows the lettering by up to three quarters of its box
  const pad = 0.75 * Math.max(box[2] - box[0], box[3] - box[1])
  const reached = boundsThrough([box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], to)
  const [x, y, x1, y1] = keptBox(reached, doc.width, doc.height)
  const out = blank(x1 - x, y1 - y)
  warpInto(pixels, box, spec.warp!, out, compose(translate(-x, -y), to))
  return splitWhole({ x, y, pixels: out }, doc.width, doc.height)
}

/** Redraw an existing text from its loaded face inside the transform's tile edit. */
function draw(doc: PictureDoc, spec: TextSpec, transform?: Affine): Drawn {
  // none on a path, as Photoshop
  if (spec.warp && !spec.path) return drawWarped(doc, spec, transform)
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  // the canvas, and as far past it as the lettering may reach within what a layer keeps
  // (Pixels outside the canvas)
  const reached = reach(spec, runs, extra, transform ?? translate(0, 0))
  const box = keptBox(reached, doc.width, doc.height)
  const pixels = lettering(spec, runs, extra, box, transform)
  const [x, y] = box
  if (!x && !y && pixels.width === doc.width && pixels.height === doc.height) return { pixels }
  return splitWhole({ x, y, pixels }, doc.width, doc.height)
}

/** the text without its warp, drawn through `transform` onto the part `box` of the plane */
function lettering(
  spec: TextSpec,
  runs: readonly Run[],
  extra: TextExtra,
  [bx0, by0, bx1, by1]: Box,
  transform?: Affine,
): Pixels {
  const c = document.createElement('canvas')
  c.width = bx1 - bx0
  c.height = by1 - by0
  const c2d = c.getContext('2d', { willReadFrequently: true })!
  // the text's transform: everything below is drawn through it, antialiased
  const shift = compose(translate(-bx0, -by0), transform ?? translate(0, 0))
  if (transform || bx0 || by0) c2d.setTransform(...shift)
  c2d.font = cssFont(spec)
  if (hasEffects(extra) || spec.path) {
    drawText(c2d, spec, runs, extra)
  } else {
    c2d.textBaseline = 'alphabetic'
    for (const line of drawnLines(
      runs,
      spec.x,
      spec.y,
      canvasMeasure(c2d),
      baseStyle(spec),
      spec.frame,
    ))
      for (const p of line.pieces) {
        c2d.font = cssFont(p.style)
        c2d.fillStyle = p.style.color
        c2d.fillText(p.text, p.x, p.baseline)
        if (p.style.underline) {
          const u = underline(p.style.size)
          c2d.fillRect(p.x, p.baseline + u.offset, p.width, u.thickness)
        }
      }
  }
  return {
    width: c.width,
    height: c.height,
    data: c2d.getImageData(0, 0, c.width, c.height).data,
  }
}

/** an opened text's fonts loaded, so a transform redraws it in its own face (image-editor.md, Busy) */
export const loadTextFonts = (spec: TextSpec): Promise<void> => loadFonts(runsOf(spec))

/** every run's font, weight and style loaded: a GladOffice font from our own font site first (docs/spec/fonts.md) */
async function loadFonts(runs: readonly Run[]): Promise<void> {
  const faces = new Map<string, { style: Run['style']; text: string }>()
  for (const run of runs) {
    const key = cssFont({ ...run.style, size: 16 })
    const face = faces.get(key)
    if (face) face.text += run.text
    else faces.set(key, { style: run.style, text: run.text })
  }
  try {
    const { ensureFont } = await import('@gladoffice/fonts')
    await Promise.all(
      [...faces].map(async ([key, { style, text }]) => {
        await ensureFont(style.font, style.bold ? 700 : 400, text, style.italic)
        await document.fonts?.load(key, text)
      }),
    )
  } catch {
    // the font is drawn with what the device has
  }
}

/** the text's extent from its size alone, for a drawing that left no pixels to measure */
function extent(spec: TextSpec): Box {
  const lines = spec.value.split('\n')
  const size = largest(runsOf(spec), spec.size)
  const long = Math.max(...lines.map((l) => [...l].length)) * size * 0.6
  const deep = lines.length * size * 1.25
  return textExtra(spec.box.extra).vertical
    ? [spec.x - deep, spec.y, spec.x, spec.y + long]
    : [spec.x, spec.y, spec.x + long, spec.y + deep]
}
const sourceOf = (drawn: Drawn, spec: TextSpec, transform?: Affine): TextSource => ({
  spec,
  box: contentBounds(drawn) ?? extent(spec),
  ...(transform ? { transform } : {}),
})

/** draws the text into a new layer named after its first line (one undo step, 'text'); the layer keeps its source */
export async function commitText(
  ctx: Pick<ToolContext, 'doc'>,
  spec: TextSpec,
  transform?: Affine,
): Promise<void> {
  const { doc } = ctx
  if (!spec.value.trim()) return
  addTextLayer(doc, spec, (await render(doc, spec, transform)).drawn, transform)
}

/** a drawn text as a new layer named after its first line (one undo step, 'text'), keeping its source */
export function addTextLayer(
  doc: PictureDoc,
  spec: TextSpec,
  drawn: Drawn,
  transform?: Affine,
): void {
  const layer = doc.addLayer(drawn.pixels, nameOf(spec.value), 'text')
  if (drawn.outside) layer.outside = drawn.outside
  layer.text = sourceOf(drawn, spec, transform)
}

/** how far a text layer's lettering has moved since it was drawn (Move, nudges) */
function moved(layer: Layer): [number, number] {
  const source = layer.text!
  const now = contentBounds(layer) ?? source.box
  return [now[0] - source.box[0], now[1] - source.box[1]]
}

/** a text layer's transform as it stands now (moved with its lettering), or none */
export function transformOf(layer: Layer): Affine | undefined {
  const t = layer.text!.transform
  return t && compose(translate(...moved(layer)), t)
}

/** the box a text layer's lettering covers now */
export function textBoxOf(layer: Layer): Box {
  const [dx, dy] = moved(layer)
  const b = layer.text!.box
  return [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
}

/** a text layer's text as it stands now: its source, at the place its lettering has moved to */
export function textAt(layer: Layer): TextSpec {
  // a transformed text's move is in its transform (transformOf)
  const [dx, dy] = layer.text!.transform ? [0, 0] : moved(layer)
  const spec = layer.text!.spec
  return {
    ...spec,
    x: spec.x + dx,
    y: spec.y + dy,
    ...(spec.runs ? { runs: runsOf(spec) } : {}),
    ...(spec.path ? { path: movedPath(spec.path, dx, dy) } : {}),
    box: { extra: { ...spec.box.extra }, css: spec.box.css },
  }
}

/**
 * The edited text redrawn into its own layer, one undo step ('editText') that brings back
 * the old pixels, text and name. An empty text changes nothing. As the two below, it tells
 * whether the drawing lost what only Photoshop sets (`psdOnly`).
 */
export async function editText(
  ctx: Pick<ToolContext, 'doc'>,
  layer: Layer,
  spec: TextSpec,
): Promise<boolean> {
  if (!spec.value.trim() || !layer.text) return false
  const content = (s: TextSpec) => [
    s.x,
    s.y,
    runsOf(s),
    textExtra(s.box.extra),
    s.frame,
    s.path,
    s.warp,
  ]
  if (same(content(spec), content(textAt(layer)))) return false
  const loses = psdOnly(layer)
  const transform = transformOf(layer)
  const { drawn } = await render(ctx.doc, spec, transform)
  // the layer stopped being text while the lettering was drawn (rasterized, removed): the
  // typed text is never lost, it is a new text layer
  if (!layer.text || !ctx.doc.layers.includes(layer)) {
    await commitText(ctx, spec)
    return false
  }
  redraw(ctx.doc, layer, spec, transform, drawn, 'editText')
  return loses
}

/** Warp Text's OK: the text redrawn with `warp` (none: unwarped) as its own step, none when it is unchanged */
export async function rewarpText(
  doc: PictureDoc,
  layer: Layer,
  warp: TextWarp | null,
): Promise<boolean> {
  const { warp: was, ...at } = textAt(layer)
  if (sameWarp(was ?? null, warp)) return false
  const transform = transformOf(layer)
  const { drawn, spec } = await render(doc, warp ? { ...at, warp } : at, transform)
  if (!layer.text || !doc.layers.includes(layer)) return false
  const loses = psdOnly(layer)
  redraw(doc, layer, spec, transform, drawn, 'textStyle')
  return loses
}

/** Redraw after the font is ready. Adjacent size inputs can still change the size until then. */
export async function restyleText(
  ctx: ToolContext,
  layer: Layer,
  style: TextSpec | (() => TextSpec),
): Promise<boolean> {
  if (!layer.text) return false
  const transform = transformOf(layer)
  const { drawn, spec } = await render(ctx.doc, style, transform)
  if (!layer.text || !ctx.doc.layers.includes(layer)) return false
  const loses = psdOnly(layer)
  redraw(ctx.doc, layer, spec, transform, drawn, 'textStyle', true)
  return loses
}

/** the restyles the next one to the same layer may join, and when they ended (as shape/layer.ts) */
const restyles = new WeakMap<Step, { layer: Layer; time: number }>()

/**
 * the layer's pixels and text replaced as one step named `label` (with `run`, one with the layer's
 * change just before it); it is no longer the type layer a PSD held (`textOverPsd`)
 */
function redraw(
  doc: PictureDoc,
  layer: Layer,
  spec: TextSpec,
  transform: Affine | undefined,
  drawn: Drawn,
  label: 'editText' | 'textStyle',
  run = false,
): void {
  const edit = doc.begin(label, layer, true)
  if (!edit) return
  const { last } = doc.history
  const joined = run && last && restyles.get(last)
  // taken back, so this step is made from before the run and holds one copy of the layer
  if (joined && joined.layer === layer && performance.now() - joined.time < 1000)
    doc.history.cancelLast(last)
  const { text, name, psdKept } = layer
  const before = { text: text!, name, psdKept }
  const { text: _, ...kept } = psdKept ?? {}
  // a layer named after its text takes the new first line
  const after = {
    text: sourceOf(drawn, spec, transform),
    name: name === nameOf(text!.spec.value) ? nameOf(spec.value) : name,
    psdKept: psdKept && kept,
  }
  edit.touchAll()
  layer.pixels.data.set(drawn.pixels.data)
  withOutside(edit, layer, drawn.outside)
  Object.assign(layer, after)
  const tiles = edit.finish()
  const step: Step = {
    label,
    ...weightOf(tiles),
    undo: () => {
      tiles?.undo()
      Object.assign(layer, before)
    },
    redo: () => {
      tiles?.redo()
      Object.assign(layer, after)
    },
  }
  const made = doc.commitInto({ finish: () => step } as TileEdit)
  if (run && made) restyles.set(made, { layer, time: performance.now() })
}

/**
 * A Move drag, nudge or free transform of the active text layer without a selection
 * (src/editor/transform.ts; AI's `move` and `transform`): a move keeps its text; an affine
 * map (scale, turn, flip) is composed into its transform in the step, and the text is drawn
 * again from its source into the same tile edit; false for a
 * warp, which the caller rasterizes (Text stays editable: a text keeps a transform).
 */
shapeMoves.text = (doc, edit, box, quad, layer) => {
  if (isMove(box, quad)) return true
  const m = affineOf(box, quad)
  const old = layer.text
  if (!m || !old) return false
  // `box` is the lettering's box now: the text moved since it was drawn by its corner's offset
  const now = compose(
    translate(box[0] - old.box[0], box[1] - old.box[1]),
    old.transform ?? translate(0, 0),
  )
  const transform = compose(m, now)
  // The headless tools keep the transformed bitmap when no canvas renderer is available; so does
  // a Photoshop text that would lose its look.
  if (typeof document !== 'undefined' && !psdOnly(layer)) {
    const drawn = draw(doc, old.spec, transform)
    layer.pixels.data.set(drawn.pixels.data)
    withOutside(edit, layer, drawn.outside)
    withShape(edit, layer, undefined, {
      spec: old.spec,
      box: contentBounds(drawn) ?? old.box,
      transform,
    })
    return true
  }
  withShape(edit, layer, undefined, {
    spec: old.spec,
    box: contentBounds(layer) ?? old.box,
    transform,
  })
  return true
}
