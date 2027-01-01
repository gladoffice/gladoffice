// SPDX-License-Identifier: Apache-2.0
// The score as a PDF and an image (docs/spec/music.md, Score PDF and image). jsdom has no
// canvas, so text metrics come from a stub; the music font and the PDF text faces are
// read from the workspace as the browser would fetch them from our own origin.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, type PDFRawStream } from 'pdf-lib'
import { pdfToText } from '@gladoffice/file-parse'
import { parseMusicFile } from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { drawScore, exportScore, paperFor, writtenSystems } from '../src/score-export'
import { REGION_KEY } from '@gladoffice/platform/region'
import { systemHeight } from '../src/notation'
import { en } from '../src/strings'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  // jsdom has no FontFace: VexFlow only needs the family's name to write its glyphs
  loadNotationFont: async () => (await import('vexflow/core')).VexFlow.setFonts('Bravura'),
}))

/** the text of each run the PDF shaped */
const shaped: string[] = []
vi.mock('@gladoffice/pdf-text', async (original) => {
  const real = await original<typeof import('@gladoffice/pdf-text')>()
  const embedShapedFont: typeof real.embedShapedFont = (pdf, font, bytes, words) => {
    shaped.push(...words.map((word) => word.text))
    return real.embedShapedFont(pdf, font, bytes, words)
  }
  return { ...real, embedShapedFont }
})

// Every export draws each system twice with VexFlow into jsdom: about 30 s of main-thread
// time for the first test under the whole apps/music run, which gives a worker about half a
// core at load 20-30 (59-69 s measured against the suite's 60 s, 2026-12-20; 25 s alone).
vi.setConfig({ testTimeout: 120_000 })

const ROOT = join(import.meta.dirname, '..', '..', '..')
const bravura = createRequire(join(ROOT, 'apps', 'music', 'package.json')).resolve(
  '@vexflow-fonts/bravura/bravura.woff2',
)

beforeAll(() => {
  const metrics = (text: string) => ({
    width: 10 * Math.max(1, text.length),
    actualBoundingBoxAscent: 8,
    actualBoundingBoxDescent: 2,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: 10,
    fontBoundingBoxAscent: 10,
    fontBoundingBoxDescent: 3,
  })
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: metrics,
  })) as unknown as HTMLCanvasElement['getContext']
})

