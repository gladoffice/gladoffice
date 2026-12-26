// SPDX-License-Identifier: Apache-2.0
// The Text tool's commit (docs/spec/image-editor.md, Tools → Text; Full image editor →
// Text): the text box drawn into a new layer named after its text. Loaded when a text is first
// committed. The editor's Text tool gives the box's place, text, font, size, bold and colour;
// `box` carries what a pack's Text options add (vertical text, stroke, shadow) and the CSS the
// live text box gets for it.
import { fontExtents } from '@gladoffice/ui/css-baseline'
import { same } from '../formats/psd-effects'
import type { Step, TileEdit } from '../history'
import type { Layer, Pixels } from '../pixels'
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { ToolContext } from '../tools/context'
import type { PenPath } from '../tools/pen/path'
import { contentBox } from '../transform'
import { affineOf, compose, isMove, translate, type Affine } from './affine'
import { drawText } from './draw'
import { hasEffects, textExtra } from './extra'
import { movedPath } from './on-path'
import { psdOnly } from './psd-only'
import { sameWarp, warpPixels, type TextWarp } from './warp'
import { aboveBaseline, canvasMeasure, cssFont, drawnLines, underline } from './layout'
import { baseStyle, largest, runsOf, type Run } from './runs'

// the editor's Text tool reads a text layer's runs through the commit's module
export { baseStyle, fromRuns, runsOf } from './runs'

type Box = [number, number, number, number]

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
  return { spec, pixels: draw(doc, spec, transform) }
}

/** a text layer's lettering as it stands, drawn without its warp (Warp Text's preview) */
export async function unwarped(doc: PictureDoc, layer: Layer): Promise<Pixels> {
  const { warp: _, ...spec } = textAt(layer)
  return (await render(doc, spec, transformOf(layer))).pixels
}

/** Redraw an existing text from its loaded face inside the transform's tile edit. */
function draw(doc: PictureDoc, spec: TextSpec, transform?: Affine): Pixels {
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  const c = document.createElement('canvas')
  c.width = doc.width
  c.height = doc.height
  const c2d = c.getContext('2d', { willReadFrequently: true })!
  // the text's transform: everything below is drawn through it, antialiased
  if (transform) c2d.setTransform(...transform)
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
  const pixels = {
    width: doc.width,
    height: doc.height,
    data: c2d.getImageData(0, 0, doc.width, doc.height).data,
  }
  // Warp Text: the drawn lettering through its envelope (none on a path, as Photoshop)
  const box = spec.warp && !spec.path && contentBox(pixels)
  return box ? warpPixels(pixels, box, spec.warp!) : pixels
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
const sourceOf = (pixels: Pixels, spec: TextSpec, transform?: Affine): TextSource => ({
  spec,
  box: contentBox(pixels) ?? extent(spec),
  ...(transform ? { transform } : {}),
})

/** draws the text into a new layer named after its first line (one undo step, 'text'); the layer keeps its source */
export async function commitText(ctx: Pick<ToolContext, 'doc'>, spec: TextSpec): Promise<void> {
  const { doc } = ctx
  if (!spec.value.trim()) return
  addTextLayer(doc, spec, (await render(doc, spec)).pixels)
}

/** a drawn text as a new layer named after its first line (one undo step, 'text'), keeping its source */
export function addTextLayer(doc: PictureDoc, spec: TextSpec, pixels: Pixels): void {
  const layer = doc.addLayer(pixels, nameOf(spec.value), 'text')
  layer.text = sourceOf(pixels, spec)
}

/** how far a text layer's lettering has moved since it was drawn (Move, nudges) */
function moved(layer: Layer): [number, number] {
  const source = layer.text!
  const now = contentBox(layer.pixels) ?? source.box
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
  const { pixels } = await render(ctx.doc, spec, transform)
  // the layer stopped being text while the lettering was drawn (rasterized, removed): the
  // typed text is never lost, it is a new text layer
  if (!layer.text || !ctx.doc.layers.includes(layer)) {
    await commitText(ctx, spec)
    return false
  }
  redraw(ctx.doc, layer, spec, transform, pixels, 'editText')
  return loses
}

/** the last layer restyle's step and when it ended (a run less than a second apart is one step) */
let restyled: { time: number; step: Step | null; layer: Layer | null } = {
  time: -Infinity,
  step: null,
  layer: null,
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
  const { pixels, spec } = await render(doc, warp ? { ...at, warp } : at, transform)
  if (!layer.text || !doc.layers.includes(layer)) return false
  const loses = psdOnly(layer)
  redraw(doc, layer, spec, transform, pixels, 'textStyle')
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
  const { pixels, spec } = await render(ctx.doc, style, transform)
  if (!layer.text || !ctx.doc.layers.includes(layer)) return false
  const loses = psdOnly(layer)
  const now = performance.now()
  const join = restyled.layer === layer && now - restyled.time < 1000 ? restyled.step : null
  restyled = {
    time: now,
    layer,
    step: redraw(ctx.doc, layer, spec, transform, pixels, 'textStyle', join),
  }
  return loses
}

/**
 * the layer's pixels and text replaced as one step named `label` (joined to `join` when it is still
 * the last step); it is no longer the type layer a PSD held (`textOverPsd`)
 */
function redraw(
  doc: PictureDoc,
  layer: Layer,
  spec: TextSpec,
  transform: Affine | undefined,
  pixels: Pixels,
  label: 'editText' | 'textStyle',
  join: Step | null = null,
): Step | null {
  const edit = doc.begin(label, layer, true)
  if (!edit) return null
  // the run's step is taken back and this one made from before the run, so the history holds one
  // copy of the layer, not one per change
  if (join) doc.history.cancelLast(join)
  const { text, name, psdKept } = layer
  const before = { text: text!, name, psdKept }
  const { text: _, ...kept } = psdKept ?? {}
  // a layer named after its text takes the new first line
  const after = {
    text: sourceOf(pixels, spec, transform),
    name: name === nameOf(text!.spec.value) ? nameOf(spec.value) : name,
    psdKept: psdKept && kept,
  }
  edit.touchAll()
  layer.pixels.data.set(pixels.data)
  Object.assign(layer, after)
  const tiles = edit.finish()
  const step: Step = {
    label,
    bytes: tiles?.bytes ?? 0,
    undo: () => {
      tiles?.undo()
      Object.assign(layer, before)
    },
    redo: () => {
      tiles?.redo()
      Object.assign(layer, after)
    },
  }
  return doc.commitInto({ finish: () => step } as TileEdit)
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
    const pixels = draw(doc, old.spec, transform)
    layer.pixels.data.set(pixels.data)
  }
  withShape(edit, layer, undefined, {
    spec: old.spec,
    box: contentBox(layer.pixels) ?? old.box,
    transform,
  })
  return true
}
