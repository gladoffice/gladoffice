// SPDX-License-Identifier: Apache-2.0
// A text layer as a Photoshop type layer (docs/spec/image-editor.md, Tools › Text stays
// editable: Saving and Opening), with ag-psd's `layer.text`. The layer's drawn pixels go with
// it, so every reader shows it as drawn; reading one back (ours or Photoshop's) gives the text
// source with its runs. Runs in the format worker with psd.ts.
import type { LayerTextData, TextStyle } from 'ag-psd'
import type { Pixels } from '../pixels'
import type { TextSource } from '../text/commit'
import { textExtra, VERTICAL_CSS } from '../text/extra'
import { LINE, splitLines } from '../text/layout'
import { baseStyle, fromRuns, normalize, runsOf, type Run, type RunStyle } from '../text/runs'
import { contentBox } from '../transform'

/** the anchor's distance below the box's top, in the first line's largest size: the CSS baseline of a font with ascent 0.8 and descent 0.2 */
const ANCHOR = (LINE - 1) / 2 + 0.8

/** the largest size on the first line (or column) */
function firstSize(runs: readonly Run[], fallback: RunStyle): number {
  const [first] = splitLines(runs, fallback)
  return Math.max(first!.style.size, ...first!.pieces.map((p) => p.style.size))
}

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16) || 0
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }
}
function hex(color: TextStyle['fillColor']): string | undefined {
  if (!color) return undefined
  const c = color as Partial<Record<'r' | 'g' | 'b' | 'fr' | 'fg' | 'fb', number>>
  const parts = c.r !== undefined ? [c.r, c.g ?? 0, c.b ?? 0] : c.fr !== undefined ? [c.fr * 255, (c.fg ?? 0) * 255, (c.fb ?? 0) * 255] : null
  return parts ? `#${parts.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}` : undefined
}

/** a text source as ag-psd's type-layer data */
export function textToPsd(source: TextSource): LayerTextData {
  const { spec } = source
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  const base = baseStyle(spec)
  const size = firstSize(runs, base)
  const stroke = extra.strokeWidth > 0 ? { strokeFlag: true, strokeColor: rgb(extra.strokeColor), outlineWidth: extra.strokeWidth } : {}
  const styleOf = (s: RunStyle): TextStyle => ({
    font: { name: s.font },
    fontSize: s.size,
    fauxBold: s.bold,
    fauxItalic: s.italic,
    underline: s.underline,
    fillColor: rgb(s.color),
    ...stroke,
  })
  return {
    text: spec.value.replace(/\n/g, '\r'),
    transform: extra.vertical ? [1, 0, 0, 1, spec.x - (size * LINE) / 2, spec.y] : [1, 0, 0, 1, spec.x, spec.y + ANCHOR * size],
    orientation: extra.vertical ? 'vertical' : 'horizontal',
    style: styleOf(base),
    styleRuns: runs.map((r) => ({ length: r.text.length, style: styleOf(r.style) })),
  }
}

/** a font name's family, and the bold or italic its PostScript style suffix says */
export function familyOf(name: string): { family: string; bold: boolean; italic: boolean } {
  let family = name.trim()
  let bold = false
  let italic = false
  // a PostScript name: no spaces, a style after a dash, an MT or PS ending
  const postscript = !family.includes(' ') && (/-/.test(family) || /(MT|PS)$/.test(family))
  if (!postscript) return { family, bold, italic }
  const dash = family.lastIndexOf('-')
  if (dash > 0) {
    const style = family.slice(dash + 1)
    family = family.slice(0, dash)
    bold = /bold|black|heavy|demi/i.test(style)
    italic = /italic|oblique/i.test(style)
  }
  family = family.replace(/(PSMT|MT|PS)$/, '')
  // words written together: TimesNewRoman, SourceHanSansCN
  family = family.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  return { family: family || name, bold, italic }
}

/** ag-psd's type-layer data as a text source, the layer's pixels as drawn */
export function textFromPsd(data: LayerTextData, pixels: Pixels): TextSource | undefined {
  const value = data.text.replace(/\r\n?|\u0003/g, '\n').replace(/\n$/, '')
  if (!value.trim()) return undefined
  const t = data.transform ?? [1, 0, 0, 1, 0, 0]
  // Photoshop scales a type layer's points by its transform
  const scale = Math.hypot(t[2] ?? 0, t[3] ?? 1) || 1
  const fallback: RunStyle = { font: 'Arial', size: 12, bold: false, italic: false, underline: false, color: '#000000' }
  const styleFrom = (s: TextStyle | undefined, over: RunStyle): RunStyle => {
    const face = s?.font?.name ? familyOf(s.font.name) : null
    return {
      font: face?.family ?? over.font,
      size: s?.fontSize !== undefined ? Math.round(s.fontSize * scale * 100) / 100 : over.size,
      // a run without a setting takes the base's; a Bold or Italic face sets it too
      bold: (s?.fauxBold ?? over.bold) || face?.bold === true,
      italic: (s?.fauxItalic ?? over.italic) || face?.italic === true,
      underline: s?.underline ?? over.underline,
      color: hex(s?.fillColor) ?? over.color,
    }
  }
  const base = styleFrom(data.style, fallback)
  const runs: Run[] = []
  let pos = 0
  for (const run of data.styleRuns ?? []) {
    if (pos >= value.length) break
    runs.push({ text: value.slice(pos, pos + run.length), style: styleFrom(run.style, base) })
    pos += run.length
  }
  if (pos < value.length) runs.push({ text: value.slice(pos), style: runs.at(-1)?.style ?? base })
  const list = normalize(runs)
  const vertical = data.orientation === 'vertical'
  const size = firstSize(list, base)
  const x = vertical ? t[4]! + (size * LINE) / 2 : t[4]!
  const y = vertical ? t[5]! : t[5]! - ANCHOR * size
  const strokeRun = [data.style, ...(data.styleRuns ?? []).map((r) => r.style)].find((s) => s?.strokeFlag && s.outlineWidth)
  const extra: Record<string, unknown> = { vertical }
  if (strokeRun) {
    extra.strokeWidth = strokeRun.outlineWidth
    extra.strokeColor = hex(strokeRun.strokeColor) ?? '#ffffff'
  }
  const spec = { x, y, ...fromRuns(list, base), box: { extra, css: vertical ? VERTICAL_CSS : '' } }
  return { spec, box: contentBox(pixels) ?? [Math.round(x), Math.round(y), Math.round(x) + 1, Math.round(y) + 1] }
}

/** a text source scaled with its picture (a PSD scaled down as it opens) */
export function scaleSource(source: TextSource, k: number): TextSource {
  const { spec, box } = source
  const size = (n: number) => Math.round(n * k * 100) / 100
  return {
    spec: {
      ...spec,
      x: spec.x * k,
      y: spec.y * k,
      size: size(spec.size),
      ...(spec.runs ? { runs: spec.runs.map((r) => ({ text: r.text, style: { ...r.style, size: size(r.style.size) } })) } : {}),
    },
    box: [Math.floor(box[0] * k), Math.floor(box[1] * k), Math.ceil(box[2] * k), Math.ceil(box[3] * k)],
  }
}
