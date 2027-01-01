// SPDX-License-Identifier: Apache-2.0
// Which GladOffice font a line of a picture is set in (docs/spec/fonts.md, Identify a font):
// the descriptors give a shortlist, the line's words drawn in it the order. No model, and no
// font from anywhere but our own font files. Loaded on use only.
import { FONT_CATALOG, fontInfo } from '../catalog'
import { coversText, SCRIPTS } from '../scripts.mjs'
import { drawnFont } from './drawn'
import { grown, inkBox, inkOf, lineOf, type Line, type Picture } from './ink'
import { loadShapes } from './load'
import { blur, compare, type SeenWord } from './match'
import { boundsOf, type Box, type Outline } from './raster'
import {
  describable,
  distance,
  drawnShape,
  seenShape,
  withWeights,
  type Face,
  type FaceShapes,
} from './shapes'

export { inkMask } from './ink'
export type { Face, Picture }

/** a word as it was read, with its box in the picture */
export interface ReadWord {
  text: string
  box: Box
  /** how sure the reading is, 0–100 */
  confidence?: number
}

export interface FontMatch extends Face {
  /** how alike the words are: 1 for the same drawing */
  score: number
}

export interface FoundFonts {
  /** the best first, at most `count` */
  matches: FontMatch[]
  /** the text's colour, `#rrggbb` */
  color: string
  /** the line cut out and set level, for `placeText` */
  line: Line
}

export interface IdentifyOptions {
  /** families returned, 5 by default */
  count?: number
  /** the text's language as a Tesseract code: which Chinese, or Japanese, Han characters are */
  language?: string | undefined
  signal?: AbortSignal | undefined
  /** hears the share done, 0–1 */
  progress?: (share: number) => void
  /** stand-ins for the hosted fonts and descriptors (tests, the measuring tool) */
  draw?: typeof drawnFont
  shapes?: () => Promise<readonly FaceShapes[]>
}

/** families drawn after the descriptors: the right one is among them in 97 of 100 clean lines */
const SHORTLIST = 24
/** families drawn of a script without descriptors: all of the Chinese and Japanese ones */
const MOST = 40
/** words compared, the longest ones: a third says nothing new */
const WORDS = 3
/** characters of a script with large fonts compared: each is its own slice to load */
const CHARS = 4

const HAN: Record<string, string> = { chi_tra: 'chinese-traditional', jpn: 'japanese' }

/** the catalogue tag of a family that draws `text` */
function tagOf(text: string, language?: string): string {
  // kana and Hangul tell Japanese and Korean, Han alone does not
  const script = SCRIPTS.filter((s) => s.re.test(text)).at(-1)
  if (!script) return 'latin'
  return script.name === 'Han' ? (HAN[language ?? ''] ?? script.tags[0]!) : script.tags[0]!
}

const otherScript = (text: string) => SCRIPTS.some((s) => s.re.test(text))

interface Seen extends SeenWord {
  /** its say: a long word shows more of a font, a misread one compares the wrong letters */
  weight: number
  shape: ReturnType<typeof seenShape>
}

function seenWords(line: Line, words: readonly ReadWord[]): Seen[] {
  return words.flatMap(({ text, confidence = 100 }, i) => {
    const box = line.words[i]!
    const mask = inkOf(line.image, grown(box, Math.max(2, (box[3] - box[1]) * 0.15)))?.mask
    const ink = mask && inkBox(mask)
    const weight = text.length * (confidence / 100) ** 2
    return ink ? [{ text, weight, soft: blur(mask), box: ink, shape: seenShape(mask, ink) }] : []
  })
}

/** the faces nearest to the words by their descriptors, one a family */
function shortlist(seen: readonly Seen[], faces: readonly FaceShapes[]): Face[] {
  const words = seen.flatMap((w) => {
    const text = describable(w.text)
    return text ? [{ ...w, text }] : []
  })
  const near = new Map<string, [number, Face]>()
  for (const face of withWeights(faces, (f) => fontInfo(f)?.w ?? [])) {
    let [far, weight] = [0, 0]
    for (const w of words) {
      const shape = drawnShape(face, w.text)
      if (!shape) continue
      far += w.weight * distance(shape, w.shape)
      weight += w.weight
    }
    const best = near.get(face.family)
    if (weight && (!best || far / weight < best[0])) near.set(face.family, [far / weight, face])
  }
  return [...near.values()]
    .sort((a, b) => a[0] - b[0])
    .slice(0, SHORTLIST)
    .map(([, { family, weight, italic }]) => ({ family, weight, italic }))
}

/**
 * The fonts a line of text is most likely set in, or null when its words cannot be told from
 * the ground. `words` are the line's, as they were read.
 */