const fetched: string[] = []
beforeEach(() => {
  fetched.length = 0
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input)
    fetched.push(url)
    const served = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!
    const path = url.startsWith('file:')
      ? fileURLToPath(url)
      : /bravura\.woff2$/.test(served)
        ? bravura
        : served.startsWith('/@fs/')
          ? served.slice('/@fs'.length)
          : join(ROOT, served)
    try {
      const bytes = readFileSync(path)
      return {
        ok: true,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
        json: async () => JSON.parse(bytes.toString('utf8')),
      }
    } catch {
      return { ok: false }
    }
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const doc = () => {
  const score = parseMusicFile(sample)
  score.meta.title = 'Morning Light Étude'
  score.meta.authors = [{ name: 'Ada Composer', role: 'composer' }]
  return score
}
/** The first page's content streams, decoded. */
async function pageContent(bytes: Uint8Array): Promise<string> {
  const page = (await PDFDocument.load(bytes)).getPage(0)
  const contents = page.node.Contents()
  const refs =
    contents instanceof PDFArray ? contents.asArray() : [page.node.get(PDFName.of('Contents'))]
  return refs
    .map((ref) => page.doc.context.lookup(ref))
    .map((stream) =>
      new TextDecoder('latin1').decode(decodePDFRawStream(stream as PDFRawStream).decode()),
    )
    .join('\n')
}

/** Each painted path of a content stream: its paint operator, colour and points. */
function drawnShapes(content: string) {
  const shapes: { paint: string; colour: string; points: number[][] }[] = []
  let colour = ''
  let points: number[][] = []
  for (const line of content.split('\n')) {
    const words = line.trim().split(/\s+/)
    const op = words.at(-1)!
    const numbers = words.slice(0, -1).map(Number)
    if (op === 'rg') colour = numbers.join(' ')
    else if (op === 'm' || op === 'l') points.push(numbers)
    else if (op === 'c') points.push(numbers.slice(4))
    else if (op === 'f' || op === 'S' || op === 'B') {
      shapes.push({ paint: op, colour, points })
      points = []
    }
  }
  return shapes
}

const options = (locale = 'de-DE', accompaniment = true) => ({
  lang: 'en',
  strings: en,
  locale,
  accompaniment,
})

/**
 * The sample's sections twice over: two pages, the fewest that show a page break. Four
 * copies took twice the main-thread time (an export 28 s against 15 s, both at load 20-25).
 */
const long = () => {
  const score = doc()
  score.sections = [1, 2].flatMap((n) =>
    score.sections.map((section) => ({ ...section, id: `${section.id}${n}` })),
  )
  score.form = score.sections.map((section) => section.id)
  return score
}

it('music score PDF lays the systems out on pages with title and page numbers', async () => {
  const bytes = await exportScore(long(), 'pdf', options())
  expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-')
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf.getPageCount()
  expect(pages).toBeGreaterThan(1)
  expect(pdf.getTitle()).toBe('Morning Light Étude')
  const text = (await pdfToText(bytes)).split('\n\n')
  expect(text).toHaveLength(pages)
  expect(text[0]).toContain('Morning Light Étude')
  expect(text[0]).toContain('Ada Composer')
  // the title only on page 1; each page carries its number
  for (let i = 1; i < pages; i++) expect(text[i]).not.toContain('Morning Light Étude')
  text.forEach((page, i) => expect(page).toMatch(new RegExp(`(^|\\s)${i + 1}(\\s|$)`)))
  // no third-party request: the music font and the text faces come from our own files
  expect(fetched.every((url) => !/^https?:/.test(url) || url.startsWith(location.origin))).toBe(
    true,
  )
})

// apart from the test above: two long exports in one test outlast its limit at load 50-60
it('music score PDF without the accompaniment tracks has fewer staves, so fewer pages', async () => {
  const pages = async (tracks: boolean) =>
    (
      await PDFDocument.load(await exportScore(long(), 'pdf', options(undefined, tracks)))
    ).getPageCount()
  expect(await pages(false)).toBeLessThan(await pages(true))
})

it('music score PDF has no saved times: two exports give the same bytes', async () => {
  // docs/format/README.md, Common metadata: no created or modified time anywhere
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date('2026-01-02T03:04:05Z'))
    const first = await exportScore(doc(), 'pdf', options())
    vi.setSystemTime(new Date('2027-06-07T08:09:10Z'))
    const second = await exportScore(doc(), 'pdf', options())
    expect(Buffer.from(second).equals(Buffer.from(first))).toBe(true)
    const pdf = await PDFDocument.load(first, { updateMetadata: false })
    expect(pdf.getCreationDate()).toBeUndefined()
    expect(pdf.getModificationDate()).toBeUndefined()
    expect(pdf.getTitle()).toBe('Morning Light Étude')
    expect(pdf.getAuthor()).toBe('Ada Composer')
  } finally {
    vi.useRealTimers()
  }
})

