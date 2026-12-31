// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { recogniserFor } from '../src/large/models'
import { readingOrder } from '../src/large/order'
import { openLargeOcr } from '../src/large/read'
import { inPicture, lengthOf, regionsOf, straighten } from '../src/large/regions'
import { charsOf, inkOf, wordsOfLine } from '../src/large/words'
import { recognizeBestOrientation, type OcrRotation } from '../src/index'

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

/** a map with `value` where `inside` says so */
function mapOf(
  width: number,
  height: number,
  value: number,
  inside: (x: number, y: number) => boolean,
) {
  const map = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (inside(x, y)) map[y * width + x] = value
  return map
}

it('a slanted region is its smallest turned rectangle, grown', () => {
  const level = mapOf(100, 60, 255, (x, y) => x >= 10 && x < 70 && y >= 20 && y < 30)
  // 60 × 10 grows by 600 × 1.4 / 140 = 6 on every side
  const rounded = regionsOf(level, 100, 60).map(({ at, along, down }) =>
    [...at, ...along, ...down].map((n) => Math.round(n) + 0),
  )
  expect(rounded).toEqual([[4, 14, 72, 0, 0, 22]])

  const turn = (10 * Math.PI) / 180
  const slanted = mapOf(300, 150, 255, (x, y) => {
    const [dx, dy] = [x + 0.5 - 40, y + 0.5 - 40]
    const s = dx * Math.cos(turn) + dy * Math.sin(turn)
    const t = dy * Math.cos(turn) - dx * Math.sin(turn)
    return s >= 0 && s < 200 && t >= 0 && t < 20
  })
  const [region, ...others] = regionsOf(slanted, 300, 150)
  expect(others).toEqual([])
  expect(Math.atan2(region!.along[1], region!.along[0])).toBeCloseTo(turn, 1)
  expect(lengthOf(region!.along)).toBeGreaterThan(220)
  expect(lengthOf(region!.along)).toBeLessThan(236)
  expect(lengthOf(region!.down)).toBeGreaterThan(40)
  expect(lengthOf(region!.down)).toBeLessThan(54)
})

it('a faint or tiny area is no region', () => {
  expect(
    regionsOf(
      mapOf(40, 40, 100, (x, y) => x > 5 && x < 30 && y > 5 && y < 15),
      40,
      40,
    ),
  ).toEqual([])
  expect(
    regionsOf(
      mapOf(40, 40, 255, (x, y) => x > 5 && x < 8 && y > 5 && y < 8),
      40,
      40,
    ),
  ).toEqual([])
})

it('a region is straightened, and a tall one read from top to bottom', () => {
  expect(inPicture({ at: [1, 2], along: [10, 0], down: [0, 14] }, 2, 3)).toEqual({
    at: [22, 6],
    along: [0, 42],
    down: [-20, -0],
  })
  // two rows of three pixels, each its own red
  const data = Uint8Array.from([1, 2, 3, 4, 5, 6].flatMap((r) => [r * 10, 0, 0, 255]))
  const picture = { data, width: 3, height: 2 }
  const red = (rgb: Uint8Array) => Array.from(rgb).filter((_, i) => i % 3 === 0)
  const whole = { at: [0, 0], along: [3, 0], down: [0, 2] } as const
  expect(red(straighten(picture, whole, 3, 2))).toEqual([10, 20, 30, 40, 50, 60])
  const downwards = { at: [3, 0], along: [0, 2], down: [-3, 0] } as const
  expect(red(straighten(picture, downwards, 2, 3))).toEqual([30, 60, 20, 50, 10, 40])
})

it('repeated steps are one character and spaces part words', () => {
  const steps = [0, 1, 1, 0, 1, 3]
  const chars = charsOf(steps, [1, 0.5, 0.9, 1, 0.8, 1], ['a', 'b'], 8)
  expect(chars.map((c) => [c.text, c.x, Math.round(c.confidence)])).toEqual([
    ['a', 16, 90],
    ['a', 36, 80],
    [' ', 44, 100],
  ])
})

const chars = (list: [string, number][]) => list.map(([text, x]) => ({ text, x, confidence: 90 }))
/** a white line with black columns in `ink`, rows 10 to 39 */
function lineOf(width: number, ink: (x: number) => boolean) {
  const rgb = new Uint8Array(width * 48 * 3).fill(255)
  for (let y = 10; y < 40; y++)
    for (let x = 0; x < width; x++)
      if (ink(x)) rgb.fill(0, (y * width + x) * 3, (y * width + x) * 3 + 3)
  return inkOf(rgb, width)
}
const region = (width: number) => ({ at: [100, 200], along: [width, 0], down: [0, 48] }) as const

it('word edges are the clear columns between words and the box fits the ink', () => {
  const ink = lineOf(200, (x) => (x >= 10 && x < 60) || (x >= 90 && x < 150))
  const read = chars([
    ['H', 20],
    ['i', 50],
    [' ', 75],
    ['y', 100],
    ['o', 140],
  ])
  const words = wordsOfLine(read, ink, region(200), 200)
  expect(words.map((w) => [w.text, ...[w.x0, w.y0, w.x1, w.y1].map(Math.round)])).toEqual([
    ['Hi', 110, 210, 160, 240],
    ['yo', 190, 210, 250, 240],
  ])
})

it('a wide gap parts words in a script without spaces', () => {
  const ink = lineOf(300, (x) => x < 96 || x > 180)
  const read = chars([
    ['中', 24],
    ['文', 72],
    ['字', 204],
  ])
  expect(wordsOfLine(read, ink, region(300), 300).map((w) => w.text)).toEqual(['中文', '字'])
})

