// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { recogniserFor } from '../src/large/models'
import { readingOrder } from '../src/large/order'
import { openLargeOcr } from '../src/large/read'
import { asColumn, inPicture, lengthOf, regionsOf, straighten } from '../src/large/regions'
import { charsOf, inkOf, wordsOfLine } from '../src/large/words'
import { passScore, recognizeBestOrientation, type OcrRotation } from '../src/index'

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

it('a region is straightened, and as a column read from top to bottom', () => {
  const tall = inPicture({ at: [1, 2], along: [10, 0], down: [0, 14] }, 2, 3)
  expect(tall).toEqual({ at: [2, 6], along: [20, 0], down: [0, 42] })
  expect(asColumn(tall)).toEqual({ at: [22, 6], along: [0, 42], down: [-20, -0] })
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

/** full-width characters side by side, all of them ink */
const fullWidth = (text: string) => chars([...text].map((c, i) => [c, 24 + i * 48]))

it('a Chinese line is several words, and its text is joined without spaces', () => {
  const text = '人人生而自由在尊严和权利上一律平等第3章'
  const width = [...text].length * 48
  const words = wordsOfLine(
    fullWidth(text),
    lineOf(width, () => true),
    region(width),
    width,
  )
  expect(words.map((w) => w.text)).toEqual([
    '人人生而',
    '自由在尊',
    '严和权利',
    '上一律平',
    '等第3章',
  ])
  expect(passScore(words.map((w) => ({ ...w, block: 0, line: 0 })))).toBeCloseTo(90)
})

it('Thai is cut at its words', () => {
  const read = chars([...'ภาษาไทยง่าย'].map((c, i) => [c, 10 + i * 20]))
  const words = wordsOfLine(
    read,
    lineOf(240, () => true),
    region(240),
    240,
  )
  expect(words.map((w) => w.text)).toEqual(['ภาษา', 'ไทย', 'ง่าย'])
})

it("a slanted line's words are no taller than their print and slant", () => {
  const text = '人人生而自由在尊严和权利上一律平等人人'
  const width = [...text].length * 48
  const turn = (5 * Math.PI) / 180
  const slanted = {
    at: [100, 200],
    along: [width * Math.cos(turn), width * Math.sin(turn)],
    down: [-48 * Math.sin(turn), 48 * Math.cos(turn)],
  } as const
  const words = wordsOfLine(
    fullWidth(text),
    lineOf(width, (x) => x % 48 > 4),
    slanted,
    width,
  )
  // 30 rows of ink; the whole line's box would be 110
  for (const word of words) expect(word.y1 - word.y0).toBeLessThan(50)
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
    size: 10,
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

it('lines go by the height of their letters, not of a slanted box', () => {
  // two slanted lines whose boxes overlap by more than half
  const slanted = (name: string, y0: number) => ({
    name,
    x0: 0,
    y0,
    x1: 300,
    y1: y0 + 40,
    size: 12,
  })
  const blocks = readingOrder([slanted('second', 15), slanted('first', 0)])
  expect(blocks.map((b) => b.map((l) => l.map((x) => x.name)))).toEqual([[['first'], ['second']]])
})

it('columns of vertical text are read from right to left, after the level text', () => {
  const column = (name: string, x0: number) => ({
    name,
    x0,
    y0: 50,
    x1: x0 + 20,
    y1: 300,
    size: 20,
    vertical: true,
  })
  const title = { name: 'title', x0: 0, y0: 0, x1: 200, y1: 20, size: 20 }
  const blocks = readingOrder([column('last', 0), column('first', 60), column('next', 30), title])
  expect(blocks.flat().map((line) => line.map((x) => x.name))).toEqual([
    ['title'],
    ['first'],
    ['next'],
    ['last'],
  ])
})

it('one recogniser reads the languages asked for, or none does', () => {
  expect(recogniserFor(['chi_sim', 'eng'])).toBe('ppocr-v6-rec.onnx')
  expect(recogniserFor(['kor', 'eng'])).toBe('ppocr-v5-korean-rec.onnx')
  expect(recogniserFor(['eng'])).toBe('ppocr-v6-rec.onnx')
  for (const langs of [['vie', 'eng'], ['heb'], ['kor', 'jpn'], []])
    expect(recogniserFor(langs)).toBeUndefined()
})

type Runtime = Parameters<typeof openLargeOcr>[0]
class Tensor {
  constructor(
    readonly type: string,
    readonly data: Uint8Array,
    readonly dims: readonly number[],
  ) {}
}
interface Seen {
  data: Uint8Array
  dims: readonly number[]
}

/** the reader on models that answer as told: the detector's map, and each crop's characters */
async function reader(
  characters: string,
  detect: (width: number, height: number) => Uint8Array,
  recognise: (crop: Uint8Array, width: number) => { text: string; sure: number },
) {
  const seen: Record<string, Seen> = {}
  const answers: Record<string, (input: Seen) => object> = {
    'ppocr-turn.onnx': () => ({ turns: { data: Float32Array.of(0, 0.95, 0.05, 0), dims: [1, 4] } }),
    'ppocr-v6-det.onnx': ({ dims }) => ({
      map: { data: detect(dims[2]!, dims[1]!), dims: [1, 1, dims[1]!, dims[2]!] },
    }),
    'ppocr-v6-rec.onnx': ({ data, dims }) => {
      const [n, , width] = dims as [number, number, number]
      const steps = width / 8
      const best = new Int32Array(n * steps)
      const probability = new Float32Array(n * steps)
      for (let i = 0; i < n; i++) {
        const { text, sure } = recognise(
          data.subarray(i * width * 144, (i + 1) * width * 144),
          width,
        )
        ;[...text].forEach((c, k) => (best[i * steps + 1 + k * 5] = characters.indexOf(c) + 1))
        probability.fill(sure, i * steps, (i + 1) * steps)
      }
      return {
        best: { data: best, dims: [n, steps] },
        probability: { data: probability, dims: [n, steps] },
      }
    },
  }
  const runtime: Runtime = {
    Tensor,
    InferenceSession: {
      async create(model) {
        const name = new TextDecoder().decode(model)
        return {
          async run({ pixels }) {
            seen[name] = pixels as Seen
            return answers[name]!(seen[name]) as never
          },
        }
      },
    },
  }
  const model = await openLargeOcr(runtime, 'ppocr-v6-rec.onnx', async (name) =>
    name.endsWith('.json')
      ? encode({ 'ppocr-v6-rec.onnx': characters })
      : new TextEncoder().encode(name),
  )
  return { model, seen }
}

/** a white page with a black box */
function pageWith(width: number, height: number, [x0, y0, x1, y1]: readonly number[]) {
  const page = { data: new Uint8Array(width * height * 4).fill(255), width, height }
  for (let y = y0!; y < y1!; y++) page.data.fill(0, (y * width + x0!) * 4, (y * width + x1!) * 4)
  return page
}
const wordsIn = ({
  blocks,
}: {
  blocks?: { paragraphs: { lines: { words: { text: string }[] }[] }[] }[] | null
}) => blocks!.flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))

it('a page goes from pixels to words with a box, a line and a confidence', async () => {
  const { model, seen } = await reader(
    'ab',
    (w, h) => mapOf(w, h, 255, (x, y) => x >= 105 && x < 335 && y >= 110 && y < 120),
    () => ({ text: 'ab', sure: 0.9 }),
  )
  const page = pageWith(640, 320, [100, 100, 340, 130])
  // turned a quarter clockwise, so three more bring it upright
  expect(await model.turn(page)).toBe(3)
  const { blocks } = await model.read(page)
  expect(seen['ppocr-v6-det.onnx']!.dims).toEqual([1, 320, 640, 3])
  const [word, ...others] = blocks![0]!.paragraphs[0]!.lines[0]!.words
  expect(others).toEqual([])
  expect(word!.text).toBe('ab')
  expect(word!.confidence).toBeCloseTo(90)
  expect(Math.abs(word!.bbox.x0 - 100)).toBeLessThan(3)
  expect(Math.abs(word!.bbox.x1 - 340)).toBeLessThan(3)
})

it('a long screenshot keeps the size of its letters for the detector', async () => {
  const { model, seen } = await reader(
    'a',
    (w, h) => new Uint8Array(w * h),
    () => ({ text: '', sure: 0 }),
  )
  await model.read(pageWith(540, 6000, [0, 0, 0, 0]))
  const [, height, width] = seen['ppocr-v6-det.onnx']!.dims
  expect(width).toBeGreaterThan(450)
  expect(width! * height!).toBeLessThan(1.05 * 1344 * 1920)
})

it('a tall region is a column only when it reads as Chinese or Japanese', async () => {
  const read = async (text: string) => {
    const { model } = await reader(
      '縦書きabc',
      (w, h) => mapOf(w, h, 255, (x, y) => x >= 100 && x < 110 && y >= 60 && y < 200),
      () => ({ text, sure: 0.9 }),
    )
    return wordsIn(await model.read(pageWith(320, 320, [96, 56, 114, 204]))) as {
      text: string
      bbox: { x0: number; y0: number; x1: number; y1: number }
    }[]
  }
  const words = await read('縦書き')
  expect(words.map((w) => w.text)).toEqual(['縦', '書', 'き'])
  expect(words[1]!.bbox.y0).toBeGreaterThanOrEqual(words[0]!.bbox.y1 - 1)
  expect(words[1]!.bbox.x0).toBeCloseTo(words[0]!.bbox.x0)
  // English on its side, as a chart's axis
  expect(await read('abc')).toEqual([])
})

it('a narrow single character is read upright and turned, and the surer reading kept', async () => {
  const upright = (crop: Uint8Array, width: number) => {
    // the bar stands: its middle row has little ink, turned it is a line
    const row = crop.subarray(24 * width * 3, 25 * width * 3)
    return row.filter((value) => value < 100).length < 3 * 40
  }
  const read = async (standing: number, lying: number) => {
    const { model } = await reader(
      '1一',
      (w, h) => mapOf(w, h, 255, (x, y) => x >= 100 && x < 114 && y >= 96 && y < 136),
      (crop, width) =>
        upright(crop, width) ? { text: '1', sure: standing } : { text: '一', sure: lying },
    )
    return wordsIn(await model.read(pageWith(320, 320, [105, 100, 109, 132]))).map((w) => w.text)
  }
  expect(await read(0.95, 0.7)).toEqual(['1'])
  expect(await read(0.7, 0.95)).toEqual(['一'])
})

it('a page of columns is a page of text to the large model', () => {
  const words = [...'縦書きの文'].map((text) => ({
    ...{ text, confidence: 90, block: 0, line: 0 },
    ...{ x0: 0, y0: 0, x1: 1, y1: 1 },
  }))
  expect(passScore(words, true)).toBeCloseTo(90)
  expect(passScore(words)).toBe(0)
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
