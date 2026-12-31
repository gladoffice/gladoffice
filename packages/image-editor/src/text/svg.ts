// SPDX-License-Identifier: Apache-2.0
// A text drawn without a canvas (docs/spec/image-editor.md, AI → CLI and MCP, Text without the
// app): the editor's own layout written as an SVG, which a renderer holding our fonts
// rasterises (the CLI's resvg), then committed as the Text tool commits. Horizontal and path
// text; vertical text stays the canvas's (src/text/draw.ts).
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { PictureDoc } from '../doc'
import type { Pixels } from '../pixels'
import { contentBox } from '../transform'
import type { Affine } from './affine'
import { addTextLayer, type TextSpec } from './commit'
import { textExtra } from './extra'
import { drawnLines, splitLines, underline, type Measure } from './layout'
import { alongPath } from './on-path'
import { baseStyle, runsOf, type RunStyle } from './runs'
import { warpPixels } from './warp'

export { runsOf, type Affine, type Measure, type RunStyle, type TextSpec }

/** what draws the SVG: the families a run's font draws in (first its own), their measure, the rasteriser */
export interface SvgText {
  families(font: string): string[]
  /** the text in runs the rasteriser draws right on their own, in visual order, each with the family of its first face */
  faces(text: string, style: RunStyle): { text: string; family: string }[]
  /** the font (or a run's face family) has no italic face: its italic is the upright one slanted, as browsers do */
  slanted(font: string): boolean
  measure: Measure
  raster(svg: string, width: number, height: number): Promise<Pixels>
}

/** the fill attribute of a run, or none (the stroke pass) */
type Paint = (style: RunStyle) => string

/** the text as an SVG of the picture's size, drawn where the canvas draws it (src/text/commit.ts, draw) */
export function textSvg(
  spec: TextSpec,
  width: number,
  height: number,
  using: Omit<SvgText, 'raster'>,
  transform?: Affine,
): string {
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  const look = (s: RunStyle, first?: string) =>
    `font-family="${escapeMarkup(
      [...new Set([first ?? [], using.families(s.font)].flat())].map((f) => `'${f}'`).join(', '),
    )}" font-size="${s.size}" font-weight="${s.bold ? 700 : 400}" font-style="${s.italic ? 'italic' : 'normal'}"`
  const shapes: ((paint: Paint) => string)[] = []
  let defs = ''
  if (spec.path) {
    // one line, a character at a time where the canvas places it: alongPath leaves out the
    // ones past the path's end, which an SVG textPath would still draw; no underline
    const chars = splitLines(runs, baseStyle(spec))
      .flatMap((line) => line.pieces)
      .flatMap((p) => [...p.text].map((text) => ({ text, style: p.style })))
    const advances = chars.map(({ text, style }) => using.measure(text, style).width)
    for (const { index, x, y, angle } of alongPath(spec.path.path, spec.path.offset, advances)) {
      const { text, style } = chars[index]!
      const slant = style.italic && using.slanted(style.font) ? ' matrix(1 0 -0.25 1 0 0)' : ''
      const at = `translate(${x} ${y}) rotate(${(angle * 180) / Math.PI})${slant}`
      shapes.push(
        (paint) =>
          `<text xml:space="preserve" transform="${at}" ${look(style)}${paint(style)}>${escapeMarkup(text)}</text>`,
      )
    }
  } else
    for (const line of drawnLines(runs, spec.x, spec.y, using.measure, baseStyle(spec), spec.frame))
      for (const p of line.pieces) {
        const u = underline(p.style.size)
        // Chromium's synthetic italic, for each face without italics: a skew of a quarter about
        // the baseline
        const slant = (family: string) =>
          p.style.italic && using.slanted(family)
            ? ` transform="matrix(1 0 -0.25 1 ${p.baseline / 4} 0)"`
            : ''
        // a text per run, placed by the measure: the rasteriser's own runs went wrong
        // (docs/spec/image-editor.md, Text without the app)
        let x = p.x
        for (const { text, family } of using.faces(p.text, p.style)) {
          const at = x
          x += using.measure(text, p.style).width
          shapes.push(
            (paint) =>
              `<text xml:space="preserve" x="${at}" y="${p.baseline}"${slant(family)} ${look(p.style, family)}${paint(p.style)}>${escapeMarkup(text)}</text>`,
          )
        }
        if (p.style.underline)
          shapes.push(
            (paint) =>
              `<rect x="${p.x}" y="${p.baseline + u.offset}" width="${p.width}" height="${u.thickness}"${paint(p.style)}/>`,
          )
      }
  // the canvas strokes every piece first at twice the width, then fills them all over it
  const turned = transform ? ` transform="matrix(${transform.join(' ')})"` : ''
  const stroke =
    extra.strokeWidth > 0
      ? `<g fill="none" stroke="${escapeMarkup(extra.strokeColor)}" stroke-width="${extra.strokeWidth * 2}" stroke-linejoin="round">${shapes.map((s) => s(() => '')).join('')}</g>`
      : ''
  const fill = shapes.map((s) => s((style) => ` fill="${escapeMarkup(style.color)}"`)).join('')
  // canvas shadowBlur is twice the Gaussian's standard deviation
  if (extra.shadow)
    defs += `<filter id="shadow" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><feDropShadow dx="${extra.shadowX}" dy="${extra.shadowY}" stdDeviation="${extra.shadowBlur / 2}" flood-color="${escapeMarkup(extra.shadowColor)}" flood-opacity="${extra.shadowOpacity / 100}"/></filter>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs>${defs}</defs><g${extra.shadow ? ' filter="url(#shadow)"' : ''}${turned}>${stroke}${fill}</g></svg>`
  )
}

export async function commitSvgText(
  doc: PictureDoc,
  spec: TextSpec,
  using: SvgText,
  transform?: Affine,
): Promise<void> {
  if (!spec.value.trim()) return
  const svg = textSvg(spec, doc.width, doc.height, using, transform)
  let pixels = await using.raster(svg, doc.width, doc.height)
  const box = spec.warp && !spec.path && contentBox(pixels)
  if (box) pixels = warpPixels(pixels, box, spec.warp!)
  addTextLayer(doc, spec, { pixels }, transform)
}
