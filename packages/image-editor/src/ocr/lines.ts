// SPDX-License-Identifier: Apache-2.0
// Recognized words as lines of text, in picture pixels, and the text layers they become
// (docs/spec/image-editor.md, Recognize text).
import { joinOcrWords } from '@gladoffice/i18n/ocr-languages'
import type { OcrRotation, OcrWord } from '@gladoffice/ocr'
import type { TextSpec } from '../text/commit'
import type { Box } from './area'

export interface OcrLine {
  text: string
  block: number
  /** the line's box in picture pixels */
  box: Box
  /** the line's height as it was read (across the text, whatever the turn) */
  thickness: number
  /** how sure the reading is, 0–100: its words' by their length */
  confidence: number
}

/**
 * A point of an image read turned `rotation` quarter turns clockwise, back in the unturned
 * image of `width` × `height`.
 */
export function unturn(
  x: number,
  y: number,
  rotation: OcrRotation,
  width: number,
  height: number,
): [number, number] {
  if (rotation === 1) return [y, height - x]
  if (rotation === 2) return [width - x, height - y]
  if (rotation === 3) return [width - y, x]
  return [x, y]
}

/** a box of a turned reading back in the unturned image */
function unturnBox(
  [x0, y0, x1, y1]: Box,
  rotation: OcrRotation,
  width: number,
  height: number,
): Box {
  const [ax, ay] = unturn(x0, y0, rotation, width, height)
  const [bx, by] = unturn(x1, y1, rotation, width, height)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
}

/** a reading's words line by line, in the order of `linesOf` */
export function wordsByLine(words: readonly OcrWord[]): OcrWord[][] {
  const byLine = new Map<number, OcrWord[]>()
  for (const w of words) byLine.set(w.line, [...(byLine.get(w.line) ?? []), w])
  return [...byLine.keys()].sort((a, b) => a - b).map((n) => byLine.get(n)!)
}

/**
 * The words of a reading as lines in reading order, their boxes back in the picture: the
 * reading was of an area of `width` × `height` at `offset`, turned `rotation`.
 */
export function linesOf(
  words: readonly OcrWord[],
  rotation: OcrRotation,
  width: number,
  height: number,
  offset: readonly [number, number],
): OcrLine[] {
  return wordsByLine(words).map((line) => {
    const read: Box = [
      Math.min(...line.map((w) => w.x0)),
      Math.min(...line.map((w) => w.y0)),
      Math.max(...line.map((w) => w.x1)),
      Math.max(...line.map((w) => w.y1)),
    ]
    const [x0, y0, x1, y1] = unturnBox(read, rotation, width, height)
    return {
      text: joinOcrWords(line.map((w) => w.text)),
      block: line[0]!.block,
      box: [x0 + offset[0], y0 + offset[1], x1 + offset[0], y1 + offset[1]],
      thickness: read[3] - read[1],
      confidence:
        line.reduce((sum, w) => sum + w.confidence * w.text.length, 0) /
        line.reduce((sum, w) => sum + w.text.length, 0),
    }
  })
}

/** the lines as one text: a line each, a blank line between blocks */
export function textOf(lines: readonly OcrLine[]): string {
  return lines
    .map((l, i) => (i && l.block !== lines[i - 1]!.block ? `\n${l.text}` : l.text))
    .join('\n')
}

/** each line's fonts take some seconds: more lines are not compared at once */
export const FONT_LINES = 30
/**
 * a line read less surely than this (0–100) is not made real text: of 116 lines read right in
 * Latin, Chinese and Japanese none is under it, of a photograph's misread ones most are
 */
const SURE = 74
/** nor is one that takes more than this share of the picture's height: a shape read as letters */
const TALLEST = 0.8

/** whether a line of a reading `height` px high (as it was read) is text to make real */
export const readSurely = (line: OcrLine, height: number): boolean =>
  line.confidence >= SURE && line.thickness <= TALLEST * height

export const TEXT_LAYERS_MB = 512

/**
 * The MB that `count` text layers of a `width` × `height` picture take, and whether that is past
 * the bound: every layer holds the whole picture's pixels, so a page of lines at print
 * resolution would take gigabytes and crash the tab with its unsaved edits.
 */
export function textLayersSize(
  count: number,
  width: number,
  height: number,
): { mb: number; tooMany: boolean } {
  const mb = Math.ceil((count * width * height * 4) / 2 ** 20)
  return { mb, tooMany: mb > TEXT_LAYERS_MB }
}

/** the Text tool's settings a text layer takes */
export type LineStyle = Pick<TextSpec, 'font' | 'bold' | 'color'>

/**
 * The text layer of a line: its text at the line box's top-left corner, at a size from the
 * line's height (Tesseract's box spans ascender to descender), at least 6 px.
 */
export function lineSpec(line: OcrLine, style: LineStyle): TextSpec {
  return {
    x: Math.round(line.box[0]),
    y: Math.round(line.box[1]),
    value: line.text,
    size: Math.max(6, Math.round(line.thickness / 1.2)),
    ...style,
    box: { extra: {}, css: '' },
  }
}
