// SPDX-License-Identifier: Apache-2.0
// The Text tool's commit (docs/spec/picture-editor.md, Tools → Text; Full picture editor →
// Text): the text box drawn into a new layer named after its text. Loaded when a text is first
// committed. The editor's Text tool gives the box's place, text, font, size, bold and colour;
// `box` carries what a pack's Text options add (vertical text, stroke, shadow) and the CSS the
// live text box gets for it.
import type { ToolContext } from '../tools/context'
import { hasEffects, textExtra } from './extra'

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

/** the CSS font of a text */
const cssFont = (spec: Pick<TextSpec, 'bold' | 'size' | 'font'>): string =>
  `${spec.bold ? 'bold ' : ''}${spec.size}px "${spec.font}"`

/** draws the text into a new layer named after its first line (one undo step, 'text') */
export async function commitText(ctx: ToolContext, spec: TextSpec): Promise<void> {
  const { doc } = ctx
  if (!spec.value.trim()) return
  const font = cssFont(spec)
  try {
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
    c2d.textBaseline = 'top'
    spec.value.split('\n').forEach((line, i) => c2d.fillText(line, spec.x, spec.y + i * spec.size * 1.25))
  }
  const pixels = { width: doc.width, height: doc.height, data: c2d.getImageData(0, 0, doc.width, doc.height).data }
  doc.addLayer(pixels, spec.value.trim().split('\n')[0]!.slice(0, 32), 'text')
}
