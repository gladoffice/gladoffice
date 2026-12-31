// SPDX-License-Identifier: Apache-2.0
// A page read by PP-OCRv6 (docs/spec/native-compute.md, OCR with the large model), on any runtime
// with onnxruntime-web's subset (`nativeOrt`). Pixels cross as bytes; the graphs hold the scaling.
import type { OcrBlocks, OcrRotation } from '../index'
import { CHARACTERS, DETECTOR, TURN, type Recogniser } from './models'
import { readingOrder } from './order'
import { inPicture, lengthOf, regionsOf, straighten, type Pixels } from './regions'
import { charsOf, inkOf, LINE_HEIGHT, wordsOfLine, type LineWord } from './words'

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

/** the detector's copy: small print stays legible to it, and a 300 dpi page costs a third */
const DETECT_SIDE = 1920
const TURN_SIDE = 224
/** below this a turn is a guess, and the page is read as it stands first */
const TURN_SURE = 0.8
const BATCH = 8
/** the recognisers' own shortest and longest line */
const MIN_WIDTH = 320
const MAX_WIDTH = 3200
/** a line this unsure is texture, not text */
const MIN_CONFIDENCE = 50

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
      const scale = Math.min(DETECT_SIDE / Math.max(width, height), 1)
      const w = by32(width * scale)
      const h = by32(height * scale)
      const whole = { at: [0, 0], along: [width, 0], down: [0, height] } as const
      const { map } = await run(detector!, straighten(page, whole, w, h), 1, h, w)
      const lines = regionsOf(map!.data as Uint8Array, w, h)
        .map((found) => {
          const region = inPicture(found, width / w, height / h)
          const ratio = lengthOf(region.along) / lengthOf(region.down)
          return {
            region,
            width: Math.min(MAX_WIDTH, Math.max(16, Math.round(ratio * LINE_HEIGHT))),
          }
        })
        .sort((a, b) => a.width - b.width)

      const read: { x0: number; y0: number; x1: number; y1: number; words: LineWord[] }[] = []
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
          if (!(sure >= MIN_CONFIDENCE)) return
          const ink = inkOf(rgb.subarray(i * size, (i + 1) * size), line.width, stride)
          const words = wordsOfLine(chars, ink, line.region, line.width)
          if (!words.length) return
          read.push({
            x0: Math.min(...words.map((word) => word.x0)),
            y0: Math.min(...words.map((word) => word.y0)),
            x1: Math.max(...words.map((word) => word.x1)),
            y1: Math.max(...words.map((word) => word.y1)),
            words,
          })
        })
        onProgress?.(Math.min(1, (from + BATCH) / lines.length))
      }
      const blocks = readingOrder(read, recogniser === 'ppocr-v5-arabic-rec.onnx')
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
