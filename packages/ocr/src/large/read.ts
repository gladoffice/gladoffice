// SPDX-License-Identifier: Apache-2.0
// A page read by PP-OCRv6 (docs/spec/native-compute.md, OCR with the large model), on any runtime
// with onnxruntime-web's subset (`nativeOrt`). Pixels cross as bytes; the graphs hold the scaling.
import type { OcrBlocks, OcrRotation } from '../index'
import { CHARACTERS, DETECTOR, TURN, type Recogniser } from './models'
import { readingOrder, type Placed } from './order'
import {
  asColumn,
  inPicture,
  lengthOf,
  regionsOf,
  straighten,
  type Pixels,
  type Region,
} from './regions'
import { charsOf, inkOf, inkSpan, LINE_HEIGHT, wordsOfLine, type LineWord } from './words'

type Values = Record<string, { data: ArrayLike<number | bigint>; dims: readonly number[] }>
interface Session {
  run(feeds: Record<string, unknown>): Promise<Values>
}
export interface OcrRuntime {
  Tensor: new (type: 'uint8', data: Uint8Array, dims: readonly number[]) => unknown
  InferenceSession: { create(model: Uint8Array): Promise<Session> }
}

export interface LargeOcr {
  /** the quarter turns clockwise that bring the page upright */
  turn(page: Pixels): Promise<OcrRotation>
  read(page: Pixels, onProgress?: (share: number) => void): Promise<OcrBlocks>
}

/** the detector's copy at most, by area: a long screenshot's letters keep their size */
const DETECT_PIXELS = 1344 * 1920
const TURN_SIDE = 224
/** below this a turn is a guess, and the page is read as it stands first */
const TURN_SURE = 0.8
const BATCH = 8
/** the recognisers' own shortest and longest line */
const MIN_WIDTH = 320
const MAX_WIDTH = 3200
/** from this height to width a region may be a column, and from the second it is one or nothing */
const TALL = 1.5
const COLUMN = 3
/** a line this unsure is texture, not text */
const MIN_CONFIDENCE = 50

const LETTER = /\p{L}/gu
const COLUMN_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu
const ARABIC = /\p{Script=Arabic}/u
const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0

interface Line extends Placed {
  words: LineWord[]
  sure: number
}

/** the ways to read a region: as a line, as a column of vertical text, or both to compare */
function waysOf(region: Region): { region: Region; column: boolean }[] {
  const tall = lengthOf(region.down) / lengthOf(region.along)
  const line = { region, column: false }
  const column = { region: asColumn(region), column: true }
  return tall < TALL ? [line] : tall < COLUMN ? [line, column] : [column]
}

/** a side the detector takes, a multiple of 32 */
const by32 = (side: number) => Math.max(32, Math.round(side / 32) * 32)