it('music score export reports the share of systems drawn and stops when cancelled', async () => {
  const score = long()
  const systems = writtenSystems(score, true).length
  expect(systems).toBeGreaterThan(2)
  const shares: number[] = []
  const svg = await exportScore(score, 'svg', {
    ...options(),
    progress: (share) => shares.push(share),
    signal: new AbortController().signal,
  })
  expect(svg.length).toBeGreaterThan(0)
  // one share a system drawn, rising, short of the whole until the file is written
  expect(shares).toHaveLength(systems)
  shares.forEach((share, i) => expect(share).toBeGreaterThan(i ? shares[i - 1]! : 0))
  expect(shares.at(-1)!).toBeLessThan(1)
  // cancelled after the first system: no more drawing, rejected as a cancellation
  const abort = new AbortController()
  const heard: number[] = []
  await expect(
    exportScore(score, 'pdf', {
      ...options(),
      progress: (share) => {
        heard.push(share)
        abort.abort()
      },
      signal: abort.signal,
    }),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(heard).toHaveLength(1)
})

it("the PDF shows the tablature's numbers", async () => {
  const score = doc()
  score.sections = [{ ...score.sections[0]!, bars: score.sections[0]!.bars.slice(0, 1) }]
  score.form = [score.sections[0]!.id]
  score.tracks = score.tracks.filter((t) => t.id === 'melody')
  score.sections[0]!.bars[0]!.notes = {
    melody: [{ pitch: 76, dur: { base: 1 }, strings: [2] }],
  }
  const text = async () => pdfToText(await exportScore(score, 'pdf', options()))
  expect(await text()).not.toMatch(/\b17\b/)
  score.tracks[0]!.tab = { strings: [64, 59, 55, 50, 45, 40] }
  expect(await text()).toMatch(/\b17\b/)
})

it('music score exports lay the score out as written, with or without accompaniment', () => {
  const score = doc()
  const written = score.sections.reduce((n, section) => n + section.bars.length, 0)
  const count = (systems: ReturnType<typeof writtenSystems>) =>
    systems.reduce((n, system) => n + system.bars.length, 0)
  const all = writtenSystems(score, true)
  const notes = writtenSystems(score, false)
  // every bar once, in its section's order: repeats keep their signs, not written out
  expect(count(all)).toBe(written)
  expect(count(notes)).toBe(written)
  expect(all.flatMap((s) => s.bars.map((b) => `${b.section}:${b.bar}`))).toEqual(
    score.sections.flatMap((section) => section.bars.map((_, i) => `${section.id}:${i + 1}`)),
  )
  // the accompaniment adds the auto tracks' staves and the kit's percussion staff
  const staves = (systems: ReturnType<typeof writtenSystems>) =>
    systems[0]!.spec.staves.map((staff) => staff.staff ?? staff.track)
  expect(staves(notes)).toEqual(['melody', 'low'])
  expect(staves(all)).toEqual(expect.arrayContaining(['melody', 'low', 'pad', 'bass', 'drums']))
})

it('music score PDF packs systems with print spacing', async () => {
  const score = doc()
  const laid = writtenSystems(score, true, 2000)
  const printed = await drawScore(score, true, en, 2000)
  expect(printed).toHaveLength(laid.length)
  printed.forEach((system, i) => {
    const staves = laid[i]!.spec.staves.length
    // each staff only as far from the next as its marks need: well under the editor's room,
    // with the chord symbols and a section's boxed name above the first staff
    expect(system.height).toBeLessThan(systemHeight(staves) * 0.8)
    const tops = [...system.svg.querySelectorAll('.vf-stave')].map((stave) =>
      Number(stave.querySelector('path')!.getAttribute('d')!.split(/[ML ]/)[2]),
    )
    // each stave's top line: one row per staff, closer than the editor's STAFF_GAP (152)
    const rows = [...new Set(tops)].sort((a, b) => a - b)
    expect(rows).toHaveLength(staves)
    for (let k = 1; k < rows.length; k++) {
      expect(rows[k]! - rows[k - 1]!).toBeLessThan(152)
      expect(rows[k]! - rows[k - 1]!).toBeGreaterThanOrEqual(40 + 36)
    }
  })
})

it('music score PDF uses Letter where the locale does and A4 elsewhere', async () => {
  for (const locale of ['en', 'en-US', 'fr-CA', 'es-MX']) expect(paperFor(locale)).toBe('letter')
  for (const locale of ['en-GB', 'de', 'fr', 'zh-CN', 'ja', 'not a locale'])
    expect(paperFor(locale)).toBe('a4')
  const size = async (locale: string) =>
    (await PDFDocument.load(await exportScore(doc(), 'pdf', options(locale, false))))
      .getPage(0)
      .getSize()
  const letter = await size('en-US')
  expect([letter.width, letter.height]).toEqual([612, 792])
  const a4 = await size('fr-FR')
  expect(a4.width).toBeCloseTo(595.28, 1)
  expect(a4.height).toBeCloseTo(841.89, 1)
  // the app gives no locale: Settings › Region decides (shell.md, Settings › Region)
  const { locale: _, ...app } = options()
  const width = async (region: string) => {
    localStorage.setItem(REGION_KEY, region)
    const page = (await PDFDocument.load(await exportScore(doc(), 'pdf', app))).getPage(0)
    localStorage.removeItem(REGION_KEY)
    return page.getSize().width
  }
  expect(await width('DE')).toBeCloseTo(595.28, 1)
  expect(await width('CA')).toBe(612)
})

it('music score PDF opens in pdf.js with its title in the text layer', async () => {
  const score = doc()
  score.meta.title = 'Canon 卡农'
  const text = await pdfToText(await exportScore(score, 'pdf', options(undefined, false)))
  // CJK falls back to the GladOffice CJK face, so the whole title is in the text layer
  expect(text).toContain('Canon 卡农')
})

it('music score PDF and image set right-to-left lyrics as the editor draws them, joined and as real text', async () => {
  const score = doc()
  score.tracks = score.tracks.filter((t) => t.id === 'melody')
  const words: [string, 'begin' | 'end' | undefined][] = [
    ['س', 'begin'],
    ['نة', 'end'],
    ['יום', undefined],
    ['מח,', undefined],
  ]
  let i = 0
  const melody = score.sections.flatMap((s) => s.bars.flatMap((b) => b.notes.melody ?? []))
  for (const event of melody) {
    const word = words[i]
    if (!word || event.pitch === null || event.grace) continue
    event.lyric = [{ text: word[0], version: 'und', ...(word[1] ? { syllabic: word[1] } : {}) }]
    i++
  }
  score.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
  expect(i).toBe(words.length)
  const svg = new TextDecoder().decode(await exportScore(score, 'svg', options(undefined, false)))
  for (const text of ['سـ', 'ـنة', 'יום', 'מח,'])
    expect(svg).toMatch(new RegExp(`<text[^>]*direction="rtl"[^>]*>${text}</text>`))
  expect(svg).not.toMatch(/>-<\/text>/)
  const pdf = await pdfToText(await exportScore(score, 'pdf', options(undefined, false)))
  // shaped right to left in the GladOffice faces, the words still read back as text
  for (const text of ['יום', 'מח', 'نة']) expect(pdf).toContain(text)
})

/** The sample's melody with these syllables on its first sung notes. */
const sung = (texts: string[]) => {
  const score = doc()
  score.tracks = score.tracks.filter((t) => t.id === 'melody')
  let i = 0
  for (const event of score.sections.flatMap((s) => s.bars.flatMap((b) => b.notes.melody ?? [])))
    if (texts[i] !== undefined && event.pitch !== null && !event.grace)
      event.lyric = [{ text: texts[i++]!, version: 'und' }]
  score.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
  return score
}

it('music score PDF keeps every character a GladOffice face draws, spaces and second faces too', async () => {
  let missing = ''
  const pdf = await pdfToText(
    await exportScore(sung(['שלום עולם', 'שלוםAŁ', 'عام جديد', 'שלוםA!']), 'pdf', {
      ...options(undefined, false),
      missing: (chars) => (missing = chars),
    }),
  )
  expect(missing).toBe('')
  // every word with the space between (a phrase's extraction order is approximate: Beta)
  expect(pdf).toMatch(/שלום\s+עולם|עולם\s+שלום/)
  expect(pdf).toMatch(/عام\s+جديد|جديد\s+عام/)
  expect(pdf).toContain('Ł')
  expect(pdf).toMatch(/A.*!|!.*A/)
})

it('music score PDF keeps Arabic punctuation, digits and marks that only the script’s face draws', async () => {
  let missing = ''
  // U+061F, U+060C, U+061B: common script, drawn by the Arabic face, not the text face;
  // U+061C after Hebrew: the Arabic face draws it
  const pdf = await pdfToText(
    await exportScore(sung(['سلام؟', 'نعم،', 'لا؛', 'שלום \u{61C}١٢']), 'pdf', {
      ...options(undefined, false),
      missing: (chars) => (missing = chars),
    }),
  )
  expect(missing).toBe('')
  for (const text of ['؟', '،', '؛']) expect(pdf).toContain(text)
})

it('music score PDF keeps Arabic titles and words with ff, fi and fl whole', async () => {
  const score = sung(['office', 'coffee', 'find', 'flow'])
  score.meta.title = 'أغنية بلا عنوان'
  const bytes = await exportScore(score, 'pdf', options(undefined, false))
  const pdf = await pdfToText(bytes)
  for (const text of ['office', 'coffee', 'find', 'flow']) expect(pdf).toContain(text)
  // the letters of a word joined, so read back as one word, not letter by letter
  for (const text of ['أغنية', 'بلا', 'عنوان']) expect(pdf).toContain(text)
})

it('music score PDF reads Arabic-Indic digits inside a syllable back in their order', async () => {
  const pdf = await pdfToText(
    await exportScore(sung(['سلام١٢٣']), 'pdf', options(undefined, false)),
  )
  expect(pdf).toContain('١٢٣')
  expect(pdf).toContain('سلام')
})

it('music score PDF reads a verse of both directions back in score order', async () => {
  const words = ['one', 'שלום', 'two', 'עולם', 'three']
  // the CLI's way: Times for the words it can draw, the others shaped
  const pdf = await pdfToText(
    await exportScore(sung(words), 'pdf', {
      ...options(undefined, false),
      standardText: true,
    }),
  )
  const at = words.map((word) => pdf.indexOf(word))
  expect(at).not.toContain(-1)
  expect(at).toEqual([...at].sort((a, b) => a - b))
})

it('music score PDF names the characters no font can draw instead of dropping them silently', async () => {
  let missing = ''
  // Syriac: no GladOffice face; U+0591: in Heebo's range, not in its font
  await exportScore(sung(['ܫܠܡ', 'יום', 'א\u{591}']), 'pdf', {
    ...options(undefined, false),
    missing: (chars) => (missing = chars),
  })
  expect([...missing].sort()).toEqual([...'ܫܠܡ\u{591}'].sort())
})

it.each([false, true])(
  'music score PDF names a mark or a space the face lacks after a Latin letter (standard faces: %s)',
  async (standardText) => {
    let missing = ''
    // U+0591 and U+205F are in a slice's range, not in its font; U+2009 and U+3000 are drawn
    await exportScore(sung(['Aא\u{591}', 'A\u{205F}B', 'A\u{2009}B', 'A\u{3000}B']), 'pdf', {
      ...options(undefined, false),
      standardText,
      missing: (chars) => (missing = chars),
    })
    expect([...missing].map((c) => c.codePointAt(0)!.toString(16)).sort()).toEqual(['205f', '591'])
  },
)

it('music score PDF takes a tab or a line break in a title as a space', async () => {
  let missing = ''
  const score = sung([])
  score.meta.title = 'First\tline\nSecond line'
  const pdf = await pdfToText(
    await exportScore(score, 'pdf', {
      ...options(undefined, false),
      missing: (chars) => (missing = chars),
    }),
  )
  expect(missing).toBe('')
  expect(pdf).toContain('First line Second line')
})

it('music score PDF shapes Arabic letters around a joiner in one run', async () => {
  shaped.length = 0
  let missing = ''
  await exportScore(sung(['س\u{200D}ن', '\u{200D}هم', 'می\u{200C}خواهم']), 'pdf', {
    ...options(undefined, false),
    missing: (chars) => (missing = chars),
  })
  expect(missing).toBe('')
  for (const text of ['س\u{200D}ن', '\u{200D}هم', 'می\u{200C}خواهم']) expect(shaped).toContain(text)
})

it('music score image draws music glyphs as paths on white paper', async () => {
  const svg = new TextDecoder().decode(await exportScore(doc(), 'svg', options()))
  expect(svg).toMatch(/^<\?xml[^>]*>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  expect(svg).toContain('<rect width="100%" height="100%" fill="#ffffff"/>')
  expect(svg).toContain('Morning Light Étude')
  expect(svg).toContain('class="music-glyph"')
  // no text needs the music font
  expect(svg).not.toMatch(/font-family="[^"]*Bravura/i)
  // fixed document colours, never the theme's tokens or the page's text colour
  expect(svg).not.toMatch(/var\(|currentColor/)
  for (const [, colour] of svg.matchAll(/(?:fill|stroke)="([^"]+)"/g))
    expect(colour).toMatch(/^(#[0-9a-f]{3,8}|black|none)$/i)
  // every staff name the same size, on every staff of the system
  const names = [...svg.matchAll(/<text[^>]*font-size="([^"]+)" font-style="italic"[^>]*>/g)]
  expect(names.length).toBeGreaterThan(1)
  expect(new Set(names.map((m) => m[1]))).toEqual(new Set(['11px']))
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(parsed.querySelector('parsererror')).toBeNull()
})

it('music score PDF turns SVG paths, colours and transforms into PDF geometry', async () => {
  const { parseColor, parsePath, parseTransform } = await import('../src/score-pdf')
  expect(parsePath('M1 2 l3 4 H10 v-2 Z')).toEqual([
    ['M', 1, 2],
    ['L', 4, 6],
    ['L', 10, 6],
    ['L', 10, 4],
    ['Z'],
  ])
  // a quadratic becomes the equivalent cubic
  expect(parsePath('M0 0Q3 3 6 0')).toEqual([
    ['M', 0, 0],
    ['C', 2, 2, 4, 2, 6, 0],
  ])
  // VexFlow's full circle: two half arcs, each ending where SVG puts it
  const circle = parsePath('M10 0 A10 10 0 0 0 -10 0 A10 10 0 0 0 10 0')
  expect(circle.filter((op) => op[0] === 'C')).toHaveLength(4)
  const ends = circle.filter((op) => op[0] === 'C').map((op) => op.slice(5) as number[])
  expect(ends[1]![0]).toBeCloseTo(-10)
  expect(ends[3]![0]).toBeCloseTo(10)
  for (const [x, y] of ends) expect(Math.hypot(x!, y!)).toBeCloseTo(10)
  expect(parseColor('#444')).toEqual([0x44 / 255, 0x44 / 255, 0x44 / 255])
  expect(parseColor('none')).toBeNull()
  expect(parseColor('rgb(255, 0, 0)')).toEqual([1, 0, 0])
  const m = parseTransform('translate(5,5) rotate(90) translate(-5,-5)')
  expect(m.map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 1, -1, 0, 10, 0])

  // and the exported file draws them: one staff of the melody, its lines and noteheads
  const score = doc()
  score.tracks = score.tracks.filter((t) => t.id === 'melody')
  const a = score.sections.find((s) => s.id === 'a')!
  score.sections = [{ ...a, bars: a.bars.slice(0, 2) }]
  score.form = ['a']
  const svg = new TextDecoder().decode(await exportScore(score, 'svg', options(undefined, false)))
  const shapes = drawnShapes(
    await pageContent(await exportScore(score, 'pdf', options(undefined, false))),
  )
  const heads = (svg.match(/class="vf-notehead"/g) ?? []).length
  const stems = (svg.match(/class="vf-stem"/g) ?? []).length
  expect(heads).toBeGreaterThanOrEqual(4)
  // the staff: five stroked horizontal lines from its left edge, evenly spaced
  const horizontal = shapes.filter(
    (s) => s.paint === 'S' && s.points.length === 2 && s.points[0]![1] === s.points[1]![1],
  )
  const left = Math.min(...horizontal.map((s) => s.points[0]![0]!))
  const staff = horizontal
    .filter((s) => s.points[0]![0] === left)
    .map((s) => s.points[0]![1]!)
    .sort((x, y) => x - y)
  expect(staff).toHaveLength(5)
  const gaps = staff.slice(1).map((y, i) => y - staff[i]!)
  for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 3)
  expect(gaps[0]).toBeGreaterThan(0)
  // a stem is a stroked vertical line; a notehead a filled glyph outline in black
  const vertical = shapes.filter(
    (s) => s.paint === 'S' && s.points.length === 2 && s.points[0]![0] === s.points[1]![0],
  )
  expect(vertical.length).toBeGreaterThanOrEqual(stems)
  const glyphs = shapes.filter(
    (s) => s.paint === 'f' && s.colour === '0 0 0' && s.points.length > 3,
  )
  expect(glyphs.length).toBeGreaterThanOrEqual(heads)
})

it('music score PDF fills the last system and prints one or two staves larger', async () => {
  const { printWidth, PRINT_WIDTH, PRINT_WIDTH_FEW } = await import('../src/score-export')
  expect(printWidth(1)).toBe(PRINT_WIDTH_FEW)
  expect(printWidth(2)).toBe(PRINT_WIDTH_FEW)
  expect(printWidth(5)).toBe(PRINT_WIDTH)
  const score = doc()
  score.sections = [{ ...score.sections[1]!, bars: score.sections[1]!.bars.slice(0, 6) }]
  score.form = [score.sections[0]!.id]
  for (const width of [PRINT_WIDTH_FEW, PRINT_WIDTH]) {
    // six bars take less than 70 % of the line but more than 30 %: printed, they fill it
    const systems = writtenSystems(score, false, width)
    expect(systems).toHaveLength(1)
    expect(systems[0]!.spec.width).toBeGreaterThan(width - 40)
  }
  // the editor keeps its last system at its natural width
  const { layoutScore } = await import('../src/full-score')
  expect(layoutScore(score, PRINT_WIDTH, false)[0]!.spec.width).toBeLessThan(PRINT_WIDTH * 0.7)
})

it('music score keeps a section name above the chord symbols and staff names', async () => {
  const [system] = await drawScore(doc(), true, en, 2000)
  const labels = system!.svg.querySelector('.music-print-labels')!
  const boxes = [...labels.querySelectorAll('rect')]
  expect(boxes.length).toBeGreaterThan(0)
  const boxBottom = Math.max(
    ...boxes.map((box) => Number(box.getAttribute('y')) + Number(box.getAttribute('height'))),
  )
  const size = (t: Element) => parseFloat(t.getAttribute('font-size')!)
  // the section names are bold; every chord symbol and staff name starts below their boxes
  for (const t of labels.querySelectorAll('text:not([font-weight="700"])')) {
    expect(Number(t.getAttribute('y')) - size(t) * 0.8, t.textContent!).toBeGreaterThanOrEqual(
      boxBottom,
    )
  }
})

it('music score prints staff names in the left margin, clear of chords and notes', async () => {
  const systems = await drawScore(doc(), true, en, 2000)
  const lefts = new Set(systems.map((s) => s.left))
  // one margin for every system, so they stay aligned
  expect(lefts.size).toBe(1)
  expect(systems[0]!.left).toBeGreaterThan(0)
  for (const system of systems) {
    const names = [...system.svg.querySelectorAll('.music-print-labels text[font-style="italic"]')]
    expect(names.length).toBeGreaterThan(1)
    for (const name of names) {
      // right-aligned before the system's first bar, nothing of it over the staves
      expect(name.getAttribute('text-anchor')).toBe('end')
      expect(Number(name.getAttribute('x'))).toBeLessThanOrEqual(0)
      expect(Number(name.getAttribute('x'))).toBeGreaterThan(-system.left)
    }
  }
})

it('music score keeps a volta bracket above the first staff of its own system', async () => {
  const score = doc()
  const section = score.sections[1]!
  const n = section.bars.length
  section.bars[n - 3] = { ...section.bars[n - 3]!, repeatStart: true }
  section.bars[n - 2] = { ...section.bars[n - 2]!, ending: [1], repeatEnd: 2 }
  section.bars[n - 1] = { ...section.bars[n - 1]!, ending: [2] }
  const systems = await drawScore(score, false, en, 1400)
  const marked = systems.filter((s) =>
    [...s.svg.querySelectorAll('text')].some((t) => /^[12]\.$/.test(t.textContent ?? '')),
  )
  expect(marked.length).toBeGreaterThan(0)
  for (const system of marked) {
    // the bracket's rectangles and numbers lie inside the system as trimmed
    for (const rect of system.svg.querySelectorAll('rect'))
      if (rect.getAttribute('opacity') !== '0')
        expect(Number(rect.getAttribute('y'))).toBeGreaterThanOrEqual(system.top)
    for (const t of system.svg.querySelectorAll('text'))
      if (/^[12]\.$/.test(t.textContent ?? ''))
        expect(Number(t.getAttribute('y')) - 12).toBeGreaterThanOrEqual(system.top)
  }
})

it('music score joins a piano’s two hands with a brace', () => {
  const score = doc()
  const [high, low] = score.tracks
  high!.name = 'Piano RH'
  low!.name = 'Piano LH'
  expect(writtenSystems(score, false)[0]!.spec.staves.map((s) => s.grandLower)).toEqual([
    undefined,
    true,
  ])
  // other names: two parts, no brace
  low!.name = 'Low melody'
  expect(writtenSystems(score, false)[0]!.spec.staves[1]!.grandLower).toBeUndefined()
})

it('music score pages: the PDF’s pages as images, title on page 1 and a number on each', async () => {
  const { scorePageSvgs } = await import('../src/score-export')
  // the PDF's own layout (layOutPages): one long export only, as above
  const pages = await scorePageSvgs(long(), options())
  expect(pages.length).toBeGreaterThan(1)
  pages.forEach((svg, i) => {
    // A4 in points (de-DE)
    expect(svg).toMatch(/^<\?xml[^>]*>\n<svg [^>]*width="595.28" height="841.89"/)
    expect(svg.includes('>Morning Light Étude</text>')).toBe(i === 0)
    expect(svg).toContain(`>${i + 1}</text>`)
    expect(
      new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror'),
    ).toBeNull()
  })
})
