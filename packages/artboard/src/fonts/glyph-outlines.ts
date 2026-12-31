// SPDX-License-Identifier: Apache-2.0
/**
 * Text as the outlines of its glyphs, from the font files an export carries, laid out with the
 * suite's fontkit (kerning included): the SVG editor's Convert to outlines
 * (docs/spec/svg-editor.md, Text in exported SVGs) and that of a design's text
 * (docs/spec/editors/design-formatting.md). Loaded on use only.
 */
import { inRange } from '@gladoffice/fonts'
import { fallbackRuns } from '@gladoffice/fonts/fallback'
import { woff2ToSfnt } from '@gladoffice/fonts/woff2'
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { runsLeft } from '../text/keeps-text'
import type { EmbeddedFont } from './embed'

/** What this module reads of a fontkit font (the shipped typings leave some of it out). */
interface OutlineFont {
  unitsPerEm: number
  ascent: number
  descent: number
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

export interface OutlineStyle {
  family: string
  weight: number
  italic?: boolean
  /** other axes of a variable font, by tag */
  axes?: Record<string, number>
  /** px */
  size: number
  /** px after each character */
  spacing: number
}

/** a path command as fontkit names it, its points in px, y down */
export interface PathCommand {
  command: string
  args: number[]
}

export interface TextOutline {
  /** from the text's start on its baseline */
  commands: PathCommand[]
  width: number
  /** the first font's, px from the baseline, both positive */
  ascent: number
  descent: number
}

const SVG_COMMANDS: Record<string, string> = {
  moveTo: 'M',
  lineTo: 'L',
  quadraticCurveTo: 'Q',
  bezierCurveTo: 'C',
  closePath: 'Z',
}

/** SVG path data of `commands`, each point put through `place` */
export function pathData(
  commands: PathCommand[],
  place: (x: number, y: number) => [number, number],
  decimals = 2,
): string {
  const num = (value: number) => String(Number(value.toFixed(decimals)) || 0)
  return commands
    .map(({ command, args }) => {
      const points: string[] = []
      for (let k = 0; k < args.length; k += 2)
        points.push(
          place(args[k]!, args[k + 1]!)
            .map(num)
            .join(' '),
        )
      return `${SVG_COMMANDS[command] ?? ''}${points.join(' ')}`
    })
    .join('')
}

/** The faces of `family` that draw the style: those covering its weight, else the nearest. */
function facesOf(fonts: EmbeddedFont[], family: string, style: OutlineStyle): EmbeddedFont[] {
  const { weight, italic } = style
  const own = fonts.filter((f) => f.family === family && !!f.italic === !!italic)
  const covering = own.filter((f) => f.weight[0] <= weight && weight <= f.weight[1])
  if (covering.length) return covering
  const distance = (f: EmbeddedFont) =>
    Math.min(Math.abs(f.weight[0] - weight), Math.abs(f.weight[1] - weight))
  const nearest = Math.min(...own.map(distance))
  return own.filter((f) => distance(f) === nearest)
}

/** The face a character draws in: the last one whose unicode-range covers it, as CSS picks. */
const faceFor = (faces: EmbeddedFont[], codePoint: number): EmbeddedFont | undefined =>
  [...faces].reverse().find((f) => f.range === undefined || inRange(f.range)(codePoint))

export type Outliner = (
  text: string,
  style: OutlineStyle,
) => Promise<TextOutline | { missing: string }>

/** Outlines of text in `fonts`; `missing` is the family that has no glyph for some character. */
export async function outliner(fonts: EmbeddedFont[]): Promise<Outliner> {
  const fontkit = await loadFontkit()
  const parsed = new Map<EmbeddedFont, Promise<OutlineFont | null>>()
  const parse = async (font: EmbeddedFont, style: OutlineStyle) => {
    let face = parsed.get(font)
    if (!face) {
      face = woff2ToSfnt(font.bytes)
        .then((bytes) => fontkit.create(bytes) as unknown as OutlineFont)
        .catch(() => null)
      parsed.set(font, face)
    }
    const f = await face
    // a variable face drawn at the text's weight, as the browser draws it
    const axes = Object.entries({ wght: style.weight, ...style.axes }).filter(
      ([tag]) => f?.variationAxes && tag in f.variationAxes,
    )
    return axes.length && f?.getVariation ? f.getVariation(Object.fromEntries(axes)) : f
  }
  return async (text, style) => {
    // runs of characters drawn in one face, in order
    const runs: { font: EmbeddedFont; text: string }[] = []
    for (const piece of fallbackRuns(style.family, text)) {
      const faces = facesOf(fonts, piece.family, style)
      for (const char of piece.text) {
        const font = faceFor(faces, char.codePointAt(0)!)
        if (!font) return { missing: piece.family }
        const last = runs.at(-1)
        if (last?.font === font) last.text += char
        else runs.push({ font, text: char })
      }
    }
    // fontkit turns the letters of a run round, not the runs
    if (runsLeft(text)) runs.reverse()
    const { spacing } = style
    const commands: PathCommand[] = []
    let pen = 0
    let ascent = 0
    let descent = 0
    let placed = false
    for (const run of runs) {
      const face = await parse(run.font, style)
      if (!face) return { missing: run.font.family }
      const scale = style.size / face.unitsPerEm
      if (!placed) {
        ascent = face.ascent * scale
        descent = -face.descent * scale
      }
      // spaced letters are drawn apart, so browsers form no ligatures then
      const { glyphs, positions } = face.layout(
        run.text,
        spacing ? { liga: false, clig: false } : undefined,
      )
      glyphs.forEach((glyph, i) => {
        const at = positions[i]!
        // the space follows each character: before the next advancing glyph (a mark
        // keeps its place on its base) and after the last one
        if (spacing && at.xAdvance !== 0 && placed) pen += spacing
        placed = true
        // font units are y-up; the page's are y-down from the baseline
        for (const { command, args } of glyph.path.commands)
          commands.push({
            command,
            args: args.map((v, k) =>
              k % 2 ? -(at.yOffset + v) * scale : pen + (at.xOffset + v) * scale,
            ),
          })
        pen += at.xAdvance * scale
      })
    }
    return { commands, width: placed ? pen + spacing : 0, ascent, descent }
  }
}