export async function openLargeOcr(
  { Tensor, InferenceSession }: OcrRuntime,
  recogniser: Recogniser,
  file: (name: string) => Promise<Uint8Array>,
): Promise<LargeOcr> {
  const listed = JSON.parse(new TextDecoder().decode(await file(CHARACTERS))) as Record<
    Recogniser,
    string
  >
  const characters = [...listed[recogniser]]
  const [turning, detector, reader] = await Promise.all(
    [TURN, DETECTOR, recogniser].map(async (name) => InferenceSession.create(await file(name))),
  )
  const run = (session: Session, rgb: Uint8Array, n: number, height: number, width: number) =>
    session.run({ pixels: new Tensor('uint8', rgb, [n, height, width, 3]) })

  return {
    async turn(page) {
      const side = (Math.min(page.width, page.height) * TURN_SIDE) / 256
      const at = [(page.width - side) / 2, (page.height - side) / 2] as const
      const square = { at, along: [side, 0], down: [0, side] } as const
      const rgb = straighten(page, square, TURN_SIDE, TURN_SIDE)
      const { turns } = await run(turning!, rgb, 1, TURN_SIDE, TURN_SIDE)
      const sure = Array.from(turns!.data, Number)
      const most = sure.indexOf(Math.max(...sure))
      // the model names how far the page is turned clockwise
      return sure[most]! < TURN_SURE ? 0 : (((4 - most) % 4) as OcrRotation)
    },

    async read(page, onProgress) {
      const { width, height } = page
      const scale = Math.min(Math.sqrt(DETECT_PIXELS / (width * height)), 1)
      const w = by32(width * scale)
      const h = by32(height * scale)
      const whole = { at: [0, 0], along: [width, 0], down: [0, height] } as const
      const { map } = await run(detector!, straighten(page, whole, w, h), 1, h, w)
      const lines = regionsOf(map!.data as Uint8Array, w, h)
        .flatMap((found, index) =>
          waysOf(inPicture(found, width / w, height / h)).map(({ region, column }) => {
            const ratio = lengthOf(region.along) / lengthOf(region.down)
            const long = Math.round(ratio * LINE_HEIGHT)
            return { index, region, column, width: Math.min(MAX_WIDTH, Math.max(16, long)) }
          }),
        )
        .sort((a, b) => a.width - b.width)

      const read = new Map<number, Line>()
      for (let from = 0; from < lines.length; from += BATCH) {
        const batch = lines.slice(from, from + BATCH)
        // few different sizes: a GPU provider prepares each anew
        const stride = Math.max(MIN_WIDTH, Math.ceil(batch.at(-1)!.width / 32) * 32)
        const size = stride * LINE_HEIGHT * 3
        // grey is the zero the recognisers were taught to pad with
        const rgb = new Uint8Array(size * batch.length).fill(128)
        batch.forEach((line, i) =>
          straighten(page, line.region, line.width, LINE_HEIGHT, rgb.subarray(i * size), stride),
        )
        const { best, probability } = await run(reader!, rgb, batch.length, LINE_HEIGHT, stride)
        const steps = best!.dims[1]!
        const row = (values: ArrayLike<unknown>, i: number) =>
          (values as Float32Array).subarray(i * steps, (i + 1) * steps)
        batch.forEach((line, i) => {
          const chars = charsOf(
            row(best!.data, i),
            row(probability!.data, i),
            characters,
            stride / steps,
          )
          const sure = chars.reduce((sum, c) => sum + c.confidence, 0) / chars.length
          if (!(sure >= Math.max(MIN_CONFIDENCE, read.get(line.index)?.sure ?? 0))) return
          const text = chars.map((c) => c.text).join('')
          // only Chinese and Japanese are written in columns; other tall text lies on its side
          if (line.column && count(text, COLUMN_LETTER) * 2 <= count(text, LETTER)) return
          const ink = inkOf(rgb.subarray(i * size, (i + 1) * size), line.width, stride)
          const words = wordsOfLine(chars, ink, line.region, line.width, line.column)
          if (!words.length) return
          const [top, bottom] = inkSpan(ink.rows)
          read.set(line.index, {
            x0: Math.min(...words.map((word) => word.x0)),
            y0: Math.min(...words.map((word) => word.y0)),
            x1: Math.max(...words.map((word) => word.x1)),
            y1: Math.max(...words.map((word) => word.y1)),
            size: (bottom - top) * lengthOf(line.region.down),
            vertical: line.column,
            words,
            sure,
          })
        })
        onProgress?.(Math.min(1, (from + BATCH) / lines.length))
      }
      const found = [...read.values()]
      // the Arabic recogniser reads pages in English too
      const arabic = found.filter(({ words }) => words.some((word) => ARABIC.test(word.text)))
      const blocks = readingOrder(found, arabic.length * 2 > found.length)
      return {
        blocks: blocks.map((block) => ({
          paragraphs: [
            {
              lines: block.map((line) => ({
                words: line.flatMap(({ words }) =>
                  words.map(({ text, confidence, ...bbox }) => ({ text, confidence, bbox })),
                ),
              })),
            },
          ],
        })),
      }
    },
  }
}
