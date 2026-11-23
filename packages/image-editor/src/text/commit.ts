// SPDX-License-Identifier: Apache-2.0
// The Text tool's commit (docs/spec/image-editor.md, Tools → Text; Full picture editor →
// Text): the text box drawn into a new layer named after its text. Loaded when a text is first
// committed. The editor's Text tool gives the box's place, text, font, size, bold and colour;
// `box` carries what a pack's Text options add (vertical text, stroke, shadow) and the CSS the
// live text box gets for it.
import type { Layer, Pixels } from '../pixels'
import type { PictureDoc } from '../doc'
import type { ToolContext } from '../tools/context'
import { contentBox } from '../transform'
import { hasEffects, textExtra } from './extra'

type Box = [number, number, number, number]

/** what a text layer keeps beside its pixels (docs/spec/image-editor.md, Text stays editable) */
export interface TextSource {
  spec: TextSpec
  /** the box its lettering covered when it was drawn, in picture pixels */
  box: Box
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
  box: TextBox
}

/** the line height of the text box (its CSS `line-height`) */
export const LINE = 1.25

/**
 * How far below its line box's top CSS sets a line's baseline: half the leading plus the
 * font's ascent (`c`'s font, `size` px), so the drawn text sits where the text box showed it
 * (docs/spec/image-editor.md, Tools › Text: the box and the drawn text line up).
 */
export function cssBaseline(c: CanvasRenderingContext2D, size: number): number {
  const m = c.measureText('') as Partial<TextMetrics> | undefined
  const ascent = m?.fontBoundingBoxAscent ?? size * 0.8
  const descent = m?.fontBoundingBoxDescent ?? size * 0.2
  return (size * LINE - (ascent + descent)) / 2 + ascent
}

/** the CSS font of a text */
const cssFont = (spec: Pick<TextSpec, 'bold' | 'size' | 'font'>): string =>
  `${spec.bold ? 'bold ' : ''}${spec.size}px "${spec.font}"`

/** the name a text gives its layer: its first line */
const nameOf = (value: string): string => value.trim().split('\n')[0]!.slice(0, 32)

/** the text drawn on a transparent picture of the document's size */
async function render(doc: PictureDoc, spec: TextSpec): Promise<Pixels> {
  const font = cssFont(spec)
  try {
    // a GladOffice font loads from our own font site first (docs/spec/fonts.md)
    await (await import('@gladoffice/fonts')).ensureFont(spec.font, spec.bold ? 700 : 400, spec.value)
    await document.fonts?.load(font, spec.value)
  } catch {
    // the font is drawn with what the device has
  }
  const c = document.createElement('canvas')
  c.width = doc.width
  c.height = doc.height
  const c2d = c.getContext('2d', { willReadFrequently: true })!
  c2d.font = font
  const extra = textExtra(spec.box.extra)
  if (hasEffects(extra)) {
    // vertical text, stroke and shadow load only for a text that has them
    ;(await import('./draw')).drawText(c2d, spec, extra, font)
  } else {
    c2d.fillStyle = spec.color
    c2d.textBaseline = 'alphabetic'
    const top = cssBaseline(c2d, spec.size)
    spec.value.split('\n').forEach((line, i) => c2d.fillText(line, spec.x, spec.y + top + i * spec.size * LINE))
  }
  return { width: doc.width, height: doc.height, data: c2d.getImageData(0, 0, doc.width, doc.height).data }
}

/** the text's extent from its size alone, for a drawing that left no pixels to measure */
function extent(spec: TextSpec): Box {
  const lines = spec.value.split('\n')
  const long = Math.max(...lines.map((l) => [...l].length)) * spec.size * 0.6
  const deep = lines.length * spec.size * 1.25
  return textExtra(spec.box.extra).vertical
    ? [spec.x - deep, spec.y, spec.x, spec.y + long]
    : [spec.x, spec.y, spec.x + long, spec.y + deep]
}
const sourceOf = (pixels: Pixels, spec: TextSpec): TextSource => ({ spec, box: contentBox(pixels) ?? extent(spec) })

/** draws the text into a new layer named after its first line (one undo step, 'text'); the layer keeps its source */
export async function commitText(ctx: ToolContext, spec: TextSpec): Promise<void> {
  const { doc } = ctx
  if (!spec.value.trim()) return
  const pixels = await render(doc, spec)
  const layer = doc.addLayer(pixels, nameOf(spec.value), 'text')
  layer.text = sourceOf(pixels, spec)
}

/** how far a text layer's lettering has moved since it was drawn (Move, nudges) */
function moved(layer: Layer): [number, number] {
  const source = layer.text!
  const now = contentBox(layer.pixels) ?? source.box
  return [now[0] - source.box[0], now[1] - source.box[1]]
}

/** the box a text layer's lettering covers now */
export function textBoxOf(layer: Layer): Box {
  const [dx, dy] = moved(layer)
  const b = layer.text!.box
  return [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
}

/** a text layer's text as it stands now: its source, at the place its lettering has moved to */
export function textAt(layer: Layer): TextSpec {
  const [dx, dy] = moved(layer)
  const spec = layer.text!.spec
  return { ...spec, x: spec.x + dx, y: spec.y + dy, box: { extra: { ...spec.box.extra }, css: spec.box.css } }
}

/**
 * The edited text redrawn into its own layer, one undo step ('editText') that brings back
 * the old pixels, text and name. An empty text changes nothing.
 */
export async function editText(ctx: ToolContext, layer: Layer, spec: TextSpec): Promise<void> {
  const { doc } = ctx
  if (!spec.value.trim() || !layer.text) return
  const pixels = await render(doc, spec)
  const before = { text: layer.text, name: layer.name }
  // a layer named after its text takes the new first line
  const after = { text: sourceOf(pixels, spec), name: layer.name === nameOf(before.text.spec.value) ? nameOf(spec.value) : layer.name }
  const edit = doc.begin('editText', layer)
  edit.touchAll()
  layer.pixels.data.set(pixels.data)
  Object.assign(layer, after)
  const tiles = edit.finish()
  doc.record({
    label: 'editText',
    bytes: tiles?.bytes ?? 0,
    undo: () => {
      tiles?.undo()
      Object.assign(layer, before)
    },
    redo: () => {
      tiles?.redo()
      Object.assign(layer, after)
    },
  })
}