it('Arabic words are in reading order with numbers kept', () => {
  const drawn = [...'12 مالس'].map((text, i): [string, number] => [text, 20 + i * 20])
  const ink = lineOf(200, () => true)
  const words = wordsOfLine(chars(drawn), ink, region(200), 200)
  expect(words.map((w) => w.text)).toEqual(['سلام', '12'])
  expect(words[0]!.x0).toBeGreaterThan(words[1]!.x0)
})

it('two columns are read one after the other and a table by rows', () => {
  const box = (name: string, x0: number, y0: number, width: number) => ({
    name,
    x0,
    y0,
    x1: x0 + width,
    y1: y0 + 10,
  })
  const names = (blocks: { name: string }[][][]) =>
    blocks.map((b) => b.map((l) => l.map((x) => x.name)))
  const page = [0, 15, 30].flatMap((y, i) => [
    box(`right${i}`, 230, y + 60, 200),
    box(`left${i}`, 0, y + 60, 200),
  ])
  expect(names(readingOrder([...page, box('title', 0, 0, 430)]))).toEqual([
    [['title']],
    [['left0'], ['left1'], ['left2']],
    [['right0'], ['right1'], ['right2']],
  ])
  const table = [0, 15, 30].flatMap((y, i) => [box(`b${i}`, 100, y, 20), box(`a${i}`, 0, y, 20)])
  expect(names(readingOrder(table))).toEqual([
    [
      ['a0', 'b0'],
      ['a1', 'b1'],
      ['a2', 'b2'],
    ],
  ])
})

it('one recogniser reads the languages asked for, or none does', () => {
  expect(recogniserFor(['chi_sim', 'eng'])).toBe('ppocr-v6-rec.onnx')
  expect(recogniserFor(['kor', 'eng'])).toBe('ppocr-v5-korean-rec.onnx')
  expect(recogniserFor(['eng'])).toBe('ppocr-v6-rec.onnx')
  for (const langs of [['vie', 'eng'], ['heb'], ['kor', 'jpn'], []])
    expect(recogniserFor(langs)).toBeUndefined()
})

it('a page goes from pixels to words with a box, a line and a confidence', async () => {
  const width = 640
  const height = 320
  const page = { data: new Uint8Array(width * height * 4).fill(255), width, height }
  for (let y = 100; y < 130; y++) page.data.fill(0, (y * width + 100) * 4, (y * width + 340) * 4)
  const shapes: Record<string, readonly number[]> = {}
  class Tensor {
    constructor(
      readonly type: string,
      readonly data: Uint8Array,
      readonly dims: readonly number[],
    ) {}
  }
  const answers: Record<string, () => object> = {
    'ppocr-turn.onnx': () => ({ turns: { data: Float32Array.of(0, 0.95, 0.05, 0), dims: [1, 4] } }),
    'ppocr-v6-det.onnx': () => ({
      map: {
        data: mapOf(width, height, 255, (x, y) => x >= 105 && x < 335 && y >= 110 && y < 120),
        dims: [1, 1, height, width],
      },
    }),
    'ppocr-v6-rec.onnx': () => {
      const steps = shapes['ppocr-v6-rec.onnx']![2]! / 8
      const best = new Int32Array(steps)
      best[10] = 1
      best[20] = 2
      return {
        best: { data: best, dims: [1, steps] },
        probability: { data: new Float32Array(steps).fill(0.9), dims: [1, steps] },
      }
    },
  }
  const runtime = {
    Tensor,
    InferenceSession: {
      async create(model: Uint8Array) {
        const name = new TextDecoder().decode(model)
        return {
          async run({ pixels }: Record<string, unknown>) {
            shapes[name] = (pixels as Tensor).dims
            return answers[name]!() as never
          },
        }
      },
    },
  }
  const model = await openLargeOcr(runtime, 'ppocr-v6-rec.onnx', async (name) =>
    name.endsWith('.json') ? encode({ 'ppocr-v6-rec.onnx': 'ab' }) : new TextEncoder().encode(name),
  )
  // turned a quarter clockwise, so three more bring it upright
  expect(await model.turn(page)).toBe(3)
  const { blocks } = await model.read(page)
  expect(shapes['ppocr-v6-det.onnx']).toEqual([1, height, width, 3])
  const [word, ...others] = blocks![0]!.paragraphs[0]!.lines[0]!.words
  expect(others).toEqual([])
  expect(word!.text).toBe('ab')
  expect(word!.confidence).toBeCloseTo(90)
  expect(Math.abs(word!.bbox.x0 - 100)).toBeLessThan(3)
  expect(Math.abs(word!.bbox.x1 - 340)).toBeLessThan(3)
})

it("the page's turn is asked first and read once", async () => {
  const words = Array.from({ length: 6 }, () => ({
    text: 'word',
    bbox: { x0: 0, y0: 0, x1: 9, y1: 9 },
    confidence: 95,
  }))
  const reads: Uint8Array[] = []
  const drawn: OcrRotation[] = []
  const worker = {
    turn: async () => 3 as const,
    recognize: async (image: Buffer) => {
      reads.push(image)
      return { data: { blocks: [{ paragraphs: [{ lines: [{ words }] }] }] } }
    },
  }
  const pass = await recognizeBestOrientation(worker as never, async (rotation) => {
    drawn.push(rotation)
    return { png: Uint8Array.of(rotation), width: 10, height: 10 }
  })
  expect(pass.rotation).toBe(3)
  expect(drawn).toEqual([0, 3])
  expect(reads.map((png) => png[0])).toEqual([3])
})
