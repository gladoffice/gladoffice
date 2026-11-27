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
import type { Affine } from '../text/affine'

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
  const parts =
    c.r !== undefined
      ? [c.r, c.g ?? 0, c.b ?? 0]
      : c.fr !== undefined
        ? [c.fr * 255, (c.fg ?? 0) * 255, (c.fb ?? 0) * 255]
        : null
  return parts
    ? `#${parts
        .map((v) =>
          Math.round(Math.min(255, Math.max(0, v)))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`
    : undefined
}

/** a text source as ag-psd's type-layer data */
export function textToPsd(source: TextSource): LayerTextData {
  const { spec } = source
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  const base = baseStyle(spec)
  const size = firstSize(runs, base)
  const stroke =
    extra.strokeWidth > 0
      ? { strokeFlag: true, strokeColor: rgb(extra.strokeColor), outlineWidth: extra.strokeWidth }
      : {}
  const styleOf = (s: RunStyle): TextStyle => ({
    font: { name: s.font },
    fontSize: s.size,
    fauxBold: s.bold,
    fauxItalic: s.italic,
    underline: s.underline,
    fillColor: rgb(s.color),
    ...stroke,
  })
  const anchor: [number, number] = extra.vertical
    ? [spec.x - (size * LINE) / 2, spec.y]
    : [spec.x, spec.y + ANCHOR * size]
  // a transformed text: its whole transform, the anchor mapped through it
  const [a, b, c, d, e, f] = source.transform ?? [1, 0, 0, 1, 0, 0]
  return {
    text: spec.value.replace(/\n/g, '\r'),
    transform: [a, b, c, d, a * anchor[0] + c * anchor[1] + e, b * anchor[0] + d * anchor[1] + f],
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
  // eslint-disable-next-line no-control-regex -- Photoshop uses U+0003 for a line break
  const value = data.text.replace(/\r\n?|\u0003/g, '\n').replace(/\n$/, '')
  if (!value.trim()) return undefined
  const t = data.transform ?? [1, 0, 0, 1, 0, 0]
  // Photoshop scales a type layer's points by its transform; the rest of it (a turn, a flip,
  // an uneven scale) is the text's transform about its anchor
  const scale = Math.hypot(t[2] ?? 0, t[3] ?? 1) || 1
  const rest: Affine = [t[0]! / scale, t[1]! / scale, t[2]! / scale, t[3]! / scale, 0, 0]
  const turned = rest.some((v, i) => Math.abs(v - (i === 0 || i === 3 ? 1 : 0)) > 1e-6)
  const fallback: RunStyle = {
    font: 'Arial',
    size: 12,
    bold: false,
    italic: false,
    underline: false,
    color: '#000000',
  }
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
  const strokeRun = [data.style, ...(data.styleRuns ?? []).map((r) => r.style)].find(
    (s) => s?.strokeFlag && s.outlineWidth,
  )
  const extra: Record<string, unknown> = { vertical }
  if (strokeRun) {
    extra.strokeWidth = strokeRun.outlineWidth
    extra.strokeColor = hex(strokeRun.strokeColor) ?? '#ffffff'
  }
  const spec = { x, y, ...fromRuns(list, base), box: { extra, css: vertical ? VERTICAL_CSS : '' } }
  const box: [number, number, number, number] = contentBox(pixels) ?? [
    Math.round(x),
    Math.round(y),
    Math.round(x) + 1,
    Math.round(y) + 1,
  ]
  if (!turned) return { spec, box }
  const [px, py] = [t[4]!, t[5]!]
  rest[4] = px - rest[0] * px - rest[2] * py
  rest[5] = py - rest[1] * px - rest[3] * py
  return { spec, box, transform: rest }
}

/** a text source scaled with its picture (a PSD scaled down as it opens) */
export function scaleSource(source: TextSource, k: number): TextSource {
  const { spec, box, transform: t } = source
  const size = (n: number) => Math.round(n * k * 100) / 100
  return {
    // the same turn or flip about the scaled place
    ...(t ? { transform: [t[0], t[1], t[2], t[3], t[4] * k, t[5] * k] as Affine } : {}),
    spec: {
      ...spec,
      x: spec.x * k,
      y: spec.y * k,
      size: size(spec.size),
      ...(spec.runs
        ? {
            runs: spec.runs.map((r) => ({
              text: r.text,
              style: { ...r.style, size: size(r.style.size) },
            })),
          }
        : {}),
    },
    box: [
      Math.floor(box[0] * k),
      Math.floor(box[1] * k),
      Math.ceil(box[2] * k),
      Math.ceil(box[3] * k),
    ],
  }
}