export async function identifyFont(
  picture: Picture,
  words: readonly ReadWord[],
  options: IdentifyOptions = {},
): Promise<FoundFonts | null> {
  const { count = 5, signal, draw = drawnFont } = options
  const line = lineOf(
    picture,
    words.map((w) => w.box),
  )
  const all = seenWords(line, words)
  // a line with some Chinese or Greek is in a font of that script, its Latin words too
  const foreign = all.filter((w) => otherScript(w.text))
  const latin = foreign.length ? [] : all.filter((w) => describable(w.text))
  const seen = (foreign.length ? foreign : latin.length ? latin : all)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, WORDS)
  if (!seen.length) return null

  const text = seen.map((w) => w.text).join('')
  let faces: Face[]
  if (latin.length) faces = shortlist(seen, await (options.shapes ?? loadShapes)())
  else {
    const tag = tagOf(text, options.language)
    faces = FONT_CATALOG.filter((f) => f.s.includes(tag))
      .slice(0, MOST)
      .map(({ f, w }) => ({ family: f, weight: w.includes(400) ? 400 : w[0]!, italic: false }))
    // whole words only: a word cut short has no box of its own
    while (seen.length > 1 && [...seen.map((w) => w.text).join('')].length > CHARS) seen.pop()
  }
  const whole = words.map((w) => w.text).join('')
  faces = faces.filter((f) => coversText(fontInfo(f.family)?.s ?? [], whole))

  const found = new Map<string, FontMatch>()
  let lost = 0
  const score = async (face: Face) => {
    signal?.throwIfAborted()
    // one font that cannot be had leaves the others to compare
    const font = await draw(face, text, signal).catch(() => void lost++)
    signal?.throwIfAborted()
    // the page answers between two fonts: decoding one takes some of its time
    await new Promise((done) => setTimeout(done))
    let [sum, weight] = [0, 0]
    for (const w of seen) {
      const outline = font?.outline(w.text)
      if (!outline?.length) return
      sum += w.weight * compare(w, outline)
      weight += w.weight
    }
    const match = { ...face, score: sum / Math.max(weight, 1e-6) }
    if (match.score > (found.get(face.family)?.score ?? -Infinity)) found.set(face.family, match)
  }
  const ranked = () => [...found.values()].sort((a, b) => b.score - a.score)
  // then the leaders' other weight: the descriptors tell a semi-bold from a bold poorly
  const steps = faces.length + 2 * count
  let done = 0
  const step = async (face: Face) => {
    await score(face)
    options.progress?.(Math.min(1, ++done / steps))
  }
  for (const face of faces) await step(face)
  // most of them: no connection, and what is left says nothing
  if (lost > faces.length / 2) throw new Error('the fonts could not be loaded')
  for (const m of ranked().slice(0, 2 * count)) {
    const other = m.weight >= 600 ? 400 : 700
    if (fontInfo(m.family)?.w.includes(other)) await step({ ...m, weight: other })
  }

  const [r, g, b] = inkOf(line.image, grown(line.words[words.indexOf(longest(words))]!, 2))
    ?.ink ?? [0, 0, 0]
  const color = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
  return { matches: ranked().slice(0, count), color, line }
}

const longest = (words: readonly ReadWord[]) =>
  words.reduce((a, b) => (b.text.length > a.text.length ? b : a))

export interface PlacedText {
  /** px in the picture */
  size: number
  /** the first letter's origin on the baseline, in the picture turned level */
  x: number
  baseline: number
  /** the font's, px at `size` */
  ascent: number
  descent: number
  /** the canvas matrix from the level picture to the picture, or null for a level line */
  turn: [number, number, number, number, number, number] | null
  /** the line is as wide as the font sets it: letters set apart, or a word not read, make it wider */
  fits: boolean
  /** the text drawn from its origin, em, y up */
  outline: Outline
}

/** where `text` in `face` covers the line it was read from: its size from the width it took */
export async function placeText(
  { line }: Pick<FoundFonts, 'line'>,
  text: string,
  face: Face,
  draw: typeof drawnFont = drawnFont,
): Promise<PlacedText | null> {
  const font = await draw(face, text)
  const outline = font?.outline(text)
  const boxes = line.words.flatMap((box) => {
    const ink = inkOf(line.image, grown(box, Math.max(2, (box[3] - box[1]) * 0.15)))
    const at = ink && inkBox(ink.mask)
    return at ? [[at[0] + ink.x, at[1] + ink.y, at[2] + ink.x, at[3] + ink.y] as const] : []
  })
  if (!font || !outline?.length || !boxes.length) return null
  const [bx0, by0, bx1, by1] = boundsOf(outline)
  const [x0, y0, x1, y1] = [0, 1, 2, 3].map((i) =>
    (i < 2 ? Math.min : Math.max)(...boxes.map((b) => b[i]!)),
  ) as [number, number, number, number]
  const [wide, high] = [(x1 - x0) / (bx1 - bx0), (y1 - y0) / (by1 - by0)]
  // the width is measured far more exactly, but letters set apart make it a lie
  const fits = Math.abs(Math.log(wide / high)) < 0.1
  const unit = fits ? wide : high
  const [px, py] = [x0 - unit * bx0, (y0 + unit * by1 + y1 + unit * by0) / 2]
  const [ox, oy] = line.back(0, 0)
  const k = line.scale
  const size = unit * font.unitsPerEm * k
  const placed = {
    size,
    ascent: font.ascent * size,
    descent: font.descent * size,
    fits,
    outline: outline.map((p) => p.map((v) => v / font.unitsPerEm)),
  }
  if (!line.angle) return { ...placed, x: ox + px * k, baseline: oy + py * k, turn: null }
  const a = (line.angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  return { ...placed, x: px * k, baseline: py * k, turn: [cos, sin, -sin, cos, ox, oy] }
}
