// SPDX-License-Identifier: Apache-2.0
/**
 * How often the font finder names the right family (docs/spec/fonts.md, Identify a font):
 * `bun tools/font-shapes/measure.ts <folder of made-set.py> [every nth picture]`. "Same
 * drawing" also counts a family that draws the words alike (Noto Sans and Noto Sans Tamil
 * share their Latin).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { fontInfo } from '../../packages/fonts/src/catalog'
import { identifyFont } from '../../packages/fonts/src/identify'
import { drawnFont, type DrawnFont } from '../../packages/fonts/src/identify/drawn'
import { blur, compare } from '../../packages/fonts/src/identify/match'
import { boundsOf, fill } from '../../packages/fonts/src/identify/raster'
import { describable, LETTERS, type Face } from '../../packages/fonts/src/identify/shapes'

interface Row extends Face {
  file: string
  script: string
  size: number
  look: string
  words: string[]
  boxes: [number, number, number, number][]
}

const folder = process.argv[2]!
const every = Number(process.argv[3] ?? 1)
const rows = (JSON.parse(readFileSync(join(folder, 'set.json'), 'utf8')) as Row[]).filter(
  (_, i) => i % every === 0,
)

// a Latin face is decoded once for the whole run
const cache = new Map<string, Promise<DrawnFont | null>>()
const draw: typeof drawnFont = (face, wanted) => {
  const text = describable(wanted) ? LETTERS : wanted
  const key = [face.family, face.weight, face.italic, text].join('|')
  const made = cache.get(key) ?? drawnFont(face, text)
  cache.set(key, made)
  return made
}

async function drawsAlike(a: Face, b: Face, text: string): Promise<boolean> {
  const [one, two] = await Promise.all([a, b].map((f) => draw(f, text)))
  const [p, q] = [one?.outline(text), two?.outline(text)]
  if (!p?.length || !q?.length) return false
  const [x0, y0, x1, y1] = boundsOf(p)
  const width = Math.round((40 * (x1 - x0)) / (y1 - y0))
  const box = [2, 2, 2 + width, 42] as const
  const soft = blur(fill(p, box, width + 4, 44))
  return compare({ text, soft, box }, q) > 0.985
}

const tables = { family: {}, 'same drawing': {}, class: {} } as Record<
  string,
  Record<string, number[]>
>
let time = 0
for (const row of rows) {
  const { data, info } = await sharp(join(folder, row.file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const picture = {
    data: new Uint8ClampedArray(data),
    width: info.width,
    height: info.height,
  }
  const words = row.words.map((text, i) => ({ text, box: row.boxes[i]! }))
  const from = performance.now()
  const found = await identifyFont(picture, words, {
    draw,
    language: row.script === 'japanese' ? 'jpn' : 'chi_sim',
  })
  time += performance.now() - from
  const matches = found?.matches ?? []
  const rank = matches.findIndex((m) => m.family === row.family)
  let alike = rank
  for (const [i, m] of matches.entries())
    if (
      (alike < 0 || i < alike) &&
      (await drawsAlike(row, { ...row, family: m.family }, row.words.join('')))
    )
      alike = i
  const kind = matches.findIndex((m) => fontInfo(m.family)?.c === fontInfo(row.family)?.c)
  const groups = [row.script, `${row.script} ${row.size} px ${row.look}`]
  if (row.size >= 24) groups.push(`${row.script} 24 px and more`)
  for (const group of groups) {
    ;(tables.family![group] ??= []).push(rank)
    ;(tables['same drawing']![group] ??= []).push(alike)
    ;(tables.class![group] ??= []).push(kind)
  }
}

const share = (ranks: number[], within: number) =>
  `${Math.round((100 * ranks.filter((r) => r >= 0 && r < within).length) / ranks.length)}`.padStart(
    4,
  )
console.log('group'.padEnd(40), '   n', ...Object.keys(tables).map((t) => `${t}: first, in 5`))
for (const group of Object.keys(tables.family!).sort())
  console.log(
    group.padEnd(40),
    `${tables.family![group]!.length}`.padStart(4),
    ...Object.values(tables).map((t) => `${share(t[group]!, 1)}${share(t[group]!, 5)}      `),
  )
console.log(`${Math.round(time / rows.length)} ms a line, most of its fonts already decoded`)
process.exit(0)
