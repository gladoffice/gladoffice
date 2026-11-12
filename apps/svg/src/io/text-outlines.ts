// SPDX-License-Identifier: Apache-2.0
/**
 * Convert to outlines (docs/spec/svg-editor.md, Text in exported SVGs): each text layer as
 * the path of its glyphs, from the font files the Embed fonts choice carries, laid out with
 * the suite's fontkit (kerning included). Loaded with `import()` on that choice only.
 */
import type { EmbeddedFont } from '@gladoffice/artboard/export-fonts'
import { inRange } from '@gladoffice/fonts'
import { fallbackRuns } from '@gladoffice/fonts/fallback'
import { woff2ToSfnt } from '@gladoffice/fonts/woff2'
import { loadFontkit } from '@gladoffice/pdf-text'
import type { TextNode } from '../model/types'
import { firstFamily } from '../utils/text-fonts'

/** What this module reads of a fontkit font (the shipped typings leave some of it out). */
interface OutlineFont {
  unitsPerEm: number
  variationAxes?: Record<string, unknown>
  getVariation?(settings: Record<string, number>): OutlineFont
  layout(
    text: string,
    features?: Record<string, boolean>,
  ): {
    glyphs: { path: { commands: { command: string; args: number[] }[] } }[]
    positions: { xAdvance: number; xOffset: number; yOffset: number }[]
  }
}

/** One font file of the export, parsed once. */
type Parsed = Promise<OutlineFont | null>

/** Two decimals: a hundredth of a pixel is below anything a screen shows. */
const num = (value: number) => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

const SVG_COMMANDS: Record<string, string> = {
  moveTo: 'M',
  lineTo: 'L',
  quadraticCurveTo: 'Q',
  bezierCurveTo: 'C',
  closePath: 'Z',
}

/**
 * A `letter-spacing` value in px: `normal`, a number, `px` or `em` (of `fontSize`); null
 * for another unit, which keeps the layer as text.
 */
export function letterSpacingPx(value: string | undefined, fontSize: number): number | null {
  const spacing = value?.trim().toLowerCase() ?? 'normal'
  if (spacing === 'normal') return 0
  const match = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(px|em)?$/.exec(spacing)
  if (!match) return null
  const amount = Number(match[1])
  return match[2] === 'em' ? amount * fontSize : amount
}

/** The faces of `family` that draw `weight`: those covering it, else the nearest weight. */
function facesOf(fonts: EmbeddedFont[], family: string, weight: number): EmbeddedFont[] {
  const upright = fonts.filter((f) => f.family === family && !f.italic)
  const covering = upright.filter((f) => f.weight[0] <= weight && weight <= f.weight[1])
  if (covering.length) return covering
  const distance = (f: EmbeddedFont) =>
    Math.min(Math.abs(f.weight[0] - weight), Math.abs(f.weight[1] - weight))
  const nearest = Math.min(...upright.map(distance))
  return upright.filter((f) => distance(f) === nearest)
}

/** The face a character draws in: the last one whose unicode-range covers it, as CSS picks. */
function faceFor(faces: EmbeddedFont[], codePoint: number): EmbeddedFont | undefined {
  for (let i = faces.length - 1; i >= 0; i--) {
    const range = faces[i]!.range
    if (range === undefined || inRange(range)(codePoint)) return faces[i]
  }
  return undefined
}

/**
 * The outline of each text layer whose characters all have a face among `fonts`, by node
 * id; a layer with a character none draws stays text, and its family is in `missing`.
 * Layers with kept child markup (a `<title>`, an animation) stay text too, and so do those
 * whose `letter-spacing` (`letterSpacing`, the layer's own by default) has another unit.
 */
export async function textOutlines(
  nodes: TextNode[],
  fonts: EmbeddedFont[],
  letterSpacing: (node: TextNode) => string | undefined = (node) => node.attrs?.['letter-spacing'],
): Promise<{ outlines: Map<string, string>; missing: string[] }> {
  const fontkit = await loadFontkit()
  const parsed = new Map<EmbeddedFont, Parsed>()
  const parse = (font: EmbeddedFont, weight: number): Parsed => {
    let face = parsed.get(font)
    if (!face) {
      face = woff2ToSfnt(font.bytes)
        .then((bytes) => fontkit.create(bytes) as unknown as OutlineFont)
        .catch(() => null)
      parsed.set(font, face)
    }
    // a variable face drawn at the layer's weight, as the browser draws it
    return face.then((f) =>
      f?.variationAxes && 'wght' in f.variationAxes && f.getVariation
        ? f.getVariation({ wght: weight })
        : f,
    )
  }
  const outlines = new Map<string, string>()
  const missing = new Set<string>()
  for (const node of nodes) {
    if (node.preservedChildren || !node.text) continue
    const spacing = letterSpacingPx(letterSpacing(node), node.fontSize)
    if (spacing === null) continue
    const family = firstFamily(node.fontFamily)
    // runs of characters drawn in one face, in order
    const runs: { font: EmbeddedFont; text: string }[] = []
    let drawable = true
    for (const piece of fallbackRuns(family, node.text)) {
      const faces = facesOf(fonts, piece.family, node.fontWeight)
      for (const char of piece.text) {
        const font = faceFor(faces, char.codePointAt(0)!)
        if (!font) {
          drawable = false
          missing.add(piece.family)
          break
        }
        const last = runs.at(-1)
        if (last?.font === font) last.text += char
        else runs.push({ font, text: char })
      }
      if (!drawable) break
    }
    if (!drawable) continue
    // each glyph's commands, its origin and scale; written once the width is known
    const placed: {
      commands: { command: string; args: number[] }[]
      x: number
      y: number
      scale: number
    }[] = []
    let pen = 0
    for (const run of runs) {
      const face = await parse(run.font, node.fontWeight)
      if (!face) {
        drawable = false
        missing.add(run.font.family)
        break
      }
      const scale = node.fontSize / face.unitsPerEm
      // spaced letters are drawn apart, so browsers form no ligatures then
      const { glyphs, positions } = face.layout(
        run.text,
        spacing ? { liga: false, clig: false } : undefined,
      )
      glyphs.forEach((glyph, i) => {
        const at = positions[i]!
        // the space follows each character: before the next advancing glyph (a mark
        // keeps its place on its base) and after the last one
        if (spacing && at.xAdvance !== 0 && placed.length > 0) pen += spacing
        placed.push({
          commands: glyph.path.commands,
          x: pen + at.xOffset * scale,
          y: -at.yOffset * scale,
          scale,
        })
        pen += at.xAdvance * scale
      })
    }
    if (!drawable) continue
    if (placed.length > 0) pen += spacing
    // the anchor: Left starts at the layer's origin, Center and Right end around it
    const shift = node.textAnchor === 'middle' ? -pen / 2 : node.textAnchor === 'end' ? -pen : 0
    let d = ''
    for (const glyph of placed)
      for (const { command, args } of glyph.commands) {
        const points: string[] = []
        // font units are y-up; the SVG's are y-down from the baseline
        for (let k = 0; k < args.length; k += 2)
          points.push(
            `${num(glyph.x + shift + args[k]! * glyph.scale)} ${num(glyph.y - args[k + 1]! * glyph.scale)}`,
          )
        d += `${SVG_COMMANDS[command] ?? ''}${points.join(' ')}`
      }
    outlines.set(node.id, d)
  }
  return { outlines, missing: [...missing] }
}
